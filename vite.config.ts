import { cloudflare } from '@cloudflare/vite-plugin'
import { defineConfig } from 'vite'

const page = 'public/index.html'

export default defineConfig({
  publicDir: false,
  build: { rollupOptions: { input: page } },
  plugins: [
    cloudflare(),
    {
      name: 'dashboard-at-root',
      configureServer(server) {
        server.middlewares.use((request, _response, next) => {
          if ('url' in request && request.url === '/') request.url = '/' + page
          next()
        })
      },
      generateBundle: {
        order: 'post',
        handler(_options, bundle) {
          const html = bundle[page]
          if (html?.type !== 'asset') return
          delete bundle[page]
          this.emitFile({ type: 'asset', fileName: 'index.html', source: html.source })
        },
      },
    },
  ],
})
