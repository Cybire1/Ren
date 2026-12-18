import * as Clipboard from 'expo-clipboard'
import * as Haptics from 'expo-haptics'
import { router } from 'expo-router'
import { useState } from 'react'
import { type ColorValue, Pressable, StyleSheet, TextInput, View } from 'react-native'
import type { KeyPaymentView, KeyView } from '@/lib/keys-state'
import { colors, fonts } from '@/lib/theme'
import { useWallet } from '@/lib/wallet'
import { Avatar, Reni } from './art'
import { Glyph } from './Glyph'
import { Icon, type IconName } from './Icon'
import { PillButton, Sticker, Txt } from './primitives'

/**
 * Keys on the phone (lib/keys-state.ts): the pieces the Keys screens share. Agents are ink like the
 * private balance, people are green like money at rest, and anything waiting on you is watermelon.
 */

export const dollars = (value: string | null | undefined) => `$${Number(value ?? 0).toFixed(2)}`
export const shortDate = (iso: string) =>
  new Date(iso).toLocaleDateString([], { day: 'numeric', month: 'short' })
export const ended = (key: KeyView) =>
  key.status === 'expired' || Date.parse(key.expires_at) < Date.now()
export const shortAddress = (address: string) => `${address.slice(0, 6)}…${address.slice(-4)}`

export const KIND: Record<KeyView['kind'], { icon: IconName; noun: string; fill: ColorValue }> = {
  agent: { icon: 'terminal', noun: 'Agent', fill: colors.fill },
  allowance: { icon: 'user', noun: 'Allowance', fill: colors.teal },
  card: { icon: 'card', noun: 'Card', fill: colors.coral },
}

export function meter(key: KeyView): number {
  if (key.remaining === null) return 0
  const limit = Number(key.limit)
  return limit > 0 ? Math.max(0, Math.min(1, Number(key.remaining) / limit)) : 0
}

export function standing(key: KeyView): string {
  if (key.status === 'revoked') return 'Removed'
  if (ended(key)) return `Ended ${shortDate(key.expires_at)}`
  if (key.status === 'frozen') return 'Frozen: it can’t spend'
  if (key.status === 'pending')
    return key.kind === 'allowance'
      ? key.holder
        ? `${key.holder_name ?? 'They'} accepted. Switch it on`
        : 'Waiting for them to open your link'
      : 'Not on Tempo yet'
  const left =
    key.remaining === null
      ? ''
      : `${dollars(key.remaining)} left ${key.period === 'week' ? 'this week' : 'today'} · `
  return `${left}until ${shortDate(key.expires_at)}`
}

/** Keys on Home: a payment an agent is waiting on comes first; otherwise who can spend. */
export function KeysCard() {
  const { keys } = useWallet()
  if (!keys.available) return null
  const waiting = keys.approvals[0]
  if (waiting)
    return (
      <Sticker
        onPress={() => router.push('/keys')}
        fill={colors.coralSoft}
        radius={26}
        style={{ marginTop: 12 }}
      >
        <View style={styles.cardRow}>
          <View style={[styles.cardIcon, { backgroundColor: colors.coral }]}>
            <Icon name="bell" size={18} color={colors.white} />
          </View>
          <View style={{ flex: 1 }}>
            <Txt weight="heavy" size={11} color={colors.coralDeep} style={styles.kicker}>
              {(waiting.key.label ?? 'An agent').toUpperCase()} ASKS
            </Txt>
            <Txt weight="bold" size={17}>
              Pay {dollars(waiting.amount)}?
            </Txt>
            <Txt size={12} color={colors.muted} numberOfLines={1}>
              {waiting.origin
                ? new URL(waiting.origin).host
                : (waiting.description ?? shortAddress(waiting.to))}
            </Txt>
          </View>
          <View style={styles.answer}>
            <Txt weight="bold" size={14} color={colors.white}>
              {keys.approvals.length > 1 ? `${keys.approvals.length} waiting` : 'Answer'}
            </Txt>
          </View>
        </View>
      </Sticker>
    )
  const live = keys.given.filter((k) => k.status === 'active' && !ended(k))
  const agents = live.filter((k) => k.kind === 'agent').length
  const people = live.filter((k) => k.kind === 'allowance').length
  const summary =
    keys.status !== 'ready'
      ? 'For agents and people'
      : agents + people === 0
        ? 'None yet: only your passkey can spend'
        : [
            agents ? `${agents} agent${agents === 1 ? '' : 's'}` : '',
            people ? `${people} allowance${people === 1 ? '' : 's'}` : '',
          ]
            .filter(Boolean)
            .join(' · ')
  return (
    <Sticker
      onPress={() => router.push('/keys')}
      fill={colors.card}
      radius={26}
      style={{ marginTop: 12 }}
    >
      <View style={styles.cardRow}>
        <View style={[styles.cardIcon, { backgroundColor: colors.sand }]}>
          <Icon name="lock" size={18} />
        </View>
        <View style={{ flex: 1 }}>
          <Txt weight="heavy" size={11} color={colors.muted} style={styles.kicker}>
            KEYS
          </Txt>
          <Txt weight="bold" size={17}>
            Who can spend
          </Txt>
          <Txt size={12} color={colors.muted} numberOfLines={1}>
            {summary}
          </Txt>
        </View>
        <View style={styles.go}>
          <Icon name="arrow" size={18} />
        </View>
      </View>
    </Sticker>
  )
}

export function KeyRow({
  keyView: key,
  received,
  last,
}: {
  keyView: KeyView
  received?: boolean
  last?: boolean
}) {
  const kind = KIND[key.kind]
  const off = key.status !== 'active' || ended(key)
  return (
    <Pressable
      onPress={() => router.push({ pathname: '/keys/[id]', params: { id: key.id } })}
      style={({ pressed }) => [
        styles.row,
        !last && styles.rowRule,
        off && { opacity: 0.6 },
        pressed && { opacity: 0.5 },
      ]}
      accessibilityRole="button"
      accessibilityLabel={`${key.label}. ${standing(key)}`}
    >
      <View style={[styles.badge, { backgroundColor: kind.fill }]}>
        <Icon
          name={key.status === 'frozen' ? 'snow' : kind.icon}
          size={18}
          color={key.kind === 'agent' ? colors.glow : colors.white}
        />
      </View>
      <View style={{ flex: 1, gap: 2 }}>
        <Txt weight="bold" size={15} numberOfLines={1}>
          {received ? `From ${shortAddress(key.owner)}` : key.label}
        </Txt>
        <Txt size={12} color={colors.muted} numberOfLines={1}>
          {standing(key)}
        </Txt>
        {key.status === 'active' && !ended(key) && key.remaining !== null ? (
          <Meter value={meter(key)} />
        ) : null}
      </View>
      {key.status === 'pending' && key.kind === 'allowance' && key.holder && !received ? (
        <View style={[styles.chip, { backgroundColor: colors.coral }]}>
          <Txt weight="bold" size={12} color={colors.white}>
            Switch on
          </Txt>
        </View>
      ) : key.status === 'frozen' ? (
        <View style={[styles.chip, { backgroundColor: colors.fill }]}>
          <Txt weight="bold" size={12} color={colors.white}>
            Frozen
          </Txt>
        </View>
      ) : (
        <View style={{ alignItems: 'flex-end' }}>
          <Txt weight="heavy" size={15}>
            {dollars(key.limit)}
          </Txt>
          <Txt size={12} color={colors.muted}>
            a {key.period}
          </Txt>
        </View>
      )}
    </Pressable>
  )
}

/**
 * One key, led by what it has left: the amount left this day or week, a bar of it against the
 * limit, and the limit and end date under the bar. A key that can't spend says why instead.
 */
export function KeyCard({ keyView: key }: { keyView: KeyView }) {
  const off = key.status !== 'active' || ended(key)
  const left = !off && key.remaining !== null
  const kindLine = `${KIND[key.kind].noun} · until ${shortDate(key.expires_at)}`
  return (
    <Pressable
      onPress={() => router.push({ pathname: '/keys/[id]', params: { id: key.id } })}
      style={({ pressed }) => [
        card.box,
        off && { opacity: 0.7 },
        pressed && { transform: [{ scale: 0.98 }] },
      ]}
      accessibilityRole="button"
      accessibilityLabel={`${key.label}. ${standing(key)}`}
    >
      <View style={card.top}>
        <KeyDisc k={key} />
        <View style={{ flex: 1 }}>
          <Txt weight="bold" size={15} numberOfLines={1}>
            {key.label}
          </Txt>
          <Txt size={13} color={colors.muted} numberOfLines={1}>
            {kindLine}
          </Txt>
        </View>
        {key.status === 'pending' && key.kind === 'allowance' && key.holder ? (
          <View style={[styles.chip, { backgroundColor: colors.coral }]}>
            <Txt weight="bold" size={12} color={colors.dark}>
              Switch on
            </Txt>
          </View>
        ) : key.status === 'frozen' ? (
          <View style={[styles.chip, card.frozen]}>
            <Icon name="snow" size={12} color={colors.white} />
            <Txt weight="bold" size={12} color={colors.white}>
              Frozen
            </Txt>
          </View>
        ) : (
          <Icon name="chevron" size={18} color={colors.muted} />
        )}
      </View>
      {left ? (
        <>
          <View style={card.left}>
            <Txt weight="heavy" size={26} style={{ letterSpacing: -0.6 }}>
              {dollars(key.remaining)}
            </Txt>
            <Txt weight="semi" size={14} color={colors.muted}>
              {key.period === 'week' ? 'left this week' : 'left today'}
            </Txt>
          </View>
          <View style={card.track}>
            <View style={[card.fill, { width: `${Math.round(meter(key) * 100)}%` }]} />
          </View>
          <Txt size={13} color={colors.muted} style={{ marginTop: 8 }}>
            of {plain(key.limit)} a {key.period}
          </Txt>
        </>
      ) : (
        <Txt size={13} color={colors.muted} style={{ marginTop: 12 }}>
          {standing(key)}
        </Txt>
      )}
    </Pressable>
  )
}

/** A key's face: the person's avatar for an allowance they hold, otherwise its kind. */
export function KeyDisc({ k, size = 40 }: { k: KeyView; size?: number }) {
  if (k.kind === 'allowance' && k.holder)
    return <Avatar name={k.holder_name ?? k.label} id={k.holder} size={size} />
  return (
    <View style={[card.disc, { width: size, height: size, borderRadius: size / 2 }]}>
      <Glyph
        name={k.kind === 'agent' ? 'agent' : k.kind === 'card' ? 'card' : 'person'}
        size={Math.round(size * 0.52)}
        color={colors.teal}
        wash={0.3}
      />
    </View>
  )
}

const card = StyleSheet.create({
  box: {
    padding: 14,
    paddingBottom: 16,
    borderRadius: 22,
    borderWidth: 2,
    borderColor: colors.line,
    backgroundColor: colors.card,
  },
  top: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  left: { flexDirection: 'row', alignItems: 'baseline', gap: 8, marginTop: 14 },
  track: {
    height: 8,
    marginTop: 10,
    borderRadius: 4,
    backgroundColor: colors.sunken,
    overflow: 'hidden',
  },
  fill: { height: 8, borderRadius: 4, backgroundColor: colors.teal },
  frozen: { flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: colors.chosen },
  disc: { backgroundColor: colors.tealSoft, alignItems: 'center', justifyContent: 'center' },
})

export function Meter({ value, onInk }: { value: number; onInk?: boolean }) {
  return (
    <View
      style={[
        styles.meter,
        onInk && { backgroundColor: 'rgba(255,255,255,0.18)', height: 8, maxWidth: 240 },
      ]}
    >
      <View
        style={[
          styles.meterFill,
          { width: `${Math.round(value * 100)}%` },
          onInk && { backgroundColor: colors.tealSoft },
        ]}
      />
    </View>
  )
}

/** A payment an agent asked for, over its ask-first line: yes pays it now, within its limits. */
export function Ask({ payment }: { payment: KeyPaymentView }) {
  const { keys } = useWallet()
  const [busy, setBusy] = useState<'approve' | 'decline' | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const answer = async (decision: 'approve' | 'decline') => {
    setBusy(decision)
    setProblem(null)
    try {
      const answered = await keys.answer(payment, decision)
      if (answered.status === 'failed') setProblem(answered.reason ?? 'It didn’t go through.')
      else void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)
    } catch (error) {
      const message = error instanceof Error ? error.message : 'It didn’t go through.'
      if (!/cancel/i.test(message)) setProblem(message)
    } finally {
      setBusy(null)
    }
  }
  const where = payment.origin
    ? new URL(payment.origin).host
    : (payment.description ?? shortAddress(payment.to))
  return (
    <Sticker fill={colors.coralTint} radius={22} style={{ marginBottom: 10 }}>
      <View style={{ padding: 14, gap: 12 }}>
        <View style={styles.askTop}>
          <View style={[styles.badge, { backgroundColor: colors.fill }]}>
            <Icon name="terminal" size={18} color={colors.glow} />
          </View>
          <View style={{ flex: 1 }}>
            <Txt weight="heavy" size={15}>
              {payment.key.label ?? 'Your agent'}
            </Txt>
            <Txt size={12} color={colors.muted} numberOfLines={1}>
              wants to pay {where}
            </Txt>
          </View>
          <Txt weight="heavy" size={22}>
            {dollars(payment.amount)}
          </Txt>
        </View>
        {payment.description && payment.origin ? (
          <Txt size={13} color={colors.onTint} style={{ fontStyle: 'italic' }}>
            “{payment.description}”
          </Txt>
        ) : null}
        <View style={{ flexDirection: 'row', gap: 10 }}>
          <View style={{ flex: 1 }}>
            <PillButton
              label={busy === 'decline' ? 'Declining…' : 'Decline'}
              icon="close"
              tone="white"
              disabled={busy !== null}
              onPress={() => void answer('decline')}
            />
          </View>
          <View style={{ flex: 1 }}>
            <PillButton
              label={busy === 'approve' ? 'Paying…' : 'Approve'}
              icon="face"
              loading={busy === 'approve'}
              disabled={busy !== null}
              onPress={() => void answer('approve')}
            />
          </View>
        </View>
        {problem ? <Txt color={colors.danger}>{problem}</Txt> : null}
      </View>
    </Sticker>
  )
}

export function Choice<T extends string | number>({
  options,
  value,
  onChange,
}: {
  options: { value: T; label: string }[]
  value: T
  onChange: (value: T) => void
}) {
  return (
    <View style={styles.choice}>
      {options.map((option) => {
        const on = option.value === value
        return (
          <Pressable
            key={String(option.value)}
            onPress={() => {
              void Haptics.selectionAsync()
              onChange(option.value)
            }}
            style={[styles.choiceItem, on && { backgroundColor: colors.fill }]}
            accessibilityRole="radio"
            accessibilityState={{ checked: on }}
          >
            <Txt weight="bold" size={14} color={on ? colors.white : colors.ink}>
              {option.label}
            </Txt>
          </Pressable>
        )
      })}
    </View>
  )
}

export function MoneyField({
  value,
  onChange,
  label,
}: {
  value: string
  onChange: (value: string) => void
  label: string
}) {
  return (
    <View style={styles.money}>
      <Txt weight="heavy" size={17} color={colors.muted}>
        $
      </Txt>
      <TextInput
        accessibilityLabel={label}
        value={value}
        onChangeText={(text) =>
          onChange(text.replace(/[^\d.]/g, '').replace(/^(\d*\.\d{0,2}).*$/, '$1'))
        }
        keyboardType="decimal-pad"
        style={styles.moneyInput}
      />
    </View>
  )
}

export function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <View style={{ gap: 8 }}>
      <Txt weight="heavy" size={12} color={colors.onTint} style={{ letterSpacing: 0.6 }}>
        {label.toUpperCase()}
      </Txt>
      {children}
    </View>
  )
}

/** A token or a command, monospaced on ink, with a copy button. */
export function Snippet({ text, strong }: { text: string; strong?: boolean }) {
  const [copied, setCopied] = useState(false)
  return (
    <View style={styles.snippet}>
      <Txt
        size={strong ? 14 : 12}
        color={strong ? colors.white : colors.tealSoft}
        style={styles.mono}
        selectable
      >
        {text}
      </Txt>
      <Pressable
        onPress={async () => {
          await Clipboard.setStringAsync(text)
          void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)
          setCopied(true)
          setTimeout(() => setCopied(false), 1600)
        }}
        style={styles.copy}
        accessibilityLabel="Copy"
      >
        <Icon name={copied ? 'check' : 'copy'} size={16} color={colors.white} />
        <Txt weight="bold" size={13} color={colors.white}>
          {copied ? 'Copied' : 'Copy'}
        </Txt>
      </Pressable>
    </View>
  )
}

const styles = StyleSheet.create({
  cardRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 10,
    paddingLeft: 14,
    paddingRight: 12,
  },
  cardIcon: {
    width: 38,
    height: 38,
    borderRadius: 19,
    borderWidth: 2,
    borderColor: colors.line,
    alignItems: 'center',
    justifyContent: 'center',
  },
  kicker: { letterSpacing: 1.2 },
  answer: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 999,
    backgroundColor: colors.fill,
  },
  go: {
    width: 38,
    height: 38,
    borderRadius: 19,
    borderWidth: 2,
    borderColor: colors.line,
    backgroundColor: colors.raised,
    alignItems: 'center',
    justifyContent: 'center',
  },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12 },
  rowRule: { borderBottomWidth: 1, borderBottomColor: colors.sunken },
  badge: {
    width: 42,
    height: 42,
    borderRadius: 21,
    borderWidth: 2,
    borderColor: colors.line,
    alignItems: 'center',
    justifyContent: 'center',
  },
  chip: { paddingHorizontal: 10, paddingVertical: 5, borderRadius: 999 },
  meter: {
    height: 6,
    marginTop: 4,
    borderRadius: 999,
    backgroundColor: colors.sunken,
    overflow: 'hidden',
  },
  meterFill: { height: '100%', borderRadius: 999, backgroundColor: colors.teal },
  askTop: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  choice: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  choiceItem: {
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 999,
    borderWidth: 2,
    borderColor: colors.line,
    backgroundColor: colors.raised,
  },
  money: {
    flexDirection: 'row',
    alignItems: 'center',
    width: 120,
    paddingLeft: 14,
    borderWidth: 2,
    borderColor: colors.line,
    borderRadius: 16,
    backgroundColor: colors.raised,
  },
  moneyInput: {
    flex: 1,
    paddingVertical: 10,
    paddingHorizontal: 6,
    fontFamily: fonts.heavy,
    fontSize: 18,
    color: colors.ink,
  },
  snippet: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    padding: 12,
    borderRadius: 16,
    borderWidth: 2,
    borderColor: colors.line,
    backgroundColor: colors.fill,
  },
  mono: { flex: 1, fontFamily: 'Menlo', lineHeight: 18 },
  copy: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingTop: 1 },
})

/** Allowances this phone can spend, on Home: green, like money at rest. */
export function AllowanceCards() {
  const { keys, contacts } = useWallet()
  const live = keys.held.filter((h) => h.live)
  if (live.length === 0) return null
  const giver = (owner: string) => {
    const known = contacts.find((c) => c.address.toLowerCase() === owner.toLowerCase())
    return known && !known.name.startsWith('0x') ? known.name : shortAddress(owner)
  }
  return (
    <>
      {live.map((h) => (
        <Sticker
          key={h.id}
          onPress={() => router.push({ pathname: '/send', params: { from: h.id } })}
          fill={colors.tealSoft}
          radius={26}
          style={{ marginTop: 12 }}
          accessibilityLabel={`Allowance from ${giver(h.owner)}, ${dollars((Number(h.remaining) / 1e6).toString())} left`}
        >
          <View style={styles.cardRow}>
            <View style={[styles.cardIcon, { backgroundColor: colors.tealDeep }]}>
              <Icon name="user" size={18} color={colors.white} />
            </View>
            <View style={{ flex: 1 }}>
              <Txt weight="heavy" size={11} color={colors.tealDeep} style={styles.kicker}>
                FROM {giver(h.owner).toUpperCase()}
              </Txt>
              <Txt weight="bold" size={17}>
                {dollars((Number(h.remaining) / 1e6).toString())} left
              </Txt>
              <Meter value={h.limit > 0n ? Number((h.remaining * 1000n) / h.limit) / 1000 : 0} />
            </View>
            <View style={[styles.answer, { backgroundColor: colors.tealDeep }]}>
              <Txt weight="bold" size={14} color={colors.white}>
                Spend
              </Txt>
            </View>
          </View>
        </Sticker>
      ))}
    </>
  )
}

/** "$20 a day", "$12.50 a week": a key's limit, without cents when it has none. */
const plain = (value: string) => dollars(value).replace(/\.00$/, '')

/**
 * Keys on Home, further down: each key that can spend from this wallet, with what it has left
 * this day or week. A payment an agent is waiting on shows higher up, as KeysCard.
 */
export function WhoCanSpend() {
  const { keys } = useWallet()
  if (!keys.available) return null
  const live = keys.given.filter((k) => k.status === 'active' && !ended(k))
  // With no keys yet, the Keys tile at the top of Home says so.
  if (live.length === 0) return null
  const shown = live.slice(0, 2)
  const more = live.length - shown.length
  return (
    <Sticker
      onPress={() => router.push('/keys')}
      fill={colors.card}
      radius={24}
      style={{ marginTop: 28 }}
      accessibilityLabel={`Who can spend. ${live.length} ${live.length === 1 ? 'key' : 'keys'}`}
    >
      <View style={home.keys}>
        <View style={home.reni} pointerEvents="none">
          <Reni pose="key" size={74} />
        </View>
        <Txt weight="bold" size={13} color={colors.muted}>
          Keys
        </Txt>
        <Txt weight="heavy" size={20} style={home.title}>
          Who can spend
        </Txt>
        {shown.map((k, i) => (
          <HomeKey key={k.id} k={k} first={i === 0} />
        ))}
        {more > 0 ? (
          <Txt weight="bold" size={13} color={colors.teal} style={home.more}>
            {more} more
          </Txt>
        ) : null}
      </View>
    </Sticker>
  )
}

function HomeKey({ k, first }: { k: KeyView; first: boolean }) {
  const left = k.remaining !== null
  return (
    <View style={[home.key, !first && home.rule]}>
      <View style={home.line}>
        {k.kind === 'allowance' && k.holder ? (
          <Avatar name={k.holder_name ?? k.label} id={k.holder} size={40} />
        ) : (
          <View style={home.disc}>
            {k.kind === 'agent' || k.kind === 'card' ? (
              <Glyph name={k.kind} size={21} color={colors.teal} wash={0.3} />
            ) : (
              <Icon name={KIND[k.kind].icon} size={18} color={colors.teal} />
            )}
          </View>
        )}
        <View style={{ flex: 1 }}>
          <Txt weight="bold" size={15} numberOfLines={1}>
            {k.label}
          </Txt>
          <Txt size={13} color={colors.muted}>
            {plain(k.limit)} a {k.period}
          </Txt>
        </View>
        {left ? (
          <View style={{ alignItems: 'flex-end' }}>
            <Txt weight="bold" size={15}>
              {dollars(k.remaining)}
            </Txt>
            <Txt size={13} color={colors.muted}>
              {k.period === 'week' ? 'left this week' : 'left today'}
            </Txt>
          </View>
        ) : null}
      </View>
      {left ? (
        <View style={home.track}>
          <View style={[home.fill, { width: `${Math.round(meter(k) * 100)}%` }]} />
        </View>
      ) : null}
    </View>
  )
}

const home = StyleSheet.create({
  keys: { paddingTop: 18, paddingHorizontal: 16, paddingBottom: 8 },
  reni: { position: 'absolute', right: 8, top: -4 },
  title: { letterSpacing: -0.4, marginTop: 2, marginBottom: 6 },
  more: { marginBottom: 12 },
  key: { paddingTop: 12, paddingBottom: 14 },
  rule: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.rule },
  line: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  disc: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: colors.tealSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  track: {
    height: 4,
    marginTop: 10,
    marginLeft: 52,
    borderRadius: 2,
    backgroundColor: colors.raised,
    overflow: 'hidden',
  },
  fill: { height: 4, borderRadius: 2, backgroundColor: colors.teal },
})
