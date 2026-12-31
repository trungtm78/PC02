/**
 * Vite dev server of the tutorial clips: same application, another port, the API of the demo backend.
 * `start-stack.sh` copies this file to `frontend/vite.demo.local.ts` (ignored by git) because Vite resolves a
 * configuration file's imports from its own folder.
 */
import { mergeConfig } from 'vite'
import base from './vite.config'

export default mergeConfig(base, {
  server: {
    port: Number(process.env.DEMO_WEB_PORT || 5203),
    strictPort: true,
    host: '127.0.0.1',
    proxy: {
      '/api': { target: `http://127.0.0.1:${process.env.DEMO_API_PORT || 3936}`, changeOrigin: true },
    },
  },
  cacheDir: '.vite-demo.local',
})
