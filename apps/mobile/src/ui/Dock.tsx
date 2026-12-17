import type { BottomTabBarProps } from '@react-navigation/bottom-tabs'
import * as Haptics from 'expo-haptics'
import { router } from 'expo-router'
import { useEffect, useState } from 'react'
import {
  type LayoutChangeEvent,
  Pressable,
  StyleSheet,
  useWindowDimensions,
  View,
} from 'react-native'
import Animated, {
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withRepeat,
  withSequence,
  withSpring,
  withTiming,
} from 'react-native-reanimated'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg'
import { colors, pair } from '@/lib/theme'
import { useWallet } from '@/lib/wallet'
import { Avatar } from './art'
import { Glyph, type GlyphName } from './Glyph'

const tabs: Record<string, { label: string; icon: GlyphName | 'profile' }> = {
  index: { label: 'Home', icon: 'home' },
  card: { label: 'Card', icon: 'card' },
  activity: { label: 'Activity', icon: 'activity' },
  profile: { label: 'You', icon: 'profile' },
}

/** The bar's height (Pay's button is the same), the screen margin, and the gap between them. */
const H = 62
const SIDE = 20
const GAP = 10
/** Inside the bar: its inset, and the round spot each place sits in. */
const INSET = 6
const SPOT = 48
/** The raspberry glass behind the place you're on. */
const HERE = pair('#F6D9E4', '#3A1427')
/** Moves without overshoot: the light settles where you tapped. */
const SETTLE = { damping: 30, stiffness: 280, mass: 0.8 }

/**
 * Ren's dock. A dark pill floats over the page with the four places (Home, Card, Activity, You),
 * and beside it Pay stands on its own as a round watermelon button, one tap from anywhere. A
 * round of raspberry glass slides to the place you're on; Pay breathes a slow ring now and then,
 * like the tap waves on a till. The places are icons only, so each carries its name for
 * VoiceOver.
 */
export function Dock({ state, navigation }: BottomTabBarProps) {
  const { width } = useWindowDimensions()
  const insets = useSafeAreaInsets()
  const { profile } = useWallet()
  const reduced = useReducedMotion()
  const bottom = Math.max(insets.bottom - 8, 14)
  const [bar, setBar] = useState(width - SIDE * 2 - GAP - H)
  const slotW = (bar - INSET * 2) / 4
  const spotX = (i: number) => INSET + i * slotW + (slotW - SPOT) / 2

  const routes = state.routes.filter((r) => tabs[r.name])
  const at = Math.max(
    0,
    routes.findIndex((r) => r.key === state.routes[state.index]?.key),
  )
  const glass = useSharedValue(spotX(at))
  // biome-ignore lint/correctness/useExhaustiveDependencies: spotX follows slotW, which is listed
  useEffect(() => {
    const to = spotX(at)
    glass.value = reduced ? to : withSpring(to, SETTLE)
  }, [at, slotW, reduced, glass])
  const glassStyle = useAnimatedStyle(() => ({ transform: [{ translateX: glass.value }] }))

  // Pay's breath: a ring that swells out and fades, every few seconds.
  const ring = useSharedValue(0)
  useEffect(() => {
    if (reduced) return
    ring.value = withRepeat(
      withSequence(
        withTiming(1, { duration: 1600, easing: Easing.out(Easing.quad) }),
        withDelay(2600, withTiming(0, { duration: 0 })),
      ),
      -1,
    )
  }, [reduced, ring])
  const ringStyle = useAnimatedStyle(() => ({
    opacity: 0.55 * (1 - ring.value),
    transform: [{ scale: 1 + 0.3 * ring.value }],
  }))
  const press = useSharedValue(1)
  const payStyle = useAnimatedStyle(() => ({ transform: [{ scale: press.value }] }))

  const tab = (route: (typeof routes)[number], i: number) => {
    const meta = tabs[route.name]
    if (!meta) return null
    const focused = i === at
    const tint = focused ? colors.teal : colors.muted
    return (
      <Pressable
        key={route.key}
        accessibilityRole="tab"
        accessibilityLabel={meta.label}
        accessibilityState={{ selected: focused }}
        hitSlop={4}
        onPress={() => {
          const event = navigation.emit({
            type: 'tabPress',
            target: route.key,
            canPreventDefault: true,
          })
          if (!focused && !event.defaultPrevented) {
            void Haptics.selectionAsync()
            navigation.navigate(route.name)
          }
        }}
        style={({ pressed }) => [styles.slot, pressed && { opacity: 0.6 }]}
      >
        {meta.icon === 'profile' ? (
          profile ? (
            <View style={[styles.face, { borderColor: focused ? colors.teal : 'transparent' }]}>
              <Avatar name={profile.name} id={profile.address} size={focused ? 24 : 28} />
            </View>
          ) : null
        ) : (
          <Glyph name={meta.icon} size={25} color={tint} wash={focused ? 0.34 : 0.12} />
        )}
      </Pressable>
    )
  }

  return (
    <View
      pointerEvents="box-none"
      style={[StyleSheet.absoluteFill, { top: undefined, height: H + bottom + 64 }]}
    >
      <Svg
        pointerEvents="none"
        width={width}
        height={H + bottom + 64}
        style={StyleSheet.absoluteFill}
      >
        <Defs>
          <LinearGradient id="fade" x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor={colors.paper as string} stopOpacity={0} />
            <Stop offset="0.5" stopColor={colors.paper as string} stopOpacity={0.92} />
            <Stop offset="0.62" stopColor={colors.paper as string} stopOpacity={1} />
          </LinearGradient>
        </Defs>
        <Rect x={0} y={0} width={width} height={H + bottom + 64} fill="url(#fade)" />
      </Svg>

      <View style={[styles.row, { bottom }]} pointerEvents="box-none">
        <View
          style={styles.bar}
          onLayout={(e: LayoutChangeEvent) => setBar(e.nativeEvent.layout.width)}
        >
          <Animated.View pointerEvents="none" style={[styles.glass, glassStyle]} />
          {routes.map(tab)}
        </View>

        <View style={styles.paySpot} pointerEvents="box-none">
          <Animated.View pointerEvents="none" style={[styles.ring, ringStyle]} />
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Pay"
            accessibilityHint="Scan a code or tap a card"
            hitSlop={6}
            onPressIn={() => {
              press.value = withSpring(0.92, { damping: 14, stiffness: 420 })
            }}
            onPressOut={() => {
              press.value = withSpring(1, { damping: 12, stiffness: 300 })
            }}
            onPress={() => {
              void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium)
              router.push('/scan')
            }}
          >
            <Animated.View style={[styles.pay, payStyle]}>
              <Glyph name="scan" size={28} color={colors.dark} wash={0.22} strokeWidth={2.3} />
            </Animated.View>
          </Pressable>
        </View>
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  row: {
    position: 'absolute',
    left: SIDE,
    right: SIDE,
    height: H,
    flexDirection: 'row',
    alignItems: 'center',
    gap: GAP,
  },
  bar: {
    flex: 1,
    height: H,
    borderRadius: H / 2,
    backgroundColor: colors.fill,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: INSET,
  },
  slot: { flex: 1, height: H, alignItems: 'center', justifyContent: 'center' },
  glass: {
    position: 'absolute',
    left: 0,
    top: (H - SPOT) / 2,
    width: SPOT,
    height: SPOT,
    borderRadius: SPOT / 2,
    backgroundColor: HERE,
  },
  /** You: your own face, ringed in raspberry when you're there. */
  face: {
    width: 30,
    height: 30,
    borderRadius: 15,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  paySpot: { width: H, height: H, alignItems: 'center', justifyContent: 'center' },
  ring: {
    position: 'absolute',
    width: H,
    height: H,
    borderRadius: H / 2,
    borderWidth: 2,
    borderColor: colors.coral,
  },
  pay: {
    width: H,
    height: H,
    borderRadius: H / 2,
    backgroundColor: colors.coral,
    alignItems: 'center',
    justifyContent: 'center',
  },
})

/** Space to leave under scrolling content so the last row clears the dock. */
export const dockClearance = H + 64
