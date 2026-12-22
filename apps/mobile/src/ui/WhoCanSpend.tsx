import * as Haptics from 'expo-haptics'
import { router } from 'expo-router'
import { useState } from 'react'
import { Pressable, type StyleProp, StyleSheet, View, type ViewStyle } from 'react-native'
import Animated, { Easing, FadeInUp } from 'react-native-reanimated'
import type { KeyView } from '@/lib/keys-state'
import { plainProblem } from '@/lib/problem'
import { colors } from '@/lib/theme'
import { useWallet } from '@/lib/wallet'
import { Avatar } from './art'
import { Glyph } from './Glyph'
import { Icon } from './Icon'
import { ended, KeysCard } from './keys'
import { Odometer } from './Odometer'
import { Txt } from './primitives'

/**
 * Who can spend, on Home: every key that can spend this wallet's dollars, as a stack of cards. The
 * key used last sits in front with what it has left, a bar, the freeze button and when it ends;
 * the rest show their top edge behind it, and a tap brings one forward. The same as the web's
 * (apps/web/src/components/wallet/who.tsx).
 */

/** The keys that can spend right now: switched on and not ended. */
export const spenders = (given: KeyView[]) =>
  given.filter((k) => k.status === 'active' && !ended(k))

/** Ink on raspberry. */
export const ON_RASP = colors.dark
/** A step off the black: cards that are off, and the strips of keys that are off. */
const QUIET = colors.surface
const QUIET_TEXT = '#CDC7C9'

/** Raspberry mixed into black at `share`, for the cards behind the front one. */
export const rasp = (share: number) => {
  const [r, g, b] = [255, 111, 140].map((c) => Math.round(c * share))
  return `rgb(${r},${g},${b})`
}
/** How deep each card behind the front one sits: its share of raspberry, nearest first. */
const TINT = [0.46, 0.28, 0.16, 0.1]
/** Cards shown behind the front one; the rest wait behind "more keys". */
const BEHIND = 4

export const usd = (value: string | number | null | undefined) =>
  `$${Number(value ?? 0).toFixed(2)}`
/** "$25", "$12.50": a limit, without cents when it has none. */
export const limitUsd = (value: string) => usd(value).replace(/\.00$/, '')
const lastUsed = (key: KeyView) => (key.last_used_at ? Date.parse(key.last_used_at) : 0)
export const nameOf = (key: KeyView) =>
  key.kind === 'allowance' && key.holder_name ? key.holder_name : key.label
const leftLine = (key: KeyView) => (key.period === 'week' ? 'this week' : 'left today')

export const NOUN: Record<KeyView['kind'], string> = {
  agent: 'AI agent',
  allowance: 'Family',
  card: 'Card',
}

export function WhoCanSpend({ style }: { style?: StyleProp<ViewStyle> }) {
  const { keys } = useWallet()
  if (!keys.available || keys.status === 'unavailable') return null
  const ready = keys.status === 'ready'
  const rows = ready ? keys.given.filter((k) => k.status !== 'revoked' && !ended(k)) : []
  const gone = ready && keys.given.some((k) => k.status === 'revoked' || ended(k))

  return (
    <View style={style}>
      <View style={styles.head}>
        <Txt weight="heavy" size={22} style={styles.title} accessibilityRole="header">
          Who can spend
        </Txt>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Add someone who can spend"
          onPress={() => {
            void Haptics.selectionAsync()
            router.push('/keys')
          }}
          style={({ pressed }) => [styles.add, pressed && styles.pressed]}
        >
          <Txt weight="bold" size={15}>
            Add
          </Txt>
          <View style={styles.addCap}>
            <Icon name="plus" size={18} color={ON_RASP} strokeWidth={2.4} />
          </View>
        </Pressable>
      </View>

      {keys.approvals.length ? <KeysCard /> : null}

      {!ready ? <Locked /> : rows.length === 0 ? <Invite /> : <KeyStack rows={rows} />}

      {gone ? <MoreLink label="Ended and removed keys" /> : null}
    </View>
  )
}

function MoreLink({ label }: { label: string }) {
  return (
    <Pressable
      accessibilityRole="link"
      onPress={() => router.push('/keys')}
      hitSlop={8}
      style={({ pressed }) => [styles.more, pressed && { opacity: 0.6 }]}
    >
      <Txt weight="medium" size={14} color={QUIET_TEXT}>
        {label}
      </Txt>
      <Icon name="chevron" size={14} color={QUIET_TEXT} />
    </Pressable>
  )
}

/** While the list loads, its outline; if it couldn't be read, one tap to open it with Face ID. */
function Locked() {
  const { keys } = useWallet()
  const [problem, setProblem] = useState<string | null>(null)
  const opening = keys.status === 'signing-in'
  return (
    <View style={{ marginTop: 6 }}>
      <View importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
        {[0.62, 0.48, 0.56].map((w) => (
          <View key={w} style={styles.ghost}>
            <View style={styles.ghostRing} />
            <View style={[styles.ghostBar, { width: `${w * 80}%` }]} />
          </View>
        ))}
      </View>
      {/* Loading takes no Face ID: the button is only for when the list couldn't be read. */}
      {keys.status === 'loading' ? null : (
        <Pressable
          accessibilityRole="button"
          disabled={opening}
          onPress={() => {
            setProblem(null)
            void Haptics.selectionAsync()
            keys
              .signIn()
              .catch((error) => setProblem(plainProblem(error, 'They didn’t open. Try again.')))
          }}
          style={({ pressed }) => [
            styles.show,
            opening && { opacity: 0.7 },
            pressed && styles.pressed,
          ]}
        >
          <Icon name="face" size={18} color={ON_RASP} />
          <Txt weight="bold" size={15} color={ON_RASP}>
            {opening ? 'Opening…' : 'Show who can spend'}
          </Txt>
        </Pressable>
      )}
      {problem ? (
        <Txt size={13} weight="medium" color={colors.danger} style={{ marginTop: 8 }}>
          {problem}
        </Txt>
      ) : null}
    </View>
  )
}

/** The ways to start, behind the AI agent: each opens its own sheet. */
const INVITES = [
  {
    kind: 'card',
    name: 'A Ren Card',
    example: 'Like $100 a day',
    label: 'Link a Ren Card, with a limit like $100 a day',
    go: '/keys/card',
  },
  {
    kind: 'allowance',
    name: 'Your family',
    example: 'Like $40 a week',
    label: 'Give your family an allowance, like $40 a week',
    go: '/keys/allowance',
  },
] as const

/**
 * No keys yet: the stack's shape with the three ways to start. A card and your family show their
 * top edge; an AI agent sits in front as a key you could give, its limit picked right on it.
 */
function Invite() {
  return (
    <View style={styles.stack}>
      {INVITES.map((invite, i) => (
        <View
          key={invite.kind}
          style={[styles.strip, { backgroundColor: rasp(i === 0 ? 0.28 : 0.46) }]}
        >
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={invite.label}
            onPress={() => {
              void Haptics.selectionAsync()
              router.push(invite.go)
            }}
            style={({ pressed }) => [styles.pick, pressed && { opacity: 0.75 }]}
          >
            <View style={[styles.disc, { backgroundColor: 'rgba(255,255,255,0.08)' }]}>
              <Glyph
                name={invite.kind === 'card' ? 'card' : 'person'}
                size={16}
                color={colors.ink}
                wash={0.3}
              />
            </View>
            <Txt weight="semi" size={15} numberOfLines={1} style={{ flex: 1 }}>
              {invite.name}
            </Txt>
            <Txt weight="medium" size={12} color="rgba(255,255,255,0.6)">
              {invite.example}
            </Txt>
            <View style={styles.plus}>
              <Icon name="plus" size={14} color={ON_RASP} strokeWidth={2.6} />
            </View>
          </Pressable>
        </View>
      ))}
      <AgentInvite />
    </View>
  )
}

/** Daily limits to pick from on the AI agent card. The pick carries into the agent's sheet. */
const AGENT_LIMITS = ['10', '25', '50', '100'] as const

/**
 * The front of the empty stack: what an AI agent's key would look like, as a raspberry card with
 * its daily limit picked right here. No explaining; the amount and one button say it.
 */
function AgentInvite() {
  const [limit, setLimit] = useState<string>('25')
  return (
    <Animated.View entering={FadeInUp.duration(420)} style={styles.front}>
      <View style={styles.frontHead}>
        <View style={[styles.disc, styles.discBig, { backgroundColor: ON_RASP }]}>
          <Glyph name="agent" size={22} color={colors.coral} wash={0.3} />
        </View>
        <Txt weight="bold" size={17} color={ON_RASP} style={{ flex: 1 }}>
          An AI agent
        </Txt>
      </View>
      <View style={styles.agentAmount}>
        <Txt weight="heavy" size={56} exact color={ON_RASP} style={styles.amount}>
          $
        </Txt>
        <Odometer value={limit} size={56} label={`$${limit} a day`} color={ON_RASP} delay={0} />
        <Txt weight="semi" size={17} color="rgba(26,7,16,0.6)" style={{ marginLeft: 8 }}>
          a day
        </Txt>
      </View>
      <View style={styles.limits}>
        {AGENT_LIMITS.map((value) => {
          const on = value === limit
          return (
            <Pressable
              key={value}
              accessibilityRole="button"
              accessibilityState={{ selected: on }}
              accessibilityLabel={`$${value} a day`}
              onPress={() => {
                void Haptics.selectionAsync()
                setLimit(value)
              }}
              style={({ pressed }) => [
                styles.limit,
                on && styles.limitOn,
                pressed && styles.frontPressed,
              ]}
            >
              <Txt weight="bold" size={15} color={on ? colors.coral : ON_RASP}>
                ${value}
              </Txt>
            </Pressable>
          )
        })}
      </View>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Give an AI agent a key with a limit of $${limit} a day`}
        onPress={() => {
          void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light)
          router.push({ pathname: '/keys/agent', params: { limit } })
        }}
        style={({ pressed }) => [styles.agentGo, pressed && styles.frontPressed]}
      >
        <Txt weight="bold" size={16} color={colors.coral}>
          Give it a key
        </Txt>
        <Icon name="arrow" size={18} color={colors.coral} strokeWidth={2.4} />
      </Pressable>
    </Animated.View>
  )
}

function KeyStack({ rows }: { rows: KeyView[] }) {
  const [chosen, setChosen] = useState<string | null>(null)
  const live = spenders(rows).sort((a, b) => lastUsed(b) - lastUsed(a))
  const front = rows.find((k) => k.id === chosen) ?? live[0] ?? rows[0]
  if (!front) return null
  const rest = rows.filter((k) => k.id !== front.id)
  // Nearest the front: the live keys used most lately. Furthest: frozen and waiting ones.
  const near = rest
    .filter((k) => k.status === 'active')
    .sort((a, b) => lastUsed(b) - lastUsed(a) || Number(b.remaining) - Number(a.remaining))
  const off = rest.filter((k) => k.status !== 'active')
  const behind = [...near, ...off].slice(0, BEHIND)
  const hidden = rest.length - behind.length
  const strips = behind.reverse()

  return (
    <>
      <View style={styles.stack}>
        {strips.map((key, i) => (
          <Strip
            key={key.id}
            spender={key}
            depth={strips.length - 1 - i}
            onPick={() => {
              void Haptics.selectionAsync()
              setChosen(key.id)
            }}
          />
        ))}
        <Animated.View
          key={front.id}
          entering={FadeInUp.duration(420).easing(Easing.bezier(0.23, 1, 0.32, 1))}
        >
          <FrontCard spender={front} />
        </Animated.View>
      </View>
      {hidden > 0 ? <MoreLink label={`${hidden} more ${hidden === 1 ? 'key' : 'keys'}`} /> : null}
    </>
  )
}

export function Face({
  spender: key,
  size,
  place,
}: {
  spender: KeyView
  size: number
  place: 'front' | 'strip' | 'off'
}) {
  if (key.kind === 'allowance')
    return <Avatar name={nameOf(key)} id={key.holder ?? key.id} size={size} />
  return (
    <View
      style={{
        width: size,
        height: size,
        borderRadius: size / 2,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor:
          place === 'front' ? ON_RASP : place === 'strip' ? 'rgba(255,255,255,0.08)' : '#1A1819',
      }}
    >
      <Glyph
        name={key.kind === 'agent' ? 'agent' : 'card'}
        size={Math.round(size * 0.52)}
        color={place === 'front' ? colors.coral : place === 'strip' ? colors.ink : colors.muted}
        wash={0.3}
      />
    </View>
  )
}

/** A card behind the front one: its top edge, with who it is and what it has left. */
function Strip({
  spender: key,
  depth,
  onPick,
}: {
  spender: KeyView
  depth: number
  onPick: () => void
}) {
  const on = key.status === 'active'
  const name = nameOf(key)
  const frozen = key.status === 'frozen'
  return (
    <View style={[styles.strip, { backgroundColor: on ? rasp(TINT[depth] ?? 0.1) : QUIET }]}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${name}: ${on ? `${usd(key.remaining)} ${leftLine(key)}` : frozen ? 'frozen' : 'not on yet'}. Show in front`}
        onPress={onPick}
        style={({ pressed }) => [styles.pick, pressed && { opacity: 0.75 }]}
      >
        <Face spender={key} size={30} place={on ? 'strip' : 'off'} />
        <Txt
          weight="semi"
          size={15}
          color={on ? colors.ink : QUIET_TEXT}
          numberOfLines={1}
          style={{ flex: 1 }}
        >
          {name}
        </Txt>
        {on ? (
          <Txt weight="medium" size={12} color="rgba(255,255,255,0.74)">
            <Txt weight="bold" size={15}>
              {usd(key.remaining)}
            </Txt>{' '}
            {leftLine(key)}
          </Txt>
        ) : (
          <View style={styles.chip}>
            {frozen ? <Icon name="snow" size={12} color={QUIET_TEXT} /> : null}
            <Txt weight="medium" size={12} color={QUIET_TEXT}>
              {frozen ? 'Frozen' : 'Not on yet'}
            </Txt>
          </View>
        )}
      </Pressable>
    </View>
  )
}

/** The key in front: what it has left of its limit, the button that freezes it, when it ends. */
function FrontCard({ spender: key }: { spender: KeyView }) {
  const { keys } = useWallet()
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const on = key.status === 'active'
  const frozen = key.status === 'frozen'
  const name = nameOf(key)
  const limit = Number(key.limit)
  const fill =
    on && key.remaining !== null && limit > 0 ? Math.min(1, Number(key.remaining) / limit) : 0
  const asks = Number(key.rules?.approve_above ?? 0)
  const sub =
    key.kind === 'agent' && asks > 0
      ? `${NOUN[key.kind]} · asks above ${limitUsd(key.rules?.approve_above ?? '0')}`
      : `${NOUN[key.kind]} · ${limitUsd(key.limit)} a ${key.period}`
  const ends = new Date(key.expires_at).toLocaleDateString([], { month: 'short', day: 'numeric' })
  const text = on ? ON_RASP : colors.ink
  const soft = on ? 'rgba(30,26,28,0.78)' : colors.muted

  const toggle = async () => {
    setBusy(true)
    setProblem(null)
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light)
    try {
      await (on ? keys.freeze(key) : keys.unfreeze(key))
    } catch (error) {
      setProblem(plainProblem(error, 'It didn’t go through. Nothing changed.'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${name}. ${on ? `${usd(key.remaining)} left of ${limitUsd(key.limit)} ${key.period === 'week' ? 'this week' : 'today'}` : frozen ? 'Frozen' : 'Not on yet'}. Open`}
      onPress={() => router.push({ pathname: '/keys/[id]', params: { id: key.id } })}
      style={({ pressed }) => [
        styles.front,
        !on && styles.frontOff,
        pressed && styles.frontPressed,
      ]}
    >
      <View style={styles.frontHead}>
        <Face spender={key} size={42} place={on ? 'front' : 'off'} />
        <View style={{ flex: 1 }}>
          <Txt weight="bold" size={17} color={text} numberOfLines={1}>
            {name}
          </Txt>
          <Txt weight="medium" size={13} color={soft} numberOfLines={1}>
            {sub}
          </Txt>
        </View>
        {on || frozen ? (
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ selected: frozen, disabled: busy }}
            accessibilityLabel={frozen ? `Unfreeze ${name}` : `Freeze ${name}`}
            disabled={busy}
            hitSlop={6}
            onPress={() => void toggle()}
            style={({ pressed }) => [
              styles.freeze,
              !on && styles.freezeOff,
              busy && { opacity: 0.5 },
              pressed && styles.pressed,
            ]}
          >
            <Icon name="snow" size={18} color={on ? ON_RASP : colors.coral} strokeWidth={2.2} />
          </Pressable>
        ) : null}
      </View>

      {on ? (
        <>
          <View style={styles.amountRow}>
            <Txt weight="heavy" size={44} exact color={text} style={styles.amount}>
              {usd(key.remaining)}
            </Txt>
            <Txt weight="medium" size={14} color={soft}>
              left of {limitUsd(key.limit)} {key.period === 'week' ? 'this week' : 'today'}
            </Txt>
          </View>
          <View style={styles.bar}>
            <View style={[styles.barFill, { width: `${Math.round(fill * 1000) / 10}%` }]} />
          </View>
        </>
      ) : (
        <View style={[styles.amountRow, { flexWrap: 'wrap' }]}>
          <Txt weight="heavy" size={28} exact color={text} style={{ letterSpacing: -0.8 }}>
            {frozen ? 'Frozen' : 'Not on yet'}
          </Txt>
          <Txt weight="medium" size={14} color={soft}>
            {frozen
              ? 'Nothing leaves until you unfreeze it'
              : key.holder
                ? 'Open it to switch it on'
                : 'Waiting for them to accept'}
          </Txt>
        </View>
      )}

      <View style={styles.foot}>
        <Icon name="lock" size={13} color={soft} />
        <Txt weight="medium" size={12} color={soft} style={{ flex: 1 }} numberOfLines={1}>
          Set on Tempo. {key.kind === 'card' ? 'It can’t' : 'They can’t'} raise it.
        </Txt>
        <Txt weight="medium" size={12} color={soft}>
          Ends {ends}
        </Txt>
      </View>
      {problem ? (
        <Txt weight="medium" size={13} color={text} style={{ marginTop: 10 }}>
          {problem}
        </Txt>
      ) : null}
    </Pressable>
  )
}

const styles = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 16 },
  title: { letterSpacing: -0.4 },
  add: {
    height: 44,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingLeft: 16,
    paddingRight: 5,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.14)',
  },
  addCap: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.coral,
  },
  pressed: { transform: [{ scale: 0.96 }] },
  ghost: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 8 },
  ghostRing: { width: 54, height: 54, borderRadius: 27, borderWidth: 3, borderColor: '#1D1B1C' },
  ghostBar: { height: 12, borderRadius: 6, backgroundColor: '#1A1819' },
  show: {
    alignSelf: 'flex-start',
    height: 48,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 12,
    paddingHorizontal: 20,
    borderRadius: 24,
    backgroundColor: colors.coral,
  },
  more: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 4, paddingVertical: 8 },
  stack: { marginTop: 14 },
  strip: { height: 68, marginBottom: -24, borderTopLeftRadius: 24, borderTopRightRadius: 24 },
  pick: { height: 44, flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 16 },
  chip: {
    height: 26,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    borderRadius: 13,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: 'rgba(255,255,255,0.3)',
  },
  front: {
    paddingVertical: 16,
    paddingHorizontal: 18,
    borderRadius: 26,
    backgroundColor: colors.coral,
  },
  frontOff: { borderWidth: 1, borderColor: 'rgba(255,255,255,0.1)', backgroundColor: QUIET },
  frontPressed: { transform: [{ scale: 0.985 }] },
  disc: { width: 30, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center' },
  discBig: { width: 42, height: 42, borderRadius: 21 },
  plus: {
    width: 24,
    height: 24,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.coral,
  },
  agentAmount: { flexDirection: 'row', alignItems: 'baseline', marginTop: 18 },
  limits: { flexDirection: 'row', gap: 6, marginTop: 16 },
  limit: {
    flex: 1,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(26,7,16,0.1)',
  },
  limitOn: { backgroundColor: ON_RASP },
  agentGo: {
    height: 54,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    marginTop: 10,
    borderRadius: 27,
    backgroundColor: ON_RASP,
  },
  frontHead: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  freeze: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(26,7,16,0.12)',
  },
  freezeOff: { backgroundColor: rasp(0.18) },
  amountRow: { flexDirection: 'row', alignItems: 'baseline', gap: 8, marginTop: 14 },
  amount: { letterSpacing: -2 },
  bar: {
    height: 8,
    marginTop: 12,
    borderRadius: 4,
    overflow: 'hidden',
    backgroundColor: 'rgba(26,7,16,0.18)',
  },
  barFill: { height: 8, borderRadius: 4, backgroundColor: ON_RASP },
  foot: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 12 },
})
