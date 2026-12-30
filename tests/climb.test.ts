// 起動の区間の要約（UI-27。設計書 8.9）。途中で切ってつないでも、1 度に求めたのと同じになること。書いた数字の丸め方が、書くときと同じこと
import { describe, expect, it } from 'vitest';
import type { Glance } from '../src/engine/pwr-only';
import { explain } from '../src/explain';
import { joinClimbs, type StartupDigest, watchClimb } from '../src/explain/climb';
import { writtenPercent, writtenTimes } from '../src/explain/digest';
import { multiple, smallPercent } from '../src/text/format';
import { plantOf, randomNumbers, standard, startupJson } from './helpers';
import { smallDigit } from './judge-startup';
import { stage, topicOf } from './story-tools';

const plant = plantOf(startupJson());
type Brief = readonly [neutron: number, reactivity: number, rod?: number];
/** `[核分裂の出力, 反応度, 棒]` の並びの要約。刻みの番号は、`from` から */
function digest(all: readonly Brief[], from = 0): StartupDigest {
  const climb = watchClimb<'pwr'>(plant)!;
  all.forEach(([neutron, total, rod = 0.4], i) => climb.tick({ tick: from + i, neutron, reactivity: { total }, rod } as Glance));
  return climb.end()!;
}
const level = (tick: number, neutron: number) => ({ tick, neutron });

describe('区間の要約（UI-27）', () => {
  it('増えていた間は、いちばん新しいもの。終わりは、次の段になった初めの刻み', () => {
    expect(digest([[1e-9, -1], [2e-9, -1]]).climb).toBeNull();
    expect(digest([[1e-9, -1], [2e-9, 0], [3e-9, 1]]).climb).toEqual({ from: level(1, 2e-9), to: level(2, 3e-9), next: null });
    expect(digest([[1e-9, 1], [2e-9, 1], [1.5e-9, -1], [1e-9, -1]]).climb).toEqual({ from: level(0, 1e-9), to: level(2, 1.5e-9), next: 'below' });
    // 熱が出始めた後に、反応度が負になっても、`hot` のまま
    expect(digest([[1e-9, 1], [1e-4, 1], [1e-3, -1]]).climb).toEqual({ from: level(0, 1e-9), to: level(1, 1e-4), next: 'hot' });
    expect(digest([[1e-9, 1], [1e-4, 1], [9e-5, -1], [9.5e-5, 1]]).climb).toEqual({ from: level(3, 9.5e-5), to: level(3, 9.5e-5), next: null });
  });

  it('山と谷は、同じ値なら先に起きたほう。棒は、幅', () => {
    expect(digest([[2, 0, 0.5], [3, 0, 0.4], [3, 0, 0.6], [1, 0, 0.5], [1, 0, 0.5]])).toMatchObject({ high: level(1, 3), low: level(3, 1), rods: [0.4, 0.6] });
  });

  it('でたらめな並びを、どこで切ってつないでも、1 度に求めたのと同じ', () => {
    const random = randomNumbers(7);
    const kinds = new Set<unknown>();
    for (let run = 0; run < 400; run += 1) {
      const all: Brief[] = Array.from({ length: 12 }, () => [[1e-9, 2e-9, 5e-5, 1e-4, 2e-3][Math.floor(random() * 5)]!, random() < 0.5 ? -1 : 1, Math.round(random() * 4) / 10]);
      const whole = digest(all);
      kinds.add(whole.climb && whole.climb.next);
      // 後ろの初めの刻みは、前の終わりの刻みと同じ
      for (let at = 0; at < all.length; at += 1) expect(joinClimbs(digest(all.slice(0, at + 1)), digest(all.slice(at), at))).toEqual(whole);
    }
    expect([...kinds].sort()).toEqual(['below', 'hot', null].sort());
  });

  it('起動の原子炉でなければ、作らない（DEF-16）', () => {
    const digestOf = (json: unknown) => {
      const at = stage(plantOf(json));
      at.step(1);
      const { player } = at;
      return player.digestOf(player.record)!.startup;
    };
    expect([digestOf(startupJson()) === null, digestOf(standard())]).toEqual([false, null]);
  });
});

describe('書いた桁のすぐ下の動き（UI-27。設計書 8.9 の表）', () => {
  /** 臨界の手前の区間の要約を、反応度と棒だけ書き替えて、反応度の動きを選ばせる。`[棒の分, 温度の分]`（pcm）の、前と後 */
  const shiftFrom = (before: readonly [number, number], after: readonly [number, number], rods: readonly [low: number, high: number], range: readonly [low: number, high: number]) => {
    const at = stage(plant);
    at.step(1);
    const { player } = at;
    const record = player.record;
    const digest = player.digestOf(record)!;
    const seen = ({ reactivity, ...glance }: Glance, [rod, warmth]: readonly [number, number]): Glance => ({ ...glance, reactivity: { ...reactivity, rods: rod * 1e-5, doppler: warmth * 1e-5, moderator: 0, total: (rod + warmth) * 1e-5 } });
    const story = explain<'pwr'>({
      plant, before: player.recordAt(0), records: [record],
      digest: { ...digest, first: seen(digest.first, before), last: seen(digest.last, after), all: { ...digest.all, lowReactivity: range[0] * 1e-5, highReactivity: range[1] * 1e-5 }, startup: { ...digest.startup!, rods } },
    });
    return topicOf(story, 'neutrons').shift;
  };

  it('棒を抜いて、合計がわずかに下がっても、「抜いた」。向きは、棒の分で決める', () => {
    expect(shiftFrom([-100.06, 0.04], [-100.04, -0.04], [0.99, 1], [-100.08, -100.02])).toMatchObject({ kind: 'rods', isOut: true });
    expect(shiftFrom([-100.04, -0.04], [-100.06, 0.04], [0.99, 1], [-100.08, -100.02])).toMatchObject({ kind: 'rods', isOut: false });
  });
  it('棒を動かして戻しても、反応度が書いた桁で動いていなければ、書かない。動いていれば、戻したと書く', () => {
    expect(shiftFrom([-100, 0], [-100, 0], [0.99, 1], [-100.01, -100])).toBeNull();
    expect(shiftFrom([-100, 0], [-100, 0], [0.99, 1], [-100, -99])).toMatchObject({ kind: 'returned', isOut: true, rod: 0.99 });
    expect(shiftFrom([-100, 0], [-100, 0], [1, 1], [-100, -99])).toMatchObject({ kind: 'wandered' });
  });
});

it('上がった・下がったを決める数は、書いた字の数と同じ。判定のほうの丸めも', () => {
  const random = randomNumbers(11);
  const values = Array.from({ length: 10_000 }, () => 10 ** (random() * 14 - 9));
  // 四捨五入の、ちょうど境と、そのすぐ両側
  for (let exponent = -9; exponent < 6; exponent += 1) for (let head = 1005; head < 10_000; head += 50) for (const near of [-1e-12, 0, 1e-12]) values.push(Number(`${head}e${exponent - 3}`) * (1 + near));
  for (const value of values) expect([writtenPercent(value), smallDigit(value), writtenTimes(value)]).toEqual([smallPercent(value).value, smallPercent(value).value, multiple(value, []).value]);
});
