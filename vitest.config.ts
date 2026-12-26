import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // エンジンのテストは、DOM の無い Node.js の上で動かす（要件 ENG-01）
    environment: 'node',
    include: ['tests/**/*.test.ts'],
    // 1 件の上限（ミリ秒）。長い時間を何百通りも計算する試験がある。遅い機械でも時間切れにしない
    testTimeout: 120_000,
  },
});
