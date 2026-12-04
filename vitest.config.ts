import { cloudflareTest, readD1Migrations } from '@cloudflare/vitest-plugin'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: { include: ['test/**/*.test.ts'] },
  plugins: [cloudflareTest({
    config: true,
    miniflare: { bindings: { TEST_MIGRATIONS: await readD1Migrations('migrations') } },
  })],
})
