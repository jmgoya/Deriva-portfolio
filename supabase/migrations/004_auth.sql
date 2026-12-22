-- Deriva — Auth: scope boards (and their shapes/connections/images) to their owner
-- Apply via: Supabase SQL editor
-- Requires: Authentication → Providers → Google enabled in the Supabase dashboard.

-- This project has no real users yet — wipe existing boards (cascades to shapes/connections).
DELETE FROM boards;

-- ═══ boards.owner_id ═══════════════════════════════════════════════════════════

ALTER TABLE boards
  ADD COLUMN owner_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE;

-- ═══ RLS: boards ═══════════════════════════════════════════════════════════════

DROP POLICY "allow_all_boards" ON boards;

CREATE POLICY "owner_select_boards" ON boards
  FOR SELECT TO authenticated USING (owner_id = auth.uid());

CREATE POLICY "owner_insert_boards" ON boards
  FOR INSERT TO authenticated WITH CHECK (owner_id = auth.uid());

CREATE POLICY "owner_update_boards" ON boards
  FOR UPDATE TO authenticated USING (owner_id = auth.uid()) WITH CHECK (owner_id = auth.uid());

CREATE POLICY "owner_delete_boards" ON boards
  FOR DELETE TO authenticated USING (owner_id = auth.uid());

-- ═══ RLS: shapes / connections (scoped via their parent board) ════════════════

DROP POLICY "allow_all_shapes" ON shapes;

CREATE POLICY "owner_all_shapes" ON shapes
  FOR ALL TO authenticated
  USING      (EXISTS (SELECT 1 FROM boards WHERE boards.id = shapes.board_id AND boards.owner_id = auth.uid()))
  WITH CHECK (EXISTS (SELECT 1 FROM boards WHERE boards.id = shapes.board_id AND boards.owner_id = auth.uid()));

DROP POLICY "allow_all_connections" ON connections;

CREATE POLICY "owner_all_connections" ON connections
  FOR ALL TO authenticated
  USING      (EXISTS (SELECT 1 FROM boards WHERE boards.id = connections.board_id AND boards.owner_id = auth.uid()))
  WITH CHECK (EXISTS (SELECT 1 FROM boards WHERE boards.id = connections.board_id AND boards.owner_id = auth.uid()));

-- ═══ RLS: storage.objects (bucket 'board-images', path "{boardId}/...") ═══════

DROP POLICY "allow_all_board_images_select" ON storage.objects;
DROP POLICY "allow_all_board_images_insert" ON storage.objects;
DROP POLICY "allow_all_board_images_update" ON storage.objects;
DROP POLICY "allow_all_board_images_delete" ON storage.objects;

-- NOTE: `name` must be qualified as `storage.objects.name` below — left bare, it's
-- ambiguous with `boards.name` inside the EXISTS subquery and Postgres silently
-- binds it to the closer (wrong) one. See migration 005 for the fix history.

CREATE POLICY "owner_board_images_select" ON storage.objects
  FOR SELECT TO authenticated
  USING (bucket_id = 'board-images' AND EXISTS (
    SELECT 1 FROM boards WHERE boards.id::text = (storage.foldername(storage.objects.name))[1] AND boards.owner_id = auth.uid()
  ));

CREATE POLICY "owner_board_images_insert" ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'board-images' AND EXISTS (
    SELECT 1 FROM boards WHERE boards.id::text = (storage.foldername(storage.objects.name))[1] AND boards.owner_id = auth.uid()
  ));

CREATE POLICY "owner_board_images_update" ON storage.objects
  FOR UPDATE TO authenticated
  USING (bucket_id = 'board-images' AND EXISTS (
    SELECT 1 FROM boards WHERE boards.id::text = (storage.foldername(storage.objects.name))[1] AND boards.owner_id = auth.uid()
  ));

CREATE POLICY "owner_board_images_delete" ON storage.objects
  FOR DELETE TO authenticated
  USING (bucket_id = 'board-images' AND EXISTS (
    SELECT 1 FROM boards WHERE boards.id::text = (storage.foldername(storage.objects.name))[1] AND boards.owner_id = auth.uid()
  ));
