import * as Haptics from 'expo-haptics'
import { router } from 'expo-router'
import { useState } from 'react'
import { Pressable, ScrollView, StyleSheet, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import type { KeyView } from '@/lib/keys-state'
import { plainProblem } from '@/lib/problem'
import { colors } from '@/lib/theme'
import { useWallet } from '@/lib/wallet'
import { Reni } from '@/ui/art'
import { Glyph, type GlyphName } from '@/ui/Glyph'
import { Icon } from '@/ui/Icon'
import { Ask, ended, KeyCard, KeyDisc, KeyRow } from '@/ui/keys'
import { Header, PillButton, Screen, Txt } from '@/ui/primitives'
import { FactList, GLASS, ScreenField, Sheet, SheetHead, SOFT } from '@/ui/ScreenField'

/**
 * Keys (lib/keys-state.ts): everything that can spend this wallet's dollars short of the wallet
 * itself. The field says who can spend, as faces; the sheet lists each key by what it has left,
 * then the ways to give a new one. Each limit is enforced by Tempo, and any key freezes in one
 * tap. The app's twin of the web's Keys screen.
 */
export default function KeysScreen() {
  const { keys } = useWallet()
  const insets = useSafeAreaInsets()
  const [problem, setProblem] = useState<string | null>(null)

  if (!keys.available)
    return (
      <Screen>
        <Header title="Keys" />
        <View style={styles.empty}>
          <Reni pose="key" size={130} />
          <Txt weight="bold" size={18} style={{ textAlign: 'center' }}>
            Keys are on Ren’s Tempo build
          </Txt>
        </View>
      </Screen>
    )

  const signIn = async () => {
    setProblem(null)
    try {
      await keys.signIn()
    } catch (error) {
      setProblem(plainProblem(error, 'Your keys didn’t open. Try again.'))
    }
  }
  const ready = keys.status === 'ready'
  const live = keys.given.filter((k) => k.status !== 'revoked')
  const spending = live.filter((k) => k.status === 'active' && !ended(k))

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: colors.paper }}
      contentContainerStyle={{ paddingBottom: insets.bottom + 40 }}
    >
      <ScreenField title="Keys">
        <View style={styles.label}>
          <Glyph name="key" size={17} color={SOFT} wash={0.3} />
          <Txt weight="semi" size={14} color={SOFT}>
            Who can spend
          </Txt>
        </View>
        <Txt weight="heavy" size={34} color={colors.white} style={styles.title}>
          Your dollars,{'\n'}your rules
        </Txt>
        <Holders keys={ready ? spending : null} />
      </ScreenField>

      <Sheet>
        {keys.status === 'unavailable' ? (
          <Txt color={colors.danger} style={{ marginBottom: 6 }}>
            Keys aren’t switched on in Ren yet.
          </Txt>
        ) : !ready ? (
          <>
            <SheetHead first>Your keys</SheetHead>
            <View style={styles.locked}>
              {keys.status === 'loading' ? null : <Passkey />}
              <View style={styles.ghosts} importantForAccessibility="no-hide-descendants">
                <Ghost />
                <Ghost short />
              </View>
              {/* Reading the list takes no Face ID, so nothing offers it while it loads. */}
              {keys.status === 'loading' ? null : (
                <View style={styles.reveal}>
                  <PillButton
                    label={keys.status === 'signing-in' ? 'Opening…' : 'Show your keys'}
                    icon="face"
                    tone="coral"
                    loading={keys.status === 'signing-in'}
                    onPress={() => void signIn()}
                  />
                </View>
              )}
            </View>
            {keys.status === 'loading' ? null : (
              <Txt size={13} color={colors.muted} style={styles.note}>
                Face ID signs you in. It moves no money.
              </Txt>
            )}
            {problem ? <Txt color={colors.danger}>{problem}</Txt> : null}
          </>
        ) : (
          <>
            {keys.approvals.length ? (
              <>
                <SheetHead first>Waiting for you</SheetHead>
                {keys.approvals.map((payment) => (
                  <Ask key={payment.id} payment={payment} />
                ))}
              </>
            ) : null}

            <SheetHead first={keys.approvals.length === 0}>Your keys</SheetHead>
            <View style={{ gap: 10 }}>
              <View style={styles.youCard}>
                <Passkey />
              </View>
              {live.map((key) => (
                <KeyCard key={key.id} keyView={key} />
              ))}
            </View>

            <SheetHead>New key</SheetHead>
            <View style={styles.group}>
              <NewRow
                icon="agent"
                label="New agent key"
                sub="For Claude or any AI agent"
                onPress={() => router.push('/keys/agent')}
              />
              <NewRow
                icon="person"
                label="Give an allowance"
                sub="A weekly limit for someone"
                onPress={() => router.push('/keys/allowance')}
                rule
              />
              <NewRow
                icon="card"
                label="Link a Ren Card"
                sub="Tap to pay at any Ren till, with a daily limit"
                onPress={() => router.push('/keys/card')}
                rule
              />
            </View>

            {keys.received.length ? (
              <>
                <SheetHead>Given to you</SheetHead>
                <View style={styles.group}>
                  {keys.received.map((key, i) => (
                    <KeyRow
                      key={key.id}
                      keyView={key}
                      received
                      last={i === keys.received.length - 1}
                    />
                  ))}
                </View>
              </>
            ) : null}
          </>
        )}

        <SheetHead>How keys work</SheetHead>
        <FactList
          facts={[
            {
              icon: 'lock',
              title: 'Tempo enforces the limit',
              text: 'A key pays only in dollars, up to its limit each day or week, until its end date. Not even Ren can raise it.',
            },
            {
              icon: 'bell',
              title: 'Agents ask before big payments',
              text: 'Above the line you set, an agent waits for your yes before it pays.',
            },
            {
              icon: 'key',
              title: 'Freeze in one tap',
              text: 'Freezing stops a key at once and sets its limit on Tempo to zero. Removing it is for good.',
            },
          ]}
        />
      </Sheet>
    </ScrollView>
  )
}

/**
 * Who can spend, as faces on the field: you first, then each key that can spend today. Before
 * Face ID only you are known, and a locked face stands in for the rest.
 */
function Holders({ keys }: { keys: KeyView[] | null }) {
  const shown = (keys ?? []).slice(0, 4)
  const more = (keys?.length ?? 0) - shown.length
  const line =
    keys === null
      ? 'Show your keys to see who else can'
      : keys.length === 0
        ? 'Only you, for now'
        : `You and ${keys.length} ${keys.length === 1 ? 'key' : 'keys'}`
  return (
    <View style={styles.holders}>
      <View style={styles.faces}>
        <View style={[styles.face, styles.you]}>
          <Icon name="face" size={20} color={colors.dark} />
        </View>
        {shown.map((k) => (
          <View key={k.id} style={[styles.face, styles.ring]}>
            <KeyDisc k={k} size={40} />
          </View>
        ))}
        {more > 0 ? (
          <View style={[styles.face, styles.glass]}>
            <Txt weight="bold" size={13} color={colors.white}>
              +{more}
            </Txt>
          </View>
        ) : null}
        {keys === null ? (
          <View style={[styles.face, styles.glass]}>
            <Glyph name="lock" size={19} color={colors.white} wash={0.3} />
          </View>
        ) : null}
      </View>
      <Txt weight="semi" size={14} color={SOFT}>
        {line}
      </Txt>
    </View>
  )
}

/** Your own passkey: the one key with no limit. */
function Passkey() {
  return (
    <View style={styles.passkey}>
      <View style={styles.youBadge}>
        <Icon name="face" size={18} color={colors.dark} />
      </View>
      <View style={{ flex: 1 }}>
        <Txt weight="bold" size={15}>
          Your passkey
        </Txt>
        <Txt size={13} color={colors.muted}>
          Full access. Only you hold it.
        </Txt>
      </View>
      <View style={styles.youChip}>
        <Txt weight="bold" size={12} color={colors.white}>
          You
        </Txt>
      </View>
    </View>
  )
}

/** A key's outline under the glass, before Face ID shows the real ones. */
function Ghost({ short }: { short?: boolean }) {
  return (
    <View style={styles.ghost}>
      <View style={styles.ghostDisc} />
      <View style={{ flex: 1, gap: 7 }}>
        <View style={[styles.bar, { width: short ? '42%' : '58%' }]} />
        <View style={[styles.bar, { width: short ? '66%' : '80%', height: 6 }]} />
      </View>
    </View>
  )
}

function NewRow({
  icon,
  label,
  sub,
  onPress,
  rule,
}: {
  icon: GlyphName
  label: string
  sub: string
  onPress: () => void
  rule?: boolean
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={() => {
        void Haptics.selectionAsync()
        onPress()
      }}
      style={({ pressed }) => [styles.newRow, rule && styles.rule, pressed && { opacity: 0.6 }]}
    >
      <View style={styles.disc}>
        <Glyph name={icon} size={21} color={colors.teal} wash={0.3} />
      </View>
      <View style={{ flex: 1 }}>
        <Txt weight="bold" size={15}>
          {label}
        </Txt>
        <Txt size={13} color={colors.muted} numberOfLines={1}>
          {sub}
        </Txt>
      </View>
      <View style={styles.plus}>
        <Icon name="plus" size={14} />
      </View>
    </Pressable>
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
  title: { textAlign: 'center', lineHeight: 38, letterSpacing: -0.8, marginTop: 8 },
  holders: { alignItems: 'center', gap: 10, marginTop: 20 },
  faces: { flexDirection: 'row', justifyContent: 'center' },
  face: {
    width: 46,
    height: 46,
    borderRadius: 23,
    marginHorizontal: -4,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 3,
    borderColor: colors.money,
  },
  you: { backgroundColor: colors.white },
  ring: { backgroundColor: colors.tealSoft, overflow: 'hidden' },
  glass: { backgroundColor: GLASS },
  locked: {
    padding: 14,
    paddingBottom: 18,
    borderRadius: 22,
    borderWidth: 2,
    borderColor: colors.line,
    backgroundColor: colors.card,
  },
  ghosts: { marginTop: 6, opacity: 0.55 },
  ghost: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 14 },
  ghostDisc: { width: 40, height: 40, borderRadius: 20, backgroundColor: colors.sunken },
  bar: { height: 9, borderRadius: 5, backgroundColor: colors.sunken },
  reveal: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 34,
    alignItems: 'center',
  },
  note: { textAlign: 'center', marginTop: 10 },
  youCard: {
    paddingHorizontal: 14,
    borderRadius: 22,
    borderWidth: 2,
    borderColor: colors.line,
    backgroundColor: colors.card,
  },
  passkey: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12 },
  youBadge: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: colors.white,
    alignItems: 'center',
    justifyContent: 'center',
  },
  youChip: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    backgroundColor: colors.chosen,
  },
  group: {
    borderRadius: 22,
    borderWidth: 2,
    borderColor: colors.line,
    backgroundColor: colors.card,
    paddingHorizontal: 14,
  },
  newRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 13 },
  rule: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.rule },
  disc: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: colors.tealSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  plus: {
    width: 28,
    height: 28,
    borderRadius: 14,
    borderWidth: 2,
    borderColor: colors.edge,
    alignItems: 'center',
    justifyContent: 'center',
  },
  empty: { alignItems: 'center', gap: 8, paddingVertical: 24, paddingHorizontal: 24 },
})
