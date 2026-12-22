-- Deriva — Planes de usuario (Free/Base/Pro/Enterprise) y límites de lienzos
-- Apply via: Supabase SQL editor

-- ═══ plan_limits ════════════════════════════════════════════════════════════════
-- Tabla de referencia (4 filas fijas, sin datos por-usuario) — evita repetir los
-- números de cada plan hardcodeados en cada policy/función. Sin RLS: es
-- información pública para cualquier usuario autenticado, un GRANT alcanza.

CREATE TABLE plan_limits (
  plan               text PRIMARY KEY,
  label              text NOT NULL,
  max_boards         integer,  -- NULL = ilimitado
  max_shared_boards  integer   -- NULL = ilimitado
);

INSERT INTO plan_limits (plan, label, max_boards, max_shared_boards) VALUES
  ('free',       'Free',       3,    2),
  ('base',       'Base',       10,   5),
  ('pro',        'Pro',        50,   25),
  ('enterprise', 'Enterprise', NULL, NULL);

GRANT SELECT ON plan_limits TO authenticated;

-- ═══ profiles.plan ══════════════════════════════════════════════════════════════

ALTER TABLE profiles ADD COLUMN plan text NOT NULL DEFAULT 'free' REFERENCES plan_limits(plan);

-- El admin no debe poder auto-bloquearse creando su propio 4º lienzo (ya tiene
-- el lienzo público de prueba de 009_public_test_board.sql contando en su contra).
UPDATE profiles SET plan = 'enterprise' WHERE email = 'admin@example.com';

-- Un signup nuevo de admin@example.com en un ambiente limpio también debe arrancar
-- en enterprise, igual que ya arranca approved = true.
CREATE OR REPLACE FUNCTION handle_new_user()
RETURNS TRIGGER AS $$
BEGIN
  INSERT INTO public.profiles (id, email, approved, plan)
  VALUES (
    NEW.id, NEW.email, NEW.email = 'admin@example.com',
    CASE WHEN NEW.email = 'admin@example.com' THEN 'enterprise' ELSE 'free' END
  );
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

-- ═══ Helpers: límite de plan del usuario actual ════════════════════════════════
-- SECURITY INVOKER (default): leen `profiles` bajo la policy own_profile_select
-- ya existente (id = auth.uid()), sin necesidad de DEFINER.

CREATE OR REPLACE FUNCTION plan_max_boards(uid uuid)
RETURNS integer AS $$
  SELECT pl.max_boards FROM profiles p JOIN plan_limits pl ON pl.plan = p.plan WHERE p.id = uid
$$ LANGUAGE sql STABLE SET search_path = public;

CREATE OR REPLACE FUNCTION plan_max_shared_boards(uid uuid)
RETURNS integer AS $$
  SELECT pl.max_shared_boards FROM profiles p JOIN plan_limits pl ON pl.plan = p.plan WHERE p.id = uid
$$ LANGUAGE sql STABLE SET search_path = public;

GRANT EXECUTE ON FUNCTION plan_max_boards(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION plan_max_shared_boards(uuid) TO authenticated;

-- ═══ RLS: boards — límite de cantidad de lienzos propios por plan ═════════════

DROP POLICY "owner_insert_boards" ON boards;

CREATE POLICY "owner_insert_boards" ON boards
  FOR INSERT TO authenticated WITH CHECK (
    owner_id = auth.uid()
    AND EXISTS (SELECT 1 FROM profiles WHERE profiles.id = auth.uid() AND profiles.approved = true)
    AND (
      plan_max_boards(auth.uid()) IS NULL
      OR (SELECT count(*) FROM boards WHERE owner_id = auth.uid()) < plan_max_boards(auth.uid())
    )
  );

-- ═══ share_board(): límite de lienzos compartidos simultáneos por plan ═══════
-- Mismo cuerpo que 007_collaboration.sql, con el chequeo de plan agregado antes
-- del INSERT/upsert. Solo importa la PRIMERA vez que un board pasa a tener
-- colaboradores — agregar otro colaborador a un board ya compartido, o cambiar
-- el rol de uno existente (ShareModal.handleRoleChange reusa esta misma RPC),
-- no cuenta como "volverse compartido" de nuevo.

CREATE OR REPLACE FUNCTION share_board(p_board_id uuid, p_email text, p_role text)
RETURNS void AS $$
DECLARE
  v_target_id     uuid;
  v_max_shared    integer;
  v_shared_count  integer;
BEGIN
  IF p_role NOT IN ('viewer', 'editor') THEN
    RAISE EXCEPTION 'invalid_role';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM boards WHERE id = p_board_id AND owner_id = auth.uid()) THEN
    RAISE EXCEPTION 'not_owner';
  END IF;

  SELECT id INTO v_target_id FROM profiles WHERE email = p_email;
  IF v_target_id IS NULL THEN
    RAISE EXCEPTION 'user_not_found';
  END IF;

  IF v_target_id = auth.uid() THEN
    RAISE EXCEPTION 'cannot_share_with_self';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM board_collaborators WHERE board_id = p_board_id) THEN
    v_max_shared := plan_max_shared_boards(auth.uid());
    IF v_max_shared IS NOT NULL THEN
      SELECT count(DISTINCT bc.board_id) INTO v_shared_count
      FROM board_collaborators bc
      JOIN boards b ON b.id = bc.board_id
      WHERE b.owner_id = auth.uid();

      IF v_shared_count >= v_max_shared THEN
        RAISE EXCEPTION 'shared_board_limit_reached';
      END IF;
    END IF;
  END IF;

  INSERT INTO board_collaborators (board_id, user_id, email, role)
  VALUES (p_board_id, v_target_id, p_email, p_role)
  ON CONFLICT (board_id, user_id) DO UPDATE SET role = excluded.role;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

-- NOTA: no se agrega chequeo de shapes/connections con board_id inválido — ambas
-- columnas ya son REFERENCES boards(id) ON DELETE CASCADE (001_init.sql), así que
-- esas filas huérfanas son estructuralmente imposibles.
