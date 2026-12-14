import path from 'node:path'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// Puts the stylesheet inside index.html, so the Bangla introduction shows as soon as the page itself arrives
// instead of waiting for a second file that downloads alongside the scripts.
const inlineStylesheet = {
  name: 'inline-stylesheet',
  enforce: 'post',
  apply: 'build',
  transformIndexHtml: {
    order: 'post',
    handler(html, { bundle }) {
      return html.replace(/<link rel="stylesheet"[^>]*href="\/(assets\/[^"]+\.css)">/g, (tag, file) => {
        const source = bundle[file]?.source
        return source ? `<style>${source}</style>` : tag
      })
    },
  },
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), tailwindcss(), inlineStylesheet],
  resolve: {
    alias: {
      '@': path.resolve(import.meta.dirname, './src'),
    },
  },
})
