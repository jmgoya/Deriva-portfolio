import type { ShapeType } from '../types'

// Small silhouette icon per shape type — shared between the properties-panel
// type picker and the sidebar shape menu, so there's one icon per type, not two.
// Also accepts preset ids (shapes/presets.ts) — a preset isn't a real ShapeType
// (it creates a container + member shapes), it just borrows the same icon key.
export function ShapeIcon({ type, size = 18 }: { type: ShapeType | 'uml-class' | 'uml-interface' | 'mr-table'; size?: number }) {
  return (
    <svg width={size} height={size * 14 / 18} viewBox="0 0 18 14" fill="none"
      stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" strokeLinecap="round">
      {type === 'rectangle'     && <rect x="1" y="2" width="16" height="10" />}
      {type === 'rounded-rect'  && <rect x="1" y="2" width="16" height="10" rx="3" />}
      {type === 'circle'        && <ellipse cx="9" cy="7" rx="8" ry="6" />}
      {type === 'triangle'      && <polygon points="9,1 17,13 1,13" />}
      {type === 'hexagon'       && <polygon points="5,1 13,1 17,7 13,13 5,13 1,7" />}
      {type === 'diamond'       && <polygon points="9,1 17,7 9,13 1,7" />}
      {type === 'parallelogram' && <polygon points="4,2 17,2 14,12 1,12" />}
      {type === 'note'          && <>
        <polygon points="1,2 13,2 17,6 17,12 1,12" />
        <polyline points="13,2 13,6 17,6" strokeWidth="1" />
      </>}
      {type === 'text'          && <path d="M2 2h14M9 2v10" strokeWidth="1.6" />}
      {(type === 'uml-class' || type === 'uml-interface' || type === 'table') && <>
        <rect x="1" y="2" width="16" height="10" />
        <path d="M1 6h16M1 9h16" strokeWidth="1" />
      </>}
      {/* MR table — same banded box, plus the leading PK/FK marker column */}
      {type === 'mr-table' && <>
        <rect x="1" y="2" width="16" height="10" />
        <path d="M1 5.5h16M6 5.5V12" strokeWidth="1" />
        <path d="M1 9h16" strokeWidth="1" />
      </>}
      {type === 'uml-actor'     && <>
        <circle cx="9" cy="3.4" r="2" />
        <path d="M9 5.4v5M5.5 7.5h7M9 10.4L5.5 13M9 10.4L12.5 13" strokeWidth="1.3" />
      </>}
      {type === 'uml-note'      && <>
        <polygon points="1,2 14,2 17,5 17,12 1,12" />
        <polyline points="14,2 14,5 17,5" strokeWidth="1" />
        <path d="M8 9h6" strokeWidth="1" strokeDasharray="1.5 1.5" />
      </>}
      {type === 'container'     && <>
        <rect x="1" y="1" width="16" height="12" rx="1" />
        <path d="M1 5h16" strokeWidth="1" />
      </>}
    </svg>
  )
}
