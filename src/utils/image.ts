// Client-side downscale/reencode before upload — the canvas shape size is independent
// of file resolution, so shrinking the source file doesn't affect how it looks on the board.
const MAX_DIMENSION = 1920
const JPEG_QUALITY = 0.82
const SKIP_BELOW_BYTES = 300 * 1024

// Animated (gif) and vector (svg) sources would lose frames/fidelity if redrawn to a canvas.
const UNSAFE_TO_REENCODE = new Set(['image/gif', 'image/svg+xml'])

export interface CompressedImage {
  blob: Blob
  contentType: string
  extension: string
}

function extensionFor(file: File): string {
  const match = /\.([a-zA-Z0-9]+)$/.exec(file.name)
  return match ? match[1].toLowerCase() : 'bin'
}

export async function compressImageFile(file: File): Promise<CompressedImage> {
  const original: CompressedImage = { blob: file, contentType: file.type || 'application/octet-stream', extension: extensionFor(file) }

  if (UNSAFE_TO_REENCODE.has(file.type) || file.size <= SKIP_BELOW_BYTES) return original

  const bitmap = await createImageBitmap(file).catch(() => null)
  if (!bitmap) return original

  const scale = Math.min(1, MAX_DIMENSION / Math.max(bitmap.width, bitmap.height))
  const w = Math.round(bitmap.width * scale)
  const h = Math.round(bitmap.height * scale)

  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d')
  if (!ctx) { bitmap.close(); return original }
  ctx.drawImage(bitmap, 0, 0, w, h)
  bitmap.close()

  const keepPng = file.type === 'image/png'
  const mime = keepPng ? 'image/png' : 'image/jpeg'
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, mime, keepPng ? undefined : JPEG_QUALITY))

  if (!blob || blob.size >= file.size) return original
  return { blob, contentType: mime, extension: keepPng ? 'png' : 'jpg' }
}
