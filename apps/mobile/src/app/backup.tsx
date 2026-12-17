import { useFocusEffect } from 'expo-router'
import * as WebBrowser from 'expo-web-browser'
import { useCallback, useState } from 'react'
import { ActivityIndicator, ScrollView, StyleSheet, View } from 'react-native'
import { isAddressEqual } from 'viem'
import type { SignerView } from '@/lib/account'
import { webUrl } from '@/lib/config'
import { colors } from '@/lib/theme'
import { useWallet } from '@/lib/wallet'
import { Icon } from '@/ui/Icon'
import { Header, PillButton, Screen, Txt } from '@/ui/primitives'

const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`
const when = (iso: string) =>
  new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })

/**
 * A backup for your wallet (Tempo T14). With one, the wallet has two signers on Tempo, this phone's
 * Ren passkey and a backup passkey, either of which approves alone; lose the phone and the backup
 * brings the wallet back at the same address. The backup passkey is made in the browser, where the
 * same Ren passkey opens this wallet; the phone keeps working with it from then on.
 */
export default function Backup() {
  const { profile, account, refreshAccount } = useWallet()
  // Tempo didn't answer when the app read who controls the wallet.
  const [failed, setFailed] = useState(false)
  const read = useCallback(async () => {
    setFailed(!(await refreshAccount().catch(() => null)))
  }, [refreshAccount])
  // Coming back from the browser after adding one: read who controls the wallet again.
  useFocusEffect(
    useCallback(() => {
      void read()
    }, [read]),
  )
  if (!profile) return null
  // Until Ren knows who controls the wallet, don't say whether it's backed up.
  if (!account)
    return (
      <Screen>
        <Header title="Backup" />
        <View style={styles.waiting}>
          {failed ? (
            <>
              <Txt weight="bold" size={18} style={{ textAlign: 'center' }}>
                Your wallet didn’t open
              </Txt>
              <Txt size={14} color={colors.muted} style={{ textAlign: 'center', lineHeight: 20 }}>
                Tempo didn’t answer. Nothing changed. Try again in a moment.
              </Txt>
              <PillButton
                label="Try again"
                icon="arrow"
                onPress={() => {
                  setFailed(false)
                  void read()
                }}
              />
            </>
          ) : (
            <ActivityIndicator color={colors.ink} />
          )}
        </View>
      </Screen>
    )
  const here = profile.signer ?? profile.address
  const backedUp = Boolean(account?.config) && account?.kind === 'personal'

  return (
    <Screen>
      <Header title="Backup" />
      <ScrollView contentContainerStyle={styles.body}>
        <View style={[styles.hero, backedUp && styles.heroOn]}>
          <View style={styles.badge}>
            <Icon name={backedUp ? 'check' : 'lock'} size={14} />
            <Txt weight="bold" size={12}>
              {backedUp ? 'Backed up on Tempo' : 'New on Tempo'}
            </Txt>
          </View>
          <Txt weight="bold" size={28} style={styles.title}>
            Lose your phone, keep your wallet.
          </Txt>
          <Txt size={15} color={colors.onTint} style={{ lineHeight: 21 }}>
            {backedUp
              ? 'Either key below approves on its own. Your address and balance never change.'
              : 'Add a backup passkey. If this phone is ever lost, the backup brings your wallet back at the same address, with everything in it.'}
          </Txt>
        </View>

        {backedUp && account ? (
          <>
            <View style={styles.list}>
              {account.signers.map((s, i) => (
                <Signer
                  key={s.address}
                  signer={s}
                  here={isAddressEqual(s.address, here)}
                  first={i === 0}
                />
              ))}
            </View>
            <View style={styles.how}>
              <Txt weight="bold" size={15}>
                If you lose this phone
              </Txt>
              <Txt size={14} style={styles.step}>
                1. Open Ren on your new phone, or {webUrl.replace(/^https?:\/\//, '')} in a browser.
              </Txt>
              <Txt size={14} style={styles.step}>
                2. Choose Recover with a backup, and use your backup passkey.
              </Txt>
              <Txt size={14} style={styles.step}>
                3. Your wallet comes back. The lost phone can’t approve anything again.
              </Txt>
            </View>
          </>
        ) : (
          <>
            <View style={styles.pair}>
              <View style={styles.key}>
                <Icon name="face" size={18} />
                <Txt weight="bold" size={14}>
                  Your Ren passkey
                </Txt>
                <Txt size={12} color={colors.muted}>
                  {short(profile.address)}
                </Txt>
              </View>
              <Txt weight="bold" size={12} color={colors.muted}>
                OR
              </Txt>
              <View style={[styles.key, styles.keyOff]}>
                <Icon name="lock" size={18} color={colors.muted} />
                <Txt weight="bold" size={14} color={colors.muted}>
                  A backup
                </Txt>
                <Txt size={12} color={colors.muted}>
                  Security key, phone, or manager
                </Txt>
              </View>
            </View>
            <Txt size={13} color={colors.muted} style={styles.fine}>
              Ren opens your wallet in the browser with this same passkey. Add the backup there, and
              keep it somewhere other than this phone: a security key, another phone, or a password
              manager.
            </Txt>
            <View style={{ marginTop: 18 }}>
              <PillButton
                label="Add a backup passkey"
                icon="arrow"
                tone="coral"
                onPress={() => void WebBrowser.openBrowserAsync(`${webUrl}/wallet/backup`)}
              />
            </View>
            <Txt size={12} color={colors.muted} style={styles.fine}>
              Your wallet keeps its address, balance and keys. Ren pays the network fee.
            </Txt>
          </>
        )}
      </ScrollView>
    </Screen>
  )
}

function Signer({ signer, here, first }: { signer: SignerView; here: boolean; first: boolean }) {
  return (
    <View style={[styles.signer, !first && styles.rule]}>
      <View
        style={[styles.signerIcon, signer.kind === 'passkey' && { backgroundColor: colors.teal }]}
      >
        <Icon name={signer.kind === 'passkey' ? 'lock' : 'face'} size={18} color={colors.white} />
      </View>
      <View style={{ flex: 1 }}>
        <Txt weight="bold" size={15}>
          {signer.label}
          {here ? '  · this phone' : ''}
        </Txt>
        <Txt size={12} color={colors.muted}>
          {signer.kind === 'passkey' ? 'Backup passkey' : 'Ren passkey'} · added{' '}
          {when(signer.added_at)}
        </Txt>
      </View>
      <Txt size={12} color={colors.muted}>
        {short(signer.address)}
      </Txt>
    </View>
  )
}

const styles = StyleSheet.create({
  waiting: { paddingTop: 140, paddingHorizontal: 28, alignItems: 'center', gap: 14 },
  body: { flexGrow: 1, paddingHorizontal: 20, paddingBottom: 40 },
  hero: {
    marginTop: 8,
    padding: 18,
    borderRadius: 28,
    backgroundColor: colors.surface,
  },
  heroOn: { backgroundColor: colors.tealSoft },
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    backgroundColor: colors.sunken,
  },
  title: { marginTop: 10, marginBottom: 6, letterSpacing: -0.8, lineHeight: 32 },
  list: { marginTop: 16, borderRadius: 22, backgroundColor: colors.surface },
  signer: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14 },
  rule: { borderTopWidth: StyleSheet.hairlineWidth, borderColor: colors.edge },
  signerIcon: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.fill,
  },
  how: { marginTop: 18, padding: 16, borderRadius: 20, backgroundColor: colors.sunken, gap: 6 },
  step: { lineHeight: 20 },
  pair: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 16 },
  key: {
    flex: 1,
    gap: 2,
    padding: 14,
    borderRadius: 18,
    backgroundColor: colors.surface,
  },
  keyOff: {
    backgroundColor: 'transparent',
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderColor: colors.edge,
  },
  fine: { marginTop: 12, lineHeight: 18 },
})
