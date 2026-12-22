import { Group, Text } from 'react-konva'
import type { RgbaColor, TextAlign, TextRun, TextVerticalAlign } from '../types'
import { fontStyleOf, layoutRichText } from '../utils/richText'

interface Props {
  x: number; y: number
  width: number; height: number
  runs: TextRun[]
  fontFamily: string
  fontSize: number
  color: RgbaColor
  align: TextAlign
  verticalAlign: TextVerticalAlign
}

export function RichText({ x, y, width, height, runs, fontFamily, fontSize, color, align, verticalAlign }: Props) {
  const lines = layoutRichText(runs, width, fontFamily, fontSize, align)
  const totalH = lines.length > 0 ? lines[lines.length - 1].y + lines[lines.length - 1].height : 0

  const vOffset = verticalAlign === 'top'    ? 0
                : verticalAlign === 'bottom' ? height - totalH
                : (height - totalH) / 2

  return (
    <Group x={x} y={y}>
      {lines.map((line, li) => (
        <Group key={li} y={line.y + vOffset}>
          {line.words.map((w, wi) => (
            <Text key={wi}
              x={w.x} y={0}
              text={w.text}
              fontFamily={fontFamily}
              fontSize={fontSize}
              fontStyle={fontStyleOf(w.bold, w.italic)}
              fill={color}
              wrap="none"
              listening={false}
            />
          ))}
        </Group>
      ))}
    </Group>
  )
}
