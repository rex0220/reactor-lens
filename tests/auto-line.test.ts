// 制御棒の自動の調整の原子炉の、波形に残す点（UI-29、AD-25。設計書 9.8）。残した点を結んだ線を、0.1 秒ごとの状態を取り直した値と比べる
import { describe, expect, it } from 'vitest';
import { type Change, initialState, SECTION_LENGTHS } from '../src/engine/pwr-only';
import { SAMPLES } from '../src/samples';
import { pointOf, QUANTITIES, quantitiesOf, SLOW_QUANTITIES } from '../src/ui/model/line';
import { createPlayer } from '../src/ui/model/player';
import { AUTO_SAMPLE_IDS, plantOf, randomNumbers } from './helpers';
import { check, step } from './line-tools';

const PLANTS = AUTO_SAMPLE_IDS.map((id) => [id, plantOf(SAMPLES[id])] as const);

describe('自動の調整の波形に残す点（UI-29、AD-25）', () => {
  it('目標の温度と、制御棒の位置は、計算する原子炉の点だけが持つ', () => {
    const [step1, night] = PLANTS.map(([, plant]) => plant);
    expect(new Set(Object.keys(pointOf(step1!, initialState(step1!))))).toEqual(new Set(['tick', ...QUANTITIES, 'goal', 'rod']));
    expect(new Set(Object.keys(pointOf(night!, initialState(night!))))).toEqual(new Set(['tick', ...QUANTITIES, ...SLOW_QUANTITIES, 'goal', 'rod']));
    for (const [, plant] of PLANTS) expect(new Set(Object.keys(pointOf(plant, initialState(plant))))).toEqual(new Set(['tick', ...quantitiesOf(plant)]));
    // 目標は、いまの負荷 50% での 291.7 + 0.163 × 50 = 299.85 ℃（9.4）
    const half = pointOf(step1!, { ...initialState(step1!), load: 0.5, rod: 0.31 });
    expect([half.goal! - 273.15, half.rod]).toEqual([expect.closeTo(299.85, 9), 0.31]);
  });

  it.each(PLANTS)('%s: 残した点を結んだ線が、0.1 秒ごとの値から、許した幅より離れない', (_, plant) => {
    const player = createPlayer(plant);
    for (const length of [1, 60, 0.1, 1, 1, 60, 600, 600] as const) step(player, length);
    for (let position = 1; position <= player.latest; position += 1) check(player, position);
  });

  it.each([1, 2, 3])('種 %d: でたらめな入り切りと操作でも、離れない', (seed) => {
    const random = randomNumbers(seed);
    const pick = <T>(list: readonly T[]): T => list[Math.floor(random() * list.length)]!;
    const player = createPlayer(PLANTS[seed % PLANTS.length]![1]);
    const changes: readonly (() => Change)[] = [() => ({ rod: null }), () => ({ rod: random() * 0.5 }), () => ({ load: 0.15 + random() * 0.85 }), () => ({ pump: random() < 0.7 }), () => ({ autoScram: random() < 0.5 }), ...(player.plant.slow ? [() => ({ boron: 1 + random() * 1999 })] : [])];
    for (let move = 0; move < 14; move += 1) {
      if (random() < 0.3) player.seek(Math.floor(random() * (player.latest + 1)));
      if (random() < 0.4) player.control(pick(changes)());
      step(player, pick(SECTION_LENGTHS.slice(0, 4)));
    }
    for (let position = 1; position <= player.latest; position += 1) check(player, position);
  });
});
