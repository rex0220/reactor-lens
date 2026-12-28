import { describe, expect, it } from 'vitest';
import type { SectionLength } from '../src/engine/pwr-only';
import { type Json, plantOf, slowJson } from './helpers';
import { quickly } from './jump';
import { walk } from './story-tools';

// ホウ素の大きな操作の解説を、すべての刻みの値と別に比べる（UI-15 の「TST-09 の場合」）。臨界に戻る場合は、explain-valley.test.ts でも調べる。
// 止めたまま 60 時間おく場合は、長いテストで調べる（checks/stories.ts）

const HOUR = 3600;
type Row = readonly [name: string, boron: number, schedule: Json[], end: number, lengths: readonly [SectionLength, ...SectionLength[]], told: readonly object[]];
const ROWS: readonly Row[] = [
  ['800 ppm でスクラムし、ポンプも止めて、1 ppm まで薄める', 800, [{ at: 10, set: { scram: true } }, { at: 11, set: { pump: false } }, { at: 20, set: { boron: 1 } }], 20 * HOUR, [600, 3600], [{ back: 106, relief: 103, end: 1 }, { back: 2 }]],
  ['運転中に、800 ppm から 1 ppm へ', 800, [{ at: 10, set: { boron: 1 } }], HOUR, [60], [{ end: 1, calm: 1 }]],
  ['運転中に、800 ppm から 2,000 ppm へ', 800, [{ at: 10, set: { boron: 2000 } }], HOUR, [60], [{ end: 1, calm: 1 }]],
];
describe('ホウ素の大きな操作の解説（UI-15）', () => {
  it.each(ROWS)('%s', (_name, boron, schedule, end, lengths, told) => {
    const plant = quickly(plantOf(slowJson(boron, (json) => {
      json.schedule = schedule;
    })));
    expect(walk(plant, lengths, end)).toMatchObject(told);
  });
});
