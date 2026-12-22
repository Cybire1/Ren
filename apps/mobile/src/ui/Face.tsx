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
import { Text, View } from 'react-native'
import Svg, { Circle, Ellipse, Path } from 'react-native-svg'
import { Txt } from './primitives'

/** Everyone's default picture (@kova/monad avatar.ts). */
export const GUMMY: Picture = { kind: 'gummy' }

function GummyShape({ shape }: { shape: Shape }) {
  const paint = {
    fill: shape.fill ?? 'none',
    stroke: shape.stroke,
    strokeWidth: shape.width,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
  }
  if (shape.kind === 'circle') return <Circle cx={shape.cx} cy={shape.cy} r={shape.r} {...paint} />
  if (shape.kind === 'ellipse')
    return (
      <Ellipse
        cx={shape.cx}
        cy={shape.cy}
        rx={shape.rx}
        ry={shape.ry}
        rotation={shape.rotate ?? 0}
        origin={`${shape.cx}, ${shape.cy}`}
        {...paint}
      />
    )
  return <Path d={shape.d} {...paint} />
}

/**
 * A picture as drawn: someone's Gummy (worked out from `seed`, their address), or the initials or
 * emoji they chose. The web draws the same one (apps/web components/gummy.tsx).
 */
export function Face({
  picture,
  seed,
  name,
  size = 56,
}: {
  picture: Picture
  seed: string
  name: string
  size?: number
}) {
  const round = { width: size, height: size, borderRadius: size / 2, overflow: 'hidden' as const }
  if (picture.kind === 'gummy')
    return (
      <View style={round}>
        <Svg width={size} height={size} viewBox="0 0 100 100">
          {gummyShapes(gummyOf(seed)).map((shape, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: a Gummy is a fixed drawing, its shapes never reorder
            <GummyShape key={i} shape={shape} />
          ))}
        </Svg>
      </View>
    )
  const tone = PICTURE_TONES[picture.tone] ?? (PICTURE_TONES[0] as PictureTone)
  const letters = picture.kind === 'initials'
  return (
    <View
      style={[
        round,
        {
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: letters ? tone.tint : tone.body,
        },
      ]}
    >
      {letters ? (
        <Txt
          weight="semi"
          size={Math.round(size * 0.36)}
          color={tone.body}
          style={{ letterSpacing: -0.4 }}
        >
          {initialsOf(name)}
        </Txt>
      ) : (
        <Text style={{ fontSize: Math.round(size * 0.48), lineHeight: Math.round(size * 0.62) }}>
          {PICTURE_EMOJI[picture.emoji]}
        </Text>
      )}
    </View>
  )
}
