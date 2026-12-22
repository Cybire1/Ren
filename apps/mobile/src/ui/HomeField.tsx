import * as Haptics from 'expo-haptics'
import { router } from 'expo-router'
import { Pressable, StyleSheet, View } from 'react-native'
import Animated, { Easing, FadeInDown } from 'react-native-reanimated'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import Svg, { Circle } from 'react-native-svg'
import { isTestnet } from '@/lib/config'
import { baseToNumber, type DisplayCurrency, formatLocal, formatUsd } from '@/lib/money'
import { usePrefs } from '@/lib/prefs'
import { colors } from '@/lib/theme'
import { type Entry, isUnnamed, useWallet } from '@/lib/wallet'
import { AddBadge, Avatar, Reni } from './art'
import { Icon, type IconName } from './Icon'
import { Breathe } from './motion'
import { Odometer } from './Odometer'
import { Txt } from './primitives'
import { spenders } from './WhoCanSpend'

/**
 * The raspberry field's shades, still used by the screens drawn on a field (ScreenField, Doors): a
 * touch lighter at the top, a touch deeper where the sheet meets it, and a soft raspberry glow.
 */
export const TOP = '#8C1244'
export const DEEP = '#620B2E'
export const GLOW = '#E0457A'
export const GLOW_EDGE = '#C2185B'
/** Glass on raspberry: the chips, the bell and the action buttons. */
export const GLASS = 'rgba(255,255,255,0.14)'
export const SOFT = 'rgba(255,255,255,0.72)'
/** How far a black sheet rides up over a field (ScreenField). */
export const FIELD_OVERLAP = 34

/** The vault card's ground, a step off the black. */
const VAULT = colors.surface
/** The rings of the vault door, centred on Reni (15 points under the card's top, 65 in from its right). */
const RINGS = [52, 84, 116, 148, 180, 212, 244, 276]

/** The amount's size: big while the figures allow, smaller as the balance grows so Reni keeps his room. */
const amountSize = (figures: number) =>
  figures <= 3 ? 58 : figures === 4 ? 52 : figures === 5 ? 44 : figures <= 7 ? 36 : 30

type Action = { label: string; icon: IconName; hint: string; go: () => void; primary?: boolean }

const actions: Action[] = [
  {
    label: 'Pay',
    icon: 'scan',
    hint: 'Pay: scan a code',
    go: () => router.push('/scan'),
    primary: true,
  },
  { label: 'Send', icon: 'send', hint: 'Send money', go: () => router.push('/send') },
  { label: 'Request', icon: 'receive', hint: 'Request money', go: () => router.push('/request') },
  { label: 'Add money', icon: 'plus', hint: 'Add money', go: () => router.push('/add-money') },
]

/**
 * The top of Home: the balance on one dark card drawn like a vault door, a small Reni in dusk
 * rose holding the key at its edge, and how much your keys could still spend today. Under it,
 * the four things you do with your money as tiles: Pay is the one light tile. "Who can spend"
 * follows (ui/WhoCanSpend.tsx).
 */
export function HomeField({
  balance,
  currency,
  fresh,
  unread = false,
}: {
  balance: bigint | null
  currency: DisplayCurrency
  /** Money in from the last two minutes, shown on the card for a moment. */
  fresh: Entry | null
  /** The balance couldn't be read: with none known yet, the card says so instead of waiting. */
  unread?: boolean
}) {
  const insets = useSafeAreaInsets()
  const { hideBalance } = usePrefs()
  return (
    <View style={[styles.top, { paddingTop: insets.top + 30 }]}>
      <View style={styles.vault} accessibilityLabel="Your balance">
        <View style={styles.rings} pointerEvents="none">
          <Svg width={600} height={600} viewBox="0 0 600 600" style={styles.ringsArt}>
            {RINGS.map((r) => (
              <Circle
                key={r}
                cx={300}
                cy={300}
                r={r}
                fill="none"
                stroke="rgba(255,255,255,0.07)"
                strokeWidth={1.2}
              />
            ))}
          </Svg>
        </View>
        <View style={styles.reni} pointerEvents="none">
          <Reni pose="keyQuiet" size={96} />
        </View>
        <Amount balance={balance} currency={currency} unread={unread} />
        <View style={styles.foot}>
          {fresh && !hideBalance ? <Landed key={fresh.id} entry={fresh} /> : <Gate />}
        </View>
      </View>

      <View style={styles.tiles}>
        {actions.map((a) => (
          <Pressable
            key={a.label}
            accessibilityRole="button"
            accessibilityLabel={a.hint}
            onPress={() => {
              void Haptics.selectionAsync()
              a.go()
            }}
            style={({ pressed }) => [
              styles.tile,
              a.primary && styles.tilePay,
              pressed && styles.pressed,
            ]}
          >
            <Icon name={a.icon} size={24} color={a.primary ? colors.dark : colors.ink} />
            <Txt
              weight={a.primary ? 'bold' : 'semi'}
              size={13}
              color={a.primary ? colors.dark : colors.ink}
              numberOfLines={1}
            >
              {a.label}
            </Txt>
          </Pressable>
        ))}
      </View>
    </View>
  )
}

/** "$1,284.50": dollars with thousands marks, for the gate. */
const dollarsOf = (n: number) => {
  const [whole, cents] = n.toFixed(2).split('.')
  return `$${(whole ?? '0').replace(/\B(?=(\d{3})+(?!\d))/g, ',')}.${cents}`
}

/**
 * How much could leave today: what every live key has left, added up. Your own passkey isn't in
 * it: everything else needs your Face ID. Until the passkey opens the keys, one tap shows it.
 */
function Gate() {
  const { keys } = useWallet()
  if (!keys.available || keys.status === 'unavailable' || keys.status === 'loading') return null
  if (keys.status !== 'ready') {
    const opening = keys.status === 'signing-in'
    return (
      <Pressable
        accessibilityRole="button"
        disabled={opening}
        onPress={() => {
          void Haptics.selectionAsync()
          keys.signIn().catch(() => undefined)
        }}
        style={({ pressed }) => [styles.pill, styles.pillQuiet, pressed && styles.pressed]}
      >
        <Icon name="face" size={15} color={colors.ink} />
        <Txt weight="semi" size={13}>
          {opening ? 'Opening…' : 'See what can leave today'}
        </Txt>
      </Pressable>
    )
  }
  const live = spenders(keys.given)
  if (live.length === 0)
    return (
      <View style={styles.pill}>
        <Icon name="lock" size={14} color={colors.dark} strokeWidth={2.2} />
        <Txt weight="semi" size={13} color={colors.dark}>
          Nothing leaves without you
        </Txt>
      </View>
    )
  const total = live.reduce((sum, k) => sum + Number(k.remaining ?? 0), 0)
  return (
    <View style={styles.pill} accessible accessibilityLabel={`${dollarsOf(total)} can leave today`}>
      <Icon name="lock" size={14} color={colors.dark} strokeWidth={2.2} />
      <Txt weight="medium" size={13} color={colors.dark}>
        <Txt weight="heavy" size={13} color={colors.dark}>
          {dollarsOf(total)}
        </Txt>{' '}
        can leave today
      </Txt>
    </View>
  )
}

/** Money that has just landed drops in where the gate sits: "+$40.00 from Tunde, just now". */
function Landed({ entry }: { entry: Entry }) {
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
      style={[styles.pill, styles.pillQuiet, styles.pillLanded]}
    >
      {entry.kind === 'added' ? (
        <AddBadge size={22} />
      ) : (
        <Avatar name={entry.name} id={entry.address} size={22} />
      )}
      <Txt size={13} weight="medium" numberOfLines={1} style={{ flexShrink: 1 }}>
        <Txt weight="heavy" size={13}>
          {amount}
        </Txt>{' '}
        {rest}
      </Txt>
    </Animated.View>
  )
}

/** "Balance" (tap to hide it), then the amount. */
function Amount({
  balance,
  currency,
  unread,
}: {
  balance: bigint | null
  currency: DisplayCurrency
  unread: boolean
}) {
  const { hideBalance, setHideBalance } = usePrefs()
  const usd = balance === null ? null : formatUsd(balance)
  const point = usd ? usd.lastIndexOf('.') : -1
  const whole = usd === null ? null : usd.slice(1, point)
  const cents = usd === null ? '' : usd.slice(point)
  const size = amountSize(whole?.replace(/\D/g, '').length ?? 1)
  const line = Math.round(size * 1.16)
  const small = Math.round(size * 0.46)
  const local =
    balance !== null && currency !== 'USD' ? formatLocal(baseToNumber(balance), currency) : null

  return (
    <>
      <View style={styles.label}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={hideBalance ? 'Show balance' : 'Hide balance'}
          hitSlop={8}
          onPress={() => {
            void Haptics.selectionAsync()
            setHideBalance(!hideBalance)
          }}
          style={styles.eye}
        >
          <Txt weight="medium" size={13} color={colors.muted}>
            Balance
          </Txt>
          <Icon name={hideBalance ? 'eyeOff' : 'eye'} size={15} color={colors.muted} />
        </Pressable>
        {local ? (
          <Txt weight="medium" size={13} color={colors.muted}>
            ≈ {hideBalance ? '••••' : local}
          </Txt>
        ) : null}
        {isTestnet ? (
          <Txt weight="medium" size={13} color={colors.muted}>
            Test dollars
          </Txt>
        ) : null}
      </View>

      <View style={[styles.amount, { minHeight: line }]}>
        {hideBalance ? (
          <Txt
            weight="heavy"
            size={36}
            exact
            accessibilityLabel="Balance hidden"
            style={{ letterSpacing: 4 }}
          >
            ••••••
          </Txt>
        ) : whole === null ? (
          <View accessible accessibilityLabel="Balance loading" style={styles.waiting}>
            {unread ? (
              <Txt size={14} weight="medium" color={colors.muted} style={{ maxWidth: 200 }}>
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
              size={size}
              exact
              style={{ lineHeight: line, height: line, marginRight: size * 0.01 }}
              importantForAccessibility="no"
              accessibilityElementsHidden
            >
              $
            </Txt>
            <Odometer value={whole} size={size} label={`Balance, ${usd}`} color={colors.ink} />
            <Txt
              weight="heavy"
              size={small}
              exact
              color={colors.muted}
              style={{ marginTop: Math.round(size * 0.395), marginLeft: Math.round(size * 0.02) }}
              importantForAccessibility="no"
              accessibilityElementsHidden
            >
              {cents}
            </Txt>
          </>
        )}
      </View>
    </>
  )
}

const styles = StyleSheet.create({
  top: { paddingHorizontal: 20, gap: 14 },
  vault: {
    minHeight: 156,
    paddingTop: 20,
    paddingHorizontal: 22,
    paddingBottom: 18,
    borderRadius: 32,
    backgroundColor: VAULT,
  },
  rings: { ...StyleSheet.absoluteFillObject, borderRadius: 32, overflow: 'hidden' },
  ringsArt: { position: 'absolute', top: -285, right: -235 },
  reni: { position: 'absolute', top: -33, right: 17 },
  label: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  eye: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  amount: { flexDirection: 'row', alignItems: 'flex-start', marginTop: 6 },
  waiting: { height: 60, justifyContent: 'center' },
  waitBar: { width: 144, height: 44, borderRadius: 14, backgroundColor: 'rgba(255,255,255,0.08)' },
  foot: { flexDirection: 'row', marginTop: 'auto', paddingTop: 14 },
  pill: {
    height: 34,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    paddingLeft: 11,
    paddingRight: 14,
    borderRadius: 17,
    backgroundColor: colors.coral,
  },
  pillQuiet: { backgroundColor: 'rgba(255,255,255,0.08)' },
  pillLanded: { paddingLeft: 6, maxWidth: '100%' },
  tiles: { flexDirection: 'row', gap: 8 },
  tile: {
    flex: 1,
    height: 76,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingHorizontal: 4,
    borderRadius: 24,
    backgroundColor: VAULT,
  },
  tilePay: { backgroundColor: colors.ink },
  pressed: { transform: [{ scale: 0.96 }], opacity: 0.9 },
})
