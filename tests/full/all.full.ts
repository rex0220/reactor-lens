// 長いテスト（設計書 3.9）。`vitest.full.config.ts` が、試験ごとに組に分けて、このファイルを何度も並列に動かす
import { expect, inject, it } from 'vitest';
import { COMBINATIONS, SLOW_SAMPLE_IDS } from '../helpers';
import { AUTO_COMPARED, type AutoCaseName, checkAutoOutcomes, compareAutoTicks, distinctAuto } from '../checks/auto-outcomes';
import { checkAutoMusts, checkAutoRandom } from '../checks/auto-random';
import { AUTO_STEPS, checkAutoSteps } from '../checks/auto-steps';
import { AUTO_STORIES, checkAutoStories, checkAutoStory } from '../checks/auto-stories';
import { type BwrCaseName, bwrIndexes, checkBwrOutcomes } from '../checks/bwr-outcomes';
import { checkBwrRandom } from '../checks/bwr-random';
import { checkBwrCase, checkBwrStories, STORY_CASES } from '../checks/bwr-stories';
import { checkCorners, CORNERS } from '../checks/corners';
import { checkOutcomes } from '../checks/outcomes';
import { checkPrompt, PROMPT_TRIALS } from '../checks/prompt';
import { checkRandom } from '../checks/random';
import { every, type Report } from '../checks/report';
import { checkReturns, RETURNS } from '../checks/returns';
import { checkSlowOutcomes, compared, compareTicks } from '../checks/slow-outcomes';
import { checkStart } from '../checks/start';
import { checkStartupOutcomes, distinct, type StartupCaseName } from '../checks/startup-outcomes';
import { checkStartupRandom } from '../checks/startup-random';
import { checkSettled } from '../checks/startup-settled';
import { checkStartupStories, checkStartupStory, COLD_STORIES, HOT_STORIES } from '../checks/startup-stories';
import { checkSteps } from '../checks/steps';
import { checkLongStay, checkStories } from '../checks/stories';
import { together } from '../checks/unused';

/** 沸騰水型の実験の、1 つの組（TST-12） */
const outcomesOf = (name: BwrCaseName) => (part: number, parts: number): Report => checkBwrOutcomes(name, bwrIndexes(name, part, parts));
/** 起動の実験の、1 つの組（TST-17） */
const startupOf = (name: StartupCaseName) => (part: number, parts: number): Report => checkStartupOutcomes(name, distinct(name, together(part, parts)));
/** 自動の調整の実験の、1 つの組（TST-22） */
const autoOf = (name: AutoCaseName) => (part: number, parts: number): Report => checkAutoOutcomes(name, distinctAuto(name, together(part, parts)));
const AUTO_NAMES = Object.keys(AUTO_STEPS) as AutoCaseName[];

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
  'TST-12 沸騰水型の定格運転': outcomesOf('沸騰水型の定格運転'),
  'TST-12 再循環の流量を下げる': outcomesOf('再循環の流量を下げる'),
  'TST-12 圧力の調整を止める': outcomesOf('圧力の調整を止める'),
  'TST-12 正のボイド係数': outcomesOf('正のボイド係数'),
  'TST-12 係数 −100': outcomesOf('係数 −100'),
  'TST-12 係数 +10': outcomesOf('係数 +10'),
  'TST-13 沸騰水型のでたらめな操作': (part) => checkBwrRandom(part + 1, 50),
  'UI-22 圧力と泡の解説、21 の操作': (part) => checkBwrCase(STORY_CASES[part]!),
  'UI-22 圧力と泡の解説、でたらめな操作': (part) => checkBwrStories(part + 1, 5),
  'TST-17 臨界に近づける': startupOf('臨界に近づける'),
  'TST-17 臨界を越える': startupOf('臨界を越える'),
  'TST-17 係数がどちらも 0': startupOf('臨界を越える、係数がどちらも 0'),
  'TST-18 起動のでたらめな操作': (part) => checkStartupRandom(part + 1, 25),
  'PHY-28 「落ち着いた」の後の 10 分': (part) => checkSettled(part + 1, 100),
  // ふだんのテストで動かさない、1 分と 1 時間の区間。熱が出た後の操作は、10 分の区間も
  'UI-27 起動の解説、決めた操作': (part) => checkStartupStory([...HOT_STORIES, ...COLD_STORIES][part]!, [[60, 5], [600, 3], [3600, 2]]),
  'UI-27 起動の解説、でたらめな操作': (part) => checkStartupStories(part + 1, 5),
  'TST-21 自動の調整の、刻みの粗さ': (part) => checkAutoSteps([AUTO_NAMES[part]!]),
  'TST-22 自動で温度を合わせる': autoOf('自動で温度を合わせる'),
  'TST-22 係数がどちらも 0': autoOf('自動で温度を合わせる、係数がどちらも 0'),
  'TST-22 夜に下げて、朝に戻す': autoOf('夜に下げて、朝に戻す'),
  'TST-22 3 時間後に 740 ppm': autoOf('夜に下げて、朝に戻す、3 時間後に 740 ppm'),
  'TST-22 0.1 秒の刻み': (part, parts) => compareAutoTicks(every(parts, AUTO_COMPARED.length, part).map((index) => AUTO_COMPARED[index]!)),
  'TST-23 自動の調整の、でたらめな操作': (part) => checkAutoRandom(part + 1, 25),
  'TST-23 必ず含める操作': (part) => checkAutoMusts([part]),
  'UI-31 自動の調整の解説、決めた操作': (part) => checkAutoStory(AUTO_STORIES[part]!, true),
  'UI-31 自動の調整の解説、でたらめな操作': (part) => checkAutoStories(part + 1, 5),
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
