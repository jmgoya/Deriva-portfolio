import type { Shape, Connection } from '../types'
import type { CustomProviderConfig } from './aiConfig'
import { buildSystemPrompt, AiGenerationError, applyCanvasDiff, repairTruncatedJson } from './canvasGenShared'

const STRICT_JSON_SUFFIX = `

Respondé ÚNICAMENTE con un objeto JSON con esta forma exacta, sin texto adicional, sin explicación y sin envolverlo en bloques de código markdown:
{ "upsertShapes": [ /* Shape[] */ ], "deleteShapeIds": [ /* string[] */ ], "upsertConnections": [ /* Connection[] */ ], "deleteConnectionIds": [ /* string[] */ ] }`

/** Best-effort JSON extraction — local/self-hosted models often ignore
 * "no markdown" instructions and wrap the object in ```json fences anyway.
 * When `allowRepair` is set (the response got cut off by the token limit),
 * falls back to closing whatever brackets were left open so the shapes that
 * finished generating before the cutoff can still be salvaged. */
function extractJson(text: string, allowRepair: boolean): Record<string, unknown> {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i)
  const candidate = fenced ? fenced[1] : text

  try {
    return JSON.parse(candidate)
  } catch {
    // fall through
  }

  const start = candidate.indexOf('{')
  const end = candidate.lastIndexOf('}')
  if (start !== -1 && end > start) {
    try {
      return JSON.parse(candidate.slice(start, end + 1))
    } catch {
      // fall through
    }
  }

  if (allowRepair) {
    const repaired = repairTruncatedJson(candidate)
    if (repaired && typeof repaired === 'object') return repaired as Record<string, unknown>
  }

  throw new AiGenerationError(
    'La IA devolvió una respuesta que no se pudo interpretar como JSON. Mirá la respuesta abajo para ajustar el pedido o el modelo.',
    text,
  )
}

/** Lee una respuesta OpenAI-compatible en streaming (Server-Sent Events):
 * líneas `data: {...}` con `choices[0].delta.content`, terminadas por
 * `data: [DONE]`. Acumula el contenido y devuelve además el `finish_reason`
 * del último chunk (para detectar truncamiento por límite de tokens). Un
 * `data:` puede quedar partido entre dos lecturas del stream, así que la
 * última línea incompleta se guarda en el buffer hasta que llegue su `\n`. */
async function readSseContent(res: Response): Promise<{ content: string; reasoning: string; finishReason: string | null }> {
  const reader = res.body?.getReader()
  if (!reader) throw new AiGenerationError('El servidor no devolvió un cuerpo para leer en streaming.')

  const decoder = new TextDecoder()
  let buffer = ''
  let content = ''
  // Modelos "razonadores" (Qwen3, DeepSeek-R1, QwQ, etc.) mandan su cadena de
  // pensamiento en `delta.reasoning_content` — separado de `delta.content` —
  // antes de escribir la respuesta final. Si el límite de tokens de salida se
  // agota mientras el modelo todavía está pensando, `content` queda vacío y
  // antes se perdía todo rastro de qué pasó; ahora se guarda para poder
  // mostrarlo en el error y devolver max_tokens.
  let reasoning = ''
  let finishReason: string | null = null

  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    buffer += decoder.decode(value, { stream: true })

    const lines = buffer.split('\n')
    buffer = lines.pop() ?? '' // la última puede estar incompleta
    for (const line of lines) {
      const trimmed = line.trim()
      if (!trimmed.startsWith('data:')) continue
      const payload = trimmed.slice(5).trim()
      if (!payload || payload === '[DONE]') continue
      try {
        const choice = JSON.parse(payload)?.choices?.[0]
        if (typeof choice?.delta?.content === 'string') content += choice.delta.content
        if (typeof choice?.delta?.reasoning_content === 'string') reasoning += choice.delta.reasoning_content
        if (typeof choice?.delta?.reasoning === 'string') reasoning += choice.delta.reasoning
        if (choice?.finish_reason) finishReason = choice.finish_reason
      } catch {
        // fragmento no parseable (parcial o keep-alive): lo ignoramos
      }
    }
  }

  return { content, reasoning, finishReason }
}

export async function generateWithCustom(
  prompt: string,
  config: CustomProviderConfig,
  existingShapes: Shape[],
  existingConnections: Connection[],
  signal?: AbortSignal,
): Promise<{ shapes: Shape[]; connections: Connection[] }> {
  const baseUrl = config.url.replace(/\/+$/, '')
  const headers: Record<string, string> = { 'content-type': 'application/json' }
  if (config.apiKey) headers.authorization = `Bearer ${config.apiKey}`

  let res: Response
  try {
    res = await fetch(`${baseUrl}/v1/chat/completions`, {
      method: 'POST',
      signal,
      headers,
      body: JSON.stringify({
        model: config.model || 'local-model',
        temperature: 0.4,
        response_format: { type: 'json_object' },
        // Sin este límite, muchos servidores locales (Ollama, LM Studio, vLLM)
        // caen en su propio default — a veces unos pocos cientos de tokens —
        // que un modelo "razonador" (Qwen3, DeepSeek-R1, QwQ) agota entero
        // pensando antes de escribir una sola llave del JSON. El síntoma es
        // justamente "piensa mucho y no devuelve nada": content llega vacío.
        max_tokens: 16000,
        // Streaming: un modelo en CPU puede tardar minutos en generar todo el
        // JSON, y si el servidor está detrás de Cloudflare (túnel), el edge
        // corta a los 100 s con un 524 cuando la respuesta no-stream recién
        // llega al final. Con stream:true los tokens empiezan a fluir en 1-2 s,
        // así el proxy mantiene la conexión abierta hasta que termina.
        stream: true,
        messages: [
          { role: 'system', content: buildSystemPrompt(existingShapes, existingConnections) + STRICT_JSON_SUFFIX },
          { role: 'user', content: prompt },
        ],
      }),
    })
  } catch {
    throw new AiGenerationError(`No se pudo conectar con ${baseUrl}. Verificá que el servidor esté corriendo y que acepte pedidos desde este origen (CORS).`)
  }

  if (!res.ok) {
    if (res.status === 401 || res.status === 403) throw new AiGenerationError('La API key no es válida o el servidor la rechazó.')
    throw new AiGenerationError(`El servidor devolvió un error (${res.status}).`)
  }

  const { content, reasoning, finishReason } = await readSseContent(res)

  if (finishReason === 'content_filter') {
    throw new AiGenerationError('El servidor filtró la respuesta por su política de contenido. Probá reformular el pedido.')
  }
  if (!content) {
    // Si hay reasoning pero no content, el modelo se quedó pensando y nunca
    // llegó a escribir el JSON — mostrarlo (en vez de un genérico "reformulá
    // el pedido") es lo que permite diagnosticar esto la próxima vez.
    if (reasoning) {
      throw new AiGenerationError(
        finishReason === 'length'
          ? 'La IA se quedó pensando y agotó el límite de tokens de salida antes de escribir el diagrama. Subí el límite de salida del modelo/servidor, o probá un pedido más chico.'
          : 'La IA se quedó pensando y nunca llegó a escribir el diagrama. Mirá su razonamiento abajo para ajustar el pedido.',
        reasoning,
      )
    }
    throw new AiGenerationError('La IA no devolvió un diagrama. Probá reformular el pedido.')
  }

  const truncated = finishReason === 'length'
  const parsed = extractJson(content, truncated)

  try {
    return applyCanvasDiff(existingShapes, existingConnections, {
      upsertShapes: parsed.upsertShapes as unknown[],
      deleteShapeIds: parsed.deleteShapeIds as unknown[],
      upsertConnections: parsed.upsertConnections as unknown[],
      deleteConnectionIds: parsed.deleteConnectionIds as unknown[],
    })
  } catch (err) {
    if (truncated) {
      throw new AiGenerationError(
        'La respuesta se cortó por el límite de tokens de salida y no se pudo recuperar ninguna figura completa. Probá un pedido más chico, con menos figuras, o subí el límite de salida del modelo.',
        content,
      )
    }
    throw err
  }
}
