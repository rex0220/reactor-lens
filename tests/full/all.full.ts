// 長いテスト（設計書 3.9）。`vitest.full.config.ts` が、試験ごとに組に分けて、このファイルを何度も並列に動かす
import { expect, inject, it } from 'vitest';
import { COMBINATIONS, SLOW_SAMPLE_IDS } from '../helpers';
import { checkCorners, CORNERS } from '../checks/corners';
import { checkOutcomes } from '../checks/outcomes';
import { checkPrompt, PROMPT_TRIALS } from '../checks/prompt';
import { checkRandom } from '../checks/random';
import { every, type Report } from '../checks/report';
import { checkReturns, RETURNS } from '../checks/returns';
import { checkSlowOutcomes, compared, compareTicks } from '../checks/slow-outcomes';
import { checkStart } from '../checks/start';
import { checkSteps } from '../checks/steps';
import { checkLongStay, checkStories } from '../checks/stories';
import { together } from '../checks/unused';

const CHECKS = {
  'TST-03 定格運転': (part: number, parts: number) => checkOutcomes('steady-1', together(part, parts)),
  'TST-03 制御棒を少し抜く': (part, parts) => checkOutcomes('rod-out-1', together(part, parts)),
  'TST-03 負荷を急に減らす': (part, parts) => checkOutcomes('load-drop-1', together(part, parts)),
  'TST-03 ポンプが止まる': (part, parts) => checkOutcomes('pump-stop-1', together(part, parts)),
  'DEF-04 始めの釣り合い': (part, parts) => checkStart(every(parts, COMBINATIONS, part)),
  'TST-02 操作の端の組み合わせ': (part, parts) => checkCorners(every(parts, CORNERS, part)),
  // 組ごとに、別の種
  'ENG-07 でたらめな定義と操作': (part) => checkRandom(part + 1, 125),
  'TST-02 即発臨界を探す': (part, parts) => checkPrompt(every(parts, PROMPT_TRIALS, part)),
  // 組ごとに、1 つの実験か、1 つの場合
  'TST-06 刻みの粗さ': (part) => checkSteps([SLOW_SAMPLE_IDS[part]!]),
  'TST-07 止めた後のキセノン': (part, parts) => checkSlowOutcomes('xenon-pit-1', together(part, parts)),
  'TST-07 負荷を下げて 1 日おく': (part, parts) => checkSlowOutcomes('xenon-day-1', together(part, parts)),
  'TST-07 ホウ素を薄める': (part, parts) => checkSlowOutcomes('boron-dilute-1', together(part, parts)),
  'TST-08 止めた後のキセノン': (part) => compareTicks('xenon-pit-1', [compared('xenon-pit-1')[part]!]),
  'TST-08 負荷を下げて 1 日おく': (part) => compareTicks('xenon-day-1', [compared('xenon-day-1')[part]!]),
  'TST-09 でたらめな操作': (part) => checkRandom(part + 1, 10, { isSlow: true }),
  'TST-09 大きなホウ素の操作と、長くおく場合': (part, parts) => checkReturns(every(parts, RETURNS.length, part), 200),
  'UI-15 キセノンとホウ素の解説': (part) => checkStories(part + 1, 4),
  'UI-15 止めたまま 60 時間の解説': () => checkLongStay(),
} satisfies Record<string, (part: number, parts: number) => Report>;
export type CheckName = keyof typeof CHECKS;

declare module 'vitest' {
  interface ProvidedContext {
    /** 動かす試験と、その組の番号（0 から）、組の数、全部の組で調べる件数 */
    run: { check: CheckName; part: number; parts: number; total: number };
  }
  interface TaskMeta {
    report?: { check: CheckName; total: number; result: Report };
  }
}

const { check, part, parts, total } = inject('run');
it(`${check} ${part + 1} / ${parts}`, ({ task }) => {
  const { checked, failures, counts, widths } = CHECKS[check](part, parts);
  task.meta.report = { check, total, result: { checked, failures, counts, widths } };
  expect(checked).toBeGreaterThan(0);
  expect(failures).toEqual([]);
});
