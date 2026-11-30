import * as Haptics from 'expo-haptics'
import { useState } from 'react'
import { Pressable, StyleSheet, Switch, View } from 'react-native'
import { formatUsd } from '@/lib/money'
import {
  confirmCardLink,
  type DollarCard,
  setCardAutoTopUp,
  startCardLink,
  unlinkCard,
} from '@/lib/partners'
import { colors } from '@/lib/theme'
import { useWallet } from '@/lib/wallet'
import { Icon } from '@/ui/Icon'
import { problemOf } from '@/ui/Money'
import { PillButton, Txt } from '@/ui/primitives'

/** Auto top-up's choices: when the card is under one of these, add one of those. */
const AUTO_BELOW = [5_000_000n, 10_000_000n, 25_000_000n]
const AUTO_ADD = [10_000_000n, 20_000_000n, 50_000_000n]
const BLOCKS = 10

/** Ren's fee on a top-up, rounded up to the cent, as the API charges it. */
function topUpFee(amount: bigint, bps: number) {
  const raw = (amount * BigInt(bps) + 9_999n) / 10_000n
  return ((raw + 9_999n) / 10_000n) * 10_000n
}

const shortDate = (iso: string) =>
  new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })

/** "in 5h", "in 40m": how long until Tempo renews the day's limit. */
function inAWhile(iso: string) {
  const minutes = Math.max(1, Math.round((new Date(iso).getTime() - Date.now()) / 60_000))
  return minutes >= 60 ? `in ${Math.round(minutes / 60)}h` : `in ${minutes}m`
}

/**
 * Linking the dollar card to the wallet, Tempo's pattern for a card program: Ren's card backend
 * gets its own key, and this wallet authorizes it on Tempo once, with a daily limit, a scope that
 * lets it pay only the card's funding address, and an expiry. Then a top-up needs nothing from the
 * wallet, and auto top-up fills the card when it runs low. Tempo holds Ren to those bounds.
 */
export function CardLink({
  data,
  onChange,
}: {
  data: DollarCard
  onChange: (d: DollarCard) => void
}) {
  const { profile, signMessage, keys } = useWallet()
  const [busy, setBusy] = useState<null | 'link' | 'unlink' | 'auto'>(null)
  const [error, setError] = useState<string | null>(null)
  const funding = data.funding
  const auto = data.auto ?? null
  const cap = BigInt(data.daily_topup)
  const limit = funding?.linked
    ? BigInt(funding.limit)
    : cap + topUpFee(cap, data.topup_fee_bps ?? 50)
  const [below, setBelow] = useState(auto ? BigInt(auto.below) : 10_000_000n)
  const [add, setAdd] = useState(auto ? BigInt(auto.amount) : 20_000_000n)

  const act = async (kind: 'link' | 'unlink' | 'auto', run: () => Promise<DollarCard>) => {
    setBusy(kind)
    setError(null)
    try {
      onChange(await run())
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)
    } catch (e) {
      setError(problemOf(e))
    } finally {
      setBusy(null)
    }
  }

  const link = () =>
    act('link', async () => {
      if (!profile) throw new Error('Open your wallet first.')
      const made = await startCardLink(profile.address, signMessage)
      const hash = await keys.authorizeOnChain(made.authorize)
      return confirmCardLink(profile.address, made.id, hash)
    })

  const unlink = () =>
    act('unlink', async () => {
      if (!profile || !funding?.linked) throw new Error('Your card isn’t linked.')
      // Tempo revokes the key for good; then Ren forgets it.
      const hash = funding.working ? await keys.revokeOnChain(funding.key_id) : undefined
      return unlinkCard(profile.address, signMessage, hash)
    })

  const saveAuto = (on: boolean, nextBelow = below, nextAdd = add) =>
    act('auto', async () => {
      if (!profile) throw new Error('Open your wallet first.')
      return setCardAutoTopUp(
        profile.address,
        signMessage,
        on ? { below: nextBelow, amount: nextAdd } : null,
      )
    })

  if (!funding || !keys.available) return null

  if (!funding.linked || !funding.working)
    return (
      <View style={styles.panel}>
        <View style={styles.head}>
          <View style={styles.mark}>
            <Icon name="lock" size={18} color={colors.tealLight} />
          </View>
          <View style={{ flex: 1 }}>
            <Txt weight="bold" size={15}>
              {funding.linked ? 'Your link ended' : 'Top up without sending'}
            </Txt>
            <Txt weight="semi" size={12} color={colors.muted}>
              {funding.linked
                ? 'It was revoked on Tempo or ran its 30 days.'
                : 'Link your card to your wallet, once.'}
            </Txt>
          </View>
        </View>
        <View style={styles.terms}>
          <Term label="Draws at most" value={`${formatUsd(limit)} a day`} />
          <Term label="Pays only" value="Your card" rule />
          <Term label="Lasts" value="30 days, or until you unlink" rule />
        </View>
        <Txt weight="semi" size={12} color={colors.muted} style={styles.why}>
          Tempo holds Ren to this, not Ren. The card’s key can’t pay anyone else.
        </Txt>
        {error ? (
          <Txt weight="medium" size={13} color={colors.danger}>
            {error}
          </Txt>
        ) : null}
        <PillButton
          label={
            busy === 'link'
              ? 'Linking on Tempo…'
              : funding.linked
                ? 'Link again'
                : 'Link with Face ID'
          }
          icon="face"
          tone="coral"
          loading={busy === 'link'}
          disabled={busy !== null}
          onPress={() => void link()}
        />
      </View>
    )

  const remaining = funding.remaining === null ? null : BigInt(funding.remaining)
  const fullDay = BigInt(funding.limit)
  const lit =
    remaining === null || fullDay === 0n ? BLOCKS : Number((remaining * BigInt(BLOCKS)) / fullDay)

  return (
    <View style={styles.panel}>
      <View style={styles.head}>
        <View style={[styles.mark, styles.markOn]}>
          <Icon name="lock" size={18} color={colors.white} />
        </View>
        <View style={{ flex: 1 }}>
          <Txt weight="bold" size={15}>
            Linked to your wallet
          </Txt>
          <Txt weight="semi" size={12} color={colors.muted}>
            Top-ups need nothing from you
          </Txt>
        </View>
        <View style={styles.chip}>
          <Txt weight="bold" size={11}>
            On Tempo
          </Txt>
        </View>
      </View>
      <View>
        <View style={styles.between}>
          <Txt weight="semi" size={12} color={colors.muted}>
            Tempo lets it draw
          </Txt>
          <Txt weight="bold" size={12}>
            {remaining === null ? '—' : formatUsd(remaining)} more today
          </Txt>
        </View>
        <View style={styles.blocks}>
          {Array.from({ length: BLOCKS }, (_, i) => (
            <View
              // biome-ignore lint/suspicious/noArrayIndexKey: ten fixed blocks of a meter
              key={i}
              style={[styles.block, i < lit && styles.blockOn]}
            />
          ))}
        </View>
        <View style={styles.between}>
          <Txt weight="semi" size={12} color={colors.muted}>
            Pays only your card · until {shortDate(funding.expires_at)}
          </Txt>
          <Txt weight="semi" size={12} color={colors.muted}>
            {funding.renews_at ? `Renews ${inAWhile(funding.renews_at)}` : ''}
          </Txt>
        </View>
      </View>
      <View style={styles.auto}>
        <View style={styles.autoRow}>
          <View style={{ flex: 1 }}>
            <Txt weight="bold" size={14}>
              Auto top-up
            </Txt>
            <Txt weight="semi" size={12} color={colors.muted}>
              {auto
                ? `Adds ${formatUsd(BigInt(auto.amount))} when it drops under ${formatUsd(BigInt(auto.below))}`
                : 'Fills your card when it runs low'}
            </Txt>
          </View>
          <Switch
            accessibilityLabel="Auto top-up"
            value={auto !== null}
            disabled={busy !== null}
            onValueChange={(on) => void saveAuto(on)}
            trackColor={{ true: colors.tealDeep, false: colors.edge }}
            thumbColor={colors.white}
          />
        </View>
        {auto ? (
          <>
            <Choices
              label="When under"
              options={AUTO_BELOW}
              chosen={BigInt(auto.below)}
              disabled={busy !== null}
              onPick={(v) => {
                setBelow(v)
                void saveAuto(true, v, add)
              }}
            />
            <Choices
              label="Add"
              options={AUTO_ADD.filter((v) => v <= cap)}
              chosen={BigInt(auto.amount)}
              disabled={busy !== null}
              onPick={(v) => {
                setAdd(v)
                void saveAuto(true, below, v)
              }}
            />
          </>
        ) : null}
      </View>
      {error ? (
        <Txt weight="medium" size={13} color={colors.danger}>
          {error}
        </Txt>
      ) : null}
      <Pressable
        accessibilityRole="button"
        disabled={busy !== null}
        onPress={() => void unlink()}
        style={styles.unlink}
      >
        <Txt weight="bold" size={13} color={colors.muted}>
          {busy === 'unlink' ? 'Unlinking on Tempo…' : busy === 'auto' ? 'Saving…' : 'Unlink'}
        </Txt>
      </Pressable>
    </View>
  )
}

function Term({ label, value, rule }: { label: string; value: string; rule?: boolean }) {
  return (
    <View style={[styles.term, rule && styles.termRule]}>
      <Txt weight="semi" size={13} color={colors.muted}>
        {label}
      </Txt>
      <Txt weight="bold" size={13} style={{ flexShrink: 1, textAlign: 'right' }}>
        {value}
      </Txt>
    </View>
  )
}

function Choices({
  label,
  options,
  chosen,
  disabled,
  onPick,
}: {
  label: string
  options: bigint[]
  chosen: bigint
  disabled: boolean
  onPick: (v: bigint) => void
}) {
  return (
    <View style={styles.choices}>
      <Txt weight="bold" size={12} color={colors.muted} style={{ width: 78 }}>
        {label}
      </Txt>
      {options.map((v) => {
        const on = v === chosen
        return (
          <Pressable
            key={v.toString()}
            accessibilityRole="button"
            accessibilityState={{ selected: on }}
            disabled={disabled}
            onPress={() => {
              void Haptics.selectionAsync()
              onPick(v)
            }}
            style={({ pressed }) => [
              styles.choice,
              on && styles.choiceOn,
              pressed && { transform: [{ scale: 0.97 }] },
            ]}
          >
            <Txt weight="bold" size={13} color={on ? colors.white : colors.ink}>
              {formatUsd(v)}
            </Txt>
          </Pressable>
        )
      })}
    </View>
  )
}

const styles = StyleSheet.create({
  panel: {
    gap: 12,
    marginHorizontal: 20,
    marginTop: 20,
    padding: 14,
    borderRadius: 20,
    backgroundColor: colors.surface,
  },
  head: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  mark: {
    width: 34,
    height: 34,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.sunken,
  },
  markOn: { backgroundColor: colors.tealDeep },
  chip: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 999,
    backgroundColor: colors.sunken,
  },
  terms: { borderRadius: 14, backgroundColor: colors.sunken },
  term: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 12,
    paddingHorizontal: 12,
    paddingVertical: 9,
  },
  termRule: { borderTopWidth: StyleSheet.hairlineWidth, borderColor: colors.edge },
  why: { marginHorizontal: 2, lineHeight: 17 },
  between: { flexDirection: 'row', justifyContent: 'space-between', gap: 8 },
  blocks: { flexDirection: 'row', gap: 4, marginVertical: 8 },
  block: { flex: 1, height: 12, borderRadius: 3, backgroundColor: colors.sunken },
  blockOn: { backgroundColor: colors.teal },
  auto: { gap: 10, padding: 12, borderRadius: 14, backgroundColor: colors.sunken },
  autoRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  choices: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  choice: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 8,
    borderRadius: 10,
    backgroundColor: colors.surface,
  },
  choiceOn: { backgroundColor: colors.tealDeep },
  unlink: { alignSelf: 'center', paddingHorizontal: 12, paddingVertical: 6 },
})
