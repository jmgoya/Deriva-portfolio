-- Deriva — configuración de IA persistida en la cuenta del usuario
-- Apply via: Supabase SQL editor
--
-- Hasta ahora la key/URL de IA vivía solo en localStorage del navegador
-- (ver src/lib/aiConfig.ts), así que un usuario que cambiaba de PC o de
-- navegador tenía que volver a cargarla. Esta tabla la mueve a la cuenta:
-- una fila por usuario, protegida por RLS para que cada quien solo pueda
-- leer/escribir la suya. Los invitados (sin cuenta) siguen usando
-- sessionStorage — no hay dónde persistirles nada en el servidor.

CREATE TABLE ai_configs (
  user_id         uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  anthropic_key   text,
  gemini_key      text,
  custom_url      text,
  custom_api_key  text,
  custom_model    text,
  active_provider text CHECK (active_provider IN ('anthropic', 'gemini', 'custom')),
  updated_at      timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE ai_configs ENABLE ROW LEVEL SECURITY;

CREATE POLICY "owner_select_ai_configs" ON ai_configs
  FOR SELECT TO authenticated USING (user_id = auth.uid());

CREATE POLICY "owner_insert_ai_configs" ON ai_configs
  FOR INSERT TO authenticated WITH CHECK (user_id = auth.uid());

CREATE POLICY "owner_update_ai_configs" ON ai_configs
  FOR UPDATE TO authenticated USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());

CREATE POLICY "owner_delete_ai_configs" ON ai_configs
  FOR DELETE TO authenticated USING (user_id = auth.uid());
