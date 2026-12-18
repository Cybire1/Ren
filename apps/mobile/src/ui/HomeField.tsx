import * as Haptics from 'expo-haptics'
import { router } from 'expo-router'
import { type ReactNode, useState } from 'react'
import { type LayoutChangeEvent, Pressable, StyleSheet, View } from 'react-native'
import Animated, {
  Easing,
  Extrapolation,
  FadeInDown,
  interpolate,
  type SharedValue,
  useAnimatedStyle,
  useReducedMotion,
} from 'react-native-reanimated'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import Svg, { Defs, LinearGradient, RadialGradient, Rect, Stop } from 'react-native-svg'
import { isTestnet, onTempo } from '@/lib/config'
import { baseToNumber, type DisplayCurrency, formatLocal, formatUsd } from '@/lib/money'
import { usePrefs } from '@/lib/prefs'
import { colors } from '@/lib/theme'
import { type Entry, isUnnamed } from '@/lib/wallet'
import { AddBadge, Avatar } from './art'
import { Glyph, type GlyphName } from './Glyph'
import { Icon } from './Icon'
import { Breathe } from './motion'
import { Odometer } from './Odometer'
import { Txt } from './primitives'

/**
 * The field's own shades of the raspberry balance colour (`money`): a touch lighter at the top, a
 * touch deeper where the sheet meets it, and a soft raspberry glow behind the amount.
 */
export const TOP = '#8C1244'
export const DEEP = '#620B2E'
export const GLOW = '#E0457A'
export const GLOW_EDGE = '#C2185B'
/** Glass on raspberry: the chips, the bell and the action buttons. */
export const GLASS = 'rgba(255,255,255,0.14)'
export const SOFT = 'rgba(255,255,255,0.72)'
/** How far the black sheet rides up over the field. */
export const FIELD_OVERLAP = 34

/** The amount's size: huge while the figures allow, smaller as the balance grows. */
const amountSize = (figures: number) =>
  figures <= 3 ? 76 : figures <= 5 ? 64 : figures <= 7 ? 52 : 44

type Action = { label: string; icon: GlyphName; hint: string; go: () => void }

const actions: Action[] = [
  { label: 'Add', icon: 'add', hint: 'Add money', go: () => router.push('/add-money') },
  { label: 'Send', icon: 'send', hint: 'Send money', go: () => router.push('/send') },
  { label: 'Request', icon: 'request', hint: 'Request money', go: () => router.push('/request') },
  // Cash out pays with a Tempo transfer to Ren, so it's on the Tempo build only.
  onTempo
    ? {
        label: 'Cash out',
        icon: 'bank',
        hint: 'Cash out to your bank or mobile money',
        go: () => router.push('/cash-out-world'),
      }
    : { label: 'Pay', icon: 'scan', hint: 'Scan a code', go: () => router.push('/scan') },
]

/**
 * The top of Home: a raspberry field, edge to edge and up under the status bar, holding the
 * balance at full size and the four things you do with it. The rest of Home rides up over it in a
 * black sheet; as you scroll, the field's contents drift up at half speed and fade, so the sheet
 * reads as sliding over them.
 */
export function HomeField({
  name,
  id,
  greeting,
  balance,
  currency,
  fresh,
  unread = false,
  scroll,
}: {
  name: string
  id: string
  greeting: string
  balance: bigint | null
  currency: DisplayCurrency
  /** Money in from the last two minutes, shown as a chip under the amount. */
  fresh: Entry | null
  /** The balance couldn't be read: with none known yet, the field says so instead of waiting. */
  unread?: boolean
  scroll: SharedValue<number>
}) {
  const insets = useSafeAreaInsets()
  const reduced = useReducedMotion()
  const [size, setSize] = useState({ w: 0, h: 0 })
  const drift = useAnimatedStyle(() => {
    const y = scroll.value
    return {
      opacity: interpolate(y, [0, 240], [1, 0], Extrapolation.CLAMP),
      transform: [{ translateY: reduced || y <= 0 ? 0 : y * 0.45 }],
    }
  })

  return (
    <View
      style={[styles.field, { paddingTop: insets.top + 8, paddingBottom: FIELD_OVERLAP + 22 }]}
      onLayout={(e: LayoutChangeEvent) =>
        setSize({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })
      }
    >
      {/* Pulling down to refresh shows more raspberry, not black. */}
      <View style={styles.above} pointerEvents="none" />
      {size.w > 0 ? (
        <Svg width={size.w} height={size.h} style={StyleSheet.absoluteFill} pointerEvents="none">
          <Defs>
            <LinearGradient id="field" x1="0" y1="0" x2="0" y2="1">
              <Stop offset="0" stopColor={TOP} />
              <Stop offset="0.52" stopColor={colors.money as string} />
              <Stop offset="1" stopColor={DEEP} />
            </LinearGradient>
            <RadialGradient id="glow" cx="50%" cy="40%" rx="70%" ry="42%">
              <Stop offset="0" stopColor={GLOW} stopOpacity={0.5} />
              <Stop offset="0.46" stopColor={GLOW_EDGE} stopOpacity={0.26} />
              <Stop offset="1" stopColor={GLOW_EDGE} stopOpacity={0} />
            </RadialGradient>
          </Defs>
          <Rect width={size.w} height={size.h} fill="url(#field)" />
          <Rect width={size.w} height={size.h} fill="url(#glow)" />
        </Svg>
      ) : null}

      <Animated.View style={drift}>
        <View style={styles.top}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="You"
            hitSlop={6}
            onPress={() => router.push('/(tabs)/profile')}
            style={({ pressed }) => [styles.face, pressed && styles.pressed]}
          >
            <Avatar name={name} id={id} size={34} />
          </Pressable>
          <Txt weight="bold" size={15} color={colors.white} numberOfLines={1} style={styles.hello}>
            {greeting}, {name.split(' ')[0]}
          </Txt>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={fresh ? 'Activity, 1 new' : 'Activity'}
            hitSlop={6}
            onPress={() => router.push('/(tabs)/activity')}
            style={({ pressed }) => [styles.bell, pressed && styles.pressed]}
          >
            <Glyph name="bell" size={19} color={colors.white} wash={0.32} />
            {fresh ? <View style={styles.bellDot} /> : null}
          </Pressable>
        </View>

        <Amount balance={balance} currency={currency} fresh={fresh} unread={unread} />

        <View style={styles.actions}>
          {actions.map((a) => (
            <Pressable
              key={a.label}
              accessibilityRole="button"
              accessibilityLabel={a.hint}
              onPress={() => {
                void Haptics.selectionAsync()
                a.go()
              }}
              style={({ pressed }) => [styles.action, pressed && styles.pressed]}
            >
              <View style={styles.orb}>
                <Glyph name={a.icon} size={27} color={colors.white} wash={0.36} strokeWidth={2.1} />
              </View>
              <Txt weight="semi" size={13} color={colors.white}>
                {a.label}
              </Txt>
            </Pressable>
          ))}
        </View>
      </Animated.View>
    </View>
  )
}

/** "Available", the amount, and what just landed (or what the dollars are). */
function Amount({
  balance,
  currency,
  fresh,
  unread,
}: {
  balance: bigint | null
  currency: DisplayCurrency
  fresh: Entry | null
  unread: boolean
}) {
  const { hideBalance, setHideBalance } = usePrefs()
  const usd = balance === null ? null : formatUsd(balance)
  const point = usd ? usd.lastIndexOf('.') : -1
  const whole = usd === null ? null : usd.slice(1, point)
  const cents = usd === null ? '' : usd.slice(point)
  const size = amountSize(whole?.length ?? 1)
  const small = Math.round(size * 0.45)
  const local =
    balance !== null && currency !== 'USD' ? formatLocal(baseToNumber(balance), currency) : null

  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={hideBalance ? 'Show balance' : 'Hide balance'}
        hitSlop={8}
        onPress={() => {
          void Haptics.selectionAsync()
          setHideBalance(!hideBalance)
        }}
        style={styles.available}
      >
        <Txt weight="semi" size={14} color={SOFT}>
          Available
        </Txt>
        <Icon name={hideBalance ? 'eyeOff' : 'eye'} size={16} color={SOFT} />
      </Pressable>

      <View style={[styles.amount, { minHeight: Math.round(76 * 1.16) }]}>
        {hideBalance ? (
          <Txt
            weight="heavy"
            size={44}
            exact
            color={colors.white}
            accessibilityLabel="Balance hidden"
            style={{ marginTop: 18, letterSpacing: 2 }}
          >
            ••••••
          </Txt>
        ) : whole === null ? (
          <View accessible accessibilityLabel="Balance loading" style={styles.waiting}>
            {unread ? (
              <Txt size={14} color={SOFT}>
                Can’t reach Tempo. Pull to try again.
              </Txt>
            ) : (
              <Breathe style={styles.waitBar} />
            )}
          </View>
        ) : (
          <>
            <Txt
              weight="heavy"
              size={small}
              exact
              color={SOFT}
              style={{ marginTop: size * 0.16, marginRight: -2 }}
              importantForAccessibility="no"
              accessibilityElementsHidden
            >
              $
            </Txt>
            <Odometer value={whole} size={size} label={`Available, ${usd}`} color={colors.white} />
            <Txt
              weight="heavy"
              size={small}
              exact
              color="rgba(255,255,255,0.62)"
              style={{ marginTop: size * 0.395, marginLeft: -2 }}
              importantForAccessibility="no"
              accessibilityElementsHidden
            >
              {cents}
            </Txt>
          </>
        )}
      </View>

      <View style={styles.chips}>
        {fresh ? (
          <Arrival key={fresh.id} entry={fresh} />
        ) : (
          <>
            {local ? (
              <Chip>
                <Txt weight="bold" size={13} color={colors.white}>
                  {hideBalance ? '≈ ••••' : `≈ ${local}`}
                </Txt>
              </Chip>
            ) : null}
            {isTestnet ? (
              <Chip>
                <Txt weight="bold" size={13} color={colors.white}>
                  Test dollars
                </Txt>
              </Chip>
            ) : null}
          </>
        )}
      </View>
    </>
  )
}

function Chip({ children, lead }: { children: ReactNode; lead?: boolean }) {
  return <View style={[styles.chip, lead && styles.chipLead]}>{children}</View>
}

/** Money that has just landed drops into its chip: "+$40.00 from Tunde, just now". */
function Arrival({ entry }: { entry: Entry }) {
  const amount = formatUsd(BigInt(entry.amount), { sign: true })
  const rest =
    entry.kind === 'added'
      ? `${isTestnet ? 'test dollars' : 'added'}, just now`
      : `from ${isUnnamed(entry.name) ? entry.name : entry.name.split(' ')[0]}, just now`
  return (
    <Animated.View
      entering={FadeInDown.delay(900)
        .duration(520)
        .easing(Easing.bezier(0.23, 1, 0.32, 1))}
    >
      <Chip lead>
        {entry.kind === 'added' ? (
          <AddBadge size={22} />
        ) : (
          <Avatar name={entry.name} id={entry.address} size={22} />
        )}
        <Txt size={13} weight="semi" color="rgba(255,255,255,0.84)" numberOfLines={1}>
          <Txt weight="heavy" size={13} color={colors.white}>
            {amount}
          </Txt>{' '}
          {rest}
        </Txt>
      </Chip>
    </Animated.View>
  )
}

const styles = StyleSheet.create({
  field: { backgroundColor: colors.money, paddingHorizontal: 20, overflow: 'visible' },
  above: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: -1200,
    height: 1200,
    backgroundColor: TOP,
  },
  top: { flexDirection: 'row', alignItems: 'center', height: 36 },
  face: { width: 34, height: 34, borderRadius: 17, overflow: 'hidden' },
  hello: { flex: 1, textAlign: 'center', marginHorizontal: 10, letterSpacing: -0.1 },
  bell: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: GLASS,
    alignItems: 'center',
    justifyContent: 'center',
  },
  bellDot: {
    position: 'absolute',
    top: 8,
    right: 9,
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: colors.yellow,
  },
  pressed: { transform: [{ scale: 0.94 }], opacity: 0.85 },
  available: {
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 30,
  },
  amount: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'flex-start',
    marginTop: 2,
  },
  waiting: { height: 88, justifyContent: 'center', alignItems: 'center' },
  waitBar: { width: 150, height: 44, borderRadius: 14, backgroundColor: GLASS },
  chips: {
    flexDirection: 'row',
    justifyContent: 'center',
    gap: 8,
    marginTop: 10,
    minHeight: 30,
  },
  chip: {
    height: 30,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    paddingHorizontal: 12,
    borderRadius: 15,
    backgroundColor: GLASS,
  },
  chipLead: { paddingLeft: 4 },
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
})
