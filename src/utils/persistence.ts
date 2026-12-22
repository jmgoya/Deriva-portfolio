// Reexporta toda la lógica pura de CanvasDoc desde canvasDoc.ts (que no tiene
// dependencias de DOM, así lo puede importar también api/agent/*.ts) y agrega
// acá exportToJson, la única función de este módulo que sí usa `document`.
export {
  DERIVA_VERSION,
  buildShapeSchema,
  parseImport,
  shapeToDb,
  shapeFromDb,
  connToDb,
  connFromDb,
  type CanvasDoc,
} from './canvasDoc'

import type { CanvasDoc } from './canvasDoc'

export function exportToJson(doc: CanvasDoc, filename?: string): void {
  const json = JSON.stringify(doc, null, 2)
  const blob = new Blob([json], { type: 'application/json' })
  const url  = URL.createObjectURL(blob)
  const date = new Date().toISOString().slice(0, 10)
  const a    = document.createElement('a')
  a.href     = url
  a.download = filename ?? `deriva-${date}.json`
  a.click()
  URL.revokeObjectURL(url)
}
