import { supabase } from './supabase'

export type AiProvider = 'anthropic' | 'gemini' | 'custom'

const ALL_PROVIDERS: AiProvider[] = ['anthropic', 'gemini', 'custom']

// Which browser this session's Deriva account is signed in as — a real user
// (Supabase user id) or a guest (no account at all). Everything below is
// scoped by this so two people logging into Deriva on the same shared browser
// never see or use each other's AI keys.
export interface AiConfigScope {
  userId: string | null
}

export interface CustomProviderConfig {
  url: string
  apiKey: string | null
  model: string | null
}

interface AiConfigRow {
  anthropicKey: string | null
  geminiKey: string | null
  customUrl: string
  customApiKey: string | null
  customModel: string | null
  activeProvider: AiProvider | null
}

const EMPTY_ROW: AiConfigRow = {
  anthropicKey: null, geminiKey: null,
  customUrl: '', customApiKey: null, customModel: null,
  activeProvider: null,
}

// ── Guest storage ────────────────────────────────────────────────────────────
// A guest isn't a real account, so per the product decision here its config
// must not outlive the browser tab — sessionStorage clears on its own the
// moment the tab/browser closes, no explicit cleanup code needed. A signed-in
// user's config instead lives in the `ai_configs` table (see migration 019),
// so it follows the account across devices.

function guestKey(suffix: string): string {
  return `deriva:ai:guest:${suffix}`
}

function readGuestRow(): AiConfigRow {
  return {
    anthropicKey: sessionStorage.getItem(guestKey('anthropic-api-key')),
    geminiKey: sessionStorage.getItem(guestKey('gemini-api-key')),
    customUrl: sessionStorage.getItem(guestKey('custom-ai-url')) ?? '',
    customApiKey: sessionStorage.getItem(guestKey('custom-ai-key')),
    customModel: sessionStorage.getItem(guestKey('custom-ai-model')),
    activeProvider: sessionStorage.getItem(guestKey('active-provider')) as AiProvider | null,
  }
}

function writeGuestRow(row: AiConfigRow): void {
  const set = (suffix: string, value: string | null) => {
    if (value) sessionStorage.setItem(guestKey(suffix), value)
    else sessionStorage.removeItem(guestKey(suffix))
  }
  set('anthropic-api-key', row.anthropicKey)
  set('gemini-api-key', row.geminiKey)
  set('custom-ai-url', row.customUrl || null)
  set('custom-ai-key', row.customApiKey)
  set('custom-ai-model', row.customModel)
  set('active-provider', row.activeProvider)
}

// ── Row read/write (guest → sessionStorage, account → Supabase) ────────────

async function readRow(scope: AiConfigScope): Promise<AiConfigRow> {
  if (!scope.userId) return readGuestRow()

  const { data, error } = await supabase
    .from('ai_configs')
    .select('anthropic_key, gemini_key, custom_url, custom_api_key, custom_model, active_provider')
    .eq('user_id', scope.userId)
    .maybeSingle()
  if (error) throw error
  if (!data) return { ...EMPTY_ROW }

  return {
    anthropicKey: data.anthropic_key,
    geminiKey: data.gemini_key,
    customUrl: data.custom_url ?? '',
    customApiKey: data.custom_api_key,
    customModel: data.custom_model,
    activeProvider: data.active_provider as AiProvider | null,
  }
}

async function writeRow(scope: AiConfigScope, row: AiConfigRow): Promise<void> {
  if (!scope.userId) { writeGuestRow(row); return }

  const { error } = await supabase.from('ai_configs').upsert({
    user_id: scope.userId,
    anthropic_key: row.anthropicKey,
    gemini_key: row.geminiKey,
    custom_url: row.customUrl,
    custom_api_key: row.customApiKey,
    custom_model: row.customModel,
    active_provider: row.activeProvider,
    updated_at: new Date().toISOString(),
  })
  if (error) throw error
}

function isConfigured(row: AiConfigRow, provider: AiProvider): boolean {
  if (provider === 'custom') return !!row.customUrl
  return !!(provider === 'anthropic' ? row.anthropicKey : row.geminiKey)
}

function resolveActiveProvider(row: AiConfigRow): AiProvider | null {
  if (row.activeProvider && isConfigured(row, row.activeProvider)) return row.activeProvider
  return ALL_PROVIDERS.find((p) => isConfigured(row, p)) ?? null
}

/** If the provider that was just cleared was the active one, fall back to
 * whichever other provider is still configured (or none). */
function reassignActiveProviderAfterClear(row: AiConfigRow, cleared: AiProvider): void {
  if (row.activeProvider !== cleared) return
  row.activeProvider = ALL_PROVIDERS.find((p) => p !== cleared && isConfigured(row, p)) ?? null
}

// ── Public API ───────────────────────────────────────────────────────────────

/** Single round-trip for the initial load of the whole settings panel —
 * avoids four separate reads (one per field) against Supabase. */
export async function loadAiConfig(scope: AiConfigScope): Promise<{
  anthropicKey: string | null
  geminiKey: string | null
  customConfig: CustomProviderConfig
  activeProvider: AiProvider | null
}> {
  const row = await readRow(scope)
  return {
    anthropicKey: row.anthropicKey,
    geminiKey: row.geminiKey,
    customConfig: { url: row.customUrl, apiKey: row.customApiKey, model: row.customModel },
    activeProvider: resolveActiveProvider(row),
  }
}

export async function getApiKey(scope: AiConfigScope, provider: 'anthropic' | 'gemini'): Promise<string | null> {
  const row = await readRow(scope)
  return provider === 'anthropic' ? row.anthropicKey : row.geminiKey
}

export async function setApiKey(scope: AiConfigScope, provider: 'anthropic' | 'gemini', key: string): Promise<void> {
  const row = await readRow(scope)
  if (provider === 'anthropic') row.anthropicKey = key
  else row.geminiKey = key
  row.activeProvider = provider
  await writeRow(scope, row)
}

export async function clearApiKey(scope: AiConfigScope, provider: 'anthropic' | 'gemini'): Promise<void> {
  const row = await readRow(scope)
  if (provider === 'anthropic') row.anthropicKey = null
  else row.geminiKey = null
  reassignActiveProviderAfterClear(row, provider)
  await writeRow(scope, row)
}

/** Any server that speaks the OpenAI-compatible chat/completions shape — a
 * self-hosted model (Ollama, LM Studio, vLLM, etc.), not a specific vendor. */
export async function getCustomConfig(scope: AiConfigScope): Promise<CustomProviderConfig> {
  const row = await readRow(scope)
  return { url: row.customUrl, apiKey: row.customApiKey, model: row.customModel }
}

export async function setCustomConfig(scope: AiConfigScope, cfg: { url: string; apiKey?: string; model?: string }): Promise<void> {
  const row = await readRow(scope)
  row.customUrl = cfg.url
  // An absent apiKey means "keep the stored one", not "clear it": the panel
  // blanks its key input after every save (so the key is never rendered back),
  // so re-saving to edit just the URL or model would otherwise wipe a key the
  // user did enter — and the next request fails with a misleading "invalid
  // key". Removing the key is what "Quitar configuración" is for.
  if (cfg.apiKey !== undefined) row.customApiKey = cfg.apiKey
  row.customModel = cfg.model ?? null
  row.activeProvider = 'custom'
  await writeRow(scope, row)
}

export async function clearCustomConfig(scope: AiConfigScope): Promise<void> {
  const row = await readRow(scope)
  row.customUrl = ''
  row.customApiKey = null
  row.customModel = null
  reassignActiveProviderAfterClear(row, 'custom')
  await writeRow(scope, row)
}

/** anthropic/gemini are "configured" once they have a key; custom is
 * configured once it has a URL — its key is optional (a local server may not
 * require one). */
export async function isProviderConfigured(scope: AiConfigScope, provider: AiProvider): Promise<boolean> {
  const row = await readRow(scope)
  return isConfigured(row, provider)
}

/** The provider "Generar con IA" should use — the one explicitly chosen (via
 * setApiKey/setCustomConfig/setActiveProvider), falling back to whichever is
 * still configured (e.g. after the chosen one's key was cleared). */
export async function getActiveProvider(scope: AiConfigScope): Promise<AiProvider | null> {
  const row = await readRow(scope)
  return resolveActiveProvider(row)
}

export async function setActiveProvider(scope: AiConfigScope, provider: AiProvider): Promise<void> {
  const row = await readRow(scope)
  row.activeProvider = provider
  await writeRow(scope, row)
}
