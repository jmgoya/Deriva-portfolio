-- Deriva — Storage RLS for bucket 'board-images'
-- Apply via: Supabase SQL editor
-- TODO: Restrict to authenticated users when auth is added.
--       Replace USING (bucket_id = 'board-images') with
--       USING (bucket_id = 'board-images' AND auth.uid() = owner) after auth schema is set.

CREATE POLICY "allow_all_board_images_select" ON storage.objects
  FOR SELECT TO anon
  USING (bucket_id = 'board-images');

CREATE POLICY "allow_all_board_images_insert" ON storage.objects
  FOR INSERT TO anon
  WITH CHECK (bucket_id = 'board-images');

CREATE POLICY "allow_all_board_images_update" ON storage.objects
  FOR UPDATE TO anon
  USING (bucket_id = 'board-images');

CREATE POLICY "allow_all_board_images_delete" ON storage.objects
  FOR DELETE TO anon
  USING (bucket_id = 'board-images');
