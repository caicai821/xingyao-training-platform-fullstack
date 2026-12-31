import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import path from 'node:path'

// Windows 上 Node.js 24.0-24.15 的 libuv 在本机 TCP 连接路径会触发 0xC0000409 崩溃
// （Vite 代理 /api 即可在几十秒内触发），24.16 起修复，这里提前拦截并给出明确提示。
const [nodeMajorText = '0', nodeMinorText = '0'] = process.versions.node.split('.')
if (
  process.platform === 'win32' &&
  Number(nodeMajorText) === 24 &&
  Number(nodeMinorText) < 16
) {
  throw new Error(
    `Windows 上 Node.js 24.0-24.15 存在本机 TCP 连接崩溃问题（0xC0000409），当前为 ${process.versions.node}。请升级到 Node.js 24.16 及以上，或通过「启动项目.bat」启动以自动使用项目内修复版运行时。`,
  )
}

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
    fs: {
      deny: ['.env', '.env.*', '*.{crt,pem}', '**/.git/**', '**/.fnirs/**', '**/.tools/**'],
    },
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
