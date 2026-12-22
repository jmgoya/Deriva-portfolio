-- Deriva — generic containers (Fase 1.5)
-- Apply via: Supabase SQL editor

-- Membership pointer, independent from the arrow-based parent/child hierarchy
-- (which lives entirely in `connections`). No FK to shapes(id): container and
-- member rows are frequently upserted together in the same batch (see
-- useSupabasePersistence's syncToSupabase, which upserts the whole `shapes`
-- array in one call) — a self-referential FK checked immediately per-row could
-- reject that batch depending on row order. Orphaned values are harmless: the
-- client already clears containerId on members when their container is
-- deleted (store.removeShape/removeShapes), and a dangling id just fails to
-- resolve to a shape at render time instead of erroring.
ALTER TABLE shapes ADD COLUMN container_id uuid;
