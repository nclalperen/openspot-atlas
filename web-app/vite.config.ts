import { fileURLToPath } from 'node:url';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';
import endpoints from '../shared/config/endpoints.json' with { type: 'json' };

const origins = (...urls: (string | null)[]) =>
  [...new Set(urls.flatMap((u) => (u?.startsWith('http') ? [new URL(u).origin] : [])))].join(' ');

/** Lets the page talk only to the hosts in endpoints.json. */
const policy = [
  "default-src 'none'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "font-src 'self'",
  "img-src 'self' data: blob:",
  "worker-src 'self' blob:",
  "manifest-src 'self'",
  `connect-src 'self' ${origins(endpoints.tileStyleLight, endpoints.tileStyleMinimal, process.env.VITE_API_BASE ?? endpoints.apiBase, endpoints.speedOrigin)}`,
  "base-uri 'none'",
  "form-action 'none'",
].join('; ');

export default defineConfig({
  base: './',
  resolve: { alias: { '@shared': fileURLToPath(new URL('../shared', import.meta.url)) } },
  plugins: [
    react(),
    tailwindcss(),
    {
      name: 'content-security-policy',
      apply: 'build',
      transformIndexHtml: () => [
        { tag: 'meta', attrs: { 'http-equiv': 'Content-Security-Policy', content: policy }, injectTo: 'head-prepend' },
      ],
    },
  ],
  server: { fs: { allow: ['..'] } },
  build: { target: 'es2023', chunkSizeWarningLimit: 1200 },
  test: { environment: 'happy-dom', include: ['src/**/*.test.{ts,tsx}'] },
});
