import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig, loadEnv, type Plugin } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'

/**
 * 로컬 개발(npm run dev)에서도 /api/livekit-token 이 동작하도록
 * Vercel 함수(api/livekit-token.ts)를 Vite 서버에서 대신 실행해 줌.
 * 배포(Vercel)에서는 쓰이지 않음.
 */
function devApi(): Plugin {
  return {
    name: 'dev-api-livekit-token',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use('/api/livekit-token', async (req, res) => {
        try {
          const chunks: Buffer[] = []
          for await (const chunk of req) chunks.push(chunk as Buffer)
          const headers = new Headers()
          for (const [key, value] of Object.entries(req.headers)) {
            if (typeof value === 'string') headers.set(key, value)
          }
          const request = new Request('http://localhost/api/livekit-token', {
            method: req.method,
            headers,
            body: req.method === 'POST' ? Buffer.concat(chunks) : undefined,
          })
          const mod = (await server.ssrLoadModule('/api/livekit-token.ts')) as {
            POST: (request: Request) => Promise<Response>
          }
          const response = await mod.POST(request)
          res.statusCode = response.status
          res.setHeader('content-type', response.headers.get('content-type') ?? 'application/json')
          res.end(await response.text())
        } catch (error) {
          console.error('[dev-api] livekit-token', error)
          res.statusCode = 500
          res.end(JSON.stringify({ error: '개발 서버에서 토큰을 만들지 못했어요.' }))
        }
      })
    },
  }
}

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  // .env.local 값을 서버 쪽 코드(api/)에서도 쓸 수 있게 process.env 에 넣어 둠
  Object.assign(process.env, loadEnv(mode, process.cwd(), ''))

  return {
    plugins: [
      react(),
      devApi(),
      tailwindcss(),
      VitePWA({
        registerType: 'autoUpdate',
        includeAssets: ['favicon.svg', 'apple-touch-icon.png', 'images/mascot.png'],
        workbox: {
          // 폰트 CSS·파일을 한 번 받으면 기기에 저장해서 다음부터 바로 표시
          runtimeCaching: [
            {
              urlPattern: ({ url }) => url.origin === 'https://cdn.jsdelivr.net',
              handler: 'CacheFirst',
              options: {
                cacheName: 'webfonts',
                expiration: { maxEntries: 300, maxAgeSeconds: 60 * 60 * 24 * 365 },
                cacheableResponse: { statuses: [0, 200] },
              },
            },
          ],
        },
        manifest: {
          name: 'SMART MEDIA CONNECT',
          short_name: 'SM CONNECT',
          description: '스마트미디어학과 전용 소통·정보 공유·협업 플랫폼',
          lang: 'ko',
          theme_color: '#F0EEE9',
          background_color: '#F0EEE9',
          display: 'standalone',
          start_url: '/',
          icons: [
            { src: 'pwa-192x192.png', sizes: '192x192', type: 'image/png' },
            { src: 'pwa-512x512.png', sizes: '512x512', type: 'image/png' },
            { src: 'pwa-maskable-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
          ],
        },
      }),
    ],
  }
})
