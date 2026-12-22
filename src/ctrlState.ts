// Module-level mutable — tracks whether Ctrl/Meta is currently held.
// Konva events don't reliably forward e.evt.ctrlKey, so we track it via
// window keydown/keyup in Canvas.tsx and read it here from any component.
export const ctrl = { held: false }
