import * as Haptics from 'expo-haptics'
import type { ReactNode } from 'react'
import {
  type ColorValue,
  Pressable,
  type StyleProp,
  StyleSheet,
  View,
  type ViewStyle,
} from 'react-native'
import Svg, { Defs, G, LinearGradient, Path, RadialGradient, Rect, Stop } from 'react-native-svg'
import { colors } from '@/lib/theme'
import { Flyer, Reni, Sparkle } from './art'
import { Glyph, type GlyphName } from './Glyph'
import { DEEP, GLASS, GLOW, GLOW_EDGE, SOFT, TOP } from './HomeField'
import { Txt } from './primitives'

/**
 * The rest of the wallet on Home, as a bento: a wide tile in colour beside a narrow plain one, the
 * wide tile switching sides on the next row. Each tile carries its own art (Reni with the key for
 * who can spend, the hidden balance behind glass, a shop's awning, Reni on his plane for travel),
 * so they read at a glance without their labels.
 */

export type DoorKind = 'keys' | 'private' | 'code' | 'shop' | 'travel'

export type Door = {
  kind: DoorKind
  label: string
  value: string
  line?: string
  hint?: string
  /** How many things here need you; they show as a count on the tile. */
  ask?: number
  /** The private balance is open: the glass says so instead of showing dots. */
  open?: boolean
  go: () => void
}

const HEIGHT = 136
const INK = colors.dark
const INK_SOFT = 'rgba(30,26,28,0.68)'

export function DoorGrid({ doors, style }: { doors: Door[]; style?: StyleProp<ViewStyle> }) {
  const by = (kind: DoorKind) => doors.find((d) => d.kind === kind)
  const keys = by('keys')
  const hidden = by('private') ?? by('code')
  const shop = by('shop')
  const travel = by('travel')
  return (
    <View style={[styles.grid, style]}>
      {keys ? (
        <>
          <View style={styles.row}>
            <Tile door={keys} wide />
            {hidden ? <Tile door={hidden} /> : null}
          </View>
          <View style={styles.row}>
            {shop ? <Tile door={shop} /> : null}
            {travel ? <Tile door={travel} wide /> : null}
          </View>
        </>
      ) : (
        <>
          <View style={styles.row}>
            {hidden ? <Tile door={hidden} /> : null}
            {shop ? <Tile door={shop} /> : null}
          </View>
          {travel ? (
            <View style={styles.row}>
              <Tile door={travel} wide />
            </View>
          ) : null}
        </>
      )}
    </View>
  )
}

function Tile({ door, wide }: { door: Door; wide?: boolean }) {
  const { kind, label, value, line, hint, ask = 0, go } = door
  const fill = FILL[kind]
  const onColour = fill === 'coral'
  const text = onColour ? INK : colors.white
  const soft = onColour ? INK_SOFT : fill === 'card' ? colors.muted : SOFT
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={hint ?? [label, value, line].filter(Boolean).join('. ')}
      onPress={() => {
        Haptics.selectionAsync()
        go()
      }}
      style={({ pressed }) => [
        styles.tile,
        { flex: wide ? 1.45 : 1 },
        fill === 'card' ? styles.plain : fill === 'night' ? styles.hairline : null,
        pressed && styles.pressed,
      ]}
    >
      {fill !== 'card' ? <Wash kind={fill} /> : null}
      <Art door={door} />

      {wide ? (
        <View style={styles.wideText}>
          <Txt weight="bold" size={13} color={soft}>
            {label}
          </Txt>
          <Txt weight="heavy" size={22} color={text} style={styles.headline}>
            {value}
          </Txt>
          {line ? (
            <Txt
              weight="semi"
              size={12}
              color={soft}
              style={{ marginTop: 'auto' }}
              numberOfLines={1}
            >
              {line}
            </Txt>
          ) : null}
        </View>
      ) : (
        <View style={styles.narrowText}>
          <Txt weight="bold" size={12.5} color={soft} numberOfLines={1}>
            {label}
          </Txt>
          <Txt
            weight="heavy"
            size={18}
            color={text}
            numberOfLines={1}
            adjustsFontSizeToFit
            minimumFontScale={0.75}
            style={styles.value}
          >
            {value}
          </Txt>
        </View>
      )}

      {ask > 0 ? (
        <View style={styles.count}>
          <Txt weight="heavy" size={13} color={colors.money}>
            {ask}
          </Txt>
        </View>
      ) : null}
    </Pressable>
  )
}

type Fill = 'raspberry' | 'night' | 'coral' | 'card'
const FILL: Record<DoorKind, Fill> = {
  keys: 'raspberry',
  private: 'night',
  code: 'card',
  shop: 'card',
  travel: 'coral',
}

/** Each coloured tile's ground: a gradient top to bottom and one soft glow behind its art. */
const WASH: Record<
  Exclude<Fill, 'card'>,
  { stops: string[]; glow: string; at: [string, string] }
> = {
  raspberry: { stops: [TOP, colors.money as string, DEEP], glow: GLOW, at: ['78%', '46%'] },
  night: { stops: ['#3A0A20', '#22071A', '#170410'], glow: GLOW_EDGE, at: ['50%', '24%'] },
  coral: { stops: ['#FF95AA', '#FF6F8C', '#EE5A7D'], glow: '#FFFFFF', at: ['76%', '30%'] },
}

function Wash({ kind }: { kind: Exclude<Fill, 'card'> }) {
  const w = WASH[kind]
  return (
    <Svg style={StyleSheet.absoluteFill} pointerEvents="none">
      <Defs>
        <LinearGradient id={`door-${kind}`} x1="0" y1="0" x2="0.35" y2="1">
          <Stop offset="0" stopColor={w.stops[0]} />
          <Stop offset="0.55" stopColor={w.stops[1]} />
          <Stop offset="1" stopColor={w.stops[2]} />
        </LinearGradient>
        <RadialGradient id={`door-${kind}-glow`} cx={w.at[0]} cy={w.at[1]} rx="55%" ry="60%">
          <Stop offset="0" stopColor={w.glow} stopOpacity={kind === 'coral' ? 0.42 : 0.55} />
          <Stop offset="1" stopColor={w.glow} stopOpacity={0} />
        </RadialGradient>
      </Defs>
      <Rect width="100%" height="100%" fill={`url(#door-${kind})`} />
      <Rect width="100%" height="100%" fill={`url(#door-${kind}-glow)`} />
    </Svg>
  )
}

function Art({ door }: { door: Door }) {
  switch (door.kind) {
    case 'keys':
      return (
        <Place style={{ right: -14, bottom: -5 }}>
          <Reni pose="key" size={108} />
        </Place>
      )
    case 'travel':
      return (
        <>
          <Place style={{ right: -18, top: -10, transform: [{ rotate: '-6deg' }] }}>
            <Flyer size={118} />
          </Place>
          <Place style={{ right: 22, bottom: 18 }}>
            <Sparkle size={16} fill={colors.white} />
          </Place>
          <Place style={{ right: 52, bottom: 40 }}>
            <Sparkle size={10} fill={colors.white} />
          </Place>
        </>
      )
    case 'private':
      return (
        <Place style={styles.glassAt}>
          <View style={styles.glass}>
            <Glyph name="lock" size={17} color={colors.white} wash={0.3} />
            {door.open ? (
              <Txt weight="bold" size={12.5} color={SOFT}>
                Only you
              </Txt>
            ) : (
              <View style={styles.dots}>
                {[0, 1, 2, 3].map((i) => (
                  <View key={i} style={styles.dot} />
                ))}
              </View>
            )}
          </View>
        </Place>
      )
    case 'shop':
      return (
        <Place style={{ left: 0, right: 0, top: 0 }}>
          <Stripes />
        </Place>
      )
    case 'code':
      return <Badge glyph="code" />
  }
}

function Place({ style, children }: { style: StyleProp<ViewStyle>; children: ReactNode }) {
  return (
    <View style={[{ position: 'absolute' }, style]} pointerEvents="none">
      {children}
    </View>
  )
}

function Badge({ glyph, color = colors.teal }: { glyph: GlyphName; color?: ColorValue }) {
  return (
    <Place style={{ left: 14, top: 14 }}>
      <View style={styles.badge}>
        <Glyph name={glyph} size={24} color={color} wash={0.3} />
      </View>
    </Place>
  )
}

/** A market awning along the tile's top edge: coral and canvas stripes, scalloped below. */
function Stripes({ width = 220, stripe = 22, height = 46 }) {
  const r = stripe / 2
  const edge = height - r
  return (
    <Svg width={width} height={height}>
      {Array.from({ length: Math.ceil(width / stripe) }, (_, i) => {
        const x = i * stripe
        const fill = i % 2 === 0 ? colors.coral : '#FFF4F6'
        return (
          <G key={x}>
            <Rect x={x} y={0} width={stripe} height={edge} fill={fill} />
            <Path d={`M${x} ${edge} A${r} ${r} 0 0 0 ${x + stripe} ${edge} Z`} fill={fill} />
          </G>
        )
      })}
    </Svg>
  )
}

const styles = StyleSheet.create({
  grid: { gap: 10 },
  row: { flexDirection: 'row', gap: 10 },
  tile: { height: HEIGHT, borderRadius: 24, overflow: 'hidden' },
  plain: { backgroundColor: colors.card, borderWidth: 2, borderColor: colors.line },
  hairline: { borderWidth: StyleSheet.hairlineWidth, borderColor: 'rgba(255,255,255,0.12)' },
  pressed: { transform: [{ scale: 0.97 }], opacity: 0.9 },
  wideText: { flex: 1, padding: 14, paddingTop: 13, paddingRight: 0, maxWidth: 118 },
  headline: { marginTop: 4, lineHeight: 25, letterSpacing: -0.5 },
  narrowText: { marginTop: 'auto', padding: 14, paddingTop: 0 },
  value: { marginTop: 2, letterSpacing: -0.4 },
  count: {
    position: 'absolute',
    top: 12,
    right: 12,
    minWidth: 26,
    height: 26,
    paddingHorizontal: 7,
    borderRadius: 13,
    backgroundColor: colors.white,
    alignItems: 'center',
    justifyContent: 'center',
  },
  glassAt: { left: 12, right: 12, top: 14 },
  glass: {
    height: 38,
    borderRadius: 19,
    paddingHorizontal: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: GLASS,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255,255,255,0.22)',
  },
  dots: { flexDirection: 'row', gap: 6 },
  dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: 'rgba(255,255,255,0.62)' },
  badge: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: colors.tealSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
})
