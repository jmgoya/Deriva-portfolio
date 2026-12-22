import type { Connection, EndMarker } from '../types'

/** A connection's effective end decoration.
 *
 *  `endMarker` is the current field; `arrowHead` is the original boolean, kept
 *  for connections saved (or imported, or produced by the AI/Miro paths) before
 *  the third option existed — those have no `endMarker` and must keep rendering
 *  exactly as they did. Every write sets both, so nothing ever drifts. */
export function connectionEndMarker(connection: Pick<Connection, 'endMarker' | 'arrowHead'>): EndMarker {
  return connection.endMarker ?? (connection.arrowHead ? 'arrow' : 'none')
}

/** The patch to apply when the user picks a marker — keeps `arrowHead` in sync
 *  so older readers (export files, the Miro exporter) still see a sane value. */
export function endMarkerPatch(marker: EndMarker): Pick<Connection, 'endMarker' | 'arrowHead'> {
  return { endMarker: marker, arrowHead: marker === 'arrow' }
}
