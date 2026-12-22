// Multi-selection helper: derives the value a property control should show
// when it may be backed by several shapes at once (PropertiesPanel).

export const MIXED = Symbol('mixed')
export type Shared<T> = T | typeof MIXED

// Returns the common value of `key` across every item, or MIXED if they differ.
// Works on any object array — pass shapes directly for top-level fields (fill,
// type…) or an array of sub-objects (shapes.map(s => s.stroke)) for nested ones.
export function getSharedValue<T, K extends keyof T>(items: T[], key: K): Shared<T[K]> {
  if (items.length === 0) return MIXED
  const first = items[0][key]
  for (let i = 1; i < items.length; i++) {
    if (items[i][key] !== first) return MIXED
  }
  return first
}
