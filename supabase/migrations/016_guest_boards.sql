-- Deriva — anonymous guest boards (one private, ephemeral board per visitor)
-- Apply via: Supabase SQL editor
--
-- Unlike the single fixed public board (009_public_test_board.sql, shared by
-- everyone at once — see 017_remove_public_test_board.sql, which retires it),
-- each anonymous visitor now gets their OWN board: created on first use of
-- "Probar sin registrarte" and deleted client-side when they close the tab
-- (see src/lib/guestBoard.ts). Isolation between guests is by UUID secrecy
-- only — same trust model as any shared board link in this app — there's no
-- session/identity check, since anon has no session at all.

ALTER TABLE boards ADD COLUMN is_guest boolean NOT NULL DEFAULT false;

-- ═══ RLS: anon can create/read/delete ONLY rows it flags as guest boards ══════
-- No anon UPDATE policy — guests can never rename their board (same
-- restriction the old public test board had; BoardTitleBar's rename UI stays
-- visually editable but the UPDATE fails silently against RLS, same as before).

CREATE POLICY "anon_insert_guest_boards" ON boards
  FOR INSERT TO anon WITH CHECK (is_guest = true AND owner_id IS NULL);

CREATE POLICY "anon_select_guest_boards" ON boards
  FOR SELECT TO anon USING (is_guest = true);

CREATE POLICY "anon_delete_guest_boards" ON boards
  FOR DELETE TO anon USING (is_guest = true);

-- ═══ RLS: anon full CRUD on shapes/connections of guest boards only ═══════════

CREATE POLICY "anon_all_guest_shapes" ON shapes
  FOR ALL TO anon
  USING      (EXISTS (SELECT 1 FROM boards WHERE boards.id = shapes.board_id AND boards.is_guest = true))
  WITH CHECK (EXISTS (SELECT 1 FROM boards WHERE boards.id = shapes.board_id AND boards.is_guest = true));

CREATE POLICY "anon_all_guest_connections" ON connections
  FOR ALL TO anon
  USING      (EXISTS (SELECT 1 FROM boards WHERE boards.id = connections.board_id AND boards.is_guest = true))
  WITH CHECK (EXISTS (SELECT 1 FROM boards WHERE boards.id = connections.board_id AND boards.is_guest = true));

-- NOTE: storage (board-images bucket) stays `TO authenticated` only, same as
-- the old public board — guests can draw shapes/text but never upload images.
-- That's also why the client-side delete-on-tab-close (guestBoard.ts) never
-- needs to clean up storage objects: there can never be any for a guest board.

-- ═══ Known limitations (not fixed here) ═══════════════════════════════════════
-- - No per-anon rate limit on guest board creation (cf. plan_max_boards for
--   authenticated users, 011_plans.sql) — a script could spam empty boards.
-- - Guest boards whose tab never fires `pagehide` (crash, force-quit, killed
--   background tab) are never deleted client-side and linger indefinitely.
--   Visible today via AdminBoards.tsx if it's ever worth checking; a periodic
--   server-side cleanup (delete guest boards past some age) is the fix if
--   this becomes a real problem — not built now.
