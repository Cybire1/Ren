/**
 * Profile pictures. Everyone gets a Gummy, one of Reni's family, worked out from their address,
 * so every phone and browser draws the same one for the same person. You can swap yours for your
 * initials or an emoji on a colour. That choice travels as a short code (`i2`, `e3-14`) in your
 * pay link and in your sealed vault; no code means your Gummy.
 *
 * The web (React DOM) and the app (react-native-svg) both draw from `gummyShapes`, in a 100×100
 * box clipped to a circle.
 */

export interface PictureTone {
  /** The Gummy's body, the initials' letters, the emoji's disc. */
  body: string
  /** The dark circle behind a Gummy or initials. */
  tint: string
  cheek: string
}

/** Warm only: raspberry, coral, peach, rose, cream. Codes index into this list: append, never reorder. */
export const PICTURE_TONES: readonly PictureTone[] = [
  { body: '#FF6F8C', tint: '#3B1620', cheek: 'rgba(255,255,255,0.42)' },
  { body: '#FF8E6B', tint: '#3A1D14', cheek: 'rgba(255,255,255,0.42)' },
  { body: '#FFB892', tint: '#3A2418', cheek: 'rgba(255,111,140,0.5)' },
  { body: '#FFB0C2', tint: '#3A1A24', cheek: 'rgba(255,111,140,0.55)' },
  { body: '#F4E6D8', tint: '#2C2627', cheek: 'rgba(255,111,140,0.5)' },
]

/** The emoji you can pick. Codes index into this list: append, never reorder. */
export const PICTURE_EMOJI: readonly string[] = [
  '🍓',
  '🍩',
  '🔥',
  '🌸',
  '🦊',
  '🍑',
  '🌶️',
  '🐙',
  '⭐',
  '🎧',
  '🍕',
  '🧁',
  '🎈',
  '🦩',
  '🍒',
  '💿',
  '🐝',
  '🌙',
  '🎀',
  '🧸',
  '🍪',
  '🌺',
  '🐱',
  '🍰',
]

export type Picture =
  | { kind: 'gummy' }
  | { kind: 'initials'; tone: number }
  | { kind: 'emoji'; tone: number; emoji: number }

const GUMMY: Picture = { kind: 'gummy' }

/** A picture from its code. Anything unknown, from an old app or a hand-edited link, is a Gummy. */
export function readPicture(code: string | null | undefined): Picture {
  if (!code) return GUMMY
  const initials = /^i(\d)$/.exec(code)
  if (initials) {
    const tone = Number(initials[1])
    return tone < PICTURE_TONES.length ? { kind: 'initials', tone } : GUMMY
  }
  const emoji = /^e(\d)-(\d{1,2})$/.exec(code)
  if (emoji) {
    const tone = Number(emoji[1])
    const index = Number(emoji[2])
    return tone < PICTURE_TONES.length && index < PICTURE_EMOJI.length
      ? { kind: 'emoji', tone, emoji: index }
      : GUMMY
  }
  return GUMMY
}

/** The code for a picture; none for a Gummy, which needs only the address. */
export function pictureCode(picture: Picture): string | undefined {
  if (picture.kind === 'initials') return `i${picture.tone}`
  if (picture.kind === 'emoji') return `e${picture.tone}-${picture.emoji}`
  return undefined
}

/** A code read from outside (a link, a vault), kept only if it means something. */
export function cleanPictureCode(code: unknown): string | undefined {
  return typeof code === 'string' ? pictureCode(readPicture(code)) : undefined
}

/** Up to two letters: the first and last words' first letters. */
export function initialsOf(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean)
  const first = Array.from(words[0] ?? '?')[0] ?? '?'
  const last = words.length > 1 ? (Array.from(words[words.length - 1] ?? '')[0] ?? '') : ''
  return (first + last).toUpperCase()
}

/** FNV-1a, then a murmur3 finish so every bit is mixed (short seeds leave FNV's low bits uneven). */
function mix(seed: string): number {
  let x = 0x811c9dc5
  for (const ch of seed.toLowerCase()) {
    x ^= ch.codePointAt(0) ?? 0
    x = Math.imul(x, 0x01000193)
  }
  x ^= x >>> 16
  x = Math.imul(x, 0x85ebca6b)
  x ^= x >>> 13
  x = Math.imul(x, 0xc2b2ae35)
  x ^= x >>> 16
  return x >>> 0
}

export interface Gummy {
  tone: number
  stem: number
  eyes: number
  mouth: number
  cheeks: boolean
}

/** Someone's Gummy, from their address (or a name, before there's an address). Case doesn't matter. */
export function gummyOf(seed: string): Gummy {
  const x = mix(seed || '?')
  return {
    tone: x % PICTURE_TONES.length,
    stem: (x >>> 3) % STEMS.length,
    eyes: (x >>> 7) % EYES.length,
    mouth: (x >>> 11) % MOUTHS.length,
    cheeks: ((x >>> 15) & 3) !== 0,
  }
}

/** One piece of a drawing. Stroked paths use round caps and joins. */
export type Shape =
  | {
      kind: 'circle'
      cx: number
      cy: number
      r: number
      fill?: string
      stroke?: string
      width?: number
    }
  | {
      kind: 'ellipse'
      cx: number
      cy: number
      rx: number
      ry: number
      rotate?: number
      fill?: string
      stroke?: string
      width?: number
    }
  | { kind: 'path'; d: string; fill?: string; stroke?: string; width?: number }

const INK = '#1A0710'
const WHITE = '#FFFFFF'
const BODY = 'M50 30C71 30 87 48 87 72C87 96 71 116 50 116C29 116 13 96 13 72C13 48 29 30 50 30Z'

/** Each stem's strokes; the last one also carries a leaf. */
const STEMS: readonly (readonly string[])[] = [
  ['M50 31C49 23 51 17 57 15'],
  ['M50 31C51 23 49 17 43 15'],
  ['M48 31C46 25 42 22 37 22', 'M52 31C54 25 58 22 63 22'],
  ['M50 31L50 22'],
  ['M44 31L42 23', 'M50 30L50 21', 'M56 31L58 23'],
  ['M50 31L50 22'],
]
const LEAF_STEM = 5

const dot = (cx: number, cy: number, r: number): Shape => ({ kind: 'circle', cx, cy, r, fill: INK })
const shine = (cx: number, cy: number, r: number): Shape => ({
  kind: 'circle',
  cx,
  cy,
  r,
  fill: WHITE,
})
const line = (d: string, width = 3): Shape => ({ kind: 'path', d, stroke: INK, width })

const EYES: readonly (readonly Shape[])[] = [
  [dot(39, 61, 3.9), dot(61, 61, 3.9), shine(40.3, 59.7, 1.3), shine(62.3, 59.7, 1.3)],
  [line('M34.5 62Q39 56 43.5 62M56.5 62Q61 56 65.5 62')],
  [dot(39, 61, 3.9), shine(40.3, 59.7, 1.3), line('M56.5 62Q61 56 65.5 62')],
  [line('M34.5 60Q39 64.5 43.5 60M56.5 60Q61 64.5 65.5 60')],
  [
    {
      kind: 'circle',
      cx: 39,
      cy: 61,
      r: 7.6,
      fill: 'rgba(255,255,255,0.22)',
      stroke: INK,
      width: 2.6,
    },
    {
      kind: 'circle',
      cx: 61,
      cy: 61,
      r: 7.6,
      fill: 'rgba(255,255,255,0.22)',
      stroke: INK,
      width: 2.6,
    },
    line('M46.6 60.5L53.4 60.5', 2.6),
    dot(39, 61.5, 2.8),
    dot(61, 61.5, 2.8),
  ],
  [dot(39, 60.5, 5.2), dot(61, 60.5, 5.2), shine(40.8, 58.8, 1.8), shine(62.8, 58.8, 1.8)],
]

const MOUTHS: readonly (readonly Shape[])[] = [
  [line('M45 72Q50 77 55 72')],
  [
    { kind: 'path', d: 'M43.5 71Q50 81.5 56.5 71Z', fill: INK, stroke: INK, width: 2 },
    { kind: 'ellipse', cx: 50, cy: 76, rx: 3.4, ry: 2, fill: '#FF6F8C' },
  ],
  [dot(50, 73, 2.9)],
  [line('M42 71Q50 79 58 71')],
  [line('M46 73.5Q52 76.5 56.5 71')],
]

/** A Gummy as shapes in a 100×100 box, back to front, to clip to a circle. */
export function gummyShapes(gummy: Gummy): Shape[] {
  const tone = PICTURE_TONES[gummy.tone] ?? (PICTURE_TONES[0] as PictureTone)
  const stems = STEMS[gummy.stem] ?? (STEMS[0] as readonly string[])
  const shapes: Shape[] = [{ kind: 'path', d: 'M0 0H100V100H0Z', fill: tone.tint }]
  for (const d of stems) shapes.push({ kind: 'path', d, stroke: INK, width: 8 })
  for (const d of stems) shapes.push({ kind: 'path', d, stroke: tone.body, width: 3.8 })
  if (gummy.stem === LEAF_STEM)
    shapes.push({
      kind: 'ellipse',
      cx: 57,
      cy: 18.5,
      rx: 6.5,
      ry: 3.6,
      rotate: -28,
      fill: tone.body,
      stroke: INK,
      width: 2.6,
    })
  shapes.push({ kind: 'path', d: BODY, fill: tone.body, stroke: INK, width: 4 })
  if (gummy.cheeks)
    shapes.push(
      { kind: 'ellipse', cx: 30.5, cy: 70, rx: 5.6, ry: 3.3, fill: tone.cheek },
      { kind: 'ellipse', cx: 69.5, cy: 70, rx: 5.6, ry: 3.3, fill: tone.cheek },
    )
  shapes.push(...(EYES[gummy.eyes] ?? []), ...(MOUTHS[gummy.mouth] ?? []))
  return shapes
}
