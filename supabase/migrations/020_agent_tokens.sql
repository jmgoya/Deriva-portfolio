-- Deriva — tokens de acceso personal para agentes externos
-- Apply via: Supabase SQL editor
--
-- El login de Deriva es solo Google OAuth (ver src/components/Login.tsx),
-- así que un script/agente headless no puede "iniciar sesión" como un
-- usuario. Esta tabla habilita un token de acceso simple (no OAuth, no
-- pasa por ningún proveedor externo) que /api/agent/* usa para resolver
-- qué usuario está detrás de un pedido. Mismo patrón que miro_connections
-- (014_miro_integration.sql): sin policies para el cliente (deny-all) —
-- solo las funciones serverless, con SUPABASE_SERVICE_ROLE_KEY, la tocan.
--
-- El token nunca se guarda en texto plano, solo su hash sha256.

CREATE TABLE agent_tokens (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id       uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  token_hash    text NOT NULL UNIQUE,
  label         text,
  created_at    timestamptz NOT NULL DEFAULT now(),
  last_used_at  timestamptz
);

ALTER TABLE agent_tokens ENABLE ROW LEVEL SECURITY;

-- ═══ Generar tu propio token (no hay UI para esto todavía) ═══════════════════
--
-- 1) Generá un valor aleatorio vos mismo, por ejemplo en una terminal:
--      openssl rand -hex 32
--    Guardalo — es la única vez que lo vas a ver en texto plano. Va al .env
--    del agente como AGENT_TOKEN (o el nombre que use ese agente).
--
-- 2) Corré esto en el SQL Editor de Supabase, reemplazando ambos valores:
--
-- insert into agent_tokens (user_id, token_hash, label)
-- values (
--   (select id from auth.users where email = 'TU_EMAIL_DE_GOOGLE'),
--   encode(digest('EL_TOKEN_QUE_GENERASTE_EN_EL_PASO_1', 'sha256'), 'hex'),
--   'agente-diagrama'
-- );
