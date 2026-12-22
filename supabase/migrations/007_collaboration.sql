-- Deriva — Colaboración: compartir lienzos por email con rol viewer/editor
-- Apply via: Supabase SQL editor

-- ═══ board_collaborators ═══════════════════════════════════════════════════════
-- `email` queda denormalizado a propósito: el dueño necesita mostrar con quién
-- comparte sin poder leer la tabla `profiles` de otros usuarios (RLS de 006 solo
-- deja leer el propio perfil o, si sos admin, todos). Guardar el email acá evita
-- abrir esa lectura cruzada solo para este caso.

CREATE TABLE board_collaborators (
  board_id    uuid NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
  user_id     uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  email       text NOT NULL,
  role        text NOT NULL CHECK (role IN ('viewer', 'editor')),
  created_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (board_id, user_id)
);

ALTER TABLE board_collaborators ENABLE ROW LEVEL SECURITY;

-- Visible para el dueño del board (gestión) y para el propio colaborador
-- (necesita saber su rol en ese board). Sin policies de INSERT/UPDATE/DELETE:
-- toda mutación pasa por las funciones SECURITY DEFINER de abajo.
CREATE POLICY "select_collaborators" ON board_collaborators
  FOR SELECT TO authenticated USING (
    EXISTS (SELECT 1 FROM boards WHERE boards.id = board_collaborators.board_id AND boards.owner_id = auth.uid())
    OR user_id = auth.uid()
  );

ALTER PUBLICATION supabase_realtime ADD TABLE board_collaborators;

-- ═══ RPCs: compartir / dejar de compartir ═════════════════════════════════════
-- SECURITY DEFINER para poder resolver email → user_id contra `profiles` sin
-- necesitar abrir esa tabla a lectura cruzada desde el cliente.

CREATE OR REPLACE FUNCTION share_board(p_board_id uuid, p_email text, p_role text)
RETURNS void AS $$
DECLARE
  v_target_id uuid;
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

  INSERT INTO board_collaborators (board_id, user_id, email, role)
  VALUES (p_board_id, v_target_id, p_email, p_role)
  ON CONFLICT (board_id, user_id) DO UPDATE SET role = excluded.role;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

GRANT EXECUTE ON FUNCTION share_board(uuid, text, text) TO authenticated;

CREATE OR REPLACE FUNCTION unshare_board(p_board_id uuid, p_user_id uuid)
RETURNS void AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM boards WHERE id = p_board_id AND owner_id = auth.uid()) THEN
    RAISE EXCEPTION 'not_owner';
  END IF;

  DELETE FROM board_collaborators WHERE board_id = p_board_id AND user_id = p_user_id;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

GRANT EXECUTE ON FUNCTION unshare_board(uuid, uuid) TO authenticated;

-- ═══ RLS: boards — extender SELECT/UPDATE a colaboradores ═════════════════════
-- DELETE (owner_delete_boards) queda sin tocar: borrar sigue siendo exclusivo
-- del dueño.

DROP POLICY "owner_select_boards" ON boards;
DROP POLICY "owner_update_boards" ON boards;

CREATE POLICY "owner_select_boards" ON boards
  FOR SELECT TO authenticated USING (
    EXISTS (SELECT 1 FROM profiles WHERE profiles.id = auth.uid() AND profiles.approved = true)
    AND (
      owner_id = auth.uid()
      OR EXISTS (SELECT 1 FROM board_collaborators WHERE board_collaborators.board_id = boards.id AND board_collaborators.user_id = auth.uid())
    )
  );

CREATE POLICY "owner_update_boards" ON boards
  FOR UPDATE TO authenticated
  USING (
    EXISTS (SELECT 1 FROM profiles WHERE profiles.id = auth.uid() AND profiles.approved = true)
    AND (
      owner_id = auth.uid()
      OR EXISTS (SELECT 1 FROM board_collaborators WHERE board_collaborators.board_id = boards.id AND board_collaborators.user_id = auth.uid() AND board_collaborators.role = 'editor')
    )
  )
  WITH CHECK (
    EXISTS (SELECT 1 FROM profiles WHERE profiles.id = auth.uid() AND profiles.approved = true)
    AND (
      owner_id = auth.uid()
      OR EXISTS (SELECT 1 FROM board_collaborators WHERE board_collaborators.board_id = boards.id AND board_collaborators.user_id = auth.uid() AND board_collaborators.role = 'editor')
    )
  );

-- ═══ RLS: shapes — separar SELECT (owner+viewer+editor) de mutación (owner+editor) ═

DROP POLICY "owner_all_shapes" ON shapes;

CREATE POLICY "read_shapes" ON shapes
  FOR SELECT TO authenticated
  USING (EXISTS (
    SELECT 1 FROM boards WHERE boards.id = shapes.board_id AND (
      boards.owner_id = auth.uid()
      OR EXISTS (SELECT 1 FROM board_collaborators WHERE board_collaborators.board_id = boards.id AND board_collaborators.user_id = auth.uid())
    )
  ));

CREATE POLICY "write_shapes" ON shapes
  FOR INSERT TO authenticated
  WITH CHECK (EXISTS (
    SELECT 1 FROM boards WHERE boards.id = shapes.board_id AND (
      boards.owner_id = auth.uid()
      OR EXISTS (SELECT 1 FROM board_collaborators WHERE board_collaborators.board_id = boards.id AND board_collaborators.user_id = auth.uid() AND board_collaborators.role = 'editor')
    )
  ));

CREATE POLICY "update_shapes" ON shapes
  FOR UPDATE TO authenticated
  USING (EXISTS (
    SELECT 1 FROM boards WHERE boards.id = shapes.board_id AND (
      boards.owner_id = auth.uid()
      OR EXISTS (SELECT 1 FROM board_collaborators WHERE board_collaborators.board_id = boards.id AND board_collaborators.user_id = auth.uid() AND board_collaborators.role = 'editor')
    )
  ))
  WITH CHECK (EXISTS (
    SELECT 1 FROM boards WHERE boards.id = shapes.board_id AND (
      boards.owner_id = auth.uid()
      OR EXISTS (SELECT 1 FROM board_collaborators WHERE board_collaborators.board_id = boards.id AND board_collaborators.user_id = auth.uid() AND board_collaborators.role = 'editor')
    )
  ));

CREATE POLICY "delete_shapes" ON shapes
  FOR DELETE TO authenticated
  USING (EXISTS (
    SELECT 1 FROM boards WHERE boards.id = shapes.board_id AND (
      boards.owner_id = auth.uid()
      OR EXISTS (SELECT 1 FROM board_collaborators WHERE board_collaborators.board_id = boards.id AND board_collaborators.user_id = auth.uid() AND board_collaborators.role = 'editor')
    )
  ));

-- ═══ RLS: connections — mismo split que shapes ═════════════════════════════════

DROP POLICY "owner_all_connections" ON connections;

CREATE POLICY "read_connections" ON connections
  FOR SELECT TO authenticated
  USING (EXISTS (
    SELECT 1 FROM boards WHERE boards.id = connections.board_id AND (
      boards.owner_id = auth.uid()
      OR EXISTS (SELECT 1 FROM board_collaborators WHERE board_collaborators.board_id = boards.id AND board_collaborators.user_id = auth.uid())
    )
  ));

CREATE POLICY "write_connections" ON connections
  FOR INSERT TO authenticated
  WITH CHECK (EXISTS (
    SELECT 1 FROM boards WHERE boards.id = connections.board_id AND (
      boards.owner_id = auth.uid()
      OR EXISTS (SELECT 1 FROM board_collaborators WHERE board_collaborators.board_id = boards.id AND board_collaborators.user_id = auth.uid() AND board_collaborators.role = 'editor')
    )
  ));

CREATE POLICY "update_connections" ON connections
  FOR UPDATE TO authenticated
  USING (EXISTS (
    SELECT 1 FROM boards WHERE boards.id = connections.board_id AND (
      boards.owner_id = auth.uid()
      OR EXISTS (SELECT 1 FROM board_collaborators WHERE board_collaborators.board_id = boards.id AND board_collaborators.user_id = auth.uid() AND board_collaborators.role = 'editor')
    )
  ))
  WITH CHECK (EXISTS (
    SELECT 1 FROM boards WHERE boards.id = connections.board_id AND (
      boards.owner_id = auth.uid()
      OR EXISTS (SELECT 1 FROM board_collaborators WHERE board_collaborators.board_id = boards.id AND board_collaborators.user_id = auth.uid() AND board_collaborators.role = 'editor')
    )
  ));

CREATE POLICY "delete_connections" ON connections
  FOR DELETE TO authenticated
  USING (EXISTS (
    SELECT 1 FROM boards WHERE boards.id = connections.board_id AND (
      boards.owner_id = auth.uid()
      OR EXISTS (SELECT 1 FROM board_collaborators WHERE board_collaborators.board_id = boards.id AND board_collaborators.user_id = auth.uid() AND board_collaborators.role = 'editor')
    )
  ));

-- ═══ RLS: storage.objects (bucket 'board-images') — mismo split ═══════════════
-- NOTE: `name` debe quedar calificado como `storage.objects.name` (ver 005:
-- dentro del EXISTS es ambiguo con `boards.name` y Postgres lo resuelve mal).

DROP POLICY "owner_board_images_select" ON storage.objects;
DROP POLICY "owner_board_images_insert" ON storage.objects;
DROP POLICY "owner_board_images_update" ON storage.objects;
DROP POLICY "owner_board_images_delete" ON storage.objects;

CREATE POLICY "read_board_images" ON storage.objects
  FOR SELECT TO authenticated
  USING (bucket_id = 'board-images' AND EXISTS (
    SELECT 1 FROM boards WHERE boards.id::text = (storage.foldername(storage.objects.name))[1] AND (
      boards.owner_id = auth.uid()
      OR EXISTS (SELECT 1 FROM board_collaborators WHERE board_collaborators.board_id = boards.id AND board_collaborators.user_id = auth.uid())
    )
  ));

CREATE POLICY "write_board_images_insert" ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'board-images' AND EXISTS (
    SELECT 1 FROM boards WHERE boards.id::text = (storage.foldername(storage.objects.name))[1] AND (
      boards.owner_id = auth.uid()
      OR EXISTS (SELECT 1 FROM board_collaborators WHERE board_collaborators.board_id = boards.id AND board_collaborators.user_id = auth.uid() AND board_collaborators.role = 'editor')
    )
  ));

CREATE POLICY "write_board_images_update" ON storage.objects
  FOR UPDATE TO authenticated
  USING (bucket_id = 'board-images' AND EXISTS (
    SELECT 1 FROM boards WHERE boards.id::text = (storage.foldername(storage.objects.name))[1] AND (
      boards.owner_id = auth.uid()
      OR EXISTS (SELECT 1 FROM board_collaborators WHERE board_collaborators.board_id = boards.id AND board_collaborators.user_id = auth.uid() AND board_collaborators.role = 'editor')
    )
  ));

CREATE POLICY "write_board_images_delete" ON storage.objects
  FOR DELETE TO authenticated
  USING (bucket_id = 'board-images' AND EXISTS (
    SELECT 1 FROM boards WHERE boards.id::text = (storage.foldername(storage.objects.name))[1] AND (
      boards.owner_id = auth.uid()
      OR EXISTS (SELECT 1 FROM board_collaborators WHERE board_collaborators.board_id = boards.id AND board_collaborators.user_id = auth.uid() AND board_collaborators.role = 'editor')
    )
  ));
