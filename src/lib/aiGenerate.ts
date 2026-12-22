import type { Shape, Connection } from '../types'
import type { AiProvider, AiConfigScope } from './aiConfig'
import { getApiKey, getCustomConfig } from './aiConfig'
import { generateWithAnthropic } from './anthropicCanvasGen'
import { generateWithGemini } from './geminiCanvasGen'
import { generateWithCustom } from './customCanvasGen'
import { AiGenerationError } from './canvasGenShared'

export async function generateCanvasContent(
  scope: AiConfigScope,
  provider: AiProvider,
  prompt: string,
  existingShapes: Shape[],
  existingConnections: Connection[],
  signal?: AbortSignal,
): Promise<{ shapes: Shape[]; connections: Connection[] }> {
  if (provider === 'custom') {
    const config = await getCustomConfig(scope)
    return generateWithCustom(prompt, config, existingShapes, existingConnections, signal)
  }
  const key = await getApiKey(scope, provider)
  if (!key) throw new AiGenerationError('No hay una key configurada para este proveedor.')
  return provider === 'gemini'
    ? generateWithGemini(prompt, key, existingShapes, existingConnections, signal)
    : generateWithAnthropic(prompt, key, existingShapes, existingConnections, signal)
}
