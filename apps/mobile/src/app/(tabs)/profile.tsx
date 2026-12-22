import {
  gummyOf,
  PICTURE_EMOJI,
  PICTURE_TONES,
  type Picture,
  pictureCode,
  readPicture,
} from '@kova/monad'
import * as Clipboard from 'expo-clipboard'
import * as Haptics from 'expo-haptics'
import { router, useLocalSearchParams } from 'expo-router'
import * as WebBrowser from 'expo-web-browser'
import { type ReactNode, useEffect, useMemo, useRef, useState } from 'react'
import { Pressable, ScrollView, Share, StyleSheet, Text, View } from 'react-native'
import Animated, { FadeInUp } from 'react-native-reanimated'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { chainName, isTestnet, network, onTempo, webUrl } from '@/lib/config'
import { personLink } from '@/lib/links'
import { currencyInfo, formatUsd } from '@/lib/money'
import { rateLabel, ratesLive } from '@/lib/rates'
import {
  endSession,
  SESSION_IDLE_MS,
  SESSION_LIMIT,
  TAP_LIMIT,
  useSessionState,
} from '@/lib/session'
import { useStall } from '@/lib/stall'
import { colors } from '@/lib/theme'
import { vaultSavedAt } from '@/lib/vault'
import { useWallet } from '@/lib/wallet'
import { Avatar, peekEdge, ReniPeek } from '@/ui/art'
import { dockClearance } from '@/ui/Dock'
import { Face } from '@/ui/Face'
import { Icon, type IconName } from '@/ui/Icon'
import { PassCode } from '@/ui/PassCode'
import { CurrencySheet } from '@/ui/ProfileForm'
import { Txt } from '@/ui/primitives'
import { Tray } from '@/ui/Tray'

/** Ren's raspberry, and the ink that sits on it. */
const RASP = colors.coral
const INK = colors.dark
/** Ink at a share of full strength, for the quieter lines on the pass. */
const inkSoft = (alpha: number) => `rgba(30,26,28,${alpha})`
/** The pass's code tile: a warm white, so the dots read as ink on paper. */
const TILE = '#FFF4F6'
const CARD = colors.surface
const RAISED = '#232022'
const PEEK = 108

const dollars = (base: bigint) => formatUsd(base).replace(/\.00$/, '')

/** A smaller name when its longest word wouldn't fit beside the code at full size. */
function nameSize(name: string) {
  const longest = Math.max(0, ...name.split(/\s+/).map((word) => word.length))
  if (longest > 11) return 26
  if (longest > 7 || name.length > 16) return 31
  return 38
}

/**
 * You. Your Ren pass on top (name, address, the code people scan to pay you), round Copy, Share
 * and Scan under it, then short rows that each answer one thing: is the passkey open, is there a
 * backup, what your money shows in, and the ways money leaves. The passkey's rules open in a tray.
 * The web's You is the same screen (apps/web components/wallet/profile.tsx).
 */
export default function Profile() {
  const { profile, activity, contacts, setCurrency, signOut, account } = useWallet()
  const stall = useStall()
  const session = useSessionState()
  const insets = useSafeAreaInsets()
  const [confirmRemove, setConfirmRemove] = useState(false)
  const [copied, setCopied] = useState(false)
  const [tray, setTray] = useState<'passkey' | 'picture' | null>(null)
  const [picking, setPicking] = useState(false)
  const [vaultAt, setVaultAt] = useState<number | null>(null)
  useEffect(() => {
    void vaultSavedAt().then(setVaultAt)
  }, [])
  // Development only: kova://profile?scroll=end opens at the bottom, ?tray=passkey (or picture,
  // with &pic=<code> to start the picker on a mode) with that tray up.
  const {
    scroll,
    tray: openTray,
    pic: devPic,
  } = useLocalSearchParams<{ scroll?: string; tray?: string; pic?: string }>()
  const scroller = useRef<ScrollView>(null)
  useEffect(() => {
    if (__DEV__ && scroll === 'end')
      setTimeout(() => scroller.current?.scrollToEnd({ animated: false }), 400)
    if (__DEV__ && (openTray === 'passkey' || openTray === 'picture'))
      setTimeout(() => setTray(openTray), 400)
  }, [scroll, openTray])

  const stats = useMemo(() => {
    const out = activity.filter((e) => e.kind === 'paid' || e.kind === 'sent')
    const moved = activity.reduce((sum, e) => sum + BigInt(e.amount), 0n)
    return { payments: out.length, people: contacts.length, moved }
  }, [activity, contacts])

  if (!profile) return null
  const since = new Date(profile.createdAt ?? activity.at(-1)?.at ?? Date.now())
  const link = personLink({
    address: profile.address,
    name: profile.name,
    currency: profile.currency,
    pic: profile.pic,
  })
  const money = currencyInfo[profile.currency]
  const clock = `${Math.floor(session.msLeft / 60_000)}:${String(
    Math.floor((session.msLeft % 60_000) / 1000),
  ).padStart(2, '0')}`
  const backedUp = Boolean(account?.config)

  const copy = async () => {
    await Clipboard.setStringAsync(profile.address)
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)
    setCopied(true)
    setTimeout(() => setCopied(false), 1500)
  }

  return (
    <ScrollView
      ref={scroller}
      style={{ flex: 1, backgroundColor: colors.paper }}
      contentContainerStyle={{
        paddingTop: insets.top + 8,
        paddingHorizontal: 20,
        paddingBottom: dockClearance + insets.bottom,
      }}
    >
      <Txt weight="bold" size={32} style={{ letterSpacing: -1 }}>
        You
      </Txt>

      {/* The pass */}
      <Animated.View entering={FadeInUp.duration(420)} style={styles.pass}>
        <View style={styles.peek} pointerEvents="none">
          <ReniPeek width={PEEK} />
        </View>
        <View style={styles.passTop}>
          <Txt weight="medium" size={13} color={inkSoft(0.72)}>
            Member since {since.toLocaleDateString([], { month: 'short', year: 'numeric' })}
          </Txt>
          <View style={styles.net}>
            <View style={styles.netDot} />
            <Txt weight="bold" size={12} color={INK}>
              {chainName} {network.id === 'testnet' ? 'testnet' : 'mainnet'}
            </Txt>
          </View>
        </View>
        <View style={styles.passMid}>
          <View style={{ flex: 1, gap: 10 }}>
            <Txt
              weight="bold"
              size={nameSize(profile.name)}
              color={INK}
              style={{ letterSpacing: -nameSize(profile.name) * 0.04 }}
            >
              {profile.name || 'Your wallet'}
            </Txt>
            <Txt weight="semi" size={15} color={inkSoft(0.78)}>
              {profile.address.slice(0, 6)}…{profile.address.slice(-4)}
            </Txt>
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Show your Ren code bigger"
            onPress={() => router.push('/receive')}
            style={({ pressed }) => [styles.code, pressed && { transform: [{ scale: 0.97 }] }]}
          >
            <PassCode value={link} size={108} ink={INK} coin={RASP} />
          </Pressable>
        </View>
        {stats.payments > 0 || stats.people > 0 ? (
          <View style={styles.stats}>
            <Stat
              value={String(stats.payments)}
              label={stats.payments === 1 ? 'payment' : 'payments'}
            />
            <Stat value={String(stats.people)} label={stats.people === 1 ? 'person' : 'people'} />
            <Stat value={formatUsd(stats.moved)} label="moved" />
          </View>
        ) : null}
      </Animated.View>

      <View style={styles.actions}>
        <Action
          icon={copied ? 'check' : 'copy'}
          label={copied ? 'Copied' : 'Copy'}
          done={copied}
          onPress={copy}
        />
        <Action
          icon="share"
          label="Share"
          onPress={() =>
            void Share.share({
              message: profile.name ? `Pay ${profile.name} on Ren: ${link}` : link,
            })
          }
        />
        <Action icon="scan" label="Scan" onPress={() => router.push('/scan')} />
      </View>

      <View style={styles.group}>
        <Row
          icon="user"
          lead={<Avatar name={profile.name || 'You'} id={profile.address} size={34} />}
          label="Picture"
          onPress={() => setTray('picture')}
          value={
            <Txt weight="medium" size={15} color={colors.muted}>
              {PICTURE_KIND[readPicture(profile.pic).kind]}
            </Txt>
          }
        />
        {profile.demo ? null : (
          <Row
            icon="face"
            label="Passkey"
            onPress={() => setTray('passkey')}
            value={
              session.open ? (
                <Txt weight="bold" size={15} color={RASP} style={{ fontVariant: ['tabular-nums'] }}>
                  Open {clock}
                </Txt>
              ) : (
                <View style={styles.valueRow}>
                  <Icon name="lock" size={14} color={colors.muted} />
                  <Txt weight="medium" size={15} color={colors.muted}>
                    Locked
                  </Txt>
                </View>
              )
            }
          />
        )}
        {/* A backup signer on Tempo (app/backup.tsx): lose the phone, keep the wallet. */}
        {onTempo && !profile.demo ? (
          <Row
            icon={backedUp ? 'check' : 'lock'}
            label="Backup"
            onPress={() => router.push('/backup')}
            value={
              backedUp ? (
                <Txt weight="medium" size={15} color={colors.muted}>
                  {account?.signers.length} keys
                </Txt>
              ) : (
                <View style={styles.pill}>
                  <Txt weight="bold" size={13} color={INK}>
                    Set up
                  </Txt>
                </View>
              )
            }
          />
        ) : null}
        <Row
          icon="web"
          label="Money shows in"
          sub={
            profile.currency === 'USD'
              ? undefined
              : `$1 = ${money.symbol}${money.perUsd.toLocaleString('en-US', {
                  maximumFractionDigits: money.decimals === 0 ? 2 : 4,
                })}, ${ratesLive() ? rateLabel() : 'reference rate'}`
          }
          onPress={() => setPicking(true)}
          chevron="chevronDown"
          value={
            <Txt weight="medium" size={15} color={colors.muted}>
              {money.symbol} {profile.currency}
            </Txt>
          }
        />
      </View>

      <View style={styles.group}>
        {/* On Tempo: one Cash out, as on Home (app/cash-out-world.tsx). On Monad, Ramp's off-ramp
            runs on the web, mainnet only: on testnet there's nothing to cash out. */}
        {onTempo ? (
          <Row icon="bank" label="Cash out" onPress={() => router.push('/cash-out-world')} />
        ) : isTestnet ? null : (
          <Row
            icon="bank"
            label="Cash out"
            onPress={() => void WebBrowser.openBrowserAsync(`${webUrl}/wallet/cash-out`)}
          />
        )}
        {onTempo ? (
          <Row icon="card" label="Dollar card" onPress={() => router.push('/dollar-card')} />
        ) : null}
        {/* Shared wallets (any two of three approve) run in the browser, where this same passkey
            approves (apps/web components/wallet/shared.tsx). */}
        {onTempo ? (
          <Row
            icon="user"
            label="Shared wallets"
            onPress={() => void WebBrowser.openBrowserAsync(`${webUrl}/wallet/shared`)}
          />
        ) : null}
        {/* Paying from a phone with no data, by dialling Ren's USSD code. Monad only for now. */}
        {onTempo ? null : (
          <Row icon="keypad" label="Pay by USSD" onPress={() => router.push('/ussd')} />
        )}
      </View>

      {profile.demo ? (
        <View style={styles.note}>
          <Icon name="info" size={18} color={colors.muted} />
          <Txt size={14} color={colors.muted} style={{ flex: 1, lineHeight: 20 }}>
            {isTestnet
              ? `You’re in the demo account: a shared test wallet with test dollars, on ${chainName} testnet.`
              : 'You’re in the demo account: a shared wallet for trying Ren, with a few dollars in it.'}{' '}
            Your own Ren wallet is a passkey: remove this one and choose “Create my wallet”.
          </Txt>
        </View>
      ) : null}

      <View style={{ marginTop: 26, alignItems: 'center' }}>
        {confirmRemove ? (
          <View style={styles.confirm}>
            <Txt weight="semi" size={16}>
              Remove this wallet from the phone?
            </Txt>
            <Txt size={14} color={colors.muted} style={{ marginTop: 4, lineHeight: 20 }}>
              {profile.demo
                ? 'It’s the shared demo account: sign in again with its username and password whenever you like.'
                : stall.owned
                  ? `Your money stays in the wallet, and ${stall.owned.name} keeps paying into it. Your passkey brings it back here any time: choose “I already have Ren”.`
                  : 'Your money stays in the wallet. Your passkey brings it back here, or on any phone, any time: choose “I already have Ren”.'}
            </Txt>
            <View style={{ flexDirection: 'row', gap: 10, marginTop: 14 }}>
              <Pressable
                accessibilityRole="button"
                onPress={() => setConfirmRemove(false)}
                style={[styles.small, { backgroundColor: RAISED }]}
              >
                <Txt weight="semi" size={15}>
                  Keep it
                </Txt>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                onPress={async () => {
                  await signOut()
                  router.replace('/welcome')
                }}
                style={[styles.small, { backgroundColor: colors.danger }]}
              >
                <Txt weight="semi" size={15} color={INK}>
                  Remove wallet
                </Txt>
              </Pressable>
            </View>
          </View>
        ) : (
          <Pressable accessibilityRole="button" onPress={() => setConfirmRemove(true)} hitSlop={10}>
            <Txt weight="semi" size={15} color={colors.muted}>
              Remove wallet from this phone
            </Txt>
          </Pressable>
        )}
      </View>

      <CurrencySheet
        visible={picking}
        value={profile.currency}
        onClose={() => setPicking(false)}
        onPick={(next) => {
          void Haptics.selectionAsync()
          void setCurrency(next)
          setPicking(false)
        }}
      />

      <Tray open={tray === 'picture'} onClose={() => setTray(null)}>
        {tray === 'picture' ? (
          <PicturePicker start={__DEV__ ? devPic : undefined} onDone={() => setTray(null)} />
        ) : null}
      </Tray>

      <Tray open={tray === 'passkey'} onClose={() => setTray(null)}>
        <View style={styles.trayHead}>
          <Txt weight="bold" size={18} style={{ flex: 1 }}>
            Your passkey
          </Txt>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Close"
            onPress={() => setTray(null)}
            style={styles.close}
          >
            <Icon name="close" size={16} />
          </Pressable>
        </View>
        <View style={styles.state} accessibilityLiveRegion="polite">
          <Icon
            name={session.open ? 'face' : 'lock'}
            size={24}
            color={session.open ? RASP : colors.ink}
          />
          <Txt
            weight="bold"
            size={32}
            color={session.open ? RASP : colors.ink}
            style={{ letterSpacing: -1, fontVariant: ['tabular-nums'] }}
          >
            {session.open ? `Open for ${clock}` : 'Locked'}
          </Txt>
        </View>
        <Txt size={15} color={colors.muted} style={{ marginTop: 4 }}>
          {session.open
            ? `Pays up to ${dollars(session.canApprove)} without Face ID`
            : 'Face ID opens it when you pay'}
        </Txt>
        <View style={styles.rules}>
          <Rule big={dollars(TAP_LIMIT)} small="a tap" />
          <Rule big={dollars(SESSION_LIMIT)} small="a session" />
          <Rule big={`${SESSION_IDLE_MS / 60_000} min`} small="quiet, then it locks" />
        </View>
        <Txt size={13} color={colors.muted} style={{ marginTop: 16, lineHeight: 19 }}>
          iCloud Keychain keeps it, and it opens this wallet on any phone you sign in on.{' '}
          {vaultAt
            ? 'Your name and contacts are backed up, sealed by your passkey. Ren can’t read them.'
            : 'Your name and contacts back up, sealed by your passkey, the next time you change them.'}
        </Txt>
        {session.open ? (
          <Pressable
            accessibilityRole="button"
            onPress={() => {
              void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light)
              endSession()
              setTray(null)
            }}
            style={({ pressed }) => [styles.go, pressed && { transform: [{ scale: 0.98 }] }]}
          >
            <Icon name="lock" size={18} color={INK} />
            <Txt weight="bold" size={16} color={INK}>
              Lock it now
            </Txt>
          </Pressable>
        ) : null}
      </Tray>
    </ScrollView>
  )
}

const PICTURE_KIND = { gummy: 'Gummy', initials: 'Initials', emoji: 'Emoji' } as const

/** The emoji in rows of six, so the grid needs no measuring before it draws. */
const EMOJI_ROWS = Array.from({ length: Math.ceil(PICTURE_EMOJI.length / 6) }, (_, r) =>
  PICTURE_EMOJI.slice(r * 6, r * 6 + 6),
)

/**
 * Choosing your picture: your Gummy (the default, from your address), your initials or an emoji,
 * each on a colour. Your code and pay link carry it, and your vault keeps it. The web's is
 * components/wallet/profile.tsx PictureTray.
 */
function PicturePicker({ start, onDone }: { start?: string; onDone: () => void }) {
  const { profile, setPicture } = useWallet()
  // `start` is development only (?tray=picture&pic=e3-1), so each mode can be screenshotted.
  const [draft, setDraft] = useState<Picture>(() => readPicture(start ?? profile?.pic))
  if (!profile) return null
  const tone = draft.kind === 'gummy' ? gummyOf(profile.address).tone : draft.tone
  const choose = (kind: Picture['kind']) => {
    void Haptics.selectionAsync()
    setDraft(
      kind === 'gummy'
        ? { kind }
        : kind === 'initials'
          ? { kind, tone }
          : { kind, tone, emoji: draft.kind === 'emoji' ? draft.emoji : 0 },
    )
  }
  return (
    <>
      <View style={styles.trayHead}>
        <Txt weight="bold" size={18} style={{ flex: 1 }}>
          Your picture
        </Txt>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Close"
          onPress={onDone}
          style={styles.close}
        >
          <Icon name="close" size={16} />
        </Pressable>
      </View>
      <View style={styles.picFace}>
        <Face picture={draft} seed={profile.address} name={profile.name || 'You'} size={104} />
        <Txt size={14} color={colors.muted}>
          Your code and pay link carry it.
        </Txt>
      </View>
      <View style={styles.seg} accessibilityRole="tablist">
        {(['gummy', 'initials', 'emoji'] as const).map((kind) => (
          <Pressable
            key={kind}
            accessibilityRole="tab"
            accessibilityState={{ selected: draft.kind === kind }}
            onPress={() => choose(kind)}
            style={[styles.segItem, draft.kind === kind && styles.segOn]}
          >
            <Txt
              weight={draft.kind === kind ? 'semi' : 'medium'}
              size={14}
              color={draft.kind === kind ? colors.ink : colors.muted}
            >
              {PICTURE_KIND[kind]}
            </Txt>
          </Pressable>
        ))}
      </View>
      {draft.kind === 'gummy' ? (
        <Txt size={13} color={colors.muted} style={{ marginTop: 16, textAlign: 'center' }}>
          Made from your address, so it’s the same everywhere.
        </Txt>
      ) : (
        <View style={styles.swatches}>
          {PICTURE_TONES.map((t, i) => (
            <Pressable
              key={t.body}
              accessibilityRole="button"
              accessibilityLabel={`Colour ${i + 1}`}
              accessibilityState={{ selected: draft.tone === i }}
              onPress={() => {
                void Haptics.selectionAsync()
                setDraft({ ...draft, tone: i })
              }}
              style={[styles.swatchRing, draft.tone === i && { borderColor: RASP }]}
            >
              <View style={[styles.swatch, { backgroundColor: t.body }]} />
            </Pressable>
          ))}
        </View>
      )}
      {draft.kind === 'emoji' ? (
        <View style={styles.emoji}>
          {EMOJI_ROWS.map((row) => (
            <View key={row.join('')} style={styles.emojiRow}>
              {row.map((emoji) => {
                const i = PICTURE_EMOJI.indexOf(emoji)
                return (
                  <Pressable
                    key={emoji}
                    accessibilityRole="button"
                    accessibilityLabel={emoji}
                    accessibilityState={{ selected: draft.emoji === i }}
                    onPress={() => {
                      void Haptics.selectionAsync()
                      setDraft({ ...draft, emoji: i })
                    }}
                    style={({ pressed }) => [
                      styles.emojiCell,
                      draft.emoji === i && styles.emojiOn,
                      pressed && { transform: [{ scale: 0.94 }] },
                    ]}
                  >
                    <Text style={{ fontSize: 24 }}>{emoji}</Text>
                  </Pressable>
                )
              })}
            </View>
          ))}
        </View>
      ) : null}
      <Pressable
        accessibilityRole="button"
        onPress={async () => {
          void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light)
          await setPicture(pictureCode(draft))
          onDone()
        }}
        style={({ pressed }) => [styles.go, pressed && { transform: [{ scale: 0.98 }] }]}
      >
        <Txt weight="bold" size={16} color={INK}>
          Save
        </Txt>
      </Pressable>
    </>
  )
}

function Stat({ value, label }: { value: string; label: string }) {
  return (
    <Txt size={13} weight="medium" color={inkSoft(0.78)} numberOfLines={1}>
      <Txt size={13} weight="bold" color={INK}>
        {value}
      </Txt>{' '}
      {label}
    </Txt>
  )
}

/** A round action under the pass: the disc lights raspberry when it has just done its job. */
function Action({
  icon,
  label,
  done,
  onPress,
}: {
  icon: IconName
  label: string
  done?: boolean
  onPress: () => void
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={styles.action}
    >
      {({ pressed }) => (
        <>
          <View
            style={[
              styles.disc,
              done && { backgroundColor: RASP },
              pressed && { transform: [{ scale: 0.94 }] },
            ]}
          >
            <Icon name={icon} size={22} color={done ? INK : colors.ink} />
          </View>
          <Txt weight="medium" size={12} color={colors.muted}>
            {label}
          </Txt>
        </>
      )}
    </Pressable>
  )
}

/** One row of a group: an icon in a disc (or a picture), the label, its value on the right, a chevron. */
function Row({
  icon,
  lead,
  label,
  sub,
  value,
  chevron = 'chevron',
  onPress,
}: {
  icon: IconName
  /** Shown in place of the icon's disc, such as your picture. */
  lead?: ReactNode
  label: string
  sub?: string
  value?: ReactNode
  chevron?: IconName
  onPress: () => void
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={({ pressed }) => [styles.row, pressed && { opacity: 0.7 }]}
    >
      {lead ?? (
        <View style={styles.rowDisc}>
          <Icon name={icon} size={17} />
        </View>
      )}
      <View style={{ flex: 1 }}>
        <Txt weight="medium" size={16} numberOfLines={1}>
          {label}
        </Txt>
        {sub ? (
          <Txt size={12} color={colors.muted} numberOfLines={1}>
            {sub}
          </Txt>
        ) : null}
      </View>
      {value}
      <Icon name={chevron} size={16} color="#5E5759" />
    </Pressable>
  )
}

function Rule({ big, small }: { big: string; small: string }) {
  return (
    <View style={styles.rule}>
      <Txt weight="bold" size={20} style={{ letterSpacing: -0.4 }}>
        {big}
      </Txt>
      <Txt size={12} color={colors.muted} style={{ lineHeight: 16 }}>
        {small}
      </Txt>
    </View>
  )
}

const styles = StyleSheet.create({
  pass: {
    marginTop: 64,
    paddingHorizontal: 20,
    paddingTop: 22,
    paddingBottom: 18,
    borderRadius: 32,
    backgroundColor: RASP,
  },
  peek: { position: 'absolute', top: -(PEEK / 2) * peekEdge + 1, left: 18 },
  passTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  net: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    height: 26,
    paddingHorizontal: 10,
    borderRadius: 13,
    backgroundColor: inkSoft(0.12),
  },
  netDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: INK },
  passMid: { flexDirection: 'row', alignItems: 'flex-end', gap: 14, marginTop: 18 },
  code: {
    width: 128,
    height: 128,
    borderRadius: 24,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: TILE,
  },
  stats: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    columnGap: 16,
    rowGap: 4,
    marginTop: 18,
    paddingTop: 14,
    borderTopWidth: 1,
    borderTopColor: inkSoft(0.16),
  },
  actions: { flexDirection: 'row', justifyContent: 'center', gap: 34, marginTop: 18 },
  action: { alignItems: 'center', gap: 8 },
  disc: {
    width: 58,
    height: 58,
    borderRadius: 29,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: CARD,
  },
  // Each row draws the rule under it; the group clips the last one's.
  group: {
    marginTop: 14,
    paddingHorizontal: 16,
    borderRadius: 24,
    overflow: 'hidden',
    backgroundColor: CARD,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: 58,
    marginBottom: -StyleSheet.hairlineWidth,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: 'rgba(255,255,255,0.1)',
  },
  rowDisc: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: RAISED,
  },
  valueRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  pill: {
    height: 28,
    paddingHorizontal: 12,
    borderRadius: 14,
    justifyContent: 'center',
    backgroundColor: RASP,
  },
  note: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    marginTop: 14,
    padding: 16,
    borderRadius: 24,
    backgroundColor: CARD,
  },
  confirm: { alignSelf: 'stretch', padding: 18, borderRadius: 24, backgroundColor: CARD },
  small: {
    flex: 1,
    height: 48,
    borderRadius: 24,
    alignItems: 'center',
    justifyContent: 'center',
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
  state: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 22 },
  rules: { flexDirection: 'row', gap: 6, marginTop: 18 },
  rule: { flex: 1, gap: 2, padding: 12, borderRadius: 16, backgroundColor: RAISED },
  go: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    height: 54,
    marginTop: 18,
    borderRadius: 27,
    backgroundColor: RASP,
  },
  picFace: { alignItems: 'center', gap: 10, marginTop: 10 },
  seg: {
    flexDirection: 'row',
    height: 40,
    marginTop: 16,
    padding: 3,
    borderRadius: 20,
    backgroundColor: RAISED,
  },
  segItem: { flex: 1, alignItems: 'center', justifyContent: 'center', borderRadius: 17 },
  segOn: { backgroundColor: '#353033' },
  swatches: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 16 },
  swatchRing: {
    width: 46,
    height: 46,
    borderRadius: 23,
    borderWidth: 2,
    borderColor: 'transparent',
    alignItems: 'center',
    justifyContent: 'center',
  },
  swatch: { width: 36, height: 36, borderRadius: 18 },
  emoji: { gap: 8, marginTop: 14 },
  emojiRow: { flexDirection: 'row', gap: 8 },
  emojiCell: {
    flex: 1,
    aspectRatio: 1,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 14,
    backgroundColor: RAISED,
  },
  emojiOn: { borderWidth: 2, borderColor: RASP, backgroundColor: '#2A2527' },
})
