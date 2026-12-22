-- Deriva — Integración real con Miro (OAuth), Fase 3
-- Apply via: Supabase SQL editor
--
-- Tokens de OAuth de Miro por usuario, y estado de un solo uso para el
-- callback. Ninguna de las dos tablas tiene policies para authenticated/anon
-- (deny-all desde el cliente) — solo las funciones serverless de /api/miro,
-- usando SUPABASE_SERVICE_ROLE_KEY (que bypassea RLS), las leen/escriben. Los
-- tokens de Miro no deben ser legibles desde el cliente bajo ninguna
-- circunstancia.

CREATE TABLE miro_connections (
  user_id       uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  access_token  text NOT NULL,
  refresh_token text NOT NULL,
  expires_at    timestamptz NOT NULL,
  miro_user_id  text,
  miro_team_id  text,
  connected_at  timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE miro_connections ENABLE ROW LEVEL SECURITY;

-- De un solo uso: correlaciona el callback de Miro (un GET plano sin headers
-- custom) con el usuario de Deriva que arrancó el flujo desde /api/miro/authorize.
CREATE TABLE miro_oauth_states (
  state      text PRIMARY KEY,
  user_id    uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE miro_oauth_states ENABLE ROW LEVEL SECURITY;
