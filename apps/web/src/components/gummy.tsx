import {
  gummyOf,
  gummyShapes,
  initialsOf,
  PICTURE_EMOJI,
  PICTURE_TONES,
  type Picture,
  type PictureTone,
  type Shape,
} from '@kova/monad'
import type { CSSProperties } from 'react'

/** Everyone's default picture (@kova/monad avatar.ts). */
export const GUMMY: Picture = { kind: 'gummy' }

/** One piece of a Gummy, as SVG. */
function GummyShape({ shape }: { shape: Shape }) {
  const paint = {
    fill: shape.fill ?? 'none',
    stroke: shape.stroke,
    strokeWidth: shape.width,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
  }
  if (shape.kind === 'circle') return <circle cx={shape.cx} cy={shape.cy} r={shape.r} {...paint} />
  if (shape.kind === 'ellipse')
    return (
      <ellipse
        cx={shape.cx}
        cy={shape.cy}
        rx={shape.rx}
        ry={shape.ry}
        transform={shape.rotate ? `rotate(${shape.rotate} ${shape.cx} ${shape.cy})` : undefined}
        {...paint}
      />
    )
  return <path d={shape.d} {...paint} />
}

/**
 * A picture as drawn: someone's Gummy (worked out from `seed`, their address), or the initials or
 * emoji they chose (@kova/monad avatar.ts). The app draws the same one (apps/mobile ui/art.tsx).
 */
export function Face({
  picture,
  seed,
  name,
  size = 56,
  className,
  style,
}: {
  picture: Picture
  seed: string
  name: string
  size?: number
  className?: string
  style?: CSSProperties
}) {
  if (picture.kind === 'gummy')
    return (
      <svg
        className={className ? `w-face ${className}` : 'w-face'}
        width={size}
        height={size}
        viewBox="0 0 100 100"
        aria-hidden="true"
        focusable="false"
        style={{ borderRadius: '50%', overflow: 'hidden', flex: 'none', ...style }}
      >
        {gummyShapes(gummyOf(seed)).map((shape, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: a Gummy is a fixed drawing, its shapes never reorder
          <GummyShape key={i} shape={shape} />
        ))}
      </svg>
    )
  const tone = PICTURE_TONES[picture.tone] ?? (PICTURE_TONES[0] as PictureTone)
  const letters = picture.kind === 'initials'
  return (
    <span
      className={`w-face ${letters ? 'w-face-letters' : 'w-face-emoji'}${className ? ` ${className}` : ''}`}
      aria-hidden="true"
      style={{
        borderRadius: '50%',
        ...style,
        width: size,
        height: size,
        fontSize: Math.round(size * (letters ? 0.36 : 0.5)),
        background: letters ? tone.tint : tone.body,
        color: tone.body,
      }}
    >
      {letters ? initialsOf(name) : PICTURE_EMOJI[picture.emoji]}
    </span>
  )
}
