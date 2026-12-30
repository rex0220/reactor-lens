import { describe, expect, it } from 'vitest';
import type { Plant, SectionLength } from '../src/engine/pwr-only';
import { SAMPLES } from '../src/samples';
import { SPANS } from '../src/share/look';
import { type Point, QUANTITIES, SLOW_QUANTITIES, valueAt } from '../src/ui/model/line';
import { createPlayer } from '../src/ui/model/player';
import { currentOf, decadesOf, digitsFor, labelsFor, pastOf, pathOf, rangeOf, reachOf, thinned, ticksOf, timesIn, visibleOf, widthFor } from '../src/ui/model/plot';
import { plantOf, randomNumbers } from './helpers';
import type { Player } from './pwr';

// 反応度の内訳と波形の、範囲・目盛り・線・印の名前（UI-04・UI-06。設計書 5.8）

const plantFor = (id: keyof typeof SAMPLES): Plant => plantOf(SAMPLES[id]);
function step(player: Player, ...lengths: readonly SectionLength[]): void {
  for (const length of lengths) {
    player.setLength(length);
    player.step();
    while (player.isBusy) player.advance(1 / 64, () => true);
  }
}
/** 残っている記録の点を、すべてつないだもの */
const wholeOf = (player: Player, last: number): Point[] => Array.from({ length: last - player.oldest + 1 }, (_, i) => player.lineOf(player.recordAt(player.oldest + i)).points).flat();

describe('波形に出す範囲（UI-06）', () => {
  it('横軸の長さに届くまでは 0 から、届いたら、いまの時刻が右の端に来る', () => {
    expect([rangeOf(0, 100), rangeOf(60, 100), rangeOf(100, 100), rangeOf(130, 100)]).toEqual([[0, 100], [0, 100], [0, 100], [30, 130]]);
  });

  it('出す点は、すべての点をつないで、左の端で切ったものと同じ。端をまたぐ区間は、端での値を補う', () => {
    const player = createPlayer(plantFor('rod-out-1'), { limit: 40 });
    const random = randomNumbers(3);
    for (let count = 0; count < 60; count += 1) {
      if (random() < 0.2) player.control({ load: 0.8 + random() * 0.2 });
      step(player, random() < 0.8 ? 1 : 60);
      if (count === 30) player.seek(player.oldest + 5);
      const { position, state } = player.record;
      const now = state.tick;
      for (const span of SPANS) {
        const [from] = rangeOf(now, span * 200);
        const points = visibleOf([...pastOf(player, position, span * 200), ...currentOf(player, position, state)], from);
        const whole = wholeOf(player, position);
        const inside = whole.filter(({ tick }) => tick >= from);
        expect(points.slice(-inside.length)).toEqual(inside);
        const before = whole.filter(({ tick }) => tick < from).at(-1);
        if (points.length === inside.length) {
          // 補わないのは、端に点があるか、それより前の記録が無いとき
          expect(before === undefined || inside[0]!.tick === from).toBe(true);
          continue;
        }
        const [edge, next] = [points[0]!, inside[0]!];
        expect([points.length, edge.tick]).toEqual([inside.length + 1, from]);
        for (const key of QUANTITIES) expect((valueAt(edge, key) - valueAt(before!, key)) * (next.tick - before!.tick)).toBeCloseTo((valueAt(next, key) - valueAt(before!, key)) * (from - before!.tick), 0);
      }
    }
    expect(player.oldest).toBeGreaterThan(0);
  });

  it('計算する原子炉では、左の端で補う点に、ヨウ素・キセノン・棒を全部抜いたときの反応度も入る（6.8）', () => {
    const player = createPlayer(plantFor('xenon-pit-1'));
    step(player, 60, 600, 600);
    const { position, state } = player.record;
    const from = state.tick - 660 * 200;
    const whole = wholeOf(player, position);
    const after = whole.findIndex(({ tick }) => tick > from);
    const [before, next] = [whole[after - 1]!, whole[after]!];
    const [edge, ...others] = visibleOf(whole, from);
    expect([edge!.tick, others]).toEqual([from, whole.slice(after)]);
    expect(Object.keys(edge!)).toEqual(['tick', ...QUANTITIES, ...SLOW_QUANTITIES]);
    const share = (from - before.tick) / (next.tick - before.tick);
    expect([share > 0, share < 1]).toEqual([true, true]);
    for (const key of SLOW_QUANTITIES) expect(valueAt(edge!, key), key).toBeCloseTo(valueAt(before, key) + share * (valueAt(next, key) - valueAt(before, key)), 12);
  });

  it('途中を見せている間は、その状態までの点。時刻が先の点は出さない', () => {
    const player = createPlayer(plantFor('rod-out-1'));
    step(player, 60);
    player.setLength(600);
    player.step();
    while (player.motion === 'work') player.advance(1 / 64, () => true);
    let count = 0;
    while (player.isBusy) {
      const { state, position } = player.shown;
      const points = currentOf(player, position, state);
      expect(points.at(-1)).toEqual(player.pointOf(state));
      expect(points.slice(0, -1)).toEqual(player.lineOf(player.recordAt(position)).points.filter(({ tick }) => tick < state.tick));
      player.advance(1 / 64, () => true);
      count += 1;
    }
    expect(count).toBeGreaterThan(10);
    // 記録まで着いたら、線の全部
    expect(currentOf(player, player.shown.position, player.shown.state)).toBe(player.lineOf(player.record).points);
  });

  it('見せている記録が上限で捨てられても、その状態の 1 点を出す。いちばん古い記録より前は無い', () => {
    const player = createPlayer(plantFor('rod-out-1'), { limit: 2 });
    step(player, 1, 1, 1, 1);
    const { state } = player.record;
    expect(currentOf(player, 1, state)).toEqual([player.pointOf(state)]);
    expect([pastOf(player, player.oldest, 12_000), pastOf(player, 0, 12_000), reachOf(player, 0, 12_000)]).toEqual([[], [], 0]);
    expect(pastOf(player, player.latest, 12_000)).toHaveLength(1);
  });
});

describe('反応度の棒の目盛り（UI-04）', () => {
  it('10・20・50・100… のうち、いちばん狭いもの', () => {
    expect([0, 9.9, 10, 10.1, 20, 21, 72.4, 100, 199, 500, 650, 1000, 1001, 4526, 5000, 5001, 12_000].map(widthFor)).toEqual([10, 10, 10, 20, 20, 50, 100, 100, 200, 500, 1000, 1000, 2000, 5000, 5000, 10_000, 20_000]);
  });

  it('波形に出ている範囲に掛かる区間の最大で決める。範囲を出た区間は数えない', () => {
    const player = createPlayer(plantFor('steady-1'));
    // 棒を抜いて、戻す。大きく動いた区間が、範囲から出ていく
    player.control({ rod: 0.1 });
    step(player, 1, 60);
    player.control({ rod: 0.2 });
    step(player, 60, 60, 600, 60, 60);
    const all = SPANS.map((span) => reachOf(player, player.latest, span * 200));
    expect(all[0]).toBeLessThan(all[2]! / 10);
    for (let position = 0; position <= player.latest; position += 1)
      for (const span of SPANS) {
        const from = player.recordAt(position).state.tick - span * 200;
        let most = 0;
        for (let at = 0; at <= position; at += 1) if (at === position || player.recordAt(at).state.tick > from) most = Math.max(most, player.lineOf(player.recordAt(at)).reach);
        expect(reachOf(player, position, span * 200)).toBe(most);
      }
  });
});

describe('縦と横の目盛り（UI-06）', () => {
  it('1・2・5 刻みで、値をすべて含み、区切りの数の上限を守る', () => {
    const random = randomNumbers(9);
    for (let count = 0; count < 3000; count += 1) {
      const least = (random() - 0.4) * 10 ** Math.floor(random() * 5);
      const most = least + random() * 10 ** Math.floor(random() * 5 - 1);
      const [limit, span, isPositive] = [2 + Math.floor(random() * 4), 10 ** Math.floor(random() * 3 - 1), random() < 0.5];
      const { low, high, step: size, values } = ticksOf(least, most, limit, span, isPositive);
      expect(low <= least + 1e-9 && high >= most - 1e-9).toBe(true);
      expect(high - low).toBeGreaterThanOrEqual(span * (1 - 1e-9));
      expect(values.length - 1).toBeLessThanOrEqual(limit);
      expect([values[0], values.at(-1)]).toEqual([low, high]);
      expect(['1', '2', '5']).toContain(size.toExponential(0)[0]);
      if (isPositive && least >= 0) expect(low).toBeGreaterThanOrEqual(0);
    }
  });
  it('変化が小さければ、上と下へ同じだけ広げる。0 より下へ広げない値では、上へ広げる', () => {
    expect(ticksOf(100, 100, 4, 10, true).values).toEqual([95, 100, 105]);
    expect(ticksOf(0, 0, 4, 20).values).toEqual([-10, -5, 0, 5, 10]);
    expect(ticksOf(0.5, 1, 4, 10, true).values).toEqual([0, 5, 10]);
    expect(ticksOf(15.5, 15.5, 4, 0.2, true).values).toEqual([15.4, 15.45, 15.5, 15.55, 15.6]);
  });
  it('10 倍ごとの目盛り: 下は 10⁻⁸ か、値の入る所まで。上は、値が入る、いちばん小さい 10 の何乗か。2 桁より狭くしない（8.8）', () => {
    const range = (least: number, most: number): readonly number[] => {
      const { low, high, step: size, values } = decadesOf(least, most);
      expect([size, values]).toEqual([1, Array.from({ length: high - low + 1 }, (_, i) => low + i)]);
      return [low, high];
    };
    // 始め、10 倍を越える前と後、ちょうど目盛りの上（対数の丸めを含む）、1 時間後、定格の 138 倍
    expect([[-7.11, -7.11], [-7.11, -6.001], [-7.11, -5.999], [-7.11, -5], [-7.11, -5 + 1e-12], [-7.11, 0.34], [-7.11, 4.14]].map(([least, most]) => range(least!, most!))).toEqual([[-8, -6], [-8, -6], [-8, -5], [-8, -5], [-8, -5], [-8, 1], [-8, 5]]);
    expect([[-8, -7.5], [-8.001, -7.5], [-9.2, -8.7], [-9.2, -6.5], [-321.3, -321.3]].map(([least, most]) => range(least!, most!))).toEqual([[-8, -6], [-9, -7], [-10, -8], [-10, -6], [-322, -320]]);
  });
  it('目盛りの数は、刻みに要る桁で書く', () => {
    expect([1000, 10, 1, 0.5, 0.2, 0.05, 0.001].map(digitsFor)).toEqual([0, 0, 0, 1, 1, 2, 3]);
  });
  it('横の目盛りは、間隔の倍数の時刻。送っても、線とのずれが変わらない', () => {
    expect([timesIn(0, 60, 9), timesIn(13.2, 73.2, 9), timesIn(0, 60, 16), timesIn(3600, 7200, 700), timesIn(0, 86_400, 11_000)]).toEqual([
      [0, 10, 20, 30, 40, 50, 60],
      [20, 30, 40, 50, 60, 70],
      [0, 30, 60],
      [3600, 4500, 5400, 6300, 7200],
      [0, 21_600, 43_200, 64_800, 86_400],
    ]);
  });
});

describe('折れ線と、印の名前（UI-06）', () => {
  it('1 ピクセルに重なる点は、最初・最小・最大・最後だけにする。順は変えない', () => {
    const spots = [[0, 5], [1, 5], [1.1, 9], [1.2, 1], [1.3, 4], [1.9, 6], [2, 7], [2.5, 7], [3, 0]].map(([x, y]) => ({ x: x!, y: y! }));
    expect(thinned(spots).map(({ x }) => x)).toEqual([0, 1, 1.1, 1.2, 1.9, 2, 2.5, 3]);
    expect(pathOf(spots.slice(0, 2))).toBe('M0.0 5.0L1.0 5.0');
    const random = randomNumbers(4);
    const many = Array.from({ length: 5000 }, (_, i) => ({ x: i / 100, y: random() }));
    const kept = thinned(many);
    expect(kept.length).toBeLessThanOrEqual(200);
    for (let column = 0; column < 50; column += 1) {
      const [all, some] = [many, kept].map((list) => list.filter(({ x }) => Math.floor(x) === column).map(({ y }) => y)) as [number[], number[]];
      expect([some[0], Math.min(...some), Math.max(...some), some.at(-1)]).toEqual([all[0], Math.min(...all), Math.max(...all), all.at(-1)]);
    }
    for (let i = 1; i < kept.length; i += 1) expect(kept[i]!.x).toBeGreaterThan(kept[i - 1]!.x);
  });

  const width = (names: readonly string[]): number => names.join('・').length * 10;
  it('近い名前は 1 つにまとめ、同じ名前は 1 度だけ書く。右の端では、左へ寄せる', () => {
    const place = (...marks: readonly (readonly [number, string])[]) => labelsFor(marks.map(([x, name]) => ({ x, name })), width, 0, 200, 5).map(({ names, left, right }) => [names.join('・'), left, right]);
    expect(place()).toEqual([]);
    expect(place([10, '操作'], [100, '停止'])).toEqual([['操作', 10, 30], ['停止', 100, 120]]);
    expect(place([10, '操作'], [20, '停止'], [30, '操作'])).toEqual([['操作・停止', 10, 60]]);
    expect(place([195, '操作'])).toEqual([['操作', 180, 200]]);
    // 右の端で左へ寄せたものが、前の名前に重なれば、まとめる
    expect(place([170, '操作'], [199, '停止'])).toEqual([['操作・停止', 150, 200]]);
    // まとめて長くなったものが、その前の名前に重なる
    expect(place([140, 'あ'], [170, '操作'], [199, '停止'])).toEqual([['あ・操作・停止', 130, 200]]);
  });
  it('でたらめな印でも、名前が重ならず、欄の外へ出ない', () => {
    const random = randomNumbers(5);
    for (let count = 0; count < 500; count += 1) {
      const marks = Array.from({ length: Math.floor(random() * 30) }, () => ({ x: random() * 200, name: 'abcd'[Math.floor(random() * 4)]! })).sort((a, b) => a.x - b.x);
      const labels = labelsFor(marks, width, 0, 200, 5);
      expect(new Set(labels.flatMap(({ names }) => names))).toEqual(new Set(marks.map(({ name }) => name)));
      labels.forEach(({ left, right, names }, i) => {
        expect(left >= 0 && right <= 200 + 1e-9).toBe(true);
        expect(right - left).toBeCloseTo(width(names), 9);
        if (i > 0) expect(left).toBeGreaterThanOrEqual(labels[i - 1]!.right + 5);
      });
    }
  });
});
