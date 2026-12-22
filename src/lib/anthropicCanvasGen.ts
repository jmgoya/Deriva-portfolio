import type { Shape, Connection } from '../types'
import { GENERATABLE_TYPES, buildSystemPrompt, AiGenerationError, applyCanvasDiff } from './canvasGenShared'

const STROKE_SCHEMA = {
  type: 'object',
  properties: {
    color: { type: 'string' },
    width: { type: 'number' },
    style: { type: 'string', enum: ['solid', 'dashed', 'dotted'] },
  },
  required: ['color', 'width', 'style'],
}

const TEXT_SCHEMA = {
  type: 'object',
  properties: {
    content: { type: 'string' },
    fontFamily: { type: 'string' },
    fontSize: { type: 'number' },
    color: { type: 'string' },
    rotation: { type: 'number' },
    align: { type: 'string', enum: ['left', 'center', 'right', 'justify'] },
    verticalAlign: { type: 'string', enum: ['top', 'middle', 'bottom'] },
    bold: { type: 'boolean' },
    italic: { type: 'boolean' },
    runs: {
      type: 'array',
      items: {
        type: 'object',
        properties: { text: { type: 'string' }, bold: { type: 'boolean' }, italic: { type: 'boolean' } },
        required: ['text'],
      },
    },
  },
  required: ['content', 'fontFamily', 'fontSize', 'color', 'rotation', 'align', 'verticalAlign', 'bold', 'italic'],
}

const ANCHOR_SCHEMA = {
  type: 'object',
  properties: { px: { type: 'integer', enum: [-1, 0, 1] }, py: { type: 'integer', enum: [-1, 0, 1] } },
  required: ['px', 'py'],
}

// Structured content of a `table` shape (see §6 of manual-ia.md). Without this
// in the tool schema the model can emit `type: "table"` but no rows to put in
// it, and sanitizeShapes drops the shape entirely — i.e. asking for a UML class
// would silently produce nothing.
const TABLE_ROW_SCHEMA = {
  type: 'object',
  properties: {
    id: { type: 'string' },
    name: { type: 'string' },
    dataType: { type: 'string' },
    key: { type: 'string', enum: ['none', 'PK', 'FK', 'PK,FK'] },
  },
  required: ['id', 'name'],
}

const TABLE_SCHEMA = {
  type: 'object',
  properties: {
    variant: { type: 'string', enum: ['uml-class', 'uml-interface', 'mr-table'] },
    showTypes: { type: 'boolean' },
    showKeys: { type: 'boolean' },
    stereotype: { type: 'string' },
    sections: {
      type: 'array',
      items: {
        type: 'object',
        properties: { id: { type: 'string' }, rows: { type: 'array', items: TABLE_ROW_SCHEMA } },
        required: ['id', 'rows'],
      },
    },
  },
  required: ['variant', 'showTypes', 'showKeys', 'sections'],
}

const SHAPE_SCHEMA = {
  type: 'object',
  properties: {
    id: { type: 'string' },
    type: { type: 'string', enum: GENERATABLE_TYPES },
    x: { type: 'number' },
    y: { type: 'number' },
    width: { type: 'number' },
    height: { type: 'number' },
    rotation: { type: 'number' },
    fill: { type: 'string' },
    stroke: STROKE_SCHEMA,
    text: TEXT_SCHEMA,
    containerId: { type: 'string' },
    table: TABLE_SCHEMA,
  },
  required: ['id', 'type', 'x', 'y', 'width', 'height', 'rotation', 'fill', 'stroke', 'text'],
}

const CONNECTION_SCHEMA = {
  type: 'object',
  properties: {
    id: { type: 'string' },
    fromShapeId: { type: 'string' },
    toShapeId: { type: 'string' },
    fromAnchor: ANCHOR_SCHEMA,
    toAnchor: ANCHOR_SCHEMA,
    style: STROKE_SCHEMA,
    arrowHead: { type: 'boolean' },
    endMarker: { type: 'string', enum: ['none', 'arrow', 'crow'] },
    curve: {
      type: 'object',
      properties: { dx: { type: 'number' }, dy: { type: 'number' } },
    },
  },
  required: ['id', 'fromShapeId', 'toShapeId', 'style', 'arrowHead'],
}

const CANVAS_DIFF_TOOL = {
  name: 'emit_canvas_diff',
  description: 'Devuelve los cambios a aplicar al lienzo (agregar/modificar/eliminar), nunca el lienzo completo.',
  input_schema: {
    type: 'object',
    properties: {
      upsertShapes: { type: 'array', items: SHAPE_SCHEMA },
      deleteShapeIds: { type: 'array', items: { type: 'string' } },
      upsertConnections: { type: 'array', items: CONNECTION_SCHEMA },
      deleteConnectionIds: { type: 'array', items: { type: 'string' } },
    },
    required: ['upsertShapes', 'deleteShapeIds', 'upsertConnections', 'deleteConnectionIds'],
  },
} as const

export async function generateWithAnthropic(
  prompt: string,
  apiKey: string,
  existingShapes: Shape[],
  existingConnections: Connection[],
  signal?: AbortSignal,
): Promise<{ shapes: Shape[]; connections: Connection[] }> {
  const res = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    signal,
    headers: {
      'content-type': 'application/json',
      'x-api-key': apiKey,
      'anthropic-version': '2023-06-01',
      'anthropic-dangerous-direct-browser-access': 'true',
    },
    body: JSON.stringify({
      model: 'claude-sonnet-5',
      max_tokens: 8000,
      system: buildSystemPrompt(existingShapes, existingConnections),
      messages: [{ role: 'user', content: prompt }],
      tools: [CANVAS_DIFF_TOOL],
      tool_choice: { type: 'tool', name: 'emit_canvas_diff' },
    }),
  })

  if (!res.ok) {
    if (res.status === 401) throw new AiGenerationError('La API key no es válida.')
    if (res.status === 429) throw new AiGenerationError('Se alcanzó el límite de uso de la cuenta de Anthropic.')
    throw new AiGenerationError(`La API de Anthropic devolvió un error (${res.status}).`)
  }

  const data = await res.json()
  const blocks = (data.content ?? []) as Array<Record<string, unknown>>
  const textBlocks = blocks.filter((b) => b.type === 'text').map((b) => b.text as string).join('\n')
  const truncated = data.stop_reason === 'max_tokens'

  // Even truncated, Anthropic still returns a tool_use block with whatever the
  // model had written for its input — try it before giving up, so shapes that
  // finished generating before the cutoff aren't thrown away with the rest.
  const toolUse = blocks.find((b) => b.type === 'tool_use' && b.name === 'emit_canvas_diff')
  if (!toolUse) {
    if (truncated) {
      throw new AiGenerationError('La respuesta se cortó por el límite de tokens de salida. Probá un pedido más chico o con menos figuras.', textBlocks || undefined)
    }
    throw new AiGenerationError('La IA no devolvió un diagrama. Probá reformular el pedido.', textBlocks || JSON.stringify(data, null, 2))
  }

  const diff = (toolUse.input ?? {}) as Record<string, unknown>
  try {
    return applyCanvasDiff(existingShapes, existingConnections, {
      upsertShapes: diff.upsertShapes as unknown[],
      deleteShapeIds: diff.deleteShapeIds as unknown[],
      upsertConnections: diff.upsertConnections as unknown[],
      deleteConnectionIds: diff.deleteConnectionIds as unknown[],
    })
  } catch (err) {
    if (truncated) {
      throw new AiGenerationError(
        'La respuesta se cortó por el límite de tokens de salida y no se pudo recuperar ninguna figura completa. Probá un pedido más chico o con menos figuras.',
        JSON.stringify(diff, null, 2),
      )
    }
    throw err
  }
}
