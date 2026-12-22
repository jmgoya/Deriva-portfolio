import type { Shape, Connection } from '../types'
import { GENERATABLE_TYPES, buildSystemPrompt, AiGenerationError, applyCanvasDiff, repairTruncatedJson } from './canvasGenShared'

// Gemini's responseSchema is a subset of OpenAPI 3.0 (uppercase type names), and
// per Google's docs `enum` is only honored when `type` is STRING — that's why
// px/py below are plain INTEGER instead of an enum like the Anthropic version.
const STROKE_SCHEMA = {
  type: 'OBJECT',
  properties: {
    color: { type: 'STRING' },
    width: { type: 'NUMBER' },
    style: { type: 'STRING', enum: ['solid', 'dashed', 'dotted'] },
  },
  required: ['color', 'width', 'style'],
}

const TEXT_SCHEMA = {
  type: 'OBJECT',
  properties: {
    content: { type: 'STRING' },
    fontFamily: { type: 'STRING' },
    fontSize: { type: 'NUMBER' },
    color: { type: 'STRING' },
    rotation: { type: 'NUMBER' },
    align: { type: 'STRING', enum: ['left', 'center', 'right', 'justify'] },
    verticalAlign: { type: 'STRING', enum: ['top', 'middle', 'bottom'] },
    bold: { type: 'BOOLEAN' },
    italic: { type: 'BOOLEAN' },
    runs: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: { text: { type: 'STRING' }, bold: { type: 'BOOLEAN' }, italic: { type: 'BOOLEAN' } },
        required: ['text'],
      },
    },
  },
  required: ['content', 'fontFamily', 'fontSize', 'color', 'rotation', 'align', 'verticalAlign', 'bold', 'italic'],
}

const ANCHOR_SCHEMA = {
  type: 'OBJECT',
  properties: { px: { type: 'INTEGER' }, py: { type: 'INTEGER' } },
  required: ['px', 'py'],
}

// Structured content of a `table` shape (see §6 of manual-ia.md). Without this
// in the response schema the model can emit `type: "table"` but no rows to put
// in it, and sanitizeShapes drops the shape entirely — i.e. asking for a UML
// class would silently produce nothing.
const TABLE_ROW_SCHEMA = {
  type: 'OBJECT',
  properties: {
    id: { type: 'STRING' },
    name: { type: 'STRING' },
    dataType: { type: 'STRING' },
    key: { type: 'STRING', enum: ['none', 'PK', 'FK', 'PK,FK'] },
  },
  required: ['id', 'name'],
}

const TABLE_SCHEMA = {
  type: 'OBJECT',
  properties: {
    variant: { type: 'STRING', enum: ['uml-class', 'uml-interface', 'mr-table'] },
    showTypes: { type: 'BOOLEAN' },
    showKeys: { type: 'BOOLEAN' },
    stereotype: { type: 'STRING' },
    sections: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: { id: { type: 'STRING' }, rows: { type: 'ARRAY', items: TABLE_ROW_SCHEMA } },
        required: ['id', 'rows'],
      },
    },
  },
  required: ['variant', 'showTypes', 'showKeys', 'sections'],
}

const SHAPE_SCHEMA = {
  type: 'OBJECT',
  properties: {
    id: { type: 'STRING' },
    type: { type: 'STRING', enum: GENERATABLE_TYPES },
    x: { type: 'NUMBER' },
    y: { type: 'NUMBER' },
    width: { type: 'NUMBER' },
    height: { type: 'NUMBER' },
    rotation: { type: 'NUMBER' },
    fill: { type: 'STRING' },
    stroke: STROKE_SCHEMA,
    text: TEXT_SCHEMA,
    containerId: { type: 'STRING' },
    table: TABLE_SCHEMA,
  },
  required: ['id', 'type', 'x', 'y', 'width', 'height', 'rotation', 'fill', 'stroke', 'text'],
}

const CONNECTION_SCHEMA = {
  type: 'OBJECT',
  properties: {
    id: { type: 'STRING' },
    fromShapeId: { type: 'STRING' },
    toShapeId: { type: 'STRING' },
    fromAnchor: ANCHOR_SCHEMA,
    toAnchor: ANCHOR_SCHEMA,
    style: STROKE_SCHEMA,
    arrowHead: { type: 'BOOLEAN' },
    endMarker: { type: 'STRING', enum: ['none', 'arrow', 'crow'] },
    curve: {
      type: 'OBJECT',
      properties: { dx: { type: 'NUMBER' }, dy: { type: 'NUMBER' } },
    },
  },
  required: ['id', 'fromShapeId', 'toShapeId', 'style', 'arrowHead'],
}

const CANVAS_DIFF_SCHEMA = {
  type: 'OBJECT',
  properties: {
    upsertShapes: { type: 'ARRAY', items: SHAPE_SCHEMA },
    deleteShapeIds: { type: 'ARRAY', items: { type: 'STRING' } },
    upsertConnections: { type: 'ARRAY', items: CONNECTION_SCHEMA },
    deleteConnectionIds: { type: 'ARRAY', items: { type: 'STRING' } },
  },
  required: ['upsertShapes', 'deleteShapeIds', 'upsertConnections', 'deleteConnectionIds'],
}

const MODEL = 'gemini-2.5-flash'

export async function generateWithGemini(
  prompt: string,
  apiKey: string,
  existingShapes: Shape[],
  existingConnections: Connection[],
  signal?: AbortSignal,
): Promise<{ shapes: Shape[]; connections: Connection[] }> {
  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent?key=${encodeURIComponent(apiKey)}`,
    {
      method: 'POST',
      signal,
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: buildSystemPrompt(existingShapes, existingConnections) }] },
        contents: [{ role: 'user', parts: [{ text: prompt }] }],
        generationConfig: {
          responseMimeType: 'application/json',
          responseSchema: CANVAS_DIFF_SCHEMA,
          maxOutputTokens: 8192,
        },
      }),
    },
  )

  if (!res.ok) {
    if (res.status === 400 || res.status === 403) throw new AiGenerationError('La API key no es válida.')
    if (res.status === 429) throw new AiGenerationError('Se alcanzó el límite de uso gratuito de Gemini. Probá de nuevo en unos minutos.')
    throw new AiGenerationError(`La API de Gemini devolvió un error (${res.status}).`)
  }

  const data = await res.json()

  const blockReason = data?.promptFeedback?.blockReason
  if (blockReason) throw new AiGenerationError(`Gemini bloqueó el pedido (motivo: ${blockReason}). Probá reformularlo.`)

  const candidate = data?.candidates?.[0]
  const finishReason = candidate?.finishReason
  const text = candidate?.content?.parts?.[0]?.text

  if (finishReason && finishReason !== 'STOP' && finishReason !== 'MAX_TOKENS') {
    throw new AiGenerationError(`Gemini no completó la respuesta (motivo: ${finishReason}). Probá reformular el pedido.`)
  }
  if (typeof text !== 'string') {
    throw new AiGenerationError('La IA no devolvió un diagrama. Probá reformular el pedido.', JSON.stringify(data, null, 2))
  }

  const truncated = finishReason === 'MAX_TOKENS'
  let parsed: Record<string, unknown> | null = null
  try {
    parsed = JSON.parse(text)
  } catch {
    const repaired = truncated ? repairTruncatedJson(text) : null
    if (repaired && typeof repaired === 'object') parsed = repaired as Record<string, unknown>
  }
  if (!parsed) {
    throw new AiGenerationError('La IA devolvió una respuesta que no se pudo interpretar como JSON. Mirá la respuesta abajo.', text)
  }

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
        'La respuesta se cortó por el límite de tokens de salida y no se pudo recuperar ninguna figura completa. Probá un pedido más chico o con menos figuras.',
        text,
      )
    }
    throw err
  }
}
