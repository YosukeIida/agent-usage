import { bindings, defineConfig, triggers } from 'cf/config'

export default defineConfig({
  worker: {
    name: 'agent-usage',
    entrypoint: './src/index.ts',
    compatibilityDate: '2026-12-04',
    domains: ['usage.iodine2.net'],
    workersDev: false,
    previewUrls: false,
    triggers: [triggers.scheduled({ schedule: '0 19 * * *' })],
    observability: {
      enabled: true,
      headSamplingRate: 1,
      redactQueryString: true,
      logs: { enabled: true, headSamplingRate: 1 },
    },
    env: {
      DB: bindings.d1({ name: 'agent-usage', id: '58430316-b236-456a-b2c8-832b44bc176b' }),
      ACCESS_TEAM_DOMAIN: bindings.text('i2net.cloudflareaccess.com'),
      ACCESS_VIEW_AUD: bindings.text('5b0241987fcb8db38b9d8131500cb4fe40d3a0b55562f5a10a8889f85099a4ec'),
      ACCESS_INGEST_AUD: bindings.text('e6b002fe2ddae08c10e7d8a4a31f4cfb688cd5490f99b7871936f8cf6f4b48b4'),
      ACCESS_SERVICE_CLIENT_ID: bindings.secret(),
      ACCESS_VIEW_EMAILS: bindings.secret(),
    },
  },
})
