import { View } from 'react-native'
import Svg, { Circle } from 'react-native-svg'
import { colors } from '@/lib/theme'
import { peekEdge, ReniPeek } from './art'
import { Icon } from './Icon'
import { Txt } from './primitives'

/** Ink on raspberry, and the frozen card's quiet grey. */
const ON_RASP = colors.dark
const FROST = '#2A2628'
const FROST_TEXT = '#CDC7C9'

/**
 * The Ren Card as Ren draws it: raspberry, with Home's vault rings in one corner, the word Ren,
 * the tap mark, its last four and its daily limit. Frozen, it goes grey and says so. Reni can peek
 * over its top edge. Drawn at 362 points wide and scaled, so every size keeps the same layout.
 */
export function RenCardFace({
  width,
  last4,
  limit,
  frozen,
  peek,
}: {
  width: number
  last4: string
  /** "$50 a day", printed in the corner. */
  limit?: string
  frozen?: boolean
  peek?: boolean
}) {
  const s = width / 362
  const height = Math.round(width * 0.63)
  const ink = frozen ? FROST_TEXT : ON_RASP
  const ring = frozen ? 'rgba(255,255,255,0.07)' : 'rgba(26,7,16,0.09)'
  const peekW = Math.round(108 * s)
  return (
    <View style={{ width, height }}>
      <View
        style={{
          width,
          height,
          borderRadius: 26 * s,
          backgroundColor: frozen ? FROST : colors.coral,
          overflow: 'hidden',
        }}
      >
        <Svg width={width} height={height} style={{ position: 'absolute' }}>
          {[0.18, 0.36, 0.54, 0.72].map((r) => (
            <Circle
              key={r}
              cx={width * 0.86}
              cy={height * 1.02}
              r={width * r}
              fill="none"
              stroke={ring}
              strokeWidth={Math.max(10, width * 0.035)}
            />
          ))}
        </Svg>
        <Txt
          weight="bold"
          size={26 * s}
          exact
          color={ink}
          style={{ position: 'absolute', left: 22 * s, top: 16 * s, letterSpacing: -1 * s }}
        >
          Ren
        </Txt>
        {frozen ? (
          <View
            style={{
              position: 'absolute',
              right: 18 * s,
              top: 18 * s,
              height: 26 * s,
              paddingHorizontal: 10 * s,
              borderRadius: 13 * s,
              backgroundColor: 'rgba(255,255,255,0.08)',
              flexDirection: 'row',
              alignItems: 'center',
              gap: 5 * s,
            }}
          >
            <Icon name="snow" size={13 * s} color={FROST_TEXT} />
            <Txt weight="semi" size={12 * s} exact color={FROST_TEXT}>
              Frozen
            </Txt>
          </View>
        ) : (
          <View style={{ position: 'absolute', right: 18 * s, top: 16 * s }}>
            <Icon name="tap" size={28 * s} color={ink} strokeWidth={2.2} />
          </View>
        )}
        <Txt
          weight="semi"
          size={15 * s}
          exact
          color={ink}
          style={{ position: 'absolute', left: 22 * s, bottom: 18 * s, letterSpacing: 1.2 * s }}
        >
          •••• {last4}
        </Txt>
        {limit ? (
          <Txt
            weight="semi"
            size={12 * s}
            exact
            color={ink}
            style={{ position: 'absolute', right: 22 * s, bottom: 19 * s, opacity: 0.72 }}
          >
            {limit}
          </Txt>
        ) : null}
      </View>
      {peek ? (
        <View
          pointerEvents="none"
          style={{ position: 'absolute', left: 22 * s, top: -peekW * 0.5 * peekEdge }}
        >
          <ReniPeek width={peekW} />
        </View>
      ) : null}
    </View>
  )
}

/** No card yet: the card's outline, dashed, with Reni over it and the tap mark in the middle. */
export function RenCardSlot({ width, caption }: { width: number; caption: string }) {
  const s = width / 362
  const height = Math.round(width * 0.63)
  const peekW = Math.round(108 * s)
  return (
    <View style={{ width, height }}>
      <View
        pointerEvents="none"
        style={{ position: 'absolute', left: 22 * s, top: -peekW * 0.5 * peekEdge, zIndex: 1 }}
      >
        <ReniPeek width={peekW} />
      </View>
      <View
        style={{
          width,
          height,
          borderRadius: 26 * s,
          borderWidth: 2,
          borderStyle: 'dashed',
          borderColor: 'rgba(255,111,140,0.5)',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 12,
        }}
      >
        <View
          style={{
            width: 64,
            height: 64,
            borderRadius: 32,
            backgroundColor: 'rgba(255,111,140,0.14)',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <Icon name="tap" size={30} color={colors.coral} strokeWidth={2.2} />
        </View>
        <Txt weight="medium" size={15} color="#CDC7C9">
          {caption}
        </Txt>
      </View>
    </View>
  )
}
