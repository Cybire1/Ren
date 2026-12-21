import * as Haptics from 'expo-haptics'
import { router, useLocalSearchParams } from 'expo-router'
import { type ReactNode, useEffect, useRef, useState } from 'react'
import { Linking, Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native'
import Animated, { Easing, FadeInUp, SlideInDown } from 'react-native-reanimated'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { chainName, network } from '@/lib/config'
import type { KeyPaymentView, KeyView } from '@/lib/keys-state'
import { plainProblem } from '@/lib/problem'
import { colors } from '@/lib/theme'
import { useWallet } from '@/lib/wallet'
import { Avatar, Reni } from '@/ui/art'
import { Icon, type IconName } from '@/ui/Icon'
import { dollars, ended, Snippet, shortAddress } from '@/ui/keys'
import { Odometer } from '@/ui/Odometer'
import { Header, PillButton, Screen, Txt } from '@/ui/primitives'
import { Face, limitUsd, NOUN, nameOf, ON_RASP, usd } from '@/ui/WhoCanSpend'

/** A step up from the black, for cards on this screen. */
const CARD = colors.surface
/** A step up from a card: buttons and chips that sit on one. */
const RAISED = '#232022'
/** Limits to pick from in one tap; the steppers move in fives between them. */
const QUICK = [10, 25, 50, 100]
const MAX = 1000
const DAY = 86_400_000

/** "1,250" or "12.50": a limit as the dial shows it. */
const dial = (value: number) =>
  Number.isInteger(value) ? value.toLocaleString('en-US') : value.toFixed(2)

/** "just now", "10 min ago", "3 h ago", "2 days ago". */
function ago(iso: string | null): string | null {
  if (!iso) return null
  const minutes = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 60_000))
  if (minutes < 1) return 'just now'
  if (minutes < 60) return `${minutes} min ago`
  const hours = Math.round(minutes / 60)
  if (hours < 24) return `${hours} h ago`
  const days = Math.round(hours / 24)
  return `${days} day${days === 1 ? '' : 's'} ago`
}

/**
 * One key. The card from Home grows into the top of the screen; under it, round buttons to freeze
 * it, change its limit, connect an agent, or remove it. Then its week, where it can pay, its rules,
 * and what it paid. Changing the limit and removing open trays over the screen.
 */
export default function KeyScreen() {
  const { id } = useLocalSearchParams<{ id: string }>()
  const { keys, profile, contacts } = useWallet()
  const key = keys.given.find((k) => k.id === id) ?? keys.received.find((k) => k.id === id)
  const mine = Boolean(key && profile && key.owner.toLowerCase() === profile.address.toLowerCase())
  const [payments, setPayments] = useState<KeyPaymentView[] | null>(null)
  const [paymentsFailed, setPaymentsFailed] = useState(false)
  const [busy, setBusy] = useState<string | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const [token, setToken] = useState<string | null>(null)
  const [tray, setTray] = useState<'limit' | 'remove' | null>(null)
  const scroll = useRef<ScrollView>(null)
  const connectAt = useRef(0)

  useEffect(() => {
    if (keys.status === 'signed-out') void keys.signInOnce().catch(() => {})
  }, [keys])

  useEffect(() => {
    if (!key || !mine) return
    let live = true
    const load = () =>
      void keys
        .payments(key)
        .then((rows) => {
          if (!live) return
          setPayments(rows)
          setPaymentsFailed(false)
        })
        .catch(() => live && setPaymentsFailed(true))
    load()
    const timer = setInterval(load, 8000)
    return () => {
      live = false
      clearInterval(timer)
    }
  }, [key, keys, mine])

  if (!key)
    return (
      <Screen>
        <Header title="Key" />
        <View style={styles.missing}>
          <Reni pose="sleep" size={120} />
          <Txt weight="bold" size={17}>
            {keys.status === 'ready'
              ? 'No such key'
              : keys.status === 'signing-in'
                ? 'Opening your keys…'
                : 'Sign in to see this key'}
          </Txt>
          {keys.status === 'signed-out' ? (
            <PillButton
              label="Show your keys"
              icon="face"
              onPress={() => void keys.signIn().catch(() => {})}
            />
          ) : null}
        </View>
      </Screen>
    )

  const act = async (what: string, run: () => Promise<unknown>) => {
    setBusy(what)
    setProblem(null)
    try {
      await run()
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)
      return true
    } catch (error) {
      setProblem(plainProblem(error, 'It didn’t go through. Nothing changed.'))
      return false
    } finally {
      setBusy(null)
    }
  }

  const name = nameOf(key)
  const on = key.status === 'active' && !ended(key)
  const frozen = key.status === 'frozen' && !ended(key)
  const gone = key.status === 'revoked' || ended(key)
  const manage = mine && !gone && key.status !== 'pending'
  const agent = mine && key.kind === 'agent'
  const command = `claude mcp add --transport http ren ${keys.mcpUrl} --header "Authorization: Bearer ${token ?? 'YOUR_TOKEN'}"`
  const asks = key.rules ? Number(key.rules.approve_above) : 0
  const closeTray = () => busy === null && setTray(null)

  return (
    <Screen>
      <Header title={mine ? NOUN[key.kind] : `From ${shortAddress(key.owner)}`} />
      <ScrollView ref={scroll} contentContainerStyle={styles.body}>
        <Hero spender={key} name={name} />

        {manage ? (
          <View style={styles.actions}>
            <Action
              icon="snow"
              label={frozen ? 'Unfreeze' : 'Freeze'}
              lit={frozen}
              busy={busy === 'freeze' || busy === 'unfreeze'}
              disabled={busy !== null}
              onPress={() =>
                void act(frozen ? 'unfreeze' : 'freeze', () =>
                  frozen ? keys.unfreeze(key) : keys.freeze(key),
                )
              }
            />
            <Action
              icon="pen"
              label="Limit"
              disabled={!on || busy !== null}
              onPress={() => {
                setProblem(null)
                setTray('limit')
              }}
            />
            {agent ? (
              <Action
                icon="bolt"
                label="Connect"
                onPress={() => scroll.current?.scrollTo({ y: connectAt.current, animated: true })}
              />
            ) : null}
            <Action
              icon="trash"
              label="Remove"
              disabled={busy !== null}
              onPress={() => {
                setProblem(null)
                setTray('remove')
              }}
            />
          </View>
        ) : null}

        {problem && tray === null ? (
          <Txt weight="medium" size={14} color={colors.danger} style={styles.problem}>
            {problem}
          </Txt>
        ) : null}
        {manage && frozen ? (
          <Txt weight="medium" size={13} color={colors.muted} style={styles.hint}>
            Unfreeze it to change its limit.
          </Txt>
        ) : null}

        {mine && key.kind === 'allowance' && key.status === 'pending' ? (
          <View style={[styles.card, styles.call]}>
            <Txt weight="bold" size={17}>
              {key.holder
                ? `${key.holder_name ?? shortAddress(key.holder)} accepted`
                : 'Waiting for them'}
            </Txt>
            <Txt weight="medium" size={14} color={colors.muted} style={{ lineHeight: 20 }}>
              {key.holder
                ? `Switch it on and they can spend up to ${limitUsd(key.limit)} a ${key.period}.`
                : 'Once they open your link in Ren, you switch it on here.'}
            </Txt>
            {key.holder ? (
              <Pressable
                accessibilityRole="button"
                disabled={busy !== null}
                onPress={() => void act('on', () => keys.switchOn(key))}
                style={({ pressed }) => [styles.go, pressed && styles.pressed]}
              >
                <Txt weight="bold" size={16} color={ON_RASP}>
                  {busy === 'on' ? 'Switching on…' : 'Switch it on'}
                </Txt>
                <Icon name="face" size={18} color={ON_RASP} />
              </Pressable>
            ) : null}
          </View>
        ) : null}

        {agent && payments && payments.length > 0 && !gone ? (
          <Section title="Last 7 days">
            <Week spender={key} payments={payments} />
          </Section>
        ) : null}

        {key.rules && !gone ? (
          <Section title={`Where ${key.kind === 'agent' ? 'it' : name} can pay`}>
            <View style={styles.chips}>
              {key.rules.payees === 'anyone' ? (
                <View style={styles.chip}>
                  <Icon name="web" size={15} color={colors.ink} />
                  <Txt weight="semi" size={14}>
                    Anyone
                  </Txt>
                </View>
              ) : (
                key.rules.payees.map((payee) => {
                  const known = contacts.find(
                    (c) => c.address.toLowerCase() === payee.toLowerCase(),
                  )
                  return (
                    <View key={payee} style={styles.chip}>
                      <Avatar name={known?.name ?? payee} id={payee} size={22} />
                      <Txt weight="semi" size={14}>
                        {known?.name ?? shortAddress(payee)}
                      </Txt>
                    </View>
                  )
                })
              )}
            </View>
          </Section>
        ) : null}

        <Section title="Rules">
          <View style={[styles.card, { paddingVertical: 4 }]}>
            <Row label="Limit" value={`${limitUsd(key.limit)} a ${key.period}`} />
            {key.rules ? (
              <>
                <Row label="Most per payment" value={limitUsd(key.rules.per_payment)} />
                <Row
                  label="Asks you above"
                  value={
                    asks >= Number(key.rules.per_payment)
                      ? 'Never asks'
                      : limitUsd(key.rules.approve_above)
                  }
                />
              </>
            ) : null}
            {key.kind === 'allowance' && key.holder ? (
              <Row label="Held by" value={key.holder_name ?? shortAddress(key.holder)} />
            ) : null}
            <Row
              label={ended(key) ? 'Ended' : 'Ends'}
              value={new Date(key.expires_at).toLocaleDateString([], {
                day: 'numeric',
                month: 'short',
                year: 'numeric',
              })}
              last={!key.key_id || key.status === 'pending'}
            />
            {key.key_id && key.status !== 'pending' ? (
              <Row
                label={`Key on ${chainName}`}
                value={shortAddress(key.key_id)}
                icon="upRight"
                last
                onPress={() => void Linking.openURL(`${network.explorerUrl}/address/${key.owner}`)}
              />
            ) : null}
          </View>
        </Section>

        {agent && !gone && key.status !== 'pending' ? (
          <View
            onLayout={(e) => {
              connectAt.current = Math.max(0, e.nativeEvent.layout.y - 12)
            }}
          >
            <Section title="Connect your agent">
              <View style={[styles.card, { gap: 12 }]}>
                <Txt weight="medium" size={14} color={colors.muted} style={{ lineHeight: 20 }}>
                  Your agent pays through Ren with this token. {chainName} still holds the limit.
                </Txt>
                <Snippet text={command} />
                {token ? (
                  <Txt weight="medium" size={13} color={colors.muted}>
                    Shown once. The old token stopped working.
                  </Txt>
                ) : (
                  <Pressable
                    accessibilityRole="button"
                    disabled={busy !== null}
                    onPress={() =>
                      void act('token', async () => setToken(await keys.newToken(key)))
                    }
                    style={({ pressed }) => [styles.quiet, pressed && styles.pressed]}
                  >
                    <Icon name="swap" size={16} color={colors.ink} />
                    <Txt weight="semi" size={15}>
                      {busy === 'token' ? 'Making…' : 'Make a new token'}
                    </Txt>
                  </Pressable>
                )}
              </View>
            </Section>
          </View>
        ) : null}

        {agent ? (
          <Section title="What it paid">
            {payments === null ? (
              <Txt weight="medium" color={colors.muted}>
                {paymentsFailed ? 'Its payments didn’t load. Ren keeps trying.' : 'Loading…'}
              </Txt>
            ) : payments.length === 0 ? (
              <View style={[styles.card, styles.none]}>
                <Reni pose="sleep" size={96} />
                <Txt weight="bold" size={16}>
                  Nothing yet
                </Txt>
                <Txt weight="medium" size={14} color={colors.muted}>
                  Its payments show up here.
                </Txt>
              </View>
            ) : (
              <View style={[styles.card, { paddingVertical: 4 }]}>
                {payments.map((payment, i) => (
                  <PaymentRow key={payment.id} payment={payment} last={i === payments.length - 1} />
                ))}
              </View>
            )}
          </Section>
        ) : null}
      </ScrollView>

      <Tray open={tray === 'limit'} onClose={closeTray}>
        <LimitTray
          spender={key}
          name={name}
          busy={busy === 'limit'}
          problem={problem}
          onClose={closeTray}
          onSave={(limit) =>
            void act('limit', () => keys.setLimit(key, limit)).then((done) => done && setTray(null))
          }
        />
      </Tray>
      <Tray open={tray === 'remove'} onClose={closeTray}>
        <View style={styles.removeTray}>
          <Reni pose="oops" size={104} />
          <Txt weight="heavy" size={24} style={{ textAlign: 'center', letterSpacing: -0.4 }}>
            Remove {name}?
          </Txt>
          <Txt weight="medium" size={15} color={colors.muted} style={styles.removeLine}>
            It stops now, and {chainName} revokes the key for good.
          </Txt>
          {problem ? (
            <Txt weight="medium" size={14} color={colors.danger} style={{ textAlign: 'center' }}>
              {problem}
            </Txt>
          ) : null}
          <View style={styles.twoButtons}>
            <Pressable
              accessibilityRole="button"
              onPress={closeTray}
              style={({ pressed }) => [styles.keep, pressed && styles.pressed]}
            >
              <Txt weight="bold" size={16}>
                Keep it
              </Txt>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              disabled={busy !== null}
              onPress={() =>
                void act('remove', () => keys.remove(key)).then((done) => {
                  if (!done) return
                  setTray(null)
                  router.back()
                })
              }
              style={({ pressed }) => [styles.remove, pressed && styles.pressed]}
            >
              <Txt weight="bold" size={16} color={ON_RASP}>
                {busy === 'remove' ? 'Removing…' : 'Remove'}
              </Txt>
            </Pressable>
          </View>
        </View>
      </Tray>
    </Screen>
  )
}

/** The key itself, the same card as Home's front one, grown: who, what's left, the bar, Tempo. */
function Hero({ spender: key, name }: { spender: KeyView; name: string }) {
  const on = key.status === 'active' && !ended(key)
  const frozen = key.status === 'frozen' && !ended(key)
  const limit = Number(key.limit)
  const left = key.remaining === null ? limit : Number(key.remaining)
  const fill = on && limit > 0 ? Math.min(1, left / limit) : 0
  const shown = usd(left)
  const point = shown.lastIndexOf('.')
  const whole = Number(shown.slice(1, point)).toLocaleString('en-US')
  const cents = shown.slice(point)
  const size = whole.length > 5 ? 52 : 64
  const line = Math.round(size * 1.16)
  const text = on ? ON_RASP : colors.ink
  const soft = on ? 'rgba(30,26,28,0.72)' : colors.muted
  const used = ago(key.last_used_at)
  // Within a day it refills at a time ("00:00"); further off, on a day ("Thu").
  const refills = key.period_ends_at
    ? Date.parse(key.period_ends_at) - Date.now() < DAY
      ? new Date(key.period_ends_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
      : new Date(key.period_ends_at).toLocaleDateString([], { weekday: 'short' })
    : null
  const state =
    key.status === 'revoked'
      ? 'Removed'
      : ended(key)
        ? 'Ended'
        : frozen
          ? 'Frozen'
          : key.status === 'pending'
            ? 'Not on yet'
            : null

  return (
    <Animated.View
      entering={FadeInUp.duration(420)}
      accessible
      accessibilityLabel={
        on
          ? `${name}. ${shown} left of ${limitUsd(key.limit)} ${key.period === 'week' ? 'this week' : 'today'}`
          : `${name}. ${state}`
      }
      style={[styles.hero, !on && styles.heroOff]}
    >
      <View style={styles.heroHead}>
        <Face spender={key} size={48} place={on ? 'front' : 'off'} />
        <View style={{ flex: 1 }}>
          <Txt weight="bold" size={19} color={text} numberOfLines={1}>
            {name}
          </Txt>
          <Txt weight="medium" size={13} color={soft} numberOfLines={1}>
            {NOUN[key.kind]} · {used ? `used ${used}` : 'not used yet'}
          </Txt>
        </View>
        {state ? (
          <View style={styles.state}>
            {frozen ? <Icon name="snow" size={13} color={colors.coral} /> : null}
            <Txt weight="bold" size={12} color={frozen ? colors.coral : colors.muted}>
              {state}
            </Txt>
          </View>
        ) : null}
      </View>

      {on ? (
        <>
          <View style={[styles.heroAmount, { minHeight: line }]}>
            <Txt
              weight="heavy"
              size={size}
              exact
              color={text}
              style={{ lineHeight: line, height: line, marginRight: size * 0.01 }}
            >
              $
            </Txt>
            <Odometer value={whole} size={size} label={shown} color={text} />
            <Txt
              weight="heavy"
              size={Math.round(size * 0.46)}
              exact
              color={soft}
              style={{ marginTop: Math.round(size * 0.395), marginLeft: Math.round(size * 0.02) }}
            >
              {cents}
            </Txt>
          </View>
          <Txt weight="semi" size={15} color={soft}>
            left of {limitUsd(key.limit)} {key.period === 'week' ? 'this week' : 'today'}
          </Txt>
          <View style={styles.heroBar}>
            <View style={[styles.heroFill, { width: `${Math.round(fill * 1000) / 10}%` }]} />
          </View>
        </>
      ) : (
        <View style={{ marginTop: 22, gap: 4 }}>
          <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 6 }}>
            <Txt weight="heavy" size={40} exact color={text} style={{ letterSpacing: -1.2 }}>
              {limitUsd(key.limit)}
            </Txt>
            <Txt weight="semi" size={17} color={soft}>
              a {key.period}
            </Txt>
          </View>
          <Txt weight="medium" size={15} color={soft}>
            {frozen
              ? 'Nothing leaves until you unfreeze it.'
              : key.status === 'pending'
                ? key.holder
                  ? 'Switch it on below.'
                  : 'Waiting for them to accept.'
                : key.status === 'revoked'
                  ? 'This key can’t spend again.'
                  : 'Its time ran out.'}
          </Txt>
        </View>
      )}

      <View style={styles.heroFoot}>
        <Icon name="lock" size={13} color={soft} />
        <Txt weight="medium" size={12} color={soft} style={{ flex: 1 }} numberOfLines={1}>
          Set on {chainName}. {key.kind === 'allowance' ? 'They' : 'It'} can’t raise it.
        </Txt>
        {on && refills ? (
          <Txt weight="medium" size={12} color={soft}>
            Refills {refills}
          </Txt>
        ) : null}
      </View>
    </Animated.View>
  )
}

/** A round button under the card: freeze, limit, connect, remove. */
function Action({
  icon,
  label,
  lit,
  busy,
  disabled,
  onPress,
}: {
  icon: IconName
  label: string
  lit?: boolean
  busy?: boolean
  disabled?: boolean
  onPress: () => void
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: Boolean(disabled), selected: Boolean(lit) }}
      disabled={disabled}
      onPress={() => {
        void Haptics.selectionAsync()
        onPress()
      }}
      style={[styles.action, disabled && !busy && { opacity: 0.4 }]}
    >
      {({ pressed }) => (
        <>
          <View
            style={[
              styles.actionDisc,
              lit && { backgroundColor: colors.coral },
              busy && { opacity: 0.5 },
              pressed && styles.pressed,
            ]}
          >
            <Icon name={icon} size={22} color={lit ? ON_RASP : colors.ink} strokeWidth={2} />
          </View>
          <Txt weight="medium" size={12} color={colors.muted}>
            {label}
          </Txt>
        </>
      )}
    </Pressable>
  )
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <View style={styles.section}>
      <Txt weight="heavy" size={20} style={styles.sectionTitle}>
        {title}
      </Txt>
      {children}
    </View>
  )
}

function Row({
  label,
  value,
  icon,
  last,
  onPress,
}: {
  label: string
  value: string
  icon?: IconName
  last?: boolean
  onPress?: () => void
}) {
  const body = (
    <>
      <Txt weight="medium" size={15} color={colors.muted}>
        {label}
      </Txt>
      <View style={styles.rowValue}>
        <Txt weight="semi" size={15} numberOfLines={1}>
          {value}
        </Txt>
        {icon ? <Icon name={icon} size={14} color={colors.muted} /> : null}
      </View>
    </>
  )
  return onPress ? (
    <Pressable
      accessibilityRole="link"
      onPress={onPress}
      style={({ pressed }) => [styles.row, !last && styles.rule, pressed && { opacity: 0.6 }]}
    >
      {body}
    </Pressable>
  ) : (
    <View style={[styles.row, !last && styles.rule]}>{body}</View>
  )
}

/**
 * What an agent paid on each of the last seven days. A weekly key shows the days of its week, the
 * days still to come empty; a daily key shows the week up to today. Today is raspberry.
 */
function Week({ spender: key, payments }: { spender: KeyView; payments: KeyPaymentView[] }) {
  const midnight = new Date()
  midnight.setHours(24, 0, 0, 0)
  const end =
    key.period === 'week' && key.period_ends_at ? Date.parse(key.period_ends_at) : +midnight
  const start = end - 7 * DAY
  const now = Date.now()
  const paid = payments
    .filter((p) => p.status === 'paid')
    .map((p) => ({ at: Date.parse(p.created_at), amount: Number(p.amount) }))
  const days = Array.from({ length: 7 }, (_, i) => {
    const from = start + i * DAY
    const sum = paid
      .filter((p) => p.at >= from && p.at < from + DAY)
      .reduce((total, p) => total + p.amount, 0)
    return { from, sum, today: now >= from && now < from + DAY, ahead: from > now }
  })
  const total = days.reduce((t, d) => t + d.sum, 0)
  const top = Math.max(Number(key.limit), ...days.map((d) => d.sum), 0.01)
  return (
    <View style={styles.card}>
      <View style={styles.weekHead}>
        <Txt weight="heavy" size={28} exact style={{ letterSpacing: -0.8 }}>
          {usd(total)}
        </Txt>
        <Txt weight="medium" size={14} color={colors.muted}>
          paid
        </Txt>
      </View>
      <View
        style={styles.days}
        accessible
        accessibilityLabel={`Paid ${usd(total)} in the last 7 days`}
      >
        {days.map((d) => (
          <View key={d.from} style={styles.day}>
            <View style={[styles.dayTrack, d.ahead && styles.dayAhead]}>
              {d.sum > 0 ? (
                <View
                  style={[
                    styles.dayFill,
                    {
                      height: `${Math.max(8, Math.round((d.sum / top) * 100))}%`,
                      backgroundColor: d.today ? colors.coral : 'rgba(238,236,234,0.42)',
                    },
                  ]}
                />
              ) : null}
            </View>
            <Txt
              weight={d.today ? 'bold' : 'medium'}
              size={12}
              color={d.today ? colors.coral : colors.muted}
            >
              {new Date(d.from).toLocaleDateString([], { weekday: 'narrow' })}
            </Txt>
          </View>
        ))}
      </View>
    </View>
  )
}

const STATUS: Record<KeyPaymentView['status'], { label: string; lit?: boolean }> = {
  paid: { label: 'Paid' },
  paying: { label: 'Paying' },
  approved: { label: 'Approved' },
  pending_approval: { label: 'Asks you', lit: true },
  denied: { label: 'Refused' },
  declined: { label: 'Declined' },
  failed: { label: 'Didn’t go' },
  expired: { label: 'Lapsed' },
}

function PaymentRow({ payment, last }: { payment: KeyPaymentView; last: boolean }) {
  const status = STATUS[payment.status]
  const where =
    payment.kind === 'mpp' && payment.origin
      ? new URL(payment.origin).host
      : payment.kind === 'charge'
        ? (payment.description ?? 'A Ren shop')
        : shortAddress(payment.to)
  const when = new Date(payment.created_at).toLocaleString([], {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  })
  const paid = payment.status === 'paid' || payment.status === 'approved'
  return (
    <View style={[styles.payment, !last && styles.rule]}>
      <View style={styles.payBadge}>
        <Icon
          name={payment.kind === 'mpp' ? 'web' : payment.kind === 'charge' ? 'stall' : 'send'}
          size={17}
          color={colors.ink}
        />
      </View>
      <View style={{ flex: 1 }}>
        <Txt weight="semi" size={15} numberOfLines={1}>
          {where}
        </Txt>
        <Txt weight="medium" size={13} color={colors.muted} numberOfLines={1}>
          {payment.reason && payment.status !== 'paid' ? payment.reason : when}
        </Txt>
      </View>
      <View style={{ alignItems: 'flex-end', gap: 4 }}>
        <Txt
          weight="bold"
          size={15}
          color={paid ? colors.ink : colors.muted}
          style={paid || status.lit ? undefined : styles.struck}
        >
          {dollars(payment.amount)}
        </Txt>
        <View style={[styles.status, status.lit && { backgroundColor: colors.coral }]}>
          <Txt weight="bold" size={11} color={status.lit ? ON_RASP : colors.muted}>
            {status.label}
          </Txt>
        </View>
      </View>
    </View>
  )
}

/** A tray over the screen: a floating panel that rises from the bottom, the screen dimmed behind. */
function Tray({
  open,
  onClose,
  children,
}: {
  open: boolean
  onClose: () => void
  children: ReactNode
}) {
  const insets = useSafeAreaInsets()
  return (
    <Modal visible={open} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable accessibilityLabel="Close" style={styles.scrim} onPress={onClose} />
      <View
        pointerEvents="box-none"
        style={[styles.trayWrap, { paddingBottom: Math.max(insets.bottom, 10) }]}
      >
        <Animated.View
          entering={SlideInDown.duration(380).easing(Easing.bezier(0.32, 0.72, 0, 1))}
          style={styles.tray}
        >
          {children}
        </Animated.View>
      </View>
    </Modal>
  )
}

/**
 * A new limit: one big number, nudged in fives or picked in one tap, then set on Tempo with Face
 * ID. Only a key that is on can take one; a frozen key is unfrozen first.
 */
function LimitTray({
  spender: key,
  name,
  busy,
  problem,
  onClose,
  onSave,
}: {
  spender: KeyView
  name: string
  busy: boolean
  problem: string | null
  onClose: () => void
  onSave: (limit: string) => void
}) {
  const current = Number(key.limit)
  const [value, setValue] = useState(current)
  const per = key.period === 'week' ? 'a week' : 'a day'
  const step = (by: number) => {
    void Haptics.selectionAsync()
    setValue((v) => Math.min(MAX, Math.max(5, Math.round(v / 5) * 5 + by)))
  }
  const same = value === current
  return (
    <View>
      <View style={styles.trayHead}>
        <Txt weight="bold" size={18} style={{ flex: 1 }} numberOfLines={1}>
          {name}’s limit
        </Txt>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Close"
          hitSlop={8}
          onPress={onClose}
          style={({ pressed }) => [styles.close, pressed && styles.pressed]}
        >
          <Icon name="close" size={16} color={colors.ink} />
        </Pressable>
      </View>

      <View style={styles.dial}>
        <Stepper
          icon="minus"
          label="Five dollars less"
          disabled={value <= 5}
          onPress={() => step(-5)}
        />
        <View style={{ flex: 1, alignItems: 'center' }}>
          <View style={styles.dialNumber}>
            <Txt
              weight="heavy"
              size={60}
              exact
              style={{ lineHeight: 70, height: 70, marginRight: 1 }}
            >
              $
            </Txt>
            <Odometer value={dial(value)} size={60} label={`$${dial(value)} ${per}`} delay={0} />
          </View>
          <Txt weight="semi" size={15} color={colors.muted}>
            {per}
          </Txt>
        </View>
        <Stepper
          icon="plus"
          label="Five dollars more"
          disabled={value >= MAX}
          onPress={() => step(5)}
        />
      </View>

      <View style={styles.quick}>
        {QUICK.map((amount) => {
          const picked = amount === value
          return (
            <Pressable
              key={amount}
              accessibilityRole="button"
              accessibilityState={{ selected: picked }}
              accessibilityLabel={`$${amount} ${per}`}
              onPress={() => {
                void Haptics.selectionAsync()
                setValue(amount)
              }}
              style={({ pressed }) => [
                styles.quickChip,
                picked && { backgroundColor: colors.coral },
                pressed && styles.pressed,
              ]}
            >
              <Txt weight="bold" size={15} color={picked ? ON_RASP : colors.ink}>
                ${amount}
              </Txt>
            </Pressable>
          )
        })}
      </View>

      {problem ? (
        <Txt weight="medium" size={14} color={colors.danger} style={{ marginTop: 14 }}>
          {problem}
        </Txt>
      ) : null}

      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Set ${name}’s limit to $${dial(value)} ${per} on ${chainName}`}
        accessibilityState={{ disabled: same || busy }}
        disabled={same || busy}
        onPress={() => onSave(String(value))}
        style={({ pressed }) => [
          styles.go,
          { marginTop: 18 },
          (same || busy) && { opacity: same ? 0.4 : 0.7 },
          pressed && styles.pressed,
        ]}
      >
        <Txt weight="bold" size={16} color={ON_RASP}>
          {busy ? `Setting it on ${chainName}…` : `Set it on ${chainName}`}
        </Txt>
        <Icon name="face" size={18} color={ON_RASP} />
      </Pressable>
    </View>
  )
}

function Stepper({
  icon,
  label,
  disabled,
  onPress,
}: {
  icon: IconName
  label: string
  disabled: boolean
  onPress: () => void
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.stepper,
        disabled && { opacity: 0.35 },
        pressed && styles.pressed,
      ]}
    >
      <Icon name={icon} size={20} color={colors.ink} strokeWidth={2.4} />
    </Pressable>
  )
}

const styles = StyleSheet.create({
  body: { paddingHorizontal: 20, paddingTop: 8, paddingBottom: 48 },
  missing: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 14, padding: 24 },
  pressed: { transform: [{ scale: 0.96 }] },

  hero: {
    paddingTop: 20,
    paddingHorizontal: 20,
    paddingBottom: 16,
    borderRadius: 30,
    backgroundColor: colors.coral,
  },
  heroOff: {
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.08)',
    backgroundColor: CARD,
  },
  heroHead: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  state: {
    height: 28,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 11,
    borderRadius: 14,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: 'rgba(255,255,255,0.24)',
  },
  heroAmount: { flexDirection: 'row', alignItems: 'flex-start', marginTop: 26 },
  heroBar: {
    height: 10,
    marginTop: 14,
    borderRadius: 5,
    overflow: 'hidden',
    backgroundColor: 'rgba(26,7,16,0.18)',
  },
  heroFill: { height: 10, borderRadius: 5, backgroundColor: ON_RASP },
  heroFoot: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 16 },

  actions: { flexDirection: 'row', justifyContent: 'space-around', marginTop: 22 },
  action: { alignItems: 'center', gap: 8, minWidth: 64 },
  actionDisc: {
    width: 60,
    height: 60,
    borderRadius: 30,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: CARD,
  },
  problem: { marginTop: 16, textAlign: 'center' },
  hint: { marginTop: 14, textAlign: 'center' },

  section: { marginTop: 30 },
  sectionTitle: { marginBottom: 12, letterSpacing: -0.3 },
  card: { padding: 18, borderRadius: 24, backgroundColor: CARD },
  call: { marginTop: 22, gap: 8 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: {
    height: 38,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    paddingHorizontal: 14,
    borderRadius: 19,
    backgroundColor: CARD,
  },
  row: {
    minHeight: 50,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  rule: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: 'rgba(255,255,255,0.1)' },
  rowValue: { flexDirection: 'row', alignItems: 'center', gap: 5, flexShrink: 1 },

  weekHead: { flexDirection: 'row', alignItems: 'baseline', gap: 8 },
  days: { flexDirection: 'row', gap: 8, marginTop: 16 },
  day: { flex: 1, alignItems: 'center', gap: 8 },
  dayTrack: {
    width: '100%',
    height: 84,
    justifyContent: 'flex-end',
    borderRadius: 10,
    overflow: 'hidden',
    backgroundColor: 'rgba(255,255,255,0.05)',
  },
  dayAhead: {
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: 'rgba(255,255,255,0.12)',
    backgroundColor: 'transparent',
  },
  dayFill: { width: '100%', borderRadius: 10 },

  quiet: {
    height: 46,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    borderRadius: 23,
    backgroundColor: RAISED,
  },
  none: { alignItems: 'center', gap: 6, paddingVertical: 22 },
  payment: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12 },
  payBadge: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: RAISED,
  },
  struck: { textDecorationLine: 'line-through' },
  status: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 8, backgroundColor: RAISED },

  scrim: { ...StyleSheet.absoluteFillObject, backgroundColor: 'rgba(0,0,0,0.62)' },
  trayWrap: { ...StyleSheet.absoluteFillObject, justifyContent: 'flex-end', paddingHorizontal: 10 },
  tray: {
    padding: 22,
    borderRadius: 36,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.06)',
    backgroundColor: CARD,
  },
  trayHead: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  close: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: RAISED,
  },
  dial: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 26 },
  dialNumber: { flexDirection: 'row', alignItems: 'flex-start' },
  stepper: {
    width: 52,
    height: 52,
    borderRadius: 26,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: RAISED,
  },
  quick: { flexDirection: 'row', gap: 6, marginTop: 24 },
  quickChip: {
    flex: 1,
    height: 42,
    borderRadius: 21,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: RAISED,
  },
  go: {
    height: 56,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    borderRadius: 28,
    backgroundColor: colors.coral,
  },
  removeTray: { alignItems: 'center', gap: 10, paddingTop: 6 },
  removeLine: { textAlign: 'center', lineHeight: 21, maxWidth: 290 },
  twoButtons: { flexDirection: 'row', gap: 10, alignSelf: 'stretch', marginTop: 14 },
  keep: {
    flex: 1,
    height: 56,
    borderRadius: 28,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: RAISED,
  },
  remove: {
    flex: 1,
    height: 56,
    borderRadius: 28,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.coral,
  },
})
