import { fileURLToPath } from 'node:url'
import type { NextConfig } from 'next'

const config: NextConfig = {
  reactStrictMode: true,
  // The dev badge sits on top of the total bar, which is where the merchant looks.
  devIndicators: false,
  // Next writes AGENTS.md/CLAUDE.md into this app on every dev run; we keep our own docs.
  agentRules: false,
  // A self-contained server for the Docker image (Dockerfile.web), traced from the monorepo root.
  output: 'standalone',
  outputFileTracingRoot: fileURLToPath(new URL('../..', import.meta.url)),
  // The public API and agents' MCP server at this site's own address (renpay.app/v1, /mcp), so
  // nobody is shown the API's hosting address. Only when nothing on this site answers first.
  async rewrites() {
    const api = process.env.KOVA_API_URL?.replace(/\/$/, '')
    if (!api) return []
    return {
      beforeFiles: [],
      afterFiles: [],
      fallback: [
        { source: '/mcp', destination: `${api}/mcp` },
        { source: '/v1/:path*', destination: `${api}/v1/:path*` },
      ],
    }
  },
}

export default config
