import * as Clipboard from 'expo-clipboard'
import * as Haptics from 'expo-haptics'
import { router } from 'expo-router'
import { useEffect, useMemo, useState } from 'react'
import {
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
  useWindowDimensions,
  View,
} from 'react-native'
import Animated, { FadeIn, FadeInLeft, FadeInRight } from 'react-native-reanimated'
import { type Address, getAddress, isAddressEqual } from 'viem'
import { chainName, notesTravel } from '@/lib/config'
import { parseScanned } from '@/lib/links'
import {
  applyKey,
  currencyInfo,
  type DisplayCurrency,
  displayCurrencies,
  formatLocal,
  formatUsd,
  groupTyped,
  toBase,
} from '@/lib/money'
import { rateLabel } from '@/lib/rates'
import { colors, fonts } from '@/lib/theme'
import { type Contact, type Entry, isUnnamed, useWallet } from '@/lib/wallet'
import { Avatar, Flyer } from '../art'
import { Icon, type IconName } from '../Icon'
import { Keypad } from '../Keypad'
import { Bob, Burst } from '../motion'
import { NameSheet } from '../NameSheet'
import { PillButton, TextLink, Txt } from '../primitives'
import { Stage as ReniStage } from '../Stage'
import { ArcRoute, type Leg } from './ArcRoute'
import { SlideToSend } from './SlideToSend'

/** Development only: dev-link sends already made this run. */
const autoSent = new Set<string>()

type Step = 'who' | 'amount' | 'review' | 'sent'
const order: Step[] = ['who', 'amount', 'review', 'sent']

export type Payee = {
  address: Address
  name?: string
  currency?: string
  amount?: string
  note?: string
  /** Their picture's code, from their link. */
  pic?: string
  rename?: boolean
  /** Development only: slide to send by itself, so every state can be screenshotted on a simulator. */
  autoSend?: boolean
}

const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`
const DAY = 86_400_000
const SIDE = 20

/**
 * Sending, in one sheet over Home: who, how much, a look at the route, slide to send, and the
 * same sheet becomes the receipt. The sheet is sized to each step, so it grows for the keypad and
 * settles low once the money has landed, showing your balance behind it as it drops.
 */
export function SendSheet({
  payee,
  privately = false,
  from,
}: {
  payee?: Payee
  privately?: boolean
  from?: string
}) {
  const { profile, balance, send, contacts, noteReaches, privacy, keys } = useWallet()
  // Private: into their private balance on the zone. On from Private; a switch from Send.
  const [secret, setSecret] = useState(privately && !!privacy.zone)
  // From an allowance someone gave this wallet (app/a/[code].tsx), or your own balance.
  const [source, setSource] = useState<string | null>(privately ? null : (from ?? null))
  const allowances = keys.held.filter((h) => h.live && h.remaining > 0n)
  const allowance = source ? allowances.find((h) => h.id === source) : undefined
  const giver = (owner: string) => {
    const known = contacts.find((c) => isAddressEqual(c.address, owner as `0x${string}`))?.name
    return known && !isUnnamed(known) ? known : short(owner)
  }
  const { width } = useWindowDimensions()
  const inner = width - SIDE * 2

  const [step, setStep] = useState<Step>(payee ? (payee.amount ? 'review' : 'amount') : 'who')
  const [back, setBack] = useState(false)
  const [to, setTo] = useState<Payee | null>(payee ?? null)
  const [typed, setTyped] = useState(payee?.amount ?? '')
  const [note, setNote] = useState(payee?.note ?? '')
  const [leg, setLeg] = useState<Leg>('waiting')
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const [entry, setEntry] = useState<Entry | null>(null)
  const [naming, setNaming] = useState(!!payee?.rename)
  /** Whether they can read a private note: null while asking Ren for their note key. */
  const [reaches, setReaches] = useState<boolean | null>(null)

  const moveTo = (next: Step) => {
    setBack(order.indexOf(next) < order.indexOf(step))
    setStep(next)
  }

  const saved = to ? contacts.find((c) => isAddressEqual(c.address, to.address))?.name : undefined
  const name = to ? (saved && !isUnnamed(saved) ? saved : to.name) || short(to.address) : ''
  const first = name.split(' ')[0]
  const theirs =
    to && (displayCurrencies as readonly string[]).includes(to.currency ?? '')
      ? (to.currency as DisplayCurrency)
      : null
  const local = theirs && theirs !== 'USD' ? theirs : null
  const dollars = typed === '' ? 0 : Number(typed)
  const amount = dollars > 0 ? toBase(dollars.toFixed(2)) : 0n
  const spendable = allowance ? allowance.remaining : balance
  const over = spendable !== null && amount > spendable

  const pick = (p: Payee) => {
    void Haptics.selectionAsync()
    setTo(p)
    if (p.amount) setTyped(p.amount)
    if (p.note) setNote(p.note)
    moveTo(p.amount ? 'review' : 'amount')
  }

  const close = () => (router.canGoBack() ? router.back() : router.replace('/(tabs)'))

  const go = async () => {
    if (!to) return
    setBusy(true)
    setProblem(null)
    setLeg('flying')
    const started = Date.now()
    try {
      const done: Entry = allowance
        ? await keys.spend(allowance, to.address, amount).then((r) => ({
            id: r.hash,
            kind: 'sent' as const,
            amount: amount.toString(),
            name,
            detail: `From ${giver(allowance.owner)}’s allowance`,
            address: to.address,
            txHash: r.hash,
            ms: r.ms,
            at: Date.now(),
          }))
        : secret
          ? await privacy.sendPrivately({ address: to.address, name }, amount).then((r) => ({
              id: r.hash,
              kind: 'sent' as const,
              amount: amount.toString(),
              name,
              detail: 'Sent privately',
              address: to.address,
              txHash: r.hash,
              ms: r.ms,
              at: Date.now(),
              private: 'both' as const,
            }))
          : await send(
              {
                address: to.address,
                name,
                currency: theirs ?? undefined,
                ...(to.pic ? { pic: to.pic } : {}),
              },
              amount,
              note.trim() || undefined,
            )
      // Let Reni finish the leg in flight: the flight is timed to about what the chain takes.
      await new Promise((r) => setTimeout(r, Math.max(0, 1360 - (Date.now() - started))))
      setLeg('landed')
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)
      await new Promise((r) => setTimeout(r, 620))
      setEntry(done)
      setBusy(false)
      moveTo('sent')
    } catch (error) {
      const message = error instanceof Error ? error.message : 'The money did not move.'
      setLeg('waiting')
      setBusy(false)
      if (!/cancel/i.test(message)) {
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error)
        setProblem(message)
      }
    }
  }

  const address = to?.address
  useEffect(() => {
    if (!address) return
    let live = true
    setReaches(null)
    void noteReaches(address).then((yes) => live && setReaches(yes))
    return () => {
      live = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [address])

  useEffect(() => {
    if (!__DEV__ || !payee?.autoSend || step !== 'review') return
    // Once per app run, however many times the dev link mounts this sheet.
    const once = `${payee.address}:${payee.amount ?? ''}:${payee.note ?? ''}`
    if (autoSent.has(once)) return
    const timer = setTimeout(() => {
      if (autoSent.has(once)) return
      autoSent.add(once)
      void go()
    }, 2500)
    return () => clearTimeout(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const enter = back ? FadeInLeft.duration(240) : FadeInRight.duration(260)
  const pad = { paddingHorizontal: SIDE, paddingBottom: 12 }

  return (
    <View style={styles.sheet}>
      {step === 'who' ? (
        <Animated.View key="who" entering={enter} style={pad}>
          <Who onPick={pick} />
        </Animated.View>
      ) : null}

      {step === 'amount' && to ? (
        <Animated.View key="amount" entering={enter} style={pad}>
          <View style={styles.top}>
            {payee ? null : <Round icon="back" label="Back" onPress={() => moveTo('who')} />}
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={isUnnamed(name) ? 'Add a name' : `Rename ${name}`}
              onPress={() => setNaming(true)}
              style={styles.whoRow}
            >
              <View>
                <Avatar name={name} id={to.address} pic={to.pic} size={44} />
                <View style={styles.pen}>
                  <Icon name={isUnnamed(name) ? 'plus' : 'pen'} size={10} color={colors.white} />
                </View>
              </View>
              <View style={{ flex: 1 }}>
                <Txt weight="semi" size={17} numberOfLines={1}>
                  To {isUnnamed(name) ? short(to.address) : name}
                </Txt>
                <Txt size={13} color={colors.muted} numberOfLines={1}>
                  {isUnnamed(name) ? 'Tap their face to add a name' : short(to.address)}
                </Txt>
              </View>
            </Pressable>
          </View>

          <View style={styles.entry}>
            <Txt
              weight="semi"
              size={64}
              style={[styles.big, typed === '' && { color: '#B4B9B8' }]}
              numberOfLines={1}
              adjustsFontSizeToFit
            >
              ${groupTyped(typed)}
            </Txt>
            <View style={styles.subRow}>
              {local && dollars > 0 ? (
                <View style={[styles.pill, { backgroundColor: colors.tealSoft }]}>
                  <Txt weight="semi" size={14}>
                    {first} sees ≈ {formatLocal(dollars, local)}
                  </Txt>
                </View>
              ) : null}
              {spendable !== null ? (
                <View style={[styles.pill, over && { backgroundColor: colors.coralSoft }]}>
                  <Txt weight="medium" size={14} color={over ? colors.danger : colors.onTint}>
                    {over
                      ? `${allowance ? 'The allowance has' : 'You have'} ${formatUsd(spendable)}`
                      : `${formatUsd(spendable)} ${allowance ? 'left in the allowance' : 'available'}`}
                  </Txt>
                </View>
              ) : null}
            </View>
            {allowances.length && !privately ? (
              <View
                style={styles.fromRow}
                accessibilityRole="radiogroup"
                accessibilityLabel="Pay from"
              >
                <Txt weight="heavy" size={12} color={colors.muted} style={{ letterSpacing: 0.6 }}>
                  FROM
                </Txt>
                <Pressable
                  onPress={() => setSource(null)}
                  style={[styles.fromItem, !allowance && styles.fromOn]}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: !allowance }}
                >
                  <Txt weight="bold" size={13} color={!allowance ? colors.white : colors.ink}>
                    Your balance
                  </Txt>
                </Pressable>
                {allowances.map((h) => (
                  <Pressable
                    key={h.id}
                    onPress={() => {
                      void Haptics.selectionAsync()
                      setSource(h.id)
                      setSecret(false)
                    }}
                    style={[styles.fromItem, allowance?.id === h.id && styles.fromAllow]}
                    accessibilityRole="radio"
                    accessibilityState={{ checked: allowance?.id === h.id }}
                  >
                    <Txt
                      weight="bold"
                      size={13}
                      color={allowance?.id === h.id ? colors.white : colors.ink}
                    >
                      {giver(h.owner)}’s · {formatUsd(h.remaining)}
                    </Txt>
                  </Pressable>
                ))}
              </View>
            ) : null}
            {privacy.zone && !allowance ? (
              <Pressable
                accessibilityRole="switch"
                accessibilityState={{ checked: secret }}
                accessibilityLabel="Send privately"
                onPress={() => {
                  void Haptics.selectionAsync()
                  setSecret((on) => !on)
                }}
                style={[styles.switchRow, secret && styles.switchRowOn]}
              >
                <View style={[styles.switchIcon, secret && styles.switchIconOn]}>
                  <Icon name="lock" size={16} color={secret ? colors.tealSoft : colors.ink} />
                </View>
                <View style={{ flex: 1 }}>
                  <Txt weight="bold" size={15} color={secret ? colors.white : colors.ink}>
                    Send privately
                  </Txt>
                  <Txt size={12} color={secret ? colors.onInk : colors.muted} numberOfLines={2}>
                    {secret
                      ? `Into their private balance. ${chainName} won’t show who it’s for`
                      : `${chainName} shows it as you paying them`}
                  </Txt>
                </View>
                <View style={[styles.track, secret && styles.trackOn]}>
                  <View style={[styles.knob, secret && styles.knobOn]} />
                </View>
              </Pressable>
            ) : null}
            {/* On Monad a note is sealed for the two of you; on Tempo it stays on this phone. */}
            {secret ? null : (
              <View style={styles.note}>
                {notesTravel ? <Icon name="lock" size={15} color={colors.muted} /> : null}
                <TextInput
                  value={note}
                  onChangeText={setNote}
                  placeholder={notesTravel ? 'Private note' : 'What’s it for?'}
                  placeholderTextColor={colors.muted}
                  maxLength={60}
                  accessibilityLabel={
                    notesTravel
                      ? 'Private note, only you and them can read it'
                      : 'What it’s for, kept on this phone'
                  }
                  style={styles.noteInput}
                />
              </View>
            )}
          </View>
          <Keypad onKey={(key) => setTyped((v) => applyKey(v, key))} size={56} />
          <View style={{ marginTop: 14 }}>
            <PillButton
              label={over ? 'More than you have' : 'Review'}
              disabled={amount === 0n || over}
              onPress={() => moveTo('review')}
            />
          </View>
          <NameSheet
            person={naming ? { address: to.address, name } : null}
            onClose={() => setNaming(false)}
          />
        </Animated.View>
      ) : null}

      {step === 'review' && to && profile ? (
        <Animated.View key="review" entering={enter} style={pad}>
          <View style={styles.top}>
            <Round
              icon="back"
              label="Change the amount"
              onPress={() => moveTo('amount')}
              disabled={busy}
            />
            <Txt weight="semi" size={17} style={{ flex: 1 }}>
              {busy
                ? `Sending to ${first}`
                : secret
                  ? 'Check and send privately'
                  : 'Check and send'}
            </Txt>
          </View>

          <View style={{ marginTop: 18 }}>
            <ArcRoute
              width={inner}
              you={{ name: profile.name, id: profile.address }}
              them={{ name, id: to.address, pic: to.pic }}
              leg={leg}
            />
          </View>

          <View style={styles.sums}>
            <Txt weight="bold" size={48} style={styles.big} numberOfLines={1} adjustsFontSizeToFit>
              {formatUsd(amount)}
            </Txt>
            <Txt size={15} color={colors.onTint}>
              {local
                ? `${first} gets ${formatUsd(amount)}, about ${formatLocal(dollars, local)}`
                : isUnnamed(name)
                  ? 'They get all of it'
                  : `${first} gets all of it`}
            </Txt>
          </View>

          <View style={styles.facts}>
            {secret ? <Fact label="Who knows" value={`You and ${first}`} icon="lock" /> : null}
            {secret ? (
              <Fact
                label={`${chainName} sees`}
                value={`${formatUsd(amount)} going in`}
                hint="Not who it’s for"
              />
            ) : null}
            <Fact label="Fee" value="$0.00, Ren covers it" />
            <Fact
              label="Arrives"
              value={secret ? 'In their private balance, in seconds' : 'In about a second'}
              icon="bolt"
            />
            {local ? (
              <Fact
                label="Rate"
                value={`1 USD ≈ ${currencyInfo[local].perUsd.toLocaleString('en-US', { maximumFractionDigits: currencyInfo[local].decimals === 0 ? 0 : 4 })} ${local}`}
                hint={rateLabel()}
              />
            ) : null}
            {secret ? null : note.trim() && notesTravel ? (
              <Fact
                label="Note"
                value={note.trim()}
                icon="lock"
                hint={
                  reaches === null
                    ? 'Sealing…'
                    : reaches
                      ? `Sealed: only you and ${first} can read it`
                      : `Sealed for you; ${first} can’t get private notes yet`
                }
              />
            ) : note.trim() ? (
              <Fact label="For" value={note.trim()} hint="Kept on this phone" />
            ) : null}
          </View>

          {problem ? (
            <Animated.View entering={FadeIn} style={styles.problem}>
              <Icon name="info" size={18} color={colors.danger} />
              <Txt weight="medium" size={14} color={colors.danger} style={{ flex: 1 }}>
                {problem}
                {/went through|hasn’t moved|nothing (moved|left|was paid|changed)/i.test(problem)
                  ? ''
                  : ' Your money hasn’t moved.'}
              </Txt>
            </Animated.View>
          ) : null}
          {over ? (
            <Txt
              weight="medium"
              size={14}
              color={colors.danger}
              style={{ textAlign: 'center', marginBottom: 10 }}
            >
              You have {formatUsd(balance ?? 0n)}. Add money or send less.
            </Txt>
          ) : null}

          <SlideToSend
            label={
              problem
                ? 'Slide to try again'
                : `Slide to send ${formatUsd(amount)}${secret ? ' privately' : ''}`
            }
            busy={busy}
            disabled={over || amount === 0n}
            onSend={go}
          />
          <Txt size={12} color={colors.muted} style={{ textAlign: 'center', marginTop: 10 }}>
            Face ID confirms it. Payments on {chainName} can’t be undone.
          </Txt>
        </Animated.View>
      ) : null}

      {step === 'sent' && to && entry ? (
        <Animated.View
          key="sent"
          entering={FadeIn.duration(320)}
          style={[pad, { alignItems: 'center', paddingTop: 22 }]}
        >
          <ReniStage pose={secret ? 'key' : 'cheer'} size={150} />
          <Burst
            spots={[
              { x: width / 2 - 110, y: 50, size: 24, fill: colors.yellow, delay: 0 },
              { x: width / 2 + 105, y: 34, size: 30, fill: colors.tealSoft, delay: 140 },
              { x: width / 2 + 84, y: 150, size: 18, fill: colors.yellow, delay: 280 },
              { x: width / 2 - 90, y: 160, size: 20, fill: colors.tealSoft, delay: 420 },
            ]}
          />
          <Txt weight="bold" size={44} style={[styles.big, { marginTop: 10 }]}>
            {secret ? 'Sent privately' : 'Sent'}
          </Txt>
          <Txt weight="medium" size={18} style={{ textAlign: 'center', marginTop: 2 }}>
            {secret
              ? `${formatUsd(amount)} is in ${first}’s private balance. Only the two of you know.`
              : `${formatUsd(amount)} landed with ${first}${local ? `, about ${formatLocal(dollars, local)}` : ''}`}
          </Txt>
          <View style={styles.time}>
            <Icon name="bolt" size={16} color={colors.white} />
            <Txt weight="semi" size={14} color={colors.white}>
              {entry.ms
                ? `${secret ? 'Sent' : 'Arrived'} in ${(entry.ms / 1000).toFixed(2)} s on ${chainName}`
                : `Arrived on ${chainName}`}
            </Txt>
          </View>
          <View style={{ alignSelf: 'stretch', marginTop: 22, gap: 12 }}>
            <PillButton label="Done" icon="check" onPress={close} />
            <View style={{ alignItems: 'center' }}>
              <TextLink
                label={secret ? 'See private activity' : 'See receipt'}
                onPress={() => {
                  close()
                  if (secret) router.push('/private')
                  else router.push({ pathname: '/receipt/[id]', params: { id: entry.id } })
                }}
              />
            </View>
          </View>
        </Animated.View>
      ) : null}
    </View>
  )
}

/** Who to send to: one field for a name, an address or a link; your recent people one tap away. */
function Who({ onPick }: { onPick: (p: Payee) => void }) {
  const { contacts, activity } = useWallet()
  const [text, setText] = useState('')
  const [problem, setProblem] = useState<string | null>(null)
  const [naming, setNaming] = useState<Contact | null>(null)

  const people = useMemo(() => {
    const lastWith = (a: Address) => activity.find((e) => e.address && isAddressEqual(e.address, a))
    return contacts
      .map((c) => ({ ...c, last: lastWith(c.address) }))
      .sort((x, y) => (y.last?.at ?? 0) - (x.last?.at ?? 0))
  }, [contacts, activity])

  const query = text.trim().toLowerCase()
  const shown = query
    ? people.filter(
        (p) => p.name.toLowerCase().includes(query) || p.address.toLowerCase().includes(query),
      )
    : people
  const direct = query ? parseScanned(text) : null

  const go = (value: string) => {
    const scanned = parseScanned(value)
    if (!scanned) return setProblem('That isn’t a Ren link or a wallet address.')
    if (scanned.kind === 'charge')
      return router.replace({ pathname: '/pay/[id]', params: { id: scanned.id } })
    if (scanned.kind === 'pair')
      return router.replace({ pathname: '/terminal/setup', params: { code: scanned.code } })
    if (scanned.kind === 'stall')
      return router.replace({
        pathname: '/s/[slug]',
        params: { slug: scanned.slug, ...(scanned.table ? { table: scanned.table } : {}) },
      })
    onPick({
      address: getAddress(scanned.address),
      name: scanned.name,
      currency: scanned.currency,
      amount: scanned.amount,
      note: scanned.note,
      pic: scanned.pic,
    })
  }

  const paste = async () => {
    const clip = (await Clipboard.getStringAsync()).trim()
    if (!clip) return setProblem('Nothing to paste. Ask them for their Ren link.')
    setText(clip)
    setProblem(parseScanned(clip) ? null : 'That isn’t a Ren link or a wallet address.')
  }

  return (
    <View style={{ paddingTop: 24 }}>
      <Txt weight="bold" size={30} style={{ letterSpacing: -0.8 }}>
        Send to
      </Txt>

      <View style={[styles.field, problem ? { borderColor: colors.danger } : null]}>
        <Icon name="send" size={18} color={colors.muted} />
        <TextInput
          value={text}
          onChangeText={(v) => {
            setText(v)
            setProblem(null)
          }}
          onSubmitEditing={() => go(text)}
          placeholder="Name, address or link"
          placeholderTextColor={colors.muted}
          autoCapitalize="none"
          autoCorrect={false}
          returnKeyType="go"
          style={styles.input}
        />
        {text ? (
          <FieldButton icon="close" label="Clear" onPress={() => setText('')} />
        ) : (
          <>
            <FieldButton icon="copy" label="Paste" onPress={paste} />
            <FieldButton icon="scan" label="Scan" onPress={() => router.push('/scan')} solid />
          </>
        )}
      </View>
      {problem ? (
        <Txt
          weight="medium"
          size={14}
          color={colors.danger}
          style={{ marginTop: 8, marginLeft: 6 }}
        >
          {problem}
        </Txt>
      ) : null}

      {direct && direct.kind === 'person' ? (
        <Pressable
          accessibilityRole="button"
          onPress={() => go(text)}
          style={({ pressed }) => [styles.direct, pressed && { transform: [{ scale: 0.98 }] }]}
        >
          <Avatar
            name={direct.name ?? direct.address}
            id={direct.address}
            pic={direct.kind === 'person' ? direct.pic : undefined}
            size={48}
          />
          <View style={{ flex: 1 }}>
            <Txt weight="semi" size={16} color={colors.white}>
              Send to {direct.name || short(direct.address)}
            </Txt>
            <Txt size={13} color={colors.onInk}>
              {direct.amount
                ? `They asked for $${direct.amount}`
                : `${chainName} address, ready to pay`}
            </Txt>
          </View>
          <View style={styles.directGo}>
            <Icon name="arrow" size={20} />
          </View>
        </Pressable>
      ) : null}

      {people.length === 0 && !direct ? (
        <View style={styles.empty}>
          <Bob>
            <Flyer size={120} />
          </Bob>
          <Txt weight="semi" size={18}>
            Send your first payment
          </Txt>
          <Txt
            size={14}
            color={colors.muted}
            style={{ textAlign: 'center', marginTop: 4, lineHeight: 20 }}
          >
            Scan a friend’s Ren code or paste their link. They’ll be saved here for next time.
          </Txt>
        </View>
      ) : null}

      {!query && people.length > 3 ? (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          style={{ marginHorizontal: -SIDE, marginTop: 20 }}
          contentContainerStyle={{ paddingHorizontal: SIDE, gap: 12 }}
        >
          {people.slice(0, 8).map((p) => (
            <Pressable
              key={p.address}
              accessibilityRole="button"
              accessibilityLabel={`Send to ${p.name}`}
              accessibilityHint="Hold to rename"
              onPress={() => onPick({ address: p.address, name: p.name, currency: p.currency })}
              onLongPress={() => setNaming(p)}
              style={({ pressed }) => [styles.recent, pressed && { transform: [{ scale: 0.94 }] }]}
            >
              <Avatar name={p.name} id={p.address} size={60} />
              <Txt weight="semi" size={13} numberOfLines={1}>
                {isUnnamed(p.name) ? p.address.slice(0, 6) : p.name.split(' ')[0]}
              </Txt>
            </Pressable>
          ))}
        </ScrollView>
      ) : null}

      {shown.length > 0 ? (
        <>
          <Txt weight="semi" size={14} color={colors.muted} style={styles.section}>
            {query ? `Matches (${shown.length})` : 'Everyone'}
          </Txt>
          <View style={styles.list}>
            <ScrollView
              style={{ maxHeight: 64 * 4.5 }}
              keyboardShouldPersistTaps="handled"
              nestedScrollEnabled
            >
              {shown.map((p, i) => (
                <Pressable
                  key={p.address}
                  accessibilityRole="button"
                  accessibilityLabel={`Send to ${p.name}`}
                  accessibilityHint="Hold to rename"
                  onPress={() => onPick({ address: p.address, name: p.name, currency: p.currency })}
                  onLongPress={() => setNaming(p)}
                  style={({ pressed }) => [
                    styles.row,
                    i < shown.length - 1 && styles.rule,
                    pressed && { backgroundColor: colors.sunken },
                  ]}
                >
                  <Avatar name={p.name} id={p.address} size={42} />
                  <View style={{ flex: 1 }}>
                    <Txt weight="semi" size={16} numberOfLines={1}>
                      {isUnnamed(p.name) ? short(p.address) : p.name}
                    </Txt>
                    <Txt size={13} color={colors.muted} numberOfLines={1}>
                      {story(p.last)}
                    </Txt>
                  </View>
                  <Icon name="arrow" size={18} color={colors.muted} />
                </Pressable>
              ))}
            </ScrollView>
          </View>
        </>
      ) : query && !direct ? (
        <Txt size={15} color={colors.muted} style={{ marginTop: 16, marginLeft: 6 }}>
          No one matches “{text.trim()}”. Paste their Ren link or a full address.
        </Txt>
      ) : null}
      <NameSheet person={naming} onClose={() => setNaming(null)} />
    </View>
  )
}

function ago(at: number) {
  const days = Math.floor((Date.now() - at) / DAY)
  if (days <= 0) return 'today'
  if (days === 1) return 'yesterday'
  if (days < 7) return `${days}d ago`
  return new Date(at).toLocaleDateString([], { day: 'numeric', month: 'short' })
}

/** One line about your history with someone: the latest money that moved between you. */
function story(last: Entry | undefined) {
  if (!last) return 'No payments yet'
  const amount = formatUsd(BigInt(last.amount))
  return last.kind === 'sent' || last.kind === 'paid'
    ? `You sent ${amount} · ${ago(last.at)}`
    : `Paid you ${amount} · ${ago(last.at)}`
}

function Fact({
  label,
  value,
  hint,
  icon,
}: {
  label: string
  value: string
  hint?: string
  icon?: IconName
}) {
  return (
    <View style={styles.fact}>
      <Txt size={15} color={colors.muted}>
        {label}
      </Txt>
      <View style={{ flexShrink: 1, alignItems: 'flex-end' }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
          {icon ? (
            <Icon name={icon} size={15} color={icon === 'bolt' ? colors.coral : colors.ink} />
          ) : null}
          <Txt weight="semi" size={15} numberOfLines={1}>
            {value}
          </Txt>
        </View>
        {hint ? (
          <Txt size={12} color={colors.muted}>
            {hint}
          </Txt>
        ) : null}
      </View>
    </View>
  )
}

function Round({
  icon,
  label,
  onPress,
  disabled,
}: {
  icon: IconName
  label: string
  onPress: () => void
  disabled?: boolean
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      hitSlop={8}
      disabled={disabled}
      onPress={() => {
        void Haptics.selectionAsync()
        onPress()
      }}
      style={({ pressed }) => [
        styles.round,
        disabled && { opacity: 0.35 },
        pressed && { transform: [{ scale: 0.92 }] },
      ]}
    >
      <Icon name={icon} size={20} />
    </Pressable>
  )
}

function FieldButton({
  icon,
  label,
  onPress,
  solid,
}: {
  icon: IconName
  label: string
  onPress: () => void
  solid?: boolean
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      hitSlop={6}
      onPress={onPress}
      style={({ pressed }) => [
        styles.fieldButton,
        solid && { backgroundColor: colors.coral },
        pressed && { transform: [{ scale: 0.94 }] },
      ]}
    >
      <Icon name={icon} size={18} color={solid ? colors.white : colors.ink} />
    </Pressable>
  )
}

const styles = StyleSheet.create({
  fromRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6, marginTop: 10 },
  fromItem: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 999,
    borderWidth: 2,
    borderColor: colors.line,
    backgroundColor: colors.raised,
  },
  fromOn: { backgroundColor: colors.chosen },
  fromAllow: { backgroundColor: colors.tealDeep },
  sheet: { backgroundColor: colors.paper },
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginTop: 12,
    paddingVertical: 9,
    paddingHorizontal: 11,
    borderRadius: 18,
    borderWidth: 2,
    borderColor: colors.line,
    backgroundColor: colors.surface,
  },
  switchRowOn: { backgroundColor: colors.chosen },
  switchIcon: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: colors.sunken,
    alignItems: 'center',
    justifyContent: 'center',
  },
  switchIconOn: { backgroundColor: '#3D3438' },
  track: {
    width: 42,
    height: 24,
    borderRadius: 12,
    borderWidth: 2,
    borderColor: colors.line,
    backgroundColor: colors.sunken,
    justifyContent: 'center',
    paddingHorizontal: 2,
  },
  trackOn: { backgroundColor: colors.teal, borderColor: colors.white },
  knob: {
    width: 16,
    height: 16,
    borderRadius: 8,
    borderWidth: 2,
    borderColor: colors.line,
    backgroundColor: colors.raised,
  },
  knobOn: { transform: [{ translateX: 18 }] },
  top: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingTop: 24 },
  round: {
    width: 40,
    height: 40,
    borderRadius: 20,
    borderWidth: 2,
    borderColor: colors.line,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  whoRow: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 12 },
  pen: {
    position: 'absolute',
    right: -3,
    bottom: -3,
    width: 18,
    height: 18,
    borderRadius: 9,
    borderWidth: 2,
    borderColor: colors.paper,
    backgroundColor: colors.coral,
    alignItems: 'center',
    justifyContent: 'center',
  },
  entry: { alignItems: 'center', paddingTop: 18, paddingBottom: 14 },
  big: { letterSpacing: -2 },
  subRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: 8,
    marginTop: 2,
  },
  pill: {
    height: 30,
    paddingHorizontal: 12,
    borderRadius: 15,
    backgroundColor: colors.sunken,
    justifyContent: 'center',
  },
  note: {
    marginTop: 14,
    width: 240,
    height: 42,
    borderRadius: 21,
    paddingLeft: 14,
    paddingRight: 16,
    borderWidth: 2,
    borderColor: colors.line,
    backgroundColor: colors.surface,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  noteInput: { flex: 1, height: '100%', fontFamily: fonts.medium, fontSize: 15, color: colors.ink },
  sums: { alignItems: 'center', marginTop: 4 },
  facts: {
    marginTop: 18,
    marginBottom: 16,
    borderRadius: 22,
    borderWidth: 2,
    borderColor: colors.line,
    backgroundColor: colors.surface,
    paddingHorizontal: 16,
    paddingVertical: 6,
  },
  fact: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 9,
  },
  problem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 12,
    padding: 12,
    borderRadius: 16,
    backgroundColor: colors.coralSoft,
  },
  time: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 14,
    height: 34,
    paddingHorizontal: 14,
    borderRadius: 17,
    backgroundColor: colors.fill,
  },
  field: {
    marginTop: 14,
    height: 50,
    borderRadius: 25,
    borderWidth: 2,
    borderColor: colors.line,
    backgroundColor: colors.surface,
    flexDirection: 'row',
    alignItems: 'center',
    paddingLeft: 18,
    paddingRight: 7,
    gap: 10,
  },
  input: { flex: 1, height: '100%', fontFamily: fonts.medium, fontSize: 16, color: colors.ink },
  fieldButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: colors.sunken,
    alignItems: 'center',
    justifyContent: 'center',
  },
  direct: {
    marginTop: 12,
    borderRadius: 24,
    backgroundColor: colors.fill,
    padding: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  directGo: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  section: { marginTop: 20, marginBottom: 8, marginLeft: 4 },
  recent: { width: 68, alignItems: 'center', gap: 6 },
  list: {
    borderRadius: 22,
    borderWidth: 2,
    borderColor: colors.line,
    backgroundColor: colors.surface,
    overflow: 'hidden',
  },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, height: 56 },
  rule: { borderBottomWidth: 1, borderColor: colors.sunken },
  empty: { alignItems: 'center', paddingTop: 18, paddingHorizontal: 12 },
})
