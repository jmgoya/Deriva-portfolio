-- Deriva — el admin tiene acceso total (ver y editar) a CUALQUIER lienzo, no solo
-- a los propios/compartidos con él.
-- Apply via: Supabase SQL editor

-- ═══ is_admin() ═════════════════════════════════════════════════════════════════
-- El chequeo `auth.jwt() ->> 'email' = 'admin@example.com'` ya se repetía 3 veces
-- (006, 012) sin helper; a partir de acá se repite en ~9 policies más, así que
-- corresponde extraerlo. SECURITY INVOKER (default) alcanza: no toca ninguna
-- tabla, solo lee el JWT del propio caller.

CREATE OR REPLACE FUNCTION is_admin()
RETURNS boolean AS $$
  SELECT auth.jwt() ->> 'email' = 'admin@example.com'
$$ LANGUAGE sql STABLE SET search_path = public;

GRANT EXECUTE ON FUNCTION is_admin() TO authenticated;

-- ═══ boards ═════════════════════════════════════════════════════════════════════
-- No se toca owner_insert_boards: no hay caso de uso para que el admin inserte un
-- board a nombre de otro dueño.

DROP POLICY "owner_select_boards" ON boards;
CREATE POLICY "owner_select_boards" ON boards
  FOR SELECT TO authenticated USING (
    EXISTS (SELECT 1 FROM profiles WHERE profiles.id = auth.uid() AND profiles.approved = true)
    AND (
      owner_id = auth.uid()
      OR EXISTS (SELECT 1 FROM board_collaborators WHERE board_collaborators.board_id = boards.id AND board_collaborators.user_id = auth.uid())
      OR is_admin()
    )
  );

DROP POLICY "owner_update_boards" ON boards;
CREATE POLICY "owner_update_boards" ON boards
  FOR UPDATE TO authenticated
  USING (
    EXISTS (SELECT 1 FROM profiles WHERE profiles.id = auth.uid() AND profiles.approved = true)
    AND (
      owner_id = auth.uid()
      OR EXISTS (SELECT 1 FROM board_collaborators WHERE board_collaborators.board_id = boards.id AND board_collaborators.user_id = auth.uid() AND board_collaborators.role = 'editor')
      OR is_admin()
    )
  )
  WITH CHECK (
    EXISTS (SELECT 1 FROM profiles WHERE profiles.id = auth.uid() AND profiles.approved = true)
    AND (
      owner_id = auth.uid()
      OR EXISTS (SELECT 1 FROM board_collaborators WHERE board_collaborators.board_id = boards.id AND board_collaborators.user_id = auth.uid() AND board_collaborators.role = 'editor')
      OR is_admin()
    )
  );

DROP POLICY "owner_delete_boards" ON boards;
CREATE POLICY "owner_delete_boards" ON boards
  FOR DELETE TO authenticated USING (
    (owner_id = auth.uid() OR is_admin())
    AND EXISTS (SELECT 1 FROM profiles WHERE profiles.id = auth.uid() AND profiles.approved = true)
  );

-- ═══ shapes ═════════════════════════════════════════════════════════════════════

DROP POLICY "read_shapes" ON shapes;
CREATE POLICY "read_shapes" ON shapes
  FOR SELECT TO authenticated
  USING (EXISTS (
    SELECT 1 FROM boards WHERE boards.id = shapes.board_id AND (
      boards.owner_id = auth.uid()
      OR EXISTS (SELECT 1 FROM board_collaborators WHERE board_collaborators.board_id = boards.id AND board_collaborators.user_id = auth.uid())
      OR is_admin()
    )
  ));

DROP POLICY "write_shapes" ON shapes;
CREATE POLICY "write_shapes" ON shapes
  FOR INSERT TO authenticated
  WITH CHECK (EXISTS (
    SELECT 1 FROM boards WHERE boards.id = shapes.board_id AND (
      boards.owner_id = auth.uid()
      OR EXISTS (SELECT 1 FROM board_collaborators WHERE board_collaborators.board_id = boards.id AND board_collaborators.user_id = auth.uid() AND board_collaborators.role = 'editor')
      OR is_admin()
    )
  ));

DROP POLICY "update_shapes" ON shapes;
CREATE POLICY "update_shapes" ON shapes
  FOR UPDATE TO authenticated
  USING (EXISTS (
    SELECT 1 FROM boards WHERE boards.id = shapes.board_id AND (
      boards.owner_id = auth.uid()
      OR EXISTS (SELECT 1 FROM board_collaborators WHERE board_collaborators.board_id = boards.id AND board_collaborators.user_id = auth.uid() AND board_collaborators.role = 'editor')
      OR is_admin()
    )
  ))
  WITH CHECK (EXISTS (
    SELECT 1 FROM boards WHERE boards.id = shapes.board_id AND (
      boards.owner_id = auth.uid()
      OR EXISTS (SELECT 1 FROM board_collaborators WHERE board_collaborators.board_id = boards.id AND board_collaborators.user_id = auth.uid() AND board_collaborators.role = 'editor')
      OR is_admin()
    )
  ));

DROP POLICY "delete_shapes" ON shapes;
CREATE POLICY "delete_shapes" ON shapes
  FOR DELETE TO authenticated
  USING (EXISTS (
    SELECT 1 FROM boards WHERE boards.id = shapes.board_id AND (
      boards.owner_id = auth.uid()
      OR EXISTS (SELECT 1 FROM board_collaborators WHERE board_collaborators.board_id = boards.id AND board_collaborators.user_id = auth.uid() AND board_collaborators.role = 'editor')
      OR is_admin()
    )
  ));

-- ═══ connections — mismo split que shapes ══════════════════════════════════════

DROP POLICY "read_connections" ON connections;
CREATE POLICY "read_connections" ON connections
  FOR SELECT TO authenticated
  USING (EXISTS (
    SELECT 1 FROM boards WHERE boards.id = connections.board_id AND (
      boards.owner_id = auth.uid()
      OR EXISTS (SELECT 1 FROM board_collaborators WHERE board_collaborators.board_id = boards.id AND board_collaborators.user_id = auth.uid())
      OR is_admin()
    )
  ));

DROP POLICY "write_connections" ON connections;
CREATE POLICY "write_connections" ON connections
  FOR INSERT TO authenticated
  WITH CHECK (EXISTS (
    SELECT 1 FROM boards WHERE boards.id = connections.board_id AND (
      boards.owner_id = auth.uid()
      OR EXISTS (SELECT 1 FROM board_collaborators WHERE board_collaborators.board_id = boards.id AND board_collaborators.user_id = auth.uid() AND board_collaborators.role = 'editor')
      OR is_admin()
    )
  ));

DROP POLICY "update_connections" ON connections;
CREATE POLICY "update_connections" ON connections
  FOR UPDATE TO authenticated
  USING (EXISTS (
    SELECT 1 FROM boards WHERE boards.id = connections.board_id AND (
      boards.owner_id = auth.uid()
      OR EXISTS (SELECT 1 FROM board_collaborators WHERE board_collaborators.board_id = boards.id AND board_collaborators.user_id = auth.uid() AND board_collaborators.role = 'editor')
      OR is_admin()
    )
  ))
  WITH CHECK (EXISTS (
    SELECT 1 FROM boards WHERE boards.id = connections.board_id AND (
      boards.owner_id = auth.uid()
      OR EXISTS (SELECT 1 FROM board_collaborators WHERE board_collaborators.board_id = boards.id AND board_collaborators.user_id = auth.uid() AND board_collaborators.role = 'editor')
      OR is_admin()
    )
  ));

DROP POLICY "delete_connections" ON connections;
CREATE POLICY "delete_connections" ON connections
  FOR DELETE TO authenticated
  USING (EXISTS (
    SELECT 1 FROM boards WHERE boards.id = connections.board_id AND (
      boards.owner_id = auth.uid()
      OR EXISTS (SELECT 1 FROM board_collaborators WHERE board_collaborators.board_id = boards.id AND board_collaborators.user_id = auth.uid() AND board_collaborators.role = 'editor')
      OR is_admin()
    )
  ));

-- ═══ storage.objects (bucket 'board-images') ═══════════════════════════════════
-- write_board_images_delete no hace falta tocarla: ya está cubierta por
-- admin_delete_board_images (012), que le da DELETE incondicional en el bucket.

DROP POLICY "read_board_images" ON storage.objects;
CREATE POLICY "read_board_images" ON storage.objects
  FOR SELECT TO authenticated
  USING (bucket_id = 'board-images' AND (is_admin() OR EXISTS (
    SELECT 1 FROM boards WHERE boards.id::text = (storage.foldername(storage.objects.name))[1] AND (
      boards.owner_id = auth.uid()
      OR EXISTS (SELECT 1 FROM board_collaborators WHERE board_collaborators.board_id = boards.id AND board_collaborators.user_id = auth.uid())
    )
  )));

DROP POLICY "write_board_images_insert" ON storage.objects;
CREATE POLICY "write_board_images_insert" ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'board-images' AND (is_admin() OR EXISTS (
    SELECT 1 FROM boards WHERE boards.id::text = (storage.foldername(storage.objects.name))[1] AND (
      boards.owner_id = auth.uid()
      OR EXISTS (SELECT 1 FROM board_collaborators WHERE board_collaborators.board_id = boards.id AND board_collaborators.user_id = auth.uid() AND board_collaborators.role = 'editor')
    )
  )));

DROP POLICY "write_board_images_update" ON storage.objects;
CREATE POLICY "write_board_images_update" ON storage.objects
  FOR UPDATE TO authenticated
  USING (bucket_id = 'board-images' AND (is_admin() OR EXISTS (
    SELECT 1 FROM boards WHERE boards.id::text = (storage.foldername(storage.objects.name))[1] AND (
      boards.owner_id = auth.uid()
      OR EXISTS (SELECT 1 FROM board_collaborators WHERE board_collaborators.board_id = boards.id AND board_collaborators.user_id = auth.uid() AND board_collaborators.role = 'editor')
    )
  )));

-- ═══ board_collaborators ════════════════════════════════════════════════════════

DROP POLICY "select_collaborators" ON board_collaborators;
CREATE POLICY "select_collaborators" ON board_collaborators
  FOR SELECT TO authenticated USING (
    is_board_owner(board_collaborators.board_id)
    OR user_id = auth.uid()
    OR is_admin()
  );

-- ═══ share_board() / unshare_board(): admin puede compartir/gestionar cualquier
-- board a nombre de su dueño ═════════════════════════════════════════════════════
-- Aprovechando que hay que tocar share_board(): cannot_share_with_self y el
-- conteo del límite de compartidos ahora se evalúan contra v_owner_id (el dueño
-- real del board) en vez de auth.uid() — antes eran siempre el mismo valor, pero
-- ahora el caller puede ser el admin actuando por otro dueño, y el límite le
-- corresponde al plan del DUEÑO, no al de quien ejecuta la RPC.

CREATE OR REPLACE FUNCTION share_board(p_board_id uuid, p_email text, p_role text)
RETURNS void AS $$
DECLARE
  v_owner_id      uuid;
  v_target_id     uuid;
  v_max_shared    integer;
  v_shared_count  integer;
BEGIN
  IF p_role NOT IN ('viewer', 'editor') THEN
    RAISE EXCEPTION 'invalid_role';
  END IF;

  SELECT owner_id INTO v_owner_id FROM boards WHERE id = p_board_id;
  IF v_owner_id IS NULL OR NOT (is_admin() OR v_owner_id = auth.uid()) THEN
    RAISE EXCEPTION 'not_owner';
  END IF;

  SELECT id INTO v_target_id FROM profiles WHERE email = p_email;
  IF v_target_id IS NULL THEN
    RAISE EXCEPTION 'user_not_found';
  END IF;

  IF v_target_id = v_owner_id THEN
    RAISE EXCEPTION 'cannot_share_with_self';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM board_collaborators WHERE board_id = p_board_id) THEN
    v_max_shared := plan_max_shared_boards(v_owner_id);
    IF v_max_shared IS NOT NULL THEN
      SELECT count(DISTINCT bc.board_id) INTO v_shared_count
      FROM board_collaborators bc
      JOIN boards b ON b.id = bc.board_id
      WHERE b.owner_id = v_owner_id;

      IF v_shared_count >= v_max_shared THEN
        RAISE EXCEPTION 'shared_board_limit_reached';
      END IF;
    END IF;
  END IF;

  INSERT INTO board_collaborators (board_id, user_id, email, role)
  VALUES (p_board_id, v_target_id, p_email, p_role)
  ON CONFLICT (board_id, user_id) DO UPDATE SET role = excluded.role;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

CREATE OR REPLACE FUNCTION unshare_board(p_board_id uuid, p_user_id uuid)
RETURNS void AS $$
BEGIN
  IF NOT (is_admin() OR EXISTS (SELECT 1 FROM boards WHERE id = p_board_id AND owner_id = auth.uid())) THEN
    RAISE EXCEPTION 'not_owner';
  END IF;

  DELETE FROM board_collaborators WHERE board_id = p_board_id AND user_id = p_user_id;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;
