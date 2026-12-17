import { runMigrations } from '@kova/db'
import { type Address, getAddress } from 'viem'
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts'
import { beforeAll, describe, expect, it } from 'vitest'
import { config } from '../src/config.js'
import {
  answerInvite,
  claimInvite,
  confirmShared,
  createShared,
  dropSeat,
  inviteByCode,
  invitePreview,
  linksFor,
  reopenSeat,
  sharedFor,
} from '../src/services/shared.js'

/**
 * Shared wallets with seats offered by link (services/shared.ts): the maker invites someone by
 * name, the link's holder takes the seat once with their own key, and the wallet is made only after
 * the maker checks who joined. A real database (DATABASE_URL); nothing touches Tempo.
 */
beforeAll(async () => {
  await runMigrations(config.DATABASE_URL)
})

const person = () => {
  const key = privateKeyToAccount(generatePrivateKey())
  return { wallet: getAddress(key.address) as Address, signer: getAddress(key.address) as Address }
}

describe('a seat by link', () => {
  it('is taken once, shows no link to anyone but the maker, and waits for the maker', async () => {
    const mia = person()
    const tobi = person()
    const josh = person()
    const made = await createShared(mia.wallet, mia.signer, {
      name: 'Rent',
      creatorName: 'Mia',
      threshold: 2,
      members: [{ wallet: tobi.wallet, name: 'Tobi' }],
      links: [{ name: 'Josh' }],
    })
    expect(made.links).toHaveLength(1)
    const code = made.links[0]?.code as string
    expect(made.seats).toEqual([
      { id: made.links[0]?.id, name: 'Josh', taken: false, taken_by: null },
    ])
    // Nobody else's view carries the link.
    expect(JSON.stringify(await sharedFor(tobi.wallet))).not.toContain(code)
    expect(JSON.stringify(await invitePreview(code))).not.toContain(code)
    // Nor the keys anyone approves with.
    expect(JSON.stringify(await invitePreview(code))).not.toContain('"signer"')
    await expect(linksFor(made.id, tobi.wallet)).rejects.toThrow(/Only the person who made it/)
    expect((await linksFor(made.id, mia.wallet)).links.map((l) => l.code)).toEqual([code])

    // Josh takes the seat with his own key, under his own name.
    const preview = await inviteByCode(code)
    expect(preview.shared.name).toBe('Rent')
    expect(preview.seat.taken).toBe(false)
    const joined = await claimInvite(code, josh.wallet, josh.signer, 'Josh B')
    const joshThere = joined.members.find((m) => m.wallet === josh.wallet)
    expect(joshThere).toMatchObject({ name: 'Josh B', status: 'joined', by_link: true })
    expect((await inviteByCode(code)).seat.taken).toBe(true)
    expect(joined.seats[0]?.taken_by).toBe(josh.wallet)
    expect((await linksFor(made.id, mia.wallet)).links).toEqual([])

    // A second taker, or Josh again, is refused.
    await expect(claimInvite(code, person().wallet, person().signer)).rejects.toThrow(
      /took this seat/,
    )

    // Tobi joins: everyone's in, but the maker checks first.
    const all = await answerInvite(made.id, tobi.wallet, tobi.signer, 'join')
    expect(all.status).toBe('inviting')
    expect(all.address).toBeNull()
    expect(all.waiting_for_maker).toBe(true)
    await expect(confirmShared(made.id, tobi.wallet)).rejects.toThrow(/Only the person who made it/)

    const ready = await confirmShared(made.id, mia.wallet)
    expect(ready.status).toBe('ready')
    expect(ready.address).toMatch(/^0x[0-9a-fA-F]{40}$/)
    expect(ready.waiting_for_maker).toBe(false)
  })

  it('can’t be confirmed before every seat is taken', async () => {
    const mia = person()
    const made = await createShared(mia.wallet, mia.signer, {
      name: 'Trip',
      creatorName: 'Mia',
      threshold: 1,
      members: [],
      links: [{ name: 'Zara' }],
    })
    expect(made.status).toBe('inviting')
    await expect(confirmShared(made.id, mia.wallet)).rejects.toThrow(/Not everyone has joined/)
    // The maker can't take their own seat either.
    await expect(
      claimInvite(made.links[0]?.code as string, mia.wallet, mia.signer),
    ).rejects.toThrow(/in this shared wallet already/)
  })

  it('needs a name, and counts toward the people in it', async () => {
    const mia = person()
    await expect(
      createShared(mia.wallet, mia.signer, {
        name: 'Flat',
        creatorName: 'Mia',
        threshold: 1,
        members: [],
        links: [{ name: '  ' }],
      }),
    ).rejects.toThrow(/Name each person/)
    await expect(
      createShared(mia.wallet, mia.signer, {
        name: 'Flat',
        creatorName: 'Mia',
        threshold: 3,
        members: [],
        links: [{ name: 'Ana' }],
      }),
    ).rejects.toThrow(/1 to 2/)
  })

  it('refuses a code that isn’t one', async () => {
    await expect(inviteByCode('not-a-real-code-at-all')).rejects.toThrow(/No such invite/)
    await expect(inviteByCode('../../etc')).rejects.toThrow(/No such invite/)
  })

  it('refuses a key someone in the wallet already approves with', async () => {
    const mia = person()
    const made = await createShared(mia.wallet, mia.signer, {
      name: 'Shop float',
      creatorName: 'Mia',
      threshold: 1,
      members: [],
      links: [{ name: 'Ola' }],
    })
    // Another wallet, signing with Mia's key: it would give Mia two places and stall the wallet.
    await expect(
      claimInvite(made.links[0]?.code as string, person().wallet, mia.signer),
    ).rejects.toThrow(/already approves with this key/)
    expect((await inviteByCode(made.links[0]?.code as string)).seat.taken).toBe(false)
  })

  it('lets one wallet take one seat, even when it tries two at once', async () => {
    const mia = person()
    const ola = person()
    const made = await createShared(mia.wallet, mia.signer, {
      name: 'Two seats',
      creatorName: 'Mia',
      threshold: 1,
      members: [],
      links: [{ name: 'Ola' }, { name: 'Ola again' }],
    })
    const results = await Promise.allSettled(
      made.links.map((l) => claimInvite(l.code, ola.wallet, ola.signer)),
    )
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1)
    const refused = results.find((r) => r.status === 'rejected') as PromiseRejectedResult
    expect(String(refused.reason)).toMatch(/in this shared wallet already|took this seat/)
    const after = await sharedFor(mia.wallet)
    const wallet = after.wallets.find((w) => w.id === made.id)
    expect(wallet?.seats.filter((x) => x.taken)).toHaveLength(1)
  })

  it('can be given a new link by the maker, which sends its taker out', async () => {
    const mia = person()
    const ola = person()
    const made = await createShared(mia.wallet, mia.signer, {
      name: 'Rent',
      creatorName: 'Mia',
      threshold: 1,
      members: [],
      links: [{ name: 'Ola' }],
    })
    const seat = made.links[0] as { id: string; code: string }
    await claimInvite(seat.code, ola.wallet, ola.signer)
    await expect(reopenSeat(made.id, seat.id, ola.wallet)).rejects.toThrow(/Only the person/)
    const reopened = await reopenSeat(made.id, seat.id, mia.wallet)
    expect(reopened.link.code).not.toBe(seat.code)
    expect(reopened.members.map((m) => m.wallet)).toEqual([mia.wallet])
    expect(reopened.seats[0]).toMatchObject({ taken: false, taken_by: null })
    await expect(inviteByCode(seat.code)).rejects.toThrow(/No such invite/)
    const back = await claimInvite(reopened.link.code, ola.wallet, ola.signer)
    expect(back.seats[0]?.taken_by).toBe(ola.wallet)
  })

  it('can be taken away by the maker, down to the threshold', async () => {
    const mia = person()
    const tobi = person()
    const made = await createShared(mia.wallet, mia.signer, {
      name: 'Holiday',
      creatorName: 'Mia',
      threshold: 2,
      members: [{ wallet: tobi.wallet, name: 'Tobi' }],
      links: [{ name: 'Ana' }],
    })
    const seat = made.links[0] as { id: string; code: string }
    // Three people, two approve: dropping Ana leaves two, which is enough.
    const dropped = await dropSeat(made.id, seat.id, mia.wallet)
    expect(dropped.seats).toEqual([])
    expect(dropped.status).toBe('inviting')
    await expect(inviteByCode(seat.code)).rejects.toThrow(/No such invite/)
    // With no seats by link left, Tobi joining makes it, with no check by the maker.
    const ready = await answerInvite(made.id, tobi.wallet, tobi.signer, 'join')
    expect(ready.status).toBe('ready')
  })

  it('can’t be taken away below the threshold', async () => {
    const mia = person()
    const made = await createShared(mia.wallet, mia.signer, {
      name: 'Pair',
      creatorName: 'Mia',
      threshold: 2,
      members: [],
      links: [{ name: 'Ana' }],
    })
    await expect(
      dropSeat(made.id, (made.links[0] as { id: string }).id, mia.wallet),
    ).rejects.toThrow(/someone else in it|can’t have fewer/)
  })
})
