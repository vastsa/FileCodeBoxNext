import { fileURLToPath, URL } from 'node:url'
import { defineConfig, loadEnv } from 'vite'
import vue from '@vitejs/plugin-vue'
import tailwindcss from '@tailwindcss/vite'

// 后端只托管 `/` 与 `/assets/*`，产物必须全部落在 assets/ 下才能作为主题直接部署。
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '')
  const target = env.FCB_BACKEND || 'http://127.0.0.1:12345'
  const api = ['/share', '/chunk', '/presign', '/admin', '/api', '/health', '/mcp', '/setup']

  return {
    plugins: [vue(), tailwindcss()],
    resolve: {
      alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
    },
    build: {
      assetsDir: 'assets',
      chunkSizeWarningLimit: 800,
    },
    server: {
      port: 5175,
      proxy: Object.fromEntries(api.map((p) => [p, { target, changeOrigin: true }])),
    },
  }
})
