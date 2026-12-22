-- Deriva — single anonymous public test board
-- Apply via: Supabase SQL editor
--
-- Adds ONE fixed, pre-seeded board that anonymous (anon-role) visitors can open
-- and edit without logging in. It's a shared sandbox, not a general anonymous
-- board-creation feature — no new board can ever be created by anon, only this
-- one pre-existing row is reachable. Meant for internal testing; drop this
-- migration's effects (see bottom) when no longer needed.

-- owner_id stays informational only for this row — the board is reachable via
-- the is_public policies below regardless of who (if anyone) owns it.
ALTER TABLE boards ALTER COLUMN owner_id DROP NOT NULL;
ALTER TABLE boards ADD COLUMN is_public boolean NOT NULL DEFAULT false;

INSERT INTO boards (id, name, owner_id, is_public)
VALUES (
  '00000000-0000-0000-0000-000000000001',
  'Lienzo de prueba (público)',
  (SELECT id FROM auth.users WHERE email = 'admin@example.com'),
  true
)
ON CONFLICT (id) DO NOTHING;

-- ═══ RLS: anon read access to the board row itself ════════════════════════════
-- No UPDATE/DELETE/INSERT policy for anon on boards: anon can never rename,
-- delete, or create boards — only shapes/connections on this one public board.

CREATE POLICY "anon_select_public_boards" ON boards
  FOR SELECT TO anon USING (is_public = true);

-- ═══ RLS: anon full CRUD on shapes/connections of public boards only ══════════

CREATE POLICY "anon_all_public_shapes" ON shapes
  FOR ALL TO anon
  USING      (EXISTS (SELECT 1 FROM boards WHERE boards.id = shapes.board_id AND boards.is_public = true))
  WITH CHECK (EXISTS (SELECT 1 FROM boards WHERE boards.id = shapes.board_id AND boards.is_public = true));

CREATE POLICY "anon_all_public_connections" ON connections
  FOR ALL TO anon
  USING      (EXISTS (SELECT 1 FROM boards WHERE boards.id = connections.board_id AND boards.is_public = true))
  WITH CHECK (EXISTS (SELECT 1 FROM boards WHERE boards.id = connections.board_id AND boards.is_public = true));

-- NOTE: storage (board-images bucket) stays `TO authenticated` only — anonymous
-- visitors can draw shapes/text but can't upload images on the public board.

-- ═══ To remove this test board later ═══════════════════════════════════════════
-- DROP POLICY "anon_select_public_boards" ON boards;
-- DROP POLICY "anon_all_public_shapes" ON shapes;
-- DROP POLICY "anon_all_public_connections" ON connections;
-- DELETE FROM boards WHERE id = '00000000-0000-0000-0000-000000000001'; -- cascades to shapes/connections
