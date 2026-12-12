import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import type { Plugin } from 'vite';
import { defineConfig } from 'vitest/config';

const target = process.env.WEB_PROXY_TARGET ?? 'http://127.0.0.1:8090';

function analysisChartLicenses(): Plugin {
  const resolve = createRequire(import.meta.url).resolve;
  const echarts = dirname(resolve('echarts/core'));
  const dependencies = createRequire(join(echarts, 'package.json'));
  const zrender = dirname(dependencies.resolve('zrender/package.json'));
  const tslib = dirname(dependencies.resolve('tslib'));
  const files = new Map([
    ['third-party/echarts/LICENSE', join(echarts, 'LICENSE')],
    ['third-party/echarts/NOTICE', join(echarts, 'NOTICE')],
    ['third-party/zrender/LICENSE', join(zrender, 'LICENSE')],
    ['third-party/tslib/LICENSE.txt', join(tslib, 'LICENSE.txt')],
    [
      'third-party/tslib/CopyrightNotice.txt',
      join(tslib, 'CopyrightNotice.txt'),
    ],
  ]);
  return {
    name: 'analysis-chart-licenses',
    generateBundle() {
      for (const [fileName, source] of files) {
        this.emitFile({
          type: 'asset',
          fileName,
          source: readFileSync(source),
        });
      }
    },
    configureServer(server) {
      for (const [name, source] of files) {
        server.middlewares.use(
          `${server.config.base}${name}`,
          (_request, response) => {
            response.setHeader('Content-Type', 'text/plain; charset=utf-8');
            response.end(readFileSync(source));
          },
        );
      }
    },
  };
}

export default defineConfig({
  plugins: [react(), analysisChartLicenses()],
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  server: { proxy: { '/api': { target, ws: true }, '/healthz': target } },
  build: {
    rollupOptions: {
      output: {
        onlyExplicitManualChunks: true,
        manualChunks(id) {
          const dependency = id.split('/node_modules/').at(-1);
          if (!dependency || dependency === id) return;
          if (/^(lightweight-charts|fancy-canvas)\//.test(dependency))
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
          if (/^zrender\//.test(dependency)) return 'zrender';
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
