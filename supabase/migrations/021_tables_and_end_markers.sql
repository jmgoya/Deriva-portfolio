-- Deriva — unitary 'table' shapes + three-state connection end markers
-- Apply via: Supabase SQL editor

-- ═══ shapes.table_data ═════════════════════════════════════════════════════════
-- Structured content of a shape of type 'table' (UML class/interface, relational
-- model table): { variant, showTypes, showKeys, stereotype?, sections: [{ id,
-- rows: [{ id, name, dataType?, key? }] }] }. See src/types/index.ts (TableData)
-- and src/shapes/table.ts for the layout rules derived from it.
--
-- NULL for every other shape type. A table is ONE row here, not a container row
-- plus one text row per line as the previous UML class preset was — which is
-- what made those move as several pieces instead of a single object.
ALTER TABLE shapes ADD COLUMN table_data jsonb;

-- ═══ connections.end_marker ════════════════════════════════════════════════════
-- What the connection draws at its destination end: 'none' | 'arrow' | 'crow'
-- ('crow' = crow's foot, the many-side of a relational cardinality).
--
-- Supersedes the boolean arrow_head, which is kept (and still written on every
-- update) so rows saved before this column existed keep rendering as they did:
-- the client reads end_marker first and falls back to arrow_head when it's NULL
-- (see connectionEndMarker in src/utils/connectionMarkers.ts).
ALTER TABLE connections ADD COLUMN end_marker text;

ALTER TABLE connections ADD CONSTRAINT connections_end_marker_check
  CHECK (end_marker IS NULL OR end_marker IN ('none', 'arrow', 'crow'));
