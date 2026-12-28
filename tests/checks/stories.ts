// でたらめな原子炉と操作で、キセノンとホウ素の解説を、すべての刻みの値と別に比べる（UI-15。設計書 6.9、付録 E.6）
import { type Change, inspect } from '../../src/engine/pwr-only';
import { plantOf, randomNumbers, slowJson } from '../helpers';
import { quickly } from '../jump';
import { counts } from '../judge';
import { checker, stage, walk } from '../story-tools';
import { type Report, Tally } from './report';

const HOUR = 3600;
/** 1 つの種で、`runs` 件の原子炉に 6 回ずつ操作を入れ、最後の操作の後 20 時間まで進める。刻みは 0.1 秒 */
export function checkStories(seed: number, runs: number): Report {
  const tally = new Tally();
  const sum = counts();
  const random = randomNumbers(seed);
  const pick = <T>(values: readonly T[]): T => values[Math.floor(random() * values.length)] as T;
  for (let run = 0; run < runs; run += 1) {
    const start = pick([10, 800, 800, 2000]);
    const at = stage(quickly(plantOf(slowJson(start, (json) => {
      Object.assign(json.core, { doppler: pick([-2.5, -2.5, 0, -5, -random() * 5]), moderator: pick([-20, -20, 0, -40, -random() * 40]), decayHeat: random() < 0.8 });
      Object.assign(json.start, { power: pick([100, 100, 50, 10]), autoScram: random() < 0.6 });
    }))));
    const { player } = at;
    const check = checker(sum);
    const near = (): number => Math.min(2000, Math.max(1, Math.round(start + (random() - 0.5) * 12)));
    const changes: readonly (() => Change)[] = [
      () => ({ boron: near() }),
      () => ({ boron: near() }),
      () => ({ boron: pick([1, 500, 2000]) }),
      () => ({ load: pick([0.5, 0.9, 0.98, 1, 1.05]) }),
      () => ({ rod: pick([0.18, 0.19, 0.2, 0.21, 0.3]) }),
      () => ({ pump: random() < 0.6 }),
      () => ({ scram: true }),
    ];
    const isOver = (): boolean => inspect(player.plant, player.record.state).end !== null;
    for (let move = 0; move < 6 && !isOver(); move += 1) {
      at.control(pick(changes)());
      const until = player.record.state.tick / 10 + (move === 5 ? 20 * HOUR : pick([60, 600, HOUR, 3 * HOUR, 6 * HOUR]));
      while (player.record.state.tick / 10 < until && !isOver()) {
        at.step(pick([1, 60, 600, 600, 3600, 3600]));
        try {
          check(at);
        } catch (error) {
          tally.failures.push(`種 ${seed}・${run} 件目・${player.record.state.tick} 刻み: ${(error as Error).message}`);
        }
      }
    }
    tally.checked += 1;
  }
  const { topics, turns, quietCrossings, faint, offsets, water } = sum.slow;
  const named = { 区間: sum.sections, ...topics, 向きが逆: turns, 静かな境: quietCrossings, 正になっただけ: faint, 幅で書いた打ち消し合い: offsets.band, 向きが逆の打ち消し合い: offsets.split, 片方だけの打ち消し合い: offsets.single, 測り終えた: water.measured };
  for (const [name, amount] of Object.entries(named)) tally.count(name, amount);
  tally.width('落ち着いたと書いた後の水の動き（1 時間に ℃）', 0, water.largest);
  return tally;
}

/** 係数を最大にして、止めたまま 60 時間（TST-09）。47 時間ほどで、キセノンが減って臨界に戻る。10 分と 1 時間の区間で調べる */
export function checkLongStay(): Report {
  const tally = new Tally();
  const plant = quickly(plantOf(slowJson(10, (json) => {
    json.schedule = [{ at: 10, set: { scram: true } }];
    Object.assign(json.core, { doppler: -5, moderator: -40 });
  })));
  try {
    for (const { sections, back, 'rods-out': rodsOut } of walk(plant, [600, 3600], 60 * HOUR) as readonly Readonly<Record<string, number>>[]) {
      for (const [name, amount] of Object.entries({ 区間: sections, back, 'rods-out': rodsOut })) {
        tally.count(name, amount ?? 0);
        if (!amount) tally.failures.push(`${name} が 1 つも無い`);
      }
    }
  } catch (error) {
    tally.failures.push((error as Error).message);
  }
  tally.checked = 1;
  return tally;
}
