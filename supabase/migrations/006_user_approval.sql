-- Deriva — Require owner approval before a signed-in user can use the app.
-- Apply via: Supabase SQL editor

-- ═══ profiles ═══════════════════════════════════════════════════════════════════

CREATE TABLE profiles (
  id         uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email      text NOT NULL,
  approved   boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE profiles ENABLE ROW LEVEL SECURITY;

-- Every user can read their own approval status (needed by the app's login gate).
CREATE POLICY "own_profile_select" ON profiles
  FOR SELECT TO authenticated USING (id = auth.uid());

-- The owner (admin@example.com) can see and approve/revoke everyone.
CREATE POLICY "admin_select_all_profiles" ON profiles
  FOR SELECT TO authenticated USING (auth.jwt() ->> 'email' = 'admin@example.com');

CREATE POLICY "admin_update_all_profiles" ON profiles
  FOR UPDATE TO authenticated
  USING      (auth.jwt() ->> 'email' = 'admin@example.com')
  WITH CHECK (auth.jwt() ->> 'email' = 'admin@example.com');

-- ═══ Auto-create a profile row for every new signup ════════════════════════════
-- The owner is auto-approved so they can never lock themselves out.

CREATE OR REPLACE FUNCTION handle_new_user()
RETURNS TRIGGER AS $$
BEGIN
  INSERT INTO public.profiles (id, email, approved)
  VALUES (NEW.id, NEW.email, NEW.email = 'admin@example.com');
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION handle_new_user();

-- Backfill profiles for any user that already signed in before this migration.
INSERT INTO public.profiles (id, email, approved)
SELECT id, email, (email = 'admin@example.com')
FROM auth.users
ON CONFLICT (id) DO NOTHING;

-- ═══ RLS: boards now also require an approved profile ═════════════════════════

DROP POLICY "owner_select_boards" ON boards;
DROP POLICY "owner_insert_boards" ON boards;
DROP POLICY "owner_update_boards" ON boards;
DROP POLICY "owner_delete_boards" ON boards;

CREATE POLICY "owner_select_boards" ON boards
  FOR SELECT TO authenticated USING (
    owner_id = auth.uid()
    AND EXISTS (SELECT 1 FROM profiles WHERE profiles.id = auth.uid() AND profiles.approved = true)
  );

CREATE POLICY "owner_insert_boards" ON boards
  FOR INSERT TO authenticated WITH CHECK (
    owner_id = auth.uid()
    AND EXISTS (SELECT 1 FROM profiles WHERE profiles.id = auth.uid() AND profiles.approved = true)
  );

CREATE POLICY "owner_update_boards" ON boards
  FOR UPDATE TO authenticated
  USING (
    owner_id = auth.uid()
    AND EXISTS (SELECT 1 FROM profiles WHERE profiles.id = auth.uid() AND profiles.approved = true)
  )
  WITH CHECK (
    owner_id = auth.uid()
    AND EXISTS (SELECT 1 FROM profiles WHERE profiles.id = auth.uid() AND profiles.approved = true)
  );

CREATE POLICY "owner_delete_boards" ON boards
  FOR DELETE TO authenticated USING (
    owner_id = auth.uid()
    AND EXISTS (SELECT 1 FROM profiles WHERE profiles.id = auth.uid() AND profiles.approved = true)
  );

-- shapes/connections/storage already gate through boards.owner_id — an
-- unapproved user can never own a board, so they inherit the same restriction
-- there without needing their own copy of the approval check.
