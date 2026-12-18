import { router } from 'expo-router'
import { useState } from 'react'
import { ScrollView, StyleSheet, View } from 'react-native'
import Animated, { FadeIn } from 'react-native-reanimated'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { chainName, isTestnet } from '@/lib/config'
import { formatUsd } from '@/lib/money'
import type { PrivateEntry } from '@/lib/private'
import { colors } from '@/lib/theme'
import { useWallet } from '@/lib/wallet'
import { Avatar, Reni } from '@/ui/art'
import { Glyph } from '@/ui/Glyph'
import { Icon } from '@/ui/Icon'
import { Odometer } from '@/ui/Odometer'
import { Header, PillButton, Screen, Txt } from '@/ui/primitives'
import {
  FactList,
  FieldActions,
  FieldChip,
  GLASS,
  ScreenField,
  Sheet,
  SheetHead,
  SOFT,
} from '@/ui/ScreenField'

/**
 * The private balance's own screen (lib/private.ts). The balance leads, in the middle of a night
 * field: hidden behind frosted glass until Face ID opens it, with the three ways to move it under
 * it. Its history comes next, then what stays private. The app's twin of the web's Private screen.
 */
export default function PrivateScreen() {
  const { privacy } = useWallet()
  const insets = useSafeAreaInsets()
  const [problem, setProblem] = useState<string | null>(null)
  const zone = privacy.zone

  if (!zone)
    return (
      <Screen>
        <Header title="Private" />
        <View style={styles.empty}>
          <Reni pose="key" size={130} />
          <Txt weight="bold" size={18} style={{ textAlign: 'center' }}>
            Private dollars aren’t on this build
          </Txt>
          <Txt color={colors.muted} style={{ textAlign: 'center' }}>
            Ren keeps private balances on a Tempo Zone. Your wallet works exactly the same without
            it.
          </Txt>
        </View>
      </Screen>
    )

  const ready = privacy.status === 'ready' && privacy.balance !== null
  const open = async () => {
    setProblem(null)
    try {
      await privacy.open()
    } catch (error) {
      const message = error instanceof Error ? error.message : 'It didn’t open.'
      if (!/cancel/i.test(message)) setProblem(message)
    }
  }

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: colors.paper }}
      contentContainerStyle={{ paddingBottom: insets.bottom + 40 }}
    >
      <ScreenField title="Private" tone="night">
        <View style={styles.label}>
          <Glyph name="lock" size={17} color={SOFT} wash={0.3} />
          <Txt weight="semi" size={14} color={SOFT}>
            Private balance
          </Txt>
        </View>

        {ready ? (
          <Balance value={privacy.balance ?? 0n} />
        ) : (
          <View style={styles.vault}>
            <Txt
              weight="heavy"
              size={40}
              exact
              color="rgba(255,255,255,0.34)"
              style={styles.dots}
              importantForAccessibility="no"
              accessibilityElementsHidden
            >
              ••••••
            </Txt>
            <View style={styles.reveal}>
              <PillButton
                label={privacy.status === 'opening' ? 'Opening…' : 'Show with Face ID'}
                icon="face"
                tone="coral"
                loading={privacy.status === 'opening'}
                onPress={() => void open()}
              />
            </View>
            <View style={styles.guard} pointerEvents="none">
              <Reni pose="key" size={72} />
            </View>
          </View>
        )}

        <View style={styles.chips}>
          {isTestnet ? (
            <FieldChip>
              <Txt weight="bold" size={13} color={colors.white}>
                Test dollars
              </Txt>
            </FieldChip>
          ) : null}
          <FieldChip>
            <Txt weight="semi" size={13} color={colors.white} numberOfLines={1}>
              In {zone.operator}’s private zone
              {zone.operator === chainName ? '' : ` on ${chainName}`}
            </Txt>
          </FieldChip>
        </View>

        <FieldActions
          actions={[
            {
              label: 'Move in',
              icon: 'request',
              hint: 'Move in from your balance',
              go: () => router.push('/private/move?dir=in'),
            },
            {
              label: 'Send privately',
              icon: 'send',
              hint: 'Send privately to anyone',
              go: () => router.push({ pathname: '/send', params: { privately: '1' } }),
            },
            {
              label: 'Move out',
              icon: 'out',
              hint: 'Move out to your balance',
              go: () => router.push('/private/move?dir=out'),
            },
          ]}
        />
      </ScreenField>

      <Sheet>
        {problem ? (
          <Txt size={14} color={colors.danger} style={styles.problem}>
            {problem}
          </Txt>
        ) : null}
        {privacy.status === 'unreachable' ? (
          <Txt size={14} color={colors.danger} style={styles.problem}>
            The private zone isn’t answering right now. Your dollars are safe there; try again soon.
          </Txt>
        ) : null}

        <SheetHead first>Private activity</SheetHead>
        {ready ? (
          privacy.entries.length ? (
            <View style={styles.list}>
              {privacy.entries.map((entry, i) => (
                <Row key={entry.id} entry={entry} last={i === privacy.entries.length - 1} />
              ))}
            </View>
          ) : (
            <View style={styles.none}>
              <Txt weight="bold" size={15}>
                Nothing private yet
              </Txt>
              <Txt size={13} color={colors.muted} style={{ textAlign: 'center' }}>
                Move dollars in, or send someone dollars privately. It lands in seconds.
              </Txt>
            </View>
          )
        ) : (
          <View style={styles.none}>
            <Glyph name="lock" size={22} color={colors.muted} wash={0.2} />
            <Txt size={13} color={colors.muted} style={{ textAlign: 'center' }}>
              Show your private balance to see what moved through it.
            </Txt>
          </View>
        )}

        <SheetHead>What stays private</SheetHead>
        <FactList
          facts={[
            {
              icon: 'lock',
              title: `Hidden on ${chainName}`,
              text: `Your private balance isn’t on ${chainName}’s explorer. Only you see it, once Face ID says it’s you.`,
            },
            {
              icon: 'send',
              title: 'Who you pay stays between you',
              text: `${chainName} sees dollars go into the zone, and how many, but not who they’re for.`,
            },
            {
              icon: 'bank',
              title: `Run by ${zone.operator}`,
              text: `Like a bank, whoever runs the zone can see inside it. Moving in and out shows on ${chainName} as an amount.`,
            },
          ]}
        />
      </Sheet>
    </ScrollView>
  )
}

/** The opened balance, Home's size and odometer, faded in as the glass lifts. */
function Balance({ value }: { value: bigint }) {
  const usd = formatUsd(value)
  const point = usd.lastIndexOf('.')
  const whole = usd.slice(1, point)
  const size = whole.length <= 3 ? 72 : whole.length <= 5 ? 60 : 48
  const small = Math.round(size * 0.45)
  return (
    <Animated.View entering={FadeIn.duration(320)} style={styles.amount}>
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
      <Odometer value={whole} size={size} label={`Private balance, ${usd}`} color={colors.white} />
      <Txt
        weight="heavy"
        size={small}
        exact
        color="rgba(255,255,255,0.62)"
        style={{ marginTop: size * 0.395, marginLeft: -2 }}
        importantForAccessibility="no"
        accessibilityElementsHidden
      >
        {usd.slice(point)}
      </Txt>
    </Animated.View>
  )
}

function when(at: number) {
  const d = new Date(at)
  const time = d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
  return d.toDateString() === new Date().toDateString()
    ? time
    : d.toLocaleDateString([], { day: 'numeric', month: 'short' })
}

/** One line of private history. A private send came from your balance, so it isn't signed. */
function Row({ entry, last }: { entry: PrivateEntry; last: boolean }) {
  const incoming = entry.kind === 'in' || entry.kind === 'arrived'
  const amount =
    entry.kind === 'sent'
      ? formatUsd(entry.amount)
      : entry.kind === 'out'
        ? formatUsd(-entry.amount)
        : formatUsd(entry.amount, { sign: true })
  return (
    <View style={[styles.row, !last && styles.rowRule, entry.pending && { opacity: 0.6 }]}>
      {entry.kind === 'sent' ? (
        <Avatar name={entry.name} id={entry.name} size={40} />
      ) : (
        <View style={styles.badge}>
          <Glyph
            name={entry.kind === 'out' ? 'out' : entry.kind === 'in' ? 'request' : 'lock'}
            size={21}
            color={colors.teal}
            wash={0.3}
          />
        </View>
      )}
      <View style={{ flex: 1 }}>
        <Txt weight="bold" size={15} numberOfLines={1}>
          {entry.name}
        </Txt>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
          <Icon name="lock" size={11} color={colors.muted} />
          <Txt size={13} color={colors.muted} numberOfLines={1}>
            {entry.detail}, {when(entry.at)}
          </Txt>
        </View>
      </View>
      <Txt
        weight="bold"
        size={15}
        color={incoming ? colors.positive : entry.kind === 'sent' ? colors.muted : colors.ink}
      >
        {amount}
      </Txt>
    </View>
  )
}

const styles = StyleSheet.create({
  label: {
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 22,
  },
  amount: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'flex-start',
    marginTop: 8,
    minHeight: 100,
  },
  vault: {
    marginTop: 14,
    paddingTop: 14,
    paddingBottom: 18,
    borderRadius: 26,
    backgroundColor: GLASS,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255,255,255,0.22)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  dots: { letterSpacing: 6, marginBottom: 10 },
  reveal: { minWidth: 230 },
  guard: { position: 'absolute', right: -6, top: -50, transform: [{ rotate: '8deg' }] },
  chips: {
    flexDirection: 'row',
    justifyContent: 'center',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 14,
  },
  problem: { marginBottom: 6 },
  list: {
    borderRadius: 22,
    borderWidth: 2,
    borderColor: colors.line,
    backgroundColor: colors.card,
    paddingHorizontal: 14,
  },
  none: {
    alignItems: 'center',
    gap: 6,
    paddingVertical: 22,
    paddingHorizontal: 16,
    borderRadius: 22,
    borderWidth: 2,
    borderColor: colors.line,
    backgroundColor: colors.card,
  },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12 },
  rowRule: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.rule },
  badge: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: colors.tealSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  empty: { alignItems: 'center', gap: 8, paddingVertical: 24, paddingHorizontal: 24 },
})
