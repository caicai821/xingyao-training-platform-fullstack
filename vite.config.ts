import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import path from 'node:path'

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      '@': path.resolve(import.meta.dirname, './src'),
    },
  },
  build: {
    rollupOptions: {
      output: {
        // three 只被全景查看组件引用，单独成块后随懒加载页面按需加载；
        // React 运行时与路由抽成稳定 vendor 块，业务代码变更不再使其缓存失效。
        manualChunks(id) {
          if (!id.includes('node_modules')) return
          if (/[\\/]node_modules[\\/]three[\\/]/.test(id)) return 'three'
          if (
            /[\\/]node_modules[\\/](react-router-dom|react-router|react-dom|react|scheduler)[\\/]/.test(
              id,
            )
          ) {
            return 'react-vendor'
          }
        },
      },
    },
  },
  server: {
    port: 5173,
    host: '0.0.0.0',
    strictPort: true,
    // 开发时前后端同源：页面从 127.0.0.1:5173 打开，/api 由 Vite 转发到后端。
    // 这样会话 Cookie 是第一方 Cookie，不会因为 localhost / 127.0.0.1 跨站被浏览器丢弃。
    proxy: {
      '/api': {
        target: process.env.VITE_API_PROXY_TARGET ?? 'http://127.0.0.1:4000',
        changeOrigin: true,
      },
    },
  },
  preview: {
    proxy: {
      '/api': {
        target: process.env.VITE_API_PROXY_TARGET ?? 'http://127.0.0.1:4000',
        changeOrigin: true,
      },
    },
  },
})
