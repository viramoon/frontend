import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

const target = process.env.WEB_PROXY_TARGET ?? 'http://127.0.0.1:8090';

export default defineConfig({
  plugins: [react()],
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  server: { proxy: { '/api': { target, ws: true }, '/healthz': target } },
  build: {
    rollupOptions: {
      output: {
        onlyExplicitManualChunks: true,
        manualChunks(id) {
          const dependency = id.split('/node_modules/').at(-1);
          if (!dependency || dependency === id) return;
          if (/^lightweight-charts\//.test(dependency))
            return 'lightweight-charts';
          if (
            /^(react|react-dom|react-router|react-router-dom|scheduler)\//.test(
              dependency,
            )
          )
            return 'react';
          if (/^@tanstack\/(react-query|query-core)\//.test(dependency))
            return 'react-query';
          if (/^js-yaml\//.test(dependency)) return 'js-yaml';
        },
      },
    },
  },
  test: {
    environment: 'jsdom',
    include: ['src/**/*.{test,spec}.{ts,tsx}'],
    restoreMocks: true,
  },
});
