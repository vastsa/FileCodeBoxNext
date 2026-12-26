import { fileURLToPath, URL } from 'node:url'
import { defineConfig, loadEnv } from 'vite'
import vue from '@vitejs/plugin-vue'
import tailwindcss from '@tailwindcss/vite'

// 主题构建时使用 VITE_BASE=/themes/2026/，让静态资源与其它主题隔离在 /themes/2026/assets/* 下（后端同时保留 /assets/* 兼容旧主题）。
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '')
  const base = env.VITE_BASE || '/'
  const target = env.FCB_BACKEND || 'http://127.0.0.1:12345'
  const api = ['/share', '/chunk', '/presign', '/admin', '/api', '/health', '/mcp', '/setup', '/upload', '/raw', '/parcel', '/collect', '/p2p', '/manifest.webmanifest', '/sw.js', '/share-target']

  return {
    base,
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
