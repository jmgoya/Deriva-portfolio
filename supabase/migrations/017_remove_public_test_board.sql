-- Deriva — retire the single shared public test board
-- Apply via: Supabase SQL editor
--
-- Superseded by 016_guest_boards.sql: every anonymous visitor now gets their
-- own ephemeral board, so a single sandbox shared by everyone no longer makes
-- sense. This runs the teardown 009_public_test_board.sql already documented
-- at its own bottom, plus dropping the column it added (fully unused once its
-- policies and row are gone).
--
-- owner_id stays nullable — guest boards (016) need that too.

DROP POLICY "anon_select_public_boards" ON boards;
DROP POLICY "anon_all_public_shapes" ON shapes;
DROP POLICY "anon_all_public_connections" ON connections;
DELETE FROM boards WHERE id = '00000000-0000-0000-0000-000000000001'; -- cascades to shapes/connections
ALTER TABLE boards DROP COLUMN is_public;
