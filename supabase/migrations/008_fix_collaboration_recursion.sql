-- Deriva — Fix: "infinite recursion detected in policy for relation boards"
-- Apply via: Supabase SQL editor
--
-- Causa: la policy SELECT de `boards` (007) consulta `board_collaborators`
-- (sujeta a su propia RLS), y la policy SELECT de `board_collaborators` (007)
-- consultaba `boards` de vuelta (también sujeta a RLS) para chequear
-- "¿soy el dueño de este board?". Postgres evalúa cada subquery contra la
-- tabla real, así que esas dos policies se llamaban entre sí sin parar.
--
-- Fix: mover el chequeo "¿soy el dueño de este board?" a una función
-- SECURITY DEFINER. Al correr con los privilegios de su dueño (el rol que
-- crea las tablas en el SQL editor, típicamente `postgres`), la consulta
-- interna a `boards` no vuelve a pasar por la RLS de `boards` — corta el ciclo.

CREATE OR REPLACE FUNCTION is_board_owner(p_board_id uuid)
RETURNS boolean AS $$
  SELECT EXISTS (SELECT 1 FROM boards WHERE id = p_board_id AND owner_id = auth.uid());
$$ LANGUAGE sql SECURITY DEFINER STABLE SET search_path = public;

GRANT EXECUTE ON FUNCTION is_board_owner(uuid) TO authenticated;

DROP POLICY "select_collaborators" ON board_collaborators;

CREATE POLICY "select_collaborators" ON board_collaborators
  FOR SELECT TO authenticated USING (
    is_board_owner(board_collaborators.board_id)
    OR user_id = auth.uid()
  );
