import { defineConfig } from 'vitest/config';
import type { CheckName } from './tests/full/all.full';

/** 長いテスト（設計書 3.9）の、試験ごとの組の数と、全部の組で調べる件数。組は、別々のプロセスで並列に動く */
const CHECKS: Record<CheckName, readonly [parts: number, total: number]> = {
  'TST-03 ポンプが止まる': [20, 4096],
  'ENG-07 でたらめな定義と操作': [20, 2500],
  'TST-03 制御棒を少し抜く': [6, 4096],
  'TST-03 負荷を急に減らす': [6, 4096],
  'TST-02 即発臨界を探す': [6, 1376],
  'TST-03 定格運転': [4, 4096],
  'TST-02 操作の端の組み合わせ': [1, 864],
  'DEF-04 始めの釣り合い': [1, 40_960],
  'TST-06 刻みの粗さ': [3, 3],
  'TST-07 止めた後のキセノン': [20, 4096],
  'TST-07 負荷を下げて 1 日おく': [20, 4096],
  'TST-07 ホウ素を薄める': [6, 4096],
  'TST-08 止めた後のキセノン': [10, 10],
  'TST-08 負荷を下げて 1 日おく': [10, 10],
  'TST-09 でたらめな操作': [20, 200],
  'TST-09 大きなホウ素の操作と、長くおく場合': [12, 12],
  'UI-15 キセノンとホウ素の解説': [32, 128],
  'UI-15 止めたまま 60 時間の解説': [1, 1],
  'TST-12 沸騰水型の定格運転': [6, 4096],
  'TST-12 再循環の流量を下げる': [6, 4096],
  'TST-12 圧力の調整を止める': [1, 4096],
  'TST-12 正のボイド係数': [1, 2048],
  'TST-12 係数 −100': [6, 4096],
  'TST-12 係数 +10': [6, 4096],
  'TST-13 沸騰水型のでたらめな操作': [20, 1000],
  'UI-22 圧力と泡の解説、21 の操作': [21, 21],
  'UI-22 圧力と泡の解説、でたらめな操作': [40, 200],
  'TST-17 臨界に近づける': [4, 4096],
  'TST-17 臨界を越える': [20, 4096],
  'TST-17 係数がどちらも 0': [4, 1024],
  'TST-18 起動のでたらめな操作': [20, 500],
  'PHY-28 「落ち着いた」の後の 10 分': [20, 2000],
  'UI-27 起動の解説、決めた操作': [26, 26],
  'UI-27 起動の解説、でたらめな操作': [40, 200],
};

export default defineConfig({
  test: {
    // ほかの作業ができるように、CPU の 4 分の 1 は空けておく
    maxWorkers: '75%',
    reporters: ['default', './tests/full/summary.ts'],
    projects: Object.entries(CHECKS).flatMap(([check, [parts, total]]) =>
      Array.from({ length: parts }, (_, part) => ({
        test: {
          name: `${check} ${part + 1}`,
          environment: 'node' as const,
          include: ['tests/full/*.full.ts'],
          provide: { run: { check: check as CheckName, part, parts, total } },
          testTimeout: 7_200_000,
        },
      })),
    ),
  },
});
