-- Deriva — Fix: "infinite recursion detected in policy for relation boards"
-- Apply via: Supabase SQL editor
--
-- Causa: owner_insert_boards (011_plans.sql) cuenta cuántos lienzos ya tiene
-- el usuario con un SELECT directo sobre `boards` DESDE ADENTRO de una policy
-- de esa misma tabla. Para resolver ese SELECT, Postgres tiene que evaluar la
-- policy de SELECT de `boards` (owner_select_boards) mientras la policy de
-- INSERT todavía está en curso — reentrada, mismo problema de fondo que
-- 008_fix_collaboration_recursion.sql, pero ahí era entre boards y
-- board_collaborators; acá es boards contra sí misma.
--
-- Fix: el conteo se mueve a una función SECURITY DEFINER. Al correr con los
-- privilegios de su dueño (el rol que crea las tablas en el SQL editor), la
-- consulta interna a `boards` no vuelve a pasar por su propia RLS — corta el
-- ciclo, igual que is_board_owner() en 008.

CREATE OR REPLACE FUNCTION owned_boards_count(uid uuid)
RETURNS integer AS $$
  SELECT count(*)::integer FROM boards WHERE owner_id = uid;
$$ LANGUAGE sql SECURITY DEFINER STABLE SET search_path = public;

GRANT EXECUTE ON FUNCTION owned_boards_count(uuid) TO authenticated;

DROP POLICY "owner_insert_boards" ON boards;

CREATE POLICY "owner_insert_boards" ON boards
  FOR INSERT TO authenticated WITH CHECK (
    owner_id = auth.uid()
    AND EXISTS (SELECT 1 FROM profiles WHERE profiles.id = auth.uid() AND profiles.approved = true)
    AND (
      plan_max_boards(auth.uid()) IS NULL
      OR owned_boards_count(auth.uid()) < plan_max_boards(auth.uid())
    )
  );
