import type { ColorValue } from 'react-native'
import Svg, { Path } from 'react-native-svg'
import { colors, density } from '@/lib/theme'

/** A rounded rectangle as a path, so every glyph is drawn from paths alone. */
const box = (x: number, y: number, w: number, h: number, r: number) =>
  `M${x + r} ${y}h${w - 2 * r}a${r} ${r} 0 0 1 ${r} ${r}v${h - 2 * r}a${r} ${r} 0 0 1 -${r} ${r}h-${w - 2 * r}a${r} ${r} 0 0 1 -${r} -${r}v-${h - 2 * r}a${r} ${r} 0 0 1 ${r} -${r}Z`

/**
 * Two layers per glyph, on a 24-point grid: `body` is the solid shape, filled in a soft wash of the
 * glyph's colour, and `line` is the drawing over it. The wash gives each icon a body without a
 * second colour, so they hold up at a glance on the raspberry field and the black sheet alike.
 */
const glyphs = {
  home: {
    body: ['M4 10.6 12 4l8 6.6V19a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 19Z'],
    line: [
      'M4 10.6 12 4l8 6.6V19a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 19Z',
      'M9.6 20.5v-4.6a1 1 0 0 1 1-1h2.8a1 1 0 0 1 1 1v4.6',
    ],
  },
  card: {
    body: [box(3, 5.5, 18, 13, 3)],
    line: [box(3, 5.5, 18, 13, 3), 'M3 10h18', 'M7 14.8h3.2'],
  },
  activity: {
    body: ['M6 3.5h12v17l-2-1.3-2 1.3-2-1.3-2 1.3-2-1.3-2 1.3Z'],
    line: [
      'M6 3.5h12v17l-2-1.3-2 1.3-2-1.3-2 1.3-2-1.3-2 1.3Z',
      'M9 8.5h6',
      'M9 12h6',
      'M9 15.5h3.4',
    ],
  },
  scan: {
    body: [box(7.5, 7.5, 9, 9, 2.2)],
    line: [
      'M4 8.5V6.2A2.2 2.2 0 0 1 6.2 4h2.3',
      'M15.5 4h2.3A2.2 2.2 0 0 1 20 6.2v2.3',
      'M20 15.5v2.3a2.2 2.2 0 0 1-2.2 2.2h-2.3',
      'M8.5 20H6.2A2.2 2.2 0 0 1 4 17.8v-2.3',
      'M7.5 12h9',
    ],
  },
  add: {
    body: [box(3.5, 3.5, 17, 17, 6)],
    line: [box(3.5, 3.5, 17, 17, 6), 'M12 8.2v7.6', 'M8.2 12h7.6'],
  },
  send: {
    body: ['M20.5 3.5 3.5 10.2l6.8 3.5 3.5 6.8Z'],
    line: ['M20.5 3.5 3.5 10.2l6.8 3.5 3.5 6.8Z', 'M10.3 13.7 20.5 3.5'],
  },
  request: {
    body: [
      'M3.5 13.5h4.2l1.6 2.6h5.4l1.6-2.6h4.2V18a2.5 2.5 0 0 1-2.5 2.5h-12A2.5 2.5 0 0 1 3.5 18Z',
    ],
    line: [
      'M3.5 13.5h4.2l1.6 2.6h5.4l1.6-2.6h4.2V18a2.5 2.5 0 0 1-2.5 2.5h-12A2.5 2.5 0 0 1 3.5 18Z',
      'M12 3.5V12',
      'M8.6 8.6 12 12l3.4-3.4',
    ],
  },
  /** Request's tray with the arrow leaving it: money moving out. */
  out: {
    body: [
      'M3.5 13.5h4.2l1.6 2.6h5.4l1.6-2.6h4.2V18a2.5 2.5 0 0 1-2.5 2.5h-12A2.5 2.5 0 0 1 3.5 18Z',
    ],
    line: [
      'M3.5 13.5h4.2l1.6 2.6h5.4l1.6-2.6h4.2V18a2.5 2.5 0 0 1-2.5 2.5h-12A2.5 2.5 0 0 1 3.5 18Z',
      'M12 12V3.5',
      'M8.6 6.9 12 3.5l3.4 3.4',
    ],
  },
  person: {
    body: [
      'M8.4 7.6a3.6 3.6 0 1 0 7.2 0a3.6 3.6 0 1 0-7.2 0Z',
      'M4.8 20.2c0-4 3.2-6.4 7.2-6.4s7.2 2.4 7.2 6.4Z',
    ],
    line: [
      'M8.4 7.6a3.6 3.6 0 1 0 7.2 0a3.6 3.6 0 1 0-7.2 0Z',
      'M4.8 20.2c0-4 3.2-6.4 7.2-6.4s7.2 2.4 7.2 6.4Z',
    ],
  },
  bank: {
    body: ['M3.5 9.3 12 4.3l8.5 5Z'],
    line: [
      'M3.5 9.3 12 4.3l8.5 5Z',
      'M6.4 12v5',
      'M10.1 12v5',
      'M13.9 12v5',
      'M17.6 12v5',
      'M3.5 20.2h17',
    ],
  },
  bell: {
    body: ['M6 16.5V11a6 6 0 0 1 12 0v5.5l1.5 2h-15Z'],
    line: ['M6 16.5V11a6 6 0 0 1 12 0v5.5l1.5 2h-15Z', 'M10 21.2h4'],
  },
  lock: {
    body: [box(5, 10.5, 14, 10, 3)],
    line: [box(5, 10.5, 14, 10, 3), 'M8.5 10.5V8a3.5 3.5 0 0 1 7 0v2.5', 'M12 14.6v2.2'],
  },
  agent: {
    body: ['M11 3.5 12.9 8.6 18 10.5 12.9 12.4 11 17.5 9.1 12.4 4 10.5 9.1 8.6Z'],
    line: [
      'M11 3.5 12.9 8.6 18 10.5 12.9 12.4 11 17.5 9.1 12.4 4 10.5 9.1 8.6Z',
      'M18.5 15.5v4.5',
      'M16.25 17.75h4.5',
    ],
  },
  code: {
    body: [box(4, 4, 7, 7, 1.8), box(13, 13, 7, 7, 1.8)],
    line: [
      box(4, 4, 7, 7, 1.8),
      box(13, 4, 7, 7, 1.8),
      box(4, 13, 7, 7, 1.8),
      box(13, 13, 7, 7, 1.8),
    ],
  },
  key: {
    body: ['M8 10.5a4.5 4.5 0 1 1 0 9a4.5 4.5 0 1 1 0-9Z'],
    line: [
      'M8 10.5a4.5 4.5 0 1 1 0 9a4.5 4.5 0 1 1 0-9Z',
      'M11.2 11.8 19.5 3.5',
      'M16.4 6.6l2.6 2.6',
      'M14.2 8.8l2 2',
    ],
  },
  shop: {
    body: ['M4 9.5 5.6 4.5h12.8L20 9.5Z'],
    line: [
      'M4 9.5 5.6 4.5h12.8L20 9.5',
      'M4 9.5a2.67 2.67 0 0 0 5.33 0a2.67 2.67 0 0 0 5.34 0a2.67 2.67 0 0 0 5.33 0',
      'M5.5 12.2V19a1.5 1.5 0 0 0 1.5 1.5h10a1.5 1.5 0 0 0 1.5-1.5v-6.8',
      'M10 20.5v-4.3h4v4.3',
    ],
  },
  travel: {
    body: [
      'M12 2.8c.8 0 1.4.7 1.4 1.5v5.2l6.8 4.1v1.9l-6.8-2.1v4.3l1.9 1.4v1.6L12 19.8l-3.3.9v-1.6l1.9-1.4v-4.3l-6.8 2.1v-1.9l6.8-4.1V4.3c0-.8.6-1.5 1.4-1.5Z',
    ],
    line: [
      'M12 2.8c.8 0 1.4.7 1.4 1.5v5.2l6.8 4.1v1.9l-6.8-2.1v4.3l1.9 1.4v1.6L12 19.8l-3.3.9v-1.6l1.9-1.4v-4.3l-6.8 2.1v-1.9l6.8-4.1V4.3c0-.8.6-1.5 1.4-1.5Z',
    ],
  },
} as const

export type GlyphName = keyof typeof glyphs

/**
 * Ren's two-tone icons, for the places you act on money: Home's actions, the dock, and the
 * doors on Home. Line icons (ui/Icon.tsx) stay for small marks inside screens.
 */
export function Glyph({
  name,
  size = 24,
  color = colors.ink,
  wash = 0.3,
  strokeWidth = 2,
}: {
  name: GlyphName
  size?: number
  color?: ColorValue
  /** How strongly the body is filled: 0 draws the line alone. */
  wash?: number
  strokeWidth?: number
}) {
  const g = glyphs[name]
  const s = size * density.icon
  return (
    <Svg width={s} height={s} viewBox="0 0 24 24">
      {wash > 0
        ? g.body.map((d) => <Path key={`b${d}`} d={d} fill={color} fillOpacity={wash} />)
        : null}
      {g.line.map((d) => (
        <Path
          key={`l${d}`}
          d={d}
          fill="none"
          stroke={color}
          strokeWidth={strokeWidth}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      ))}
    </Svg>
  )
}
