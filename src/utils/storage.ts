import { supabase } from '../lib/supabase'
import type { Shape } from '../types'

const BUCKET = 'board-images'

// Deletes one or more Storage objects by their bucket-relative paths.
// Silently ignores errors — a failed delete leaves an orphaned file in the bucket,
// which is acceptable for now. If guaranteed cleanup is needed in the future,
// add a periodic Edge Function that compares bucket contents against
// the image_path values in the shapes table and deletes any unmatched files.
export async function removeStorageImages(paths: string[]): Promise<void> {
  const valid = paths.filter(Boolean)
  if (valid.length === 0) return
  const { error } = await supabase.storage.from(BUCKET).remove(valid)
  if (error) console.error('[Storage] remove failed:', error)
}

// Extracts the image_path from every image shape in the provided list.
export function imagePaths(shapes: Pick<Shape, 'type' | 'image_path'>[]): string[] {
  return shapes
    .filter((s) => s.type === 'image' && s.image_path)
    .map((s) => s.image_path as string)
}
