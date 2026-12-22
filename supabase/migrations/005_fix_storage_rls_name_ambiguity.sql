-- Deriva — Fix: storage RLS policies referenced `boards.name` instead of
-- `storage.objects.name` (the unqualified `name` column was ambiguous inside
-- the EXISTS subquery and Postgres silently bound it to the closer `boards.name`).
-- This made every board-images upload/select/update/delete fail RLS, always.
-- Apply via: Supabase SQL editor

DROP POLICY "owner_board_images_select" ON storage.objects;
DROP POLICY "owner_board_images_insert" ON storage.objects;
DROP POLICY "owner_board_images_update" ON storage.objects;
DROP POLICY "owner_board_images_delete" ON storage.objects;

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
