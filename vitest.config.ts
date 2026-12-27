import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

/** 1 件の上限（ミリ秒）。長い時間を何百通りも計算する試験がある。遅い機械でも時間切れにしない（docs/architecture.md 5.14） */
const testTimeout = 300_000;

// テストは 2 つの環境で動かす。どちらも `npm test` の 1 回で動く（docs/architecture.md 5.14）
export default defineConfig({
  test: {
    projects: [
      {
        // エンジンと画面のモデルのテストは、DOM の無い Node.js の上で動かす（要件 ENG-01）
        test: { name: 'node', environment: 'node', include: ['tests/**/*.test.ts'], testTimeout },
      },
      {
        // 画面を動かすテスト。happy-dom の上で動かす
        plugins: [react()],
        test: { name: 'dom', environment: 'happy-dom', include: ['tests/ui/**/*.test.tsx'], setupFiles: ['tests/ui/setup.ts'], testTimeout },
      },
    ],
  },
});
