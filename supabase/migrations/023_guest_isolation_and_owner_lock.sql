-- Deriva — aislar lienzos de invitado y bloquear el cambio de dueño
-- Apply via: Supabase SQL editor, DESPUÉS de desplegar el cliente que manda el
-- header `x-guest-board` (src/lib/supabase.ts). Un cliente anterior a ese
-- cambio no puede abrir lienzos de invitado con estas policies.

-- ═══ Lienzos de invitado: solo visibles para quien conoce su id ═══════════════
-- 016 asumía que el UUID actuaba como secreto, pero `USING (is_guest = true)`
-- dejaba que cualquier `anon` listara TODOS los lienzos de invitado (y con el
-- id, los editara o borrara). Ahora el cliente presenta el id en un header y
-- cada pedido alcanza únicamente a ese lienzo.
CREATE OR REPLACE FUNCTION requested_guest_board()
RETURNS text AS $$
  SELECT nullif(current_setting('request.headers', true), '')::json ->> 'x-guest-board'
$$ LANGUAGE sql STABLE SET search_path = public;

DROP POLICY "anon_insert_guest_boards" ON boards;
DROP POLICY "anon_select_guest_boards" ON boards;
DROP POLICY "anon_delete_guest_boards" ON boards;

CREATE POLICY "anon_insert_guest_boards" ON boards
  FOR INSERT TO anon
  WITH CHECK (is_guest = true AND owner_id IS NULL AND id::text = requested_guest_board());

CREATE POLICY "anon_select_guest_boards" ON boards
  FOR SELECT TO anon USING (is_guest = true AND id::text = requested_guest_board());

CREATE POLICY "anon_delete_guest_boards" ON boards
  FOR DELETE TO anon USING (is_guest = true AND id::text = requested_guest_board());

-- shapes/connections no cambian: sus policies de 016 consultan `boards` como
-- `anon`, así que heredan esta restricción.

-- ═══ Un editor invitado no puede quedarse con el lienzo ═══════════════════════
-- owner_update_boards deja que un editor actualice la fila (para renombrar), y
-- RLS no distingue columnas: también podía ponerse a sí mismo como owner_id.
CREATE OR REPLACE FUNCTION prevent_board_owner_change()
RETURNS TRIGGER AS $$
BEGIN
  IF NEW.owner_id IS DISTINCT FROM OLD.owner_id AND auth.uid() IS NOT NULL AND NOT is_admin() THEN
    RAISE EXCEPTION 'owner_change_not_allowed';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SET search_path = public;

CREATE TRIGGER trg_boards_owner_lock
  BEFORE UPDATE ON boards FOR EACH ROW EXECUTE FUNCTION prevent_board_owner_change();
