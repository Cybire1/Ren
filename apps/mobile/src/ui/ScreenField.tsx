import * as Haptics from 'expo-haptics'
import { router } from 'expo-router'
import { type ReactNode, useState } from 'react'
import { type LayoutChangeEvent, Pressable, StyleSheet, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import Svg, { Defs, LinearGradient, RadialGradient, Rect, Stop } from 'react-native-svg'
import { colors } from '@/lib/theme'
import { Glyph, type GlyphName } from './Glyph'
import { DEEP, FIELD_OVERLAP, GLASS, GLOW, GLOW_EDGE, SOFT, TOP } from './HomeField'
import { Icon } from './Icon'
import { Txt } from './primitives'

/**
 * Home's raspberry field, for a screen of its own: edge to edge and up under the status bar, with
 * a back button and the screen's name in white, then whatever the screen leads with. `night` is
 * the same field taken almost to black, for the private balance; the glow stays raspberry.
 * The rest of the screen rides up over it in a `Sheet`, as on Home.
 */
const SHADES = {
  raspberry: { top: TOP, mid: colors.money as string, deep: DEEP, glow: 0.5, edge: 0.26 },
  night: { top: '#33091B', mid: '#1C0610', deep: '#160409', glow: 0.32, edge: 0.18 },
}

export function ScreenField({
  title,
  tone = 'raspberry',
  children,
}: {
  title: string
  tone?: keyof typeof SHADES
  children: ReactNode
}) {
  const insets = useSafeAreaInsets()
  const [size, setSize] = useState({ w: 0, h: 0 })
  const s = SHADES[tone]
  return (
    <View
      style={[
        styles.field,
        { backgroundColor: s.mid, paddingTop: insets.top + 4, paddingBottom: FIELD_OVERLAP + 24 },
      ]}
      onLayout={(e: LayoutChangeEvent) =>
        setSize({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })
      }
    >
      <View style={[styles.above, { backgroundColor: s.top }]} pointerEvents="none" />
      {size.w > 0 ? (
        <Svg width={size.w} height={size.h} style={StyleSheet.absoluteFill} pointerEvents="none">
          <Defs>
            <LinearGradient id={`${tone}-field`} x1="0" y1="0" x2="0" y2="1">
              <Stop offset="0" stopColor={s.top} />
              <Stop offset="0.52" stopColor={s.mid} />
              <Stop offset="1" stopColor={s.deep} />
            </LinearGradient>
            <RadialGradient id={`${tone}-glow`} cx="50%" cy="42%" rx="70%" ry="40%">
              <Stop offset="0" stopColor={GLOW} stopOpacity={s.glow} />
              <Stop offset="0.46" stopColor={GLOW_EDGE} stopOpacity={s.edge} />
              <Stop offset="1" stopColor={GLOW_EDGE} stopOpacity={0} />
            </RadialGradient>
          </Defs>
          <Rect width={size.w} height={size.h} fill={`url(#${tone}-field)`} />
          <Rect width={size.w} height={size.h} fill={`url(#${tone}-glow)`} />
        </Svg>
      ) : null}

      <View style={styles.bar}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Back"
          hitSlop={8}
          onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))}
          style={({ pressed }) => [styles.back, pressed && styles.pressed]}
        >
          <Icon name="back" size={20} color={colors.white} />
        </Pressable>
        <Txt weight="semi" size={17} color={colors.white} style={styles.title}>
          {title}
        </Txt>
        <View style={{ width: 36 }} />
      </View>
      {children}
    </View>
  )
}

/** The black sheet that rides up over a field, with Home's grab bar. */
export function Sheet({ children }: { children: ReactNode }) {
  return (
    <View style={styles.sheet}>
      <View style={styles.grab} />
      {children}
    </View>
  )
}

/** A glass chip on the field: "Test dollars", "In Tempo's private zone". */
export function FieldChip({ children }: { children: ReactNode }) {
  return <View style={styles.chip}>{children}</View>
}

/** Home's round glass actions, for the things a field's screen does. */
export function FieldActions({
  actions,
}: {
  actions: { label: string; icon: GlyphName; hint?: string; go: () => void }[]
}) {
  return (
    <View style={styles.actions}>
      {actions.map((a) => (
        <Pressable
          key={a.label}
          accessibilityRole="button"
          accessibilityLabel={a.hint ?? a.label}
          onPress={() => {
            void Haptics.selectionAsync()
            a.go()
          }}
          style={({ pressed }) => [styles.action, pressed && styles.pressed]}
        >
          <View style={styles.orb}>
            <Glyph name={a.icon} size={27} color={colors.white} wash={0.36} strokeWidth={2.1} />
          </View>
          <Txt weight="semi" size={13} color={colors.white} numberOfLines={1}>
            {a.label}
          </Txt>
        </Pressable>
      ))}
    </View>
  )
}

/**
 * A few short facts in one card, a row each: what the screen promises and how. Home's door
 * card and disc, so the explaining reads as part of the same app.
 */
export function FactList({ facts }: { facts: { icon: GlyphName; title: string; text: string }[] }) {
  return (
    <View style={styles.facts}>
      {facts.map((f, i) => (
        <View key={f.title} style={[styles.fact, i > 0 && styles.factRule]}>
          <View style={styles.factDisc}>
            <Glyph name={f.icon} size={21} color={colors.teal} wash={0.3} />
          </View>
          <View style={{ flex: 1, gap: 2 }}>
            <Txt weight="bold" size={15}>
              {f.title}
            </Txt>
            <Txt size={13} color={colors.muted} style={{ lineHeight: 18 }}>
              {f.text}
            </Txt>
          </View>
        </View>
      ))}
    </View>
  )
}

/** A section's name in the sheet, the size of Home's "Recent". */
export function SheetHead({ children, first }: { children: ReactNode; first?: boolean }) {
  return (
    <Txt weight="heavy" size={20} style={[styles.head, first && { marginTop: 6 }]}>
      {children}
    </Txt>
  )
}

export { GLASS, SOFT }

const styles = StyleSheet.create({
  field: { paddingHorizontal: 20, overflow: 'visible' },
  above: { position: 'absolute', left: 0, right: 0, top: -1200, height: 1200 },
  bar: { flexDirection: 'row', alignItems: 'center', height: 44 },
  back: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: GLASS,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: { flex: 1, textAlign: 'center' },
  pressed: { transform: [{ scale: 0.94 }], opacity: 0.85 },
  chip: {
    height: 30,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    borderRadius: 15,
    backgroundColor: GLASS,
  },
  actions: { flexDirection: 'row', marginTop: 24 },
  action: { flex: 1, alignItems: 'center', gap: 8 },
  orb: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: GLASS,
    alignItems: 'center',
    justifyContent: 'center',
  },
  facts: {
    borderRadius: 22,
    borderWidth: 2,
    borderColor: colors.line,
    backgroundColor: colors.card,
    paddingHorizontal: 14,
  },
  fact: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, paddingVertical: 14 },
  factRule: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.rule },
  factDisc: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: colors.tealSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  head: { letterSpacing: -0.4, marginTop: 28, marginBottom: 12 },
  sheet: {
    marginTop: -FIELD_OVERLAP,
    paddingTop: 10,
    paddingHorizontal: 20,
    backgroundColor: colors.paper,
    borderTopLeftRadius: 30,
    borderTopRightRadius: 30,
  },
  grab: {
    alignSelf: 'center',
    width: 36,
    height: 5,
    borderRadius: 3,
    backgroundColor: colors.edge,
    marginBottom: 14,
  },
})
