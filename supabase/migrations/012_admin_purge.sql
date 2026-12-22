-- Deriva — Purga manual de archivos huérfanos en Storage (solo admin)
-- Apply via: Supabase SQL editor
--
-- Botón manual únicamente, sin job periódico. El borrado real de un archivo de
-- Storage solo puede hacerse vía la Storage API del cliente
-- (supabase.storage.from(bucket).remove()) — un DELETE directo sobre
-- storage.objects está bloqueado por Supabase (ver 003_drop_storage_triggers.sql).
-- Por eso esta migración solo prepara: (1) una policy que deje al admin borrar
-- archivos de CUALQUIER board (las policies existentes solo dejan borrar al
-- dueño/editor de ESE board), y (2) una RPC de solo lectura que arma la lista de
-- huérfanos para que el cliente se la pase a removeStorageImages().

-- ═══ RLS: admin puede borrar cualquier archivo del bucket board-images ════════

CREATE POLICY "admin_delete_board_images" ON storage.objects
  FOR DELETE TO authenticated
  USING (bucket_id = 'board-images' AND auth.jwt() ->> 'email' = 'admin@example.com');

-- ═══ RPC: listar archivos de Storage sin ningún shape que los referencie ══════
-- SECURITY DEFINER: el admin no tiene (ni debe tener por defecto) una policy de
-- SELECT que le muestre shapes/storage.objects de boards ajenos — la función
-- bypassea RLS pero se protege verificando el email adentro, mismo patrón que el
-- resto de las rutas admin de este proyecto (006_user_approval.sql).

CREATE OR REPLACE FUNCTION admin_list_orphaned_images()
RETURNS TABLE(path text) AS $$
BEGIN
  IF auth.jwt() ->> 'email' != 'admin@example.com' THEN
    RAISE EXCEPTION 'not_admin';
  END IF;

  RETURN QUERY
    SELECT so.name FROM storage.objects so
    WHERE so.bucket_id = 'board-images'
      AND so.name NOT IN (SELECT image_path FROM shapes WHERE image_path IS NOT NULL);
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

GRANT EXECUTE ON FUNCTION admin_list_orphaned_images() TO authenticated;
