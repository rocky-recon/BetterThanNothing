import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { API_URL } from './src/config.js'

// Content-Security-Policy for the production build. connect-src lists our own database and nothing
// else, so the browser itself blocks this page from sending data anywhere else.
// The dev server is left alone because hot reload needs inline scripts and a socket.
const CSP = [
  "default-src 'none'",
  "script-src 'self'",
  "style-src 'self'",
  "img-src 'self' data:",
  `connect-src ${new URL(process.env.VITE_SUPABASE_URL ?? API_URL).origin}`,
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
].join('; ')

const securityMeta = {
  name: 'security-meta',
  apply: 'build',
  transformIndexHtml: () => [
    { tag: 'meta', attrs: { 'http-equiv': 'Content-Security-Policy', content: CSP }, injectTo: 'head-prepend' },
    { tag: 'meta', attrs: { name: 'referrer', content: 'no-referrer' }, injectTo: 'head' },
  ],
}

export default defineConfig({
  // Relative paths, so the build works at rocky-recon.github.io/BetterThanNothing/.
  base: './',
  plugins: [react(), securityMeta],
})
