-- Deriva — initial schema
-- Apply via: Supabase SQL editor or `supabase db push`

-- ═══ boards ════════════════════════════════════════════════════════════════════

CREATE TABLE boards (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name        text NOT NULL DEFAULT 'Sin título',
  yjs_state   bytea,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);

-- ═══ shapes ════════════════════════════════════════════════════════════════════

CREATE TABLE shapes (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  board_id    uuid NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
  type        text NOT NULL,
  x           numeric NOT NULL DEFAULT 0,
  y           numeric NOT NULL DEFAULT 0,
  width       numeric NOT NULL DEFAULT 100,
  height      numeric NOT NULL DEFAULT 100,
  rotation    numeric NOT NULL DEFAULT 0,
  fill        text NOT NULL DEFAULT 'rgba(99,102,241,0.15)',
  stroke      jsonb NOT NULL DEFAULT '{"color":"rgba(99,102,241,1)","width":2,"style":"solid"}',
  text        jsonb NOT NULL DEFAULT '{"content":"","fontFamily":"Inter, sans-serif","fontSize":14,"color":"rgba(255,255,255,0.9)","rotation":0}',
  image_path  text,          -- bucket-relative path in 'board-images'; NULL for non-image shapes
  sort_order  integer NOT NULL DEFAULT 0,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);

-- ═══ connections ═══════════════════════════════════════════════════════════════

CREATE TABLE connections (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  board_id        uuid NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
  from_shape_id   uuid NOT NULL REFERENCES shapes(id) ON DELETE CASCADE,
  to_shape_id     uuid NOT NULL REFERENCES shapes(id) ON DELETE CASCADE,
  style           jsonb NOT NULL DEFAULT '{"color":"rgba(148,163,184,1)","width":2,"style":"solid"}',
  arrow_head      boolean NOT NULL DEFAULT true,
  curve           jsonb,   -- { dx, dy } | NULL
  from_anchor     jsonb,   -- { px, py } | NULL
  to_anchor       jsonb,   -- { px, py } | NULL
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now()
);

-- ═══ updated_at triggers ═══════════════════════════════════════════════════════

CREATE OR REPLACE FUNCTION set_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_boards_updated_at
  BEFORE UPDATE ON boards FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TRIGGER trg_shapes_updated_at
  BEFORE UPDATE ON shapes FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TRIGGER trg_connections_updated_at
  BEFORE UPDATE ON connections FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ═══ Storage cleanup triggers ═══════════════════════════════════════════════════
-- Cleanup runs inside the DB so it fires regardless of how the delete was triggered
-- (UI, cascade from deleting the board, direct SQL, etc.).

CREATE OR REPLACE FUNCTION delete_shape_storage_object()
RETURNS TRIGGER AS $$
BEGIN
  IF OLD.image_path IS NOT NULL THEN
    DELETE FROM storage.objects
    WHERE bucket_id = 'board-images' AND name = OLD.image_path;
  END IF;
  RETURN OLD;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

CREATE TRIGGER trg_delete_shape_storage_object
  AFTER DELETE ON shapes
  FOR EACH ROW
  EXECUTE FUNCTION delete_shape_storage_object();

CREATE OR REPLACE FUNCTION replace_shape_storage_object()
RETURNS TRIGGER AS $$
BEGIN
  IF OLD.image_path IS NOT NULL AND OLD.image_path IS DISTINCT FROM NEW.image_path THEN
    DELETE FROM storage.objects
    WHERE bucket_id = 'board-images' AND name = OLD.image_path;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

CREATE TRIGGER trg_replace_shape_storage_object
  BEFORE UPDATE ON shapes
  FOR EACH ROW
  EXECUTE FUNCTION replace_shape_storage_object();

-- ═══ RLS ════════════════════════════════════════════════════════════════════════
-- TODO: Restrict to authenticated users when auth is added.
--       Replace USING (true) with USING (auth.uid() = owner_id) after auth schema is set.

ALTER TABLE boards      ENABLE ROW LEVEL SECURITY;
ALTER TABLE shapes      ENABLE ROW LEVEL SECURITY;
ALTER TABLE connections ENABLE ROW LEVEL SECURITY;

CREATE POLICY "allow_all_boards"      ON boards      FOR ALL TO anon USING (true) WITH CHECK (true);
CREATE POLICY "allow_all_shapes"      ON shapes      FOR ALL TO anon USING (true) WITH CHECK (true);
CREATE POLICY "allow_all_connections" ON connections FOR ALL TO anon USING (true) WITH CHECK (true);

-- ═══ Realtime ═══════════════════════════════════════════════════════════════════

ALTER PUBLICATION supabase_realtime ADD TABLE shapes, connections;
