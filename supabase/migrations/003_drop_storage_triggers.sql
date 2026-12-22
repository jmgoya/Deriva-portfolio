-- Deriva — drop Storage cleanup triggers
-- Supabase blocks direct DELETE on storage.objects from SQL (error 42501).
-- Storage cleanup is now handled client-side via supabase.storage.remove().

DROP TRIGGER IF EXISTS trg_delete_shape_storage_object  ON shapes;
DROP TRIGGER IF EXISTS trg_replace_shape_storage_object ON shapes;
DROP FUNCTION IF EXISTS delete_shape_storage_object();
DROP FUNCTION IF EXISTS replace_shape_storage_object();
