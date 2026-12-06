import { readFileSync } from 'node:fs';
import { defineConfig } from 'vite';

const notices = { 'LICENSE.txt': 'LICENSE', 'THIRD_PARTY_NOTICES.txt': 'THIRD_PARTY_NOTICES.md' };

export default defineConfig({
  base: './',
  build: { target: 'es2022', assetsInlineLimit: 0, chunkSizeWarningLimit: 1500 },
  server: { host: '127.0.0.1', hmr: false },
  plugins: [
    {
      name: 'notices',
      generateBundle() {
        for (const [fileName, from] of Object.entries(notices)) {
          this.emitFile({ type: 'asset', fileName, source: readFileSync(new URL(from, import.meta.url), 'utf8') });
        }
      },
    },
  ],
});
