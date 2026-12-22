import type { TextAlign, TextRun } from '../types'

export function fontStyleOf(bold?: boolean, italic?: boolean): string {
  if (bold && italic) return 'italic bold'
  if (bold) return 'bold'
  if (italic) return 'italic'
  return 'normal'
}

export function runsToPlainText(runs: TextRun[]): string {
  return runs.map((r) => r.text).join('')
}

function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

// Flat HTML seed for the contentEditable — browsers normalize line breaks on
// further edits regardless of whether we used <br> or <div> here.
export function runsToHtml(runs: TextRun[]): string {
  return runs.map((r) => {
    if (r.text === '\n') return '<br>'
    let html = escapeHtml(r.text)
    if (r.bold) html = `<b>${html}</b>`
    if (r.italic) html = `<i>${html}</i>`
    return html
  }).join('')
}

// Parses the contentEditable's innerHTML back into runs, merging adjacent
// same-styled text and treating both <br> and block elements (<div>/<p>,
// however the browser split lines) as a line break.
export function htmlToRuns(html: string): TextRun[] {
  const container = document.createElement('div')
  container.innerHTML = html
  const runs: TextRun[] = []

  function walk(node: ChildNode, bold: boolean, italic: boolean) {
    if (node.nodeType === Node.TEXT_NODE) {
      const text = node.textContent ?? ''
      if (text) runs.push({ text, bold: bold || undefined, italic: italic || undefined })
      return
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return
    const el = node as HTMLElement
    const tag = el.tagName.toLowerCase()
    if (tag === 'br') { runs.push({ text: '\n' }); return }

    const nextBold   = bold   || tag === 'b' || tag === 'strong' || Number(el.style?.fontWeight) >= 600 || el.style?.fontWeight === 'bold'
    const nextItalic = italic || tag === 'i' || tag === 'em' || el.style?.fontStyle === 'italic'
    const isBlock = tag === 'div' || tag === 'p'

    el.childNodes.forEach((child) => walk(child, nextBold, nextItalic))
    if (isBlock && el.nextSibling) runs.push({ text: '\n' })
  }

  container.childNodes.forEach((child) => walk(child, false, false))
  return mergeRuns(runs)
}

function mergeRuns(runs: TextRun[]): TextRun[] {
  const merged: TextRun[] = []
  for (const r of runs) {
    const last = merged[merged.length - 1]
    if (last && r.text !== '\n' && last.text !== '\n' && !!last.bold === !!r.bold && !!last.italic === !!r.italic) {
      last.text += r.text
    } else {
      merged.push({ ...r })
    }
  }
  return merged
}

// ── Word-wrap layout for rendering on the Konva canvas ─────────────────────────

export interface LaidOutWord {
  text: string
  bold?: boolean
  italic?: boolean
  x: number
  width: number
}

export interface LaidOutLine {
  words: LaidOutWord[]
  y: number
  height: number
}

let measureCtx: CanvasRenderingContext2D | null = null
function getMeasureCtx(): CanvasRenderingContext2D {
  if (!measureCtx) measureCtx = document.createElement('canvas').getContext('2d')!
  return measureCtx
}

/** Wraps runs to maxWidth and positions each word according to `align`. */
export function layoutRichText(
  runs: TextRun[],
  maxWidth: number,
  fontFamily: string,
  fontSize: number,
  align: TextAlign,
): LaidOutLine[] {
  const ctx = getMeasureCtx()
  const lineHeight = fontSize * 1.4

  type Token = { text: string; bold?: boolean; italic?: boolean; isBreak?: boolean }
  const tokens: Token[] = []
  for (const run of runs) {
    if (run.text === '\n') { tokens.push({ text: '', isBreak: true }); continue }
    const parts = run.text.match(/\S+\s*|\s+/g) ?? []
    for (const p of parts) tokens.push({ text: p, bold: run.bold, italic: run.italic })
  }

  type RawWord = { text: string; bold?: boolean; italic?: boolean; x: number; width: number }
  const rawLines: { words: RawWord[]; width: number }[] = []
  let curWords: RawWord[] = []
  let curX = 0

  function pushLine() {
    rawLines.push({ words: curWords, width: curX })
    curWords = []
    curX = 0
  }

  for (const tok of tokens) {
    if (tok.isBreak) { pushLine(); continue }
    ctx.font = `${fontStyleOf(tok.bold, tok.italic)} ${fontSize}px ${fontFamily}`
    const w = ctx.measureText(tok.text).width
    if (curX + w > maxWidth && curWords.length > 0) pushLine()
    curWords.push({ text: tok.text, bold: tok.bold, italic: tok.italic, x: curX, width: w })
    curX += w
  }
  pushLine()

  return rawLines.map((line, i) => {
    const isLast = i === rawLines.length - 1
    let words: LaidOutWord[] = line.words

    if (align === 'center') {
      const off = (maxWidth - line.width) / 2
      words = line.words.map((w) => ({ ...w, x: w.x + off }))
    } else if (align === 'right') {
      const off = maxWidth - line.width
      words = line.words.map((w) => ({ ...w, x: w.x + off }))
    } else if (align === 'justify' && !isLast && line.words.length > 1) {
      const gaps  = line.words.length - 1
      const extra = (maxWidth - line.width) / gaps
      words = line.words.map((w, wi) => ({ ...w, x: w.x + extra * wi }))
    }

    return { words, y: i * lineHeight, height: lineHeight }
  })
}
