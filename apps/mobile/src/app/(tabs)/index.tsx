import { router } from 'expo-router'
import { Fragment, useCallback, useEffect, useState } from 'react'
import {
  Pressable,
  RefreshControl,
  ScrollView,
  type StyleProp,
  StyleSheet,
  View,
  type ViewStyle,
} from 'react-native'
import Animated, { useAnimatedScrollHandler, useSharedValue } from 'react-native-reanimated'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { getSummary } from '@/lib/api'
import { chainName, isTestnet, onTempo, settlementToken } from '@/lib/config'
import { formatUsd } from '@/lib/money'
import { usePrefs } from '@/lib/prefs'
import { useStall } from '@/lib/stall'
import { useTerminal } from '@/lib/terminal'
import { colors } from '@/lib/theme'
import { type Entry, isUnnamed, useWallet } from '@/lib/wallet'
import { Avatar, Plane } from '@/ui/art'
import { dockClearance } from '@/ui/Dock'
import { type Door, DoorGrid } from '@/ui/Doors'
import { EntryRow } from '@/ui/EntryRow'
import { Glyph } from '@/ui/Glyph'
import { FIELD_OVERLAP, HomeField } from '@/ui/HomeField'
import { Icon } from '@/ui/Icon'
import { AllowanceCards, ended, KeysCard, WhoCanSpend } from '@/ui/keys'
import { MoneyTiles } from '@/ui/Money'
import { OtherDollarsCard } from '@/ui/OtherDollars'
import { Sticker, Txt } from '@/ui/primitives'
import { dollars } from '@/ui/StallParts'

/** How long money counts as just landed: long enough to notice it on the way back to Home. */
const FRESH_MS = 120_000

/**
 * Home leads with your money. The balance sits huge in a raspberry field with the four things you
 * do with it (Add, Send, Request, Cash out); Pay is the round button in the dock, one tap from
 * anywhere. Everything else rides up over the field in a black sheet, starting with four tiles
 * for the rest of the wallet (keys, private, shop, travel) so none of it waits below the fold,
 * then what just happened and the people you pay. A brand-new wallet gets the same field at an
 * honest $0.00, with three things to try above the tiles.
 */
export default function Home() {
  const { profile, balance, balanceUnread, activity, keys, refresh } = useWallet()
  const insets = useSafeAreaInsets()
  const [refreshing, setRefreshing] = useState(false)
  const fresh = useFresh(activity)
  const scroll = useSharedValue(0)
  const onScroll = useAnimatedScrollHandler((e) => {
    scroll.value = e.contentOffset.y
  })

  const onRefresh = useCallback(async () => {
    setRefreshing(true)
    await refresh()
    setRefreshing(false)
  }, [refresh])

  if (!profile) return null
  const firstRun = balance === 0n && activity.length === 0

  return (
    <Animated.ScrollView
      style={{ flex: 1, backgroundColor: colors.paper }}
      contentContainerStyle={{ paddingBottom: dockClearance + insets.bottom }}
      onScroll={onScroll}
      scrollEventThrottle={16}
      refreshControl={
        <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.white} />
      }
    >
      <HomeField
        name={profile.name}
        id={profile.address}
        greeting={firstRun ? 'Welcome to Ren' : greeting()}
        balance={balance}
        unread={balanceUnread}
        currency={profile.currency}
        fresh={fresh}
        scroll={scroll}
      />

      <View style={styles.sheet}>
        <View style={styles.grab} />

        {firstRun ? (
          <>
            <FirstSteps />
            <Doors style={{ marginTop: 12 }} />
            {/* Cash out and the dollar card both pay with a Tempo transfer to Ren. */}
            {onTempo ? <MoneyTiles /> : null}
            {/* Dollars someone sent privately are here even when the balance is empty. */}
            <OtherDollarsCard />
            <AllowanceCards />
          </>
        ) : (
          <>
            {balance === 0n ? <AddNotice /> : null}
            {/* A payment an agent is waiting on needs an answer, so it goes first. */}
            {keys.available && keys.approvals.length > 0 ? <KeysCard /> : null}
            <Doors style={balance === 0n ? { marginTop: 12 } : undefined} />

            <View style={[styles.head, { marginTop: 28 }]}>
              <Txt weight="heavy" size={21} style={styles.title}>
                Recent
              </Txt>
              {activity.length > 3 ? (
                <Pressable
                  accessibilityRole="link"
                  onPress={() => router.push('/(tabs)/activity')}
                  hitSlop={10}
                >
                  <Txt weight="bold" size={14} color={colors.teal}>
                    See all
                  </Txt>
                </Pressable>
              ) : null}
            </View>
            {activity.length === 0 ? (
              <Txt size={15} color={colors.muted} style={{ lineHeight: 22 }}>
                Your payments show up here the moment they land.
              </Txt>
            ) : (
              <View style={styles.listCard}>
                {activity.slice(0, 3).map((entry, i) => (
                  <Fragment key={entry.id}>
                    {i > 0 ? <View style={styles.rule} /> : null}
                    <EntryRow entry={entry} inset fresh={fresh?.id === entry.id} />
                  </Fragment>
                ))}
              </View>
            )}

            <People />

            <OtherDollarsCard />
            <AllowanceCards />
            <WhoCanSpend />
          </>
        )}
      </View>
    </Animated.ScrollView>
  )
}

/** Good morning, afternoon or evening, by the phone's clock. */
function greeting(now = new Date()) {
  const hour = now.getHours()
  if (hour >= 5 && hour < 12) return 'Good morning'
  if (hour >= 12 && hour < 18) return 'Good afternoon'
  return 'Good evening'
}

/**
 * The newest money in, if it landed in the last two minutes. Home re-renders when that time
 * runs out, so the chip and the glow are only ever about money that has just arrived.
 */
function useFresh(activity: Entry[]) {
  const newest = activity[0]
  const [now, setNow] = useState(() => Date.now())
  // A new entry is judged against the time it arrived, not when Home last rendered.
  useEffect(() => setNow(Date.now()), [newest?.id])
  const fresh =
    newest && (newest.kind === 'received' || newest.kind === 'added') && now - newest.at < FRESH_MS
      ? newest
      : null
  useEffect(() => {
    if (!fresh) return
    const timer = setTimeout(
      () => setNow(Date.now()),
      Math.max(0, fresh.at + FRESH_MS - Date.now()) + 50,
    )
    return () => clearTimeout(timer)
  }, [fresh])
  return fresh
}

/** Slots in the Send again row: with fewer people than this, the rest wait as empty rings. */
const SLOTS = 5

/**
 * The people you pay, one tap from paying them again. With nobody yet, an invite in their place:
 * empty rings where they'll appear, and the two ways to start (send, or show your code).
 */
function People() {
  const { contacts } = useWallet()
  if (contacts.length === 0)
    return (
      <View style={styles.invite}>
        <View style={styles.rings}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Pay someone new"
            onPress={() => router.push('/send')}
            style={({ pressed }) => [styles.newPerson, styles.ringSize, pressed && styles.pressed]}
          >
            <Icon name="plus" size={22} color={colors.teal} strokeWidth={2.4} />
          </Pressable>
          {[0, 1, 2].map((i) => (
            <View key={i} style={[styles.ring, styles.ringSize, { opacity: 1 - i * 0.25 }]} />
          ))}
          <View style={styles.invitePlane} pointerEvents="none">
            <Plane size={58} />
          </View>
        </View>
        <Txt weight="heavy" size={20} style={[styles.title, { marginTop: 16 }]}>
          Send to a friend
        </Txt>
        <Txt size={13} color={colors.muted} style={{ marginTop: 3, lineHeight: 19 }}>
          Type a name or paste their link. The people you pay show up here.
        </Txt>
        <View style={styles.inviteActions}>
          <Pressable
            accessibilityRole="button"
            onPress={() => router.push('/send')}
            style={({ pressed }) => [styles.pill, styles.pillPay, pressed && styles.pressed]}
          >
            <Glyph name="send" size={19} color={colors.dark} wash={0.22} />
            <Txt weight="heavy" size={15} color={colors.dark}>
              Send
            </Txt>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Your code, to get paid"
            onPress={() => router.push('/receive')}
            style={({ pressed }) => [styles.pill, styles.pillGlass, pressed && styles.pressed]}
          >
            <Glyph name="code" size={19} color={colors.ink} wash={0.22} />
            <Txt weight="heavy" size={15}>
              Your code
            </Txt>
          </Pressable>
        </View>
      </View>
    )

  const empty = Math.max(0, SLOTS - contacts.length)
  return (
    <>
      <Txt weight="heavy" size={21} style={[styles.title, styles.section]}>
        Send again
      </Txt>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={{ gap: 12, paddingRight: 20 }}
        style={{ marginHorizontal: -20, paddingLeft: 20 }}
      >
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Pay someone new"
          onPress={() => router.push('/send')}
          style={({ pressed }) => [styles.person, pressed && styles.pressed]}
        >
          <View style={styles.newPerson}>
            <Icon name="plus" size={22} color={colors.teal} strokeWidth={2.4} />
          </View>
          <Txt weight="semi" size={12.5} color={colors.onTint}>
            New
          </Txt>
        </Pressable>
        {contacts.slice(0, 8).map((c) => (
          <Pressable
            key={c.address}
            accessibilityRole="button"
            accessibilityLabel={`Send to ${c.name}`}
            onPress={() =>
              router.push({
                pathname: '/send/[to]',
                params: { to: c.address, name: c.name, cur: c.currency ?? '' },
              })
            }
            style={({ pressed }) => [styles.person, pressed && styles.pressed]}
          >
            <Avatar name={c.name} id={c.address} size={52} />
            <Txt weight="semi" size={12.5} color={colors.onTint} numberOfLines={1}>
              {isUnnamed(c.name) ? c.address.slice(0, 6) : c.name.split(' ')[0]}
            </Txt>
          </Pressable>
        ))}
        {Array.from({ length: empty }, (_, i) => (
          <View
            // biome-ignore lint/suspicious/noArrayIndexKey: empty rings have nothing else to key by
            key={i}
            style={styles.person}
            importantForAccessibility="no-hide-descendants"
            accessibilityElementsHidden
          >
            <View style={[styles.ring, styles.ringSize, { opacity: 1 - i * 0.2 }]} />
          </View>
        ))}
      </ScrollView>
    </>
  )
}

/** An empty balance: one line on how to put money in, at the top of the sheet. */
/** How money gets in off testnet: Ren on Tempo takes dollars sent to its address until card and bank top-ups open. */
const addMoneyLine = onTempo
  ? `Send ${settlementToken.symbol} on ${chainName} to your address.`
  : 'From a card or a bank transfer.'

function AddNotice() {
  return (
    <Sticker
      radius={24}
      fill={colors.card}
      onPress={() => router.push('/add-money')}
      accessibilityLabel={isTestnet ? 'Add test dollars' : 'Add money'}
      innerStyle={styles.notice}
    >
      <View style={styles.noticeIcon}>
        <Glyph name="add" size={22} color={colors.teal} wash={0.3} />
      </View>
      <View style={{ flex: 1 }}>
        <Txt weight="heavy" size={15}>
          {isTestnet ? 'Add test dollars to start' : 'Add money to start paying'}
        </Txt>
        <Txt size={13} color={colors.onTint}>
          {isTestnet
            ? `$5 a day, free on ${chainName} testnet. Arrives in about a second.`
            : addMoneyLine}
        </Txt>
      </View>
    </Sticker>
  )
}

/** A new wallet's first three things: money in, a payment, a friend. Each opens the real screen. */
function FirstSteps() {
  const steps = [
    {
      title: isTestnet ? 'Add test dollars' : 'Add money',
      line: isTestnet ? `$5 a day, free on ${chainName} testnet` : addMoneyLine,
      go: () => router.push('/add-money'),
    },
    {
      title: 'Pay at a shop',
      line: 'Scan their code or tap their phone',
      go: () => router.push('/scan'),
    },
    {
      title: 'Send to a friend',
      line: 'Type a name or paste their link',
      go: () => router.push('/send'),
    },
  ]
  return (
    <>
      <View style={styles.head}>
        <Txt weight="heavy" size={21} style={styles.title}>
          Three things to try
        </Txt>
        <Txt weight="bold" size={13} color={colors.muted}>
          0 of 3 done
        </Txt>
      </View>
      <View style={styles.listCard}>
        {steps.map((step, i) => {
          const next = i === 0
          return (
            <Fragment key={step.title}>
              {i > 0 ? <View style={[styles.rule, { marginHorizontal: 0 }]} /> : null}
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Step ${i + 1}. ${step.title}. ${step.line}`}
                onPress={step.go}
                style={({ pressed }) => [
                  styles.step,
                  next && { backgroundColor: colors.coralTint },
                  pressed && { opacity: 0.7 },
                ]}
              >
                <View
                  style={[
                    styles.stepNumber,
                    { backgroundColor: next ? colors.coral : colors.paper },
                  ]}
                >
                  <Txt weight="heavy" size={16} color={next ? colors.dark : colors.ink}>
                    {i + 1}
                  </Txt>
                </View>
                <View style={{ flex: 1 }}>
                  <Txt weight="heavy" size={15}>
                    {step.title}
                  </Txt>
                  <Txt weight="semi" size={13} color={next ? colors.onTint : colors.muted}>
                    {step.line}
                  </Txt>
                </View>
                <Icon name="chevron" size={18} strokeWidth={2.4} color={colors.muted} />
              </Pressable>
            </Fragment>
          )
        })}
      </View>
    </>
  )
}

/**
 * Your shop, one of the wallet's features: the way into shop mode, as on the web. With a shop it
 * shows today's takings and opens the shop; on a phone that's a shop's till it opens the till;
 * with neither, it opens a shop, owned by this wallet.
 */
function useShop() {
  const stall = useStall()
  const terminal = useTerminal()
  const { setMode } = usePrefs()
  const [today, setToday] = useState<{ total: string; count: number } | null>(null)

  useEffect(() => {
    if (!terminal.paired) return
    let live = true
    getSummary()
      .then((s) => live && setToday(s.today ?? null))
      .catch(() => {})
    return () => {
      live = false
    }
  }, [terminal.paired])

  const owned = stall.owned
  const till = !owned ? terminal.paired : null
  const shop = stall.stall
  const enter = (to: '/terminal' | '/terminal/today') => {
    setMode('terminal')
    router.replace(to)
  }
  if (owned && stall.complete)
    return {
      label: owned.name,
      title: today
        ? today.count > 0
          ? `${dollars(today.total)} today`
          : 'No sales yet'
        : shop
          ? shop.open
            ? 'Open'
            : 'Closed'
          : 'Your shop',
      line: 'Takings and till',
      go: () => enter('/terminal/today'),
    }
  if (till)
    return {
      label: 'Your till',
      title: till.merchantName,
      line: 'Take a payment',
      go: () => enter('/terminal'),
    }
  if (owned)
    return {
      label: 'Your shop',
      title: 'Finish it',
      line: 'A few steps left',
      go: () => router.push('/open-stall'),
    }
  return {
    label: 'Shop',
    title: 'Open a shop',
    line: 'Take payments here',
    go: () => router.push('/open-stall'),
  }
}

/**
 * The rest of the wallet, on the first screen rather than below it: who can spend, the private
 * balance, the shop and travel. Each tile shows where it stands now, not only its name.
 */
function Doors({ style }: { style?: StyleProp<ViewStyle> }) {
  const { keys, privacy } = useWallet()
  const shop = useShop()

  const live = keys.given.filter((k) => k.status === 'active' && !ended(k)).length
  const asks = keys.approvals.length
  const keyDoor: Door = {
    kind: 'keys',
    label: 'Keys',
    value:
      asks > 0
        ? `${asks} to approve`
        : live > 0
          ? `${live} can spend`
          : keys.status === 'ready'
            ? 'Only you'
            : 'Who can spend',
    line: 'Agents and people',
    ask: asks,
    go: () => router.push('/keys'),
  }

  const shown = privacy.status === 'ready' && privacy.balance !== null
  const privateDoor: Door = privacy.zone
    ? {
        kind: 'private',
        label: 'Private',
        value: shown
          ? formatUsd(privacy.balance ?? 0n)
          : privacy.status === 'opening'
            ? 'Opening…'
            : privacy.status === 'unreachable'
              ? 'Not answering'
              : 'Hidden',
        open: shown,
        hint: shown ? undefined : 'Private balance, hidden. Open it with Face ID',
        go: () => router.push('/private'),
      }
    : {
        kind: 'code',
        label: 'Get paid',
        value: 'Your code',
        go: () => router.push('/receive'),
      }

  const doors: Door[] = [
    ...(keys.available ? [keyDoor] : []),
    privateDoor,
    { kind: 'shop', label: shop.label, value: shop.title, line: shop.line, go: shop.go },
    {
      kind: 'travel',
      label: 'Travel',
      value: 'Flights, hotels',
      line: 'Paid in dollars',
      go: () => router.push('/travel'),
    },
  ]

  return <DoorGrid doors={doors} style={style} />
}

const styles = StyleSheet.create({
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
  head: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'baseline',
    marginBottom: 12,
  },
  title: { letterSpacing: -0.4 },
  section: { marginTop: 28, marginBottom: 12 },
  listCard: {
    borderRadius: 24,
    borderWidth: 2,
    borderColor: colors.line,
    backgroundColor: colors.card,
    overflow: 'hidden',
  },
  rule: {
    height: StyleSheet.hairlineWidth,
    marginHorizontal: 14,
    backgroundColor: colors.rule,
  },
  person: { alignItems: 'center', gap: 7, width: 56 },
  pressed: { transform: [{ scale: 0.96 }], opacity: 0.85 },
  newPerson: {
    width: 52,
    height: 52,
    borderRadius: 26,
    backgroundColor: colors.tealSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  invite: {
    marginTop: 28,
    padding: 18,
    borderRadius: 24,
    borderWidth: 2,
    borderColor: colors.line,
    backgroundColor: colors.card,
  },
  rings: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  ringSize: { width: 48, height: 48, borderRadius: 24 },
  ring: { borderWidth: 2, borderColor: colors.edge, borderStyle: 'dashed' },
  invitePlane: { position: 'absolute', right: -4, top: -12, transform: [{ rotate: '-8deg' }] },
  inviteActions: { flexDirection: 'row', gap: 10, marginTop: 16 },
  pill: {
    flex: 1,
    height: 48,
    borderRadius: 24,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  pillPay: { backgroundColor: colors.coral },
  pillGlass: { backgroundColor: colors.raised },
  notice: { padding: 12, paddingLeft: 14, flexDirection: 'row', alignItems: 'center', gap: 12 },
  noticeIcon: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: colors.tealSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  step: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12, paddingRight: 16 },
  stepNumber: {
    width: 38,
    height: 38,
    borderRadius: 19,
    borderWidth: 2,
    borderColor: colors.line,
    alignItems: 'center',
    justifyContent: 'center',
  },
})
