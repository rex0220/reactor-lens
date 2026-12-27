import { readFileSync } from 'node:fs';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';

/** `build.license` が書き出すのは JavaScript の部品のぶんだけなので、残りのライセンスの表示を置く（REL-02、docs/architecture.md 5.13） */
const licenses: Plugin = {
  name: 'reactor-lens:licenses',
  apply: 'build',
  generateBundle() {
    const place = (fileName: string, from: string): void => void this.emitFile({ type: 'asset', fileName, source: readFileSync(new URL(from, import.meta.url)) });
    place('license.txt', 'LICENSE');
    place('tailwindcss-license.txt', 'node_modules/tailwindcss/LICENSE'); // CSS に入る
  },
};

export default defineConfig({
  // GitHub Pages では /reactor-lens/ の下に置く。公開のしくみが VITE_BASE_PATH で渡す（docs/architecture.md 5.15 の 8）
  base: process.env['VITE_BASE_PATH'] ?? '/',
  plugins: [react(), tailwindcss(), licenses],
  build: {
    license: { fileName: 'third-party-licenses.md' },
    // 1 つのファイルにまとめるので要らない。入れると、ライセンスの表示に出ない部品が増える
    modulePreload: { polyfill: false },
  },
});
