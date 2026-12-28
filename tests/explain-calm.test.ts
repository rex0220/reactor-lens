import { describe, expect, it } from 'vitest';
import type { Change } from '../src/engine/pwr-only';
import { plantOf, slowJson } from './helpers';
import { counts } from './judge';
import { checker, stage } from './story-tools';

// 「落ち着いている」に足した 6 つの条件（UI-15。設計書 6.9、AD-36、P38）。付録 E.6 の 5 つの組を、製品の刻みで、1 秒ずつ 90 分まで進める。
// 書いたすべての時刻から、10 分後までの水の動きを測る（2RB-01・2RB-02）

type Row = readonly [doppler: number, moderator: number, power: number, change: Change, since: number | null, largest: number, open: number];
const ROWS: readonly Row[] = [
  [-2.5, 0, 100, { boron: 799 }, null, 0, 0],
  [0, -3, 100, { rod: 0.195 }, null, 0, 0],
  [-1, 0, 10, { pumpSpeed: 0.95 }, 1642, 0.012, 600],
  [-2.5, -20, 100, { boron: 790 }, 658, 0.014, 600],
  [0, -1, 10, { pumpSpeed: 0.95 }, 3363, 0.061, 413],
];
describe('落ち着いたと書いた後の、水の動き（UI-15）', () => {
  it.concurrent.each(ROWS)('ドップラー %d・減速材 %d pcm/K、出力 %d%%、%o', (doppler, moderator, power, change, since, largest, open) => {
    const plant = plantOf(slowJson(800, (json) => {
      Object.assign(json.core, { doppler, moderator });
      json.start.power = power;
    }));
    const sum = counts();
    const at = stage(plant);
    const check = checker(sum);
    at.goTo(10);
    at.control(change);
    while (at.player.record.state.tick < 5400 * plant.ticksPerSecond) {
      at.step(1);
      check(at);
    }
    const { water } = sum.slow;
    expect(water.since).toBe(since);
    expect(water.largest).toBeCloseTo(largest, 3);
    // 終わりの 10 分に書いた分だけが、測れない。いちばん弱い係数では、その間に、書かない時刻がある
    expect([water.dropped, water.open]).toEqual([0, open]);
    expect(water.measured).toBe(sum.calm - water.open);
  });
});
