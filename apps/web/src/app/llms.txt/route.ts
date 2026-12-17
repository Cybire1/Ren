import { homeSite, onTempo } from '@/lib/chain'

/**
 * https://renpay.app/llms.txt: what Ren is and how an AI agent pays with it, in the llms.txt format
 * (llmstxt.org). The network, chain and dollar come from the API this site runs on (its /health),
 * so a testnet deploy never describes mainnet. MPP's discovery checks for this file.
 */

export const dynamic = 'force-dynamic'

const baseUrl = process.env.KOVA_API_URL ?? 'http://localhost:4000'
/** Where agents and developers reach the API themselves, as the developer dashboard shows it. */
const publicApi = process.env.KOVA_PUBLIC_API_URL ?? baseUrl
const site = process.env.PUBLIC_URL ?? homeSite

interface Health {
  chain?: string
  network?: string
  chain_id?: number
  settlement_token?: { symbol?: string; address?: string }
  /** The realm of the API's MPP challenges; null when MPP is off there. */
  mpp_realm?: string | null
}

async function health(): Promise<Health | null> {
  const response = await fetch(`${baseUrl}/health`, { next: { revalidate: 300 } }).catch(() => null)
  return response?.ok ? ((await response.json().catch(() => null)) as Health | null) : null
}

export async function GET() {
  if (!onTempo) return new Response('Not found', { status: 404 })
  const h = await health()
  const chain = h?.chain ?? 'Tempo'
  const dollar = h?.settlement_token?.symbol ?? 'OUSD'
  // The realm the API's challenges carry: one source of truth, so this never names another.
  const realm = h?.mpp_realm ?? new URL(site).hostname

  const facts = [
    `- Network: ${chain}${h?.chain_id ? ` (chain ID ${h.chain_id})` : ''}`,
    `- Dollar: ${dollar}, a TIP-20 token with 6 decimals${h?.settlement_token?.address ? `: ${h.settlement_token.address}` : ''}`,
    '- Fees: Ren pays the network fee on every payment, so an agent needs only dollars.',
  ].join('\n')

  const text = `# Ren

> Ren is a dollar wallet and a shop till on Tempo. People pay with Face ID, and Ren pays every network fee. AI agents pay in two ways: any MPP client can pay a Ren charge, and an agent can spend from a Ren wallet with a key its owner limits on Tempo.

${facts}

## Pay a Ren charge over MPP

Every Ren charge (a till's QR code, a payment link, a stall order or a shop's checkout) is an MPP endpoint: realm \`${realm}\`, method \`tempo\`, intent \`charge\`.

1. \`GET ${site}/mpp/charges/{id}\` answers \`402 Payment Required\` with a challenge for the charge's exact amount in ${dollar}, paid to the shop's address. Ren is the fee payer.
2. Pay it with any MPP client, which calls again with its credential (\`Authorization: Payment …\`).
3. Ren checks the payment, settles the charge once and answers \`200\` with \`{"status":"paid","charge":"{id}"}\` and a \`Payment-Receipt\` header. The shop's till shows it paid.

A charge's id is the last part of its pay link, \`${site}/pay/{id}\`, and starts with \`pi_\`. A charge already paid answers \`{"status":"paid"}\`; one cancelled or expired answers \`409\`.

    tempo request ${site}/mpp/charges/pi_…

## Spend from a Ren wallet, within limits (MCP)

A Ren wallet's owner makes an agent key at ${site}/wallet/keys/agent. The key is an access key on the owner's Tempo account, so Tempo itself enforces its limit. Ren adds the rules the chain can't express:

- A limit per day or per week in ${dollar}, up to $1,000, enforced by Tempo.
- An expiry, up to 90 days.
- If the owner chooses: the only addresses it may pay (up to 20), and the most one payment can be.
- An ask-first line. Above it, the owner approves the payment with their passkey before Ren sends it.
- The owner can freeze or remove the key at any time, and Tempo then refuses it.

Connect the key to an MCP client:

    claude mcp add --transport http ren ${publicApi}/mcp --header "Authorization: Bearer ren_agent_…"

Tools:

- \`ren_status\`: what the key can spend now, its rules and when it expires. Check it before paying.
- \`ren_pay\`: send ${dollar} to a wallet address.
- \`ren_pay_charge\`: pay a Ren charge, from its pay link or its \`pi_…\` id, for exactly what it asks.
- \`ren_fetch\`: call a URL. If the site charges over MPP (HTTP 402, a Tempo charge in ${dollar}), Ren pays it from the key when the key's rules allow, and returns the response. \`max_amount\` refuses anything pricier.
- \`ren_payment\`: look up one of the key's payments, including one waiting for the owner's approval.
- \`ren_history\`: the key's recent payments, and the ones refused.

Payments that Ren keys make over MPP carry Ren's client ID, \`ren\`, in their attribution memo.

## Take payments (shops and developers)

- \`POST ${publicApi}/v1/payment_intents\` with \`Authorization: Bearer <secret key>\` and the body \`{"amount": "12.50", "reference": "Order 1042"}\`. Send an \`Idempotency-Key\` header, so a retry never makes a second charge.
- The charge comes back with \`pay_url\` for people (a link or a QR code) and \`mpp_url\` for agents.
- A signed webhook says when it's paid. API keys and webhooks: ${site}/dashboard/developers.

## Links

- [Ren](${site}): the wallet and the till
- [Open a wallet](${site}/wallet)
- [Make an agent key](${site}/wallet/keys/agent)
- [Machine Payments Protocol](https://mpp.dev)
- [Tempo](https://tempo.xyz)
`

  return new Response(text, {
    headers: {
      'content-type': 'text/plain; charset=utf-8',
      'cache-control': 'public, max-age=300',
    },
  })
}
