import { describe, expect, it, vi } from 'vitest';
import type { Plant as AnyPlant, State as AnyState } from '../src/engine';
import { advance, type Change, type Controls, inspect, type Plant, type SectionLength, type SessionOptions, type State, stateAt } from '../src/engine/pwr-only';
import type { PwrSampleId as SampleId } from '../src/samples';
import { plantOf, type Settings, STANDARD } from '../src/share/experiment';
import { type Comparer, createComparer, hasMoved, type Rebuild, type Side, TABLE_SECONDS } from '../src/ui/model/compare';
import { createPlayer } from '../src/ui/model/player';
import { randomNumbers } from './helpers';
import type { Player } from './pwr';

// 組み替えの前と後（UI-11、P22、1RA-03・1RB-05。設計書 5.11）。すべての刻みを計算し直した答えと比べる。

const FAST = (): boolean => true;
function settle(player: Player): void {
  for (let count = 0; player.isBusy; count += 1) {
    if (count > 10_000) throw new Error('終わりません');
    player.advance(1 / 64, FAST);
  }
}
type Move = SectionLength | Change | 'back' | 'next' | 'reset';
function go(player: Player, ...moves: readonly Move[]): Player {
  for (const move of moves) {
    if (typeof move === 'number') {
      player.setLength(move);
      player.step();
    } else if (move === 'back') player.stepBack();
    else if (move === 'next') player.nextEvent();
    else if (move === 'reset') player.reset();
    else player.control(move);
    settle(player);
  }
  return player;
}
const start = (sample: SampleId, settings: Partial<Settings> = {}, options?: SessionOptions): Player => {
  const player = createPlayer(plantOf(sample, { ...STANDARD.pwr, ...settings }), options);
  player.setAnimated(false);
  return player;
};
const at = (seconds: number): number => Math.round(seconds * 200);
const powerOf = (plant: AnyPlant, state: AnyState): number => inspect(plant as Plant, state as State).power;

/** 残っている記録から、すべての刻みの熱出力を `see` に渡しながら、時刻 `tick` の状態を求め直す。`upTo` は、いちばん新しい記録の番号 */
function replay(player: Player, upTo: number, tick: number, see: (tick: number, power: number) => void): { readonly state: State; readonly base: number } {
  const { plant, oldest, recordAt } = player;
  see(recordAt(oldest).state.tick, powerOf(plant, recordAt(oldest).state));
  let state = recordAt(oldest).state;
  let base = oldest;
  for (let position = oldest; position <= upTo; position += 1) {
    const { state: from } = recordAt(position);
    if (from.tick > tick) break;
    [state, base] = [from, position];
    const until = position < upTo ? Math.min(recordAt(position + 1).state.tick, tick) : from.tick;
    if (until > from.tick) state = stateAt(plant, from, until, { onTick: (now) => see(now.tick, now.power) });
  }
  return { state, base };
}
/** 前と後の表が、求め直した答えと同じか。比べられたら true */
function check(earlier: Player, player: Player, found: Rebuild | null): boolean {
  if (found === null) throw new Error('表がありません');
  const tick = Math.min(player.record.state.tick, earlier.recordAt(earlier.latest).state.tick);
  const since = Math.max(earlier.recordAt(earlier.oldest).state.tick, player.recordAt(player.oldest).state.tick);
  if (since > tick) {
    expect(found).toEqual({ kind: 'lost', plant: player.plant, since, isOpened: false });
    return false;
  }
  if (found.kind !== 'compared') throw new Error('比べられるはずです');
  expect([found.tick, found.since, found.isShort]).toEqual([tick, since, tick < player.record.state.tick]);
  const verify = (side: Side, owner: Player, upTo: number): void => {
    let highest = 0;
    const { state, base } = replay(owner, upTo, tick, (when, power) => {
      if (when >= since && when <= tick && power > highest) highest = power;
    });
    expect(side.plant).toBe(owner.plant);
    expect(side.state).toEqual(state);
    expect(side.state.tick).toBe(tick);
    expect(side.highest).toBe(highest);
    expect(side.highest).toBeGreaterThanOrEqual(powerOf(owner.plant, side.state));
    expect(side.isOperated).toBe(owner.firstControl !== null && owner.firstControl <= base);
  };
  verify(found.before, earlier, earlier.latest);
  verify(found.after, player, player.record.position);
  return true;
}
/** 表を開いて、できあがるまで待つ */
function read(comparer: Comparer): Rebuild | null {
  void comparer.rebuild;
  for (let count = 0; comparer.isBusy; count += 1) {
    if (count > 10_000) throw new Error('終わりません');
    comparer.advance(0, FAST);
  }
  return comparer.rebuild;
}
const compare = (earlier: Player, player: Player): Extract<Rebuild, { kind: 'compared' }> => {
  const rebuild = read(createComparer(player, earlier));
  if (rebuild?.kind !== 'compared') throw new Error('比べられません');
  check(earlier, player, rebuild);
  return rebuild;
};

describe('同じ時刻で比べる（UI-11）', () => {
  it('組み替える前が無ければ、表も無い', () => {
    const comparer = createComparer(go(start('rod-out-1'), 60), null);
    expect([comparer.earlier, comparer.rebuild]).toEqual([null, null]);
  });

  it('比べる時刻は、いまの記録と、組み替える前のいちばん新しい記録の、早いほう。進めれば進み、戻れば戻る', () => {
    const earlier = go(start('rod-out-1'), 60, 60, 60);
    const player = start('rod-out-1', { doppler: -1 });
    const comparer = createComparer(player, earlier);
    const seen: (number | boolean)[][] = [];
    const look = (): void => {
      const rebuild = read(comparer);
      expect(check(earlier, player, rebuild)).toBe(true);
      if (rebuild?.kind === 'compared') seen.push([rebuild.tick / 200, rebuild.isShort]);
    };
    look();
    for (const move of [1, 60, 1, 60, 60, 'back', 'back', 'back', 'back'] as const) {
      go(player, move);
      look();
    }
    // 組み替える前は、10 秒（予定の操作）、1 分、2 分まで動かしてある
    expect(seen).toEqual([[0, false], [1, false], [10, false], [11, false], [60, false], [120, false], [60, false], [11, false], [10, false], [1, false]]);
    go(player, 'reset', 600, 600);
    look();
    expect(seen.at(-1)).toEqual([120, true]);
  });

  it('「直前へ」で戻ってから組み替えても、組み替える前は、いちばん新しい記録まで見る', () => {
    const earlier = go(start('rod-out-1'), 60, 60, 'back', 'back');
    expect(compare(earlier, go(start('rod-out-1', { moderator: 0 }), 60, 1)).tick).toBe(at(11));
  });

  it('同じ時刻に操作がいくつもあれば、最後の値。いまの記録と同じ時刻なら、いまの記録', () => {
    const earlier = go(start('steady-1'), 1, { load: 0.9 }, { load: 0.8 }, 1);
    const player = go(start('steady-1', { doppler: 0 }), 1, { load: 0.7 }, { load: 0.6 });
    expect([earlier, player].map(({ latest }) => latest)).toEqual([4, 3]);
    const loads = (): number[] => {
      const { before, after } = compare(earlier, player);
      return [before, after].map(({ state }) => (state.controls as Controls).load);
    };
    expect(loads()).toEqual([0.8, 0.6]);
    go(player, 'back');
    expect(loads()).toEqual([0.8, 0.7]);
    go(player, 'back');
    expect(loads()).toEqual([0.8, 1]);
  });

  it('比べる時刻より後の山とスクラムを、片方だけに出さない', () => {
    const earlier = go(start('pump-stop-1'), 60, 60, 60);
    expect(earlier.record.state.scram).not.toBeNull();
    const player = go(start('pump-stop-1', { decay: false }), 60);
    const { before, after, tick } = compare(earlier, player);
    expect([tick, before.state.scram, after.state.scram]).toEqual([at(10), null, null]);
    expect(before.highest).toBe(powerOf(earlier.plant, before.state));
    const later = go(player, 'next', 60);
    expect(compare(earlier, later).after.state.scram?.reason).toBe('low-flow');
    // 係数を 0 にすると、118% を超えてスクラムする。標準では、同じ時刻までに起きない
    const rising = go(start('rod-out-1', { doppler: 0, moderator: 0 }), 60, 60);
    const pair = compare(go(start('rod-out-1'), 600, 600), rising);
    expect([pair.before.state.scram, pair.after.state.scram?.reason]).toEqual([null, 'power']);
  });

  it('範囲の長さが 0 なら、その時刻の値', () => {
    const { before, after, tick, since } = compare(go(start('rod-out-1'), 60), start('rod-out-1', { doppler: 0 }));
    expect([tick, since, before.highest, after.highest]).toEqual([0, 0, powerOf(before.plant, before.state), powerOf(after.plant, after.state)]);
  });
});

describe('熱出力の最大（1RA-03・1RB-05）', () => {
  it('10 分の記録の途中の、どの時刻で比べても、比べる時刻の値より小さくならず、間引いた点より細かい山も拾う', () => {
    const earlier = go(start('rod-out-1'), 600, 600);
    const player = start('rod-out-1', { moderator: -10 });
    const comparer = createComparer(player, earlier);
    for (const move of [60, 0.1, 0.1, 1, 1, 1, 1, 1, 1, 1, 60, 60, 600] as const) {
      go(player, move);
      check(earlier, player, read(comparer));
    }
    // 山を越えた後も、山の値が残る
    const { rebuild } = comparer;
    expect(rebuild?.kind === 'compared' && rebuild.before.highest > powerOf(earlier.plant, rebuild.before.state) + 100e6).toBe(true);
  });

  it('古い記録が捨てられていれば、両方に残っている間だけで求める。始まりが区間の途中でもよい', () => {
    // 組み替える前は、10 分ずつ。後は 1 秒ずつで、上限の 30 件より前は捨てられる
    const earlier = go(start('rod-out-1'), 600, 600);
    const player = start('rod-out-1', { doppler: -1 }, { limit: 30 });
    const comparer = createComparer(player, earlier);
    const sinces: number[] = [];
    for (let count = 0; count < 60; count += 1) {
      go(player, 1);
      if (count % 7 !== 0 && count < 55) continue;
      check(earlier, player, read(comparer));
      if (comparer.rebuild?.kind === 'compared') sinces.push(comparer.rebuild.since / 200);
    }
    expect(sinces).toEqual([0, 0, 0, 0, 0, 7, 14, 21, 27, 28, 29, 30, 31]);
    // 山を過ぎてから始まる範囲では、山の値を出さない
    const { rebuild } = comparer;
    const peak = earlier.digestOf(earlier.recordAt(2))!.top.at;
    expect(rebuild?.kind === 'compared' && [rebuild.before.highest < peak.power, peak.tick < rebuild.since]).toEqual([true, true]);
  });

  it('範囲に一部だけ入る 10 分の区間は、その部分だけを見る。山が、範囲の前にあっても、中にあっても', () => {
    const player = go(start('rod-out-1', { doppler: -1 }), 60, 600, 600);
    const peak = player.digestOf(player.recordAt(2))!.top.at;
    const results = ([[60, 60, 60, 60, 600, 600], [60, 1, 1, 1, 600, 600]] as const).map((lengths) => compare(go(start('rod-out-1', {}, { limit: 4 }), ...lengths), player));
    expect(results.map(({ since, tick }) => [since, tick])).toEqual([[at(120), at(1200)], [at(12), at(1200)]]);
    expect(peak.tick > at(12) && peak.tick < at(120)).toBe(true);
    expect(results.map(({ after }) => after.highest === peak.power)).toEqual([false, true]);
  });

  it('組み替える前の古い記録が捨てられていて、後の区間の途中から始まる', () => {
    const earlier = go(start('rod-out-1', {}, { limit: 5 }), 60, 1, 1, 1, 1, 1, 1, 1, 1);
    const { since, tick } = compare(earlier, go(start('rod-out-1', { doppler: -1 }), 60, 600));
    expect([since, tick]).toEqual([at(14), at(18)]);
  });

  it('比べる時刻が、残っている記録より前なら、比べられない（P22）', () => {
    const earlier = go(start('rod-out-1', {}, { limit: 3 }), 60, 1, 1, 1, 1);
    const player = go(start('rod-out-1', { doppler: 0 }), 1);
    const comparer = createComparer(player, earlier);
    expect(comparer.rebuild).toEqual({ kind: 'lost', plant: player.plant, since: at(12), isOpened: false });
    go(player, 60, 1, 1);
    expect(check(earlier, player, read(comparer))).toBe(true);
    // 逆に、いまの原子炉のほうが捨てられている
    const short = go(start('rod-out-1'), 1);
    expect(createComparer(go(start('rod-out-1', { doppler: 0 }, { limit: 2 }), 1, 1, 1), short).rebuild).toMatchObject({ kind: 'lost', since: at(2) });
    // 残っている、いちばん古い記録と、ちょうど同じ時刻なら比べられる
    expect(compare(go(start('rod-out-1'), 1, 1), go(start('rod-out-1', { doppler: 0 }, { limit: 2 }), 1, 1, 1))).toMatchObject({ tick: at(2), since: at(2) });
  });

  it('比べる時刻が進むときは、前に計算した所から続ける。使わなくなった控えは捨てる', () => {
    const earlier = go(start('rod-out-1'), 600, 600, 600);
    const player = start('rod-out-1', { doppler: -1 });
    go(player, 60, 60);
    const comparer = createComparer(player, earlier);
    /** 表を作る間に計算した刻みの数。1 刻みに 1 回、`Math.exp` を呼ぶことを使って数える */
    const spy = vi.spyOn(Math, 'exp');
    const perTick = ((): number => {
      stateAt(earlier.plant, earlier.recordAt(1).state, at(10) + 1000);
      return spy.mock.calls.length / 1000;
    })();
    const count = (): number => {
      spy.mockClear();
      expect(read(comparer)?.kind).toBe('compared');
      return Math.round(spy.mock.calls.length / perTick / 200);
    };
    expect(count()).toBe(50); // 10 秒 → 1 分
    expect(count()).toBe(0);
    go(player, 60);
    expect(count()).toBe(60);
    go(player, 1);
    expect(count()).toBe(1);
    go(player, 'back');
    expect(count()).toBe(110); // 控えより前へ戻ったので、計算し直す
    go(player, 1);
    expect(count()).toBe(1);
    go(player, 600);
    expect(count()).toBe(0); // 記録と同じ時刻なので、計算は要らない
    go(player, 'back');
    expect(count()).toBe(111); // 10 分の表には使わなかったので、控えは残っていない
    spy.mockRestore();
  });
});

describe('Run の間の、先回りの計算（5.11）', () => {
  /** 1000 倍で、`frames` 回描く。描画 1 回ごとに、比べる側で計算した刻みの数を返す */
  const costs = (player: Player, comparer: ReturnType<typeof createComparer>, frames: number, isWatched: (frame: number) => boolean): number[] => {
    const spy = vi.spyOn(Math, 'exp');
    const list = Array.from({ length: frames }, (_, i) => {
      player.advance(1 / 64, FAST);
      spy.mockClear();
      comparer.advance(1 / 64, FAST);
      if (isWatched(i)) void comparer.rebuild;
      return spy.mock.calls.length;
    });
    spy.mockRestore();
    return list;
  };
  it('表を見ている間は、描画のたびに少しずつ計算する。見ていなければ、計算しない', () => {
    const earlier = go(start('rod-out-1'), ...Array.from({ length: 12 }, () => 600 as const));
    const player = start('rod-out-1', { doppler: -1 });
    player.setSpeed(1000);
    const comparer = createComparer(player, earlier);
    void comparer.rebuild;
    player.run();
    const watched = costs(player, comparer, 192, (i) => i % 6 === 0);
    // 見せるのは 1 件（1 分）ずつなので、1 回に計算するのも、多くて 1 分と少し
    const most = Math.max(...watched);
    expect(watched.reduce((sum, count) => sum + count, 0)).toBeGreaterThan(10 * most);
    player.pause();
    expect(check(earlier, player, read(comparer))).toBe(true);
    // 見なくなって 0.5 秒たてば、もう計算しない
    player.run();
    expect(costs(player, comparer, 192, () => false).slice(34)).toEqual(Array.from({ length: 158 }, () => 0));
    expect(player.record.state.tick).toBeLessThan(earlier.record.state.tick);
    player.pause();
    expect(check(earlier, player, read(comparer))).toBe(true);
    const direct = vi.spyOn(Math, 'exp');
    stateAt(earlier.plant, earlier.recordAt(2).state, earlier.recordAt(2).state.tick + at(60));
    expect(most).toBeLessThanOrEqual(direct.mock.calls.length * 1.1);
    direct.mockRestore();
  });
  it('組み替える前が終わった後は、その先を計算しない', () => {
    const earlier = go(start('rod-out-1'), 60, 60);
    const player = start('rod-out-1', { doppler: -1 });
    player.setSpeed(100);
    const comparer = createComparer(player, earlier);
    player.run();
    const watched = costs(player, comparer, 192, () => true);
    expect(player.record.state.tick).toBeGreaterThan(at(200));
    // 1 分には、39 回目の描画で着く。その後に残るのは、表を作るときの、値の読み出しのぶんだけ
    expect([watched.slice(0, 37).some((count) => count > 1000), watched.slice(39).every((count) => count < 10)]).toEqual([true, true]);
  });
  it('比べられない間は、何もしない', () => {
    const earlier = go(start('rod-out-1', {}, { limit: 2 }), 60, 60, 60);
    const player = start('rod-out-1', { doppler: -1 });
    const comparer = createComparer(player, earlier);
    expect(comparer.rebuild?.kind).toBe('lost');
    player.run();
    expect(costs(player, comparer, 100, () => true).every((count) => count === 0)).toBe(true);
  });
});

describe('描画の間に分ける計算（1E-03）', () => {
  const SLOW = (): boolean => false;
  /** `job` の間に計算した刻みの数 */
  function ticksIn(plant: Plant, state: State, job: () => void): number {
    const spy = vi.spyOn(Math, 'exp');
    stateAt(plant, state, state.tick + 1000);
    const perTick = spy.mock.calls.length / 1000;
    spy.mockClear();
    job();
    const count = spy.mock.calls.length / perTick;
    spy.mockRestore();
    return count;
  }
  it('10 分の区間の途中へ戻っても、描画 1 回に計算するのは 1 秒ぶんまで。できるまでは、前の表を出しておく', () => {
    const earlier = go(start('rod-out-1'), 600, 600, 600);
    const player = go(start('rod-out-1', { doppler: -1 }), 60, 60, 60, 60, 60, 600);
    const comparer = createComparer(player, earlier);
    const before = read(comparer);
    expect([before?.kind, comparer.isBusy]).toEqual(['compared', false]);
    go(player, 'back'); // 4 分。組み替える前は、10 秒の記録から計算し直す
    const costs: number[] = [];
    const frame = (job: () => void): void => void costs.push(ticksIn(earlier.plant, earlier.recordAt(1).state, job));
    frame(() => comparer.advance(0, SLOW));
    while (comparer.isBusy) {
      frame(() => {
        const { rebuild } = comparer;
        if (comparer.isBusy) expect(rebuild).toBe(before);
      });
      frame(() => comparer.advance(1 / 64, SLOW));
      if (costs.length > 2000) throw new Error('終わりません');
    }
    // 1 秒（200 刻み）と、値の読み出しのぶん。4 分 − 10 秒 = 230 秒ぶんを、230 回に分ける
    expect([Math.max(...costs) < 230, costs.filter((count) => count > 100).length]).toEqual([true, 230]);
    expect(check(earlier, player, comparer.rebuild)).toBe(true);
    // 速い機械なら、1 回で終わる
    go(player, 'back');
    comparer.advance(1 / 64, FAST);
    expect(comparer.isBusy).toBe(false);
    expect(check(earlier, player, comparer.rebuild)).toBe(true);
  });
  it('開いたばかりで、出しておく表が無ければ、途中だと知らせる。短い計算なら、すぐ出す', () => {
    const earlier = go(start('rod-out-1'), 600, 600);
    const player = go(start('rod-out-1', { doppler: -1 }), 60, 60);
    const comparer = createComparer(player, earlier);
    expect(comparer.isBusy).toBe(false); // まだ欄を見ていない
    expect([comparer.rebuild, comparer.isBusy]).toEqual([{ kind: 'pending' }, true]);
    expect(check(earlier, player, read(comparer))).toBe(true);
    // 欄を閉じて 0.5 秒たてば、計算をやめる。また開いても、閉じる前の表は出さない
    go(player, 60);
    comparer.advance(0.4, SLOW);
    expect(comparer.isBusy).toBe(true);
    comparer.advance(0.2, SLOW);
    expect(comparer.isBusy).toBe(false);
    expect(ticksIn(earlier.plant, earlier.recordAt(1).state, () => comparer.advance(1 / 64, FAST))).toBeLessThan(10);
    expect(comparer.rebuild).toEqual({ kind: 'pending' });
    const near = go(start('rod-out-1', { doppler: -1 }), 0.1, 0.1);
    const quick = createComparer(near, go(start('rod-out-1'), 60));
    expect(quick.rebuild?.kind).toBe('compared');
  });
  it('計算が追いつかない機械の Run でも、表はできる。相手を、できるまで替えない', () => {
    const earlier = go(start('rod-out-1'), 600, 600, 600, 600, 600, 600, 600);
    const player = start('rod-out-1', { doppler: -1 });
    player.setSpeed(1000);
    const comparer = createComparer(player, earlier);
    void comparer.rebuild;
    player.run();
    const seen: { readonly time: number; readonly tick: number }[] = [];
    let last = comparer.rebuild;
    for (let count = 1; count <= 64 * 4; count += 1) {
      player.advance(1 / 64, FAST);
      let left = 10; // 1 回に 10 秒ぶん。1 秒では 640 秒ぶんで、Run の 1,000 秒ぶんに足りない
      comparer.advance(1 / 64, () => (left -= 1) > 0);
      const { rebuild } = comparer;
      if (rebuild === last) continue;
      last = rebuild;
      if (rebuild?.kind !== 'compared') throw new Error('比べられません');
      seen.push({ time: count / 64, tick: rebuild.tick });
      // 出した表は、いつも、ある記録の表として正しい
      const position = Array.from({ length: player.latest + 1 }, (_, i) => i).find((i) => player.recordAt(i).state.tick === rebuild.tick)!;
      const { state } = replay(earlier, earlier.latest, rebuild.tick, () => undefined);
      expect([rebuild.before.state, rebuild.after.state]).toEqual([state, player.recordAt(position).state]);
    }
    expect(seen.length).toBeGreaterThanOrEqual(3);
    seen.slice(1).forEach(({ time, tick }, i) => expect([time - seen[i]!.time >= TABLE_SECONDS - 1 / 64, time - seen[i]!.time < 2.2, tick > seen[i]!.tick]).toEqual([true, true, true]));
  });
});

describe('作りかけの表の相手（1S-01）', () => {
  const SLOW = (): boolean => false;
  /** 8 分まで動かした後の `Run` で、表を作っている途中。計算は、描画 1 回に 1 秒ぶんしか進まない */
  function halfway(limit?: number): { readonly earlier: Player; readonly player: Player; readonly comparer: Comparer } {
    const earlier = go(start('rod-out-1'), 600, 600, 600, 600); // 30 分まで
    const player = go(start('rod-out-1', { doppler: -1 }, limit === undefined ? undefined : { limit }), 60, 60, 60, 60, 60, 60, 60, 60, 60);
    const comparer = createComparer(player, earlier);
    void comparer.rebuild;
    player.setSpeed(1000);
    player.run();
    for (let count = 0; count < 4; count += 1) {
      player.advance(1 / 64, FAST);
      comparer.advance(1 / 64, SLOW);
    }
    expect([player.motion, comparer.rebuild, comparer.isBusy]).toEqual(['run', { kind: 'pending' }, true]);
    return { earlier, player, comparer };
  }
  const CLOSED = 0.6;
  const THEN: readonly (readonly [string, (player: Player) => void])[] = [
    ['Reset', (p) => p.reset()],
    ['履歴で戻る', (p) => p.seek(2)],
    ['戻って枝分かれする', (p) => (p.seek(2), p.control({ load: 0.95 }))],
  ];
  // 画面は、操作のたびに 0 秒で知らせる。知らせが無くても、間違えない
  describe.each([true, false])('操作を知らせる: %s', (isTold) => {
    it.each(THEN)('%s → Run の後に欄を開いても、開いていても、いま通った記録の表だけを出す', (_, act) => {
      for (const isClosed of [true, false]) {
        const { earlier, player, comparer } = halfway();
        const tell = (seconds = 0): void => (isTold ? comparer.advance(seconds, SLOW) : undefined);
        act(player);
        tell();
        const from = player.record.state.tick;
        const end = earlier.recordAt(earlier.latest).state.tick;
        player.run();
        tell();
        if (!isTold) for (let count = 0; count < 64; count += 1) player.advance(1 / 64, FAST); // 作りかけの相手の番号を過ぎるまで
        if (isClosed) comparer.advance(CLOSED, SLOW);
        const seen = new Set<number>();
        for (let count = 0; count < 64 * 2; count += 1) {
          player.advance(1 / 64, FAST);
          let left = 30;
          comparer.advance(1 / 64, () => (left -= 1) > 0);
          const { rebuild } = comparer;
          if (rebuild?.kind !== 'compared') continue;
          expect(rebuild.tick).toBeGreaterThanOrEqual(from);
          const states = Array.from({ length: player.record.position + 1 }, (_position, i) => player.recordAt(i).state);
          if (rebuild.tick < end) expect(rebuild.after.state).toBe(states.filter(({ tick }) => tick === rebuild.tick).at(-1));
          seen.add(rebuild.tick);
        }
        expect(seen.size).toBeGreaterThan(0);
      }
    });
  });
  it('欄を閉じている間も Run が続いていれば、開いたときの記録から作り直す', () => {
    const { player, comparer } = halfway();
    for (let count = 0; count < 38; count += 1) {
      player.advance(1 / 64, FAST);
      comparer.advance(1 / 64, SLOW);
    }
    const { tick } = player.record.state;
    expect(tick).toBeLessThan(at(1200));
    void comparer.rebuild;
    comparer.advance(0, FAST);
    const { rebuild } = comparer;
    expect(rebuild?.kind === 'compared' && rebuild.tick).toBe(tick);
  });
  it('止めたら、いまの記録の表をすぐ作る', () => {
    const { earlier, player, comparer } = halfway();
    for (let count = 0; count < 8; count += 1) player.advance(1 / 64, FAST);
    player.pause();
    comparer.advance(0, FAST);
    expect(check(earlier, player, comparer.rebuild)).toBe(true);
  });
  it('長い計算の途中に作りかけた表の相手を、続けて始まる Run に持ち越さない', () => {
    const player = go(start('rod-out-1', { doppler: -1 }), 60, 60, 60, 60, 60, 60, 60, 60, 60); // 8 分まで
    const comparer = createComparer(player, go(start('rod-out-1'), 600, 600, 600));
    void comparer.rebuild;
    player.step(); // 9 分まで。組み替える前の記録とは、時刻が合わない
    player.run(); // 計算の後で始まる
    while (player.motion === 'work') {
      player.advance(1 / 64, SLOW);
      if (player.motion === 'work') comparer.advance(1 / 64, SLOW);
      void comparer.rebuild;
    }
    expect([player.motion, comparer.rebuild]).toEqual(['run', { kind: 'pending' }]);
    comparer.advance(1 / 64, FAST);
    const { rebuild } = comparer;
    expect(player.record.state.tick).toBeGreaterThanOrEqual(at(540));
    expect(rebuild?.kind === 'compared' && rebuild.tick).toBe(player.record.state.tick);
  });
  it('作りかけの相手が、上限で捨てられたら、いまの記録から選び直す', () => {
    const { earlier, player, comparer } = halfway(10);
    const { latest } = player;
    // いちばん古い記録は、作り直した別のものになる。1 件ずつ見ていれば、それで外れるので、まとめて進める
    while (player.oldest <= latest) player.advance(1 / 64, FAST);
    comparer.advance(1 / 64, SLOW);
    expect([player.motion, comparer.rebuild]).toEqual(['run', { kind: 'pending' }]);
    comparer.advance(1 / 64, FAST);
    const { rebuild } = comparer;
    expect(rebuild?.kind === 'compared' && rebuild.tick).toBeGreaterThanOrEqual(player.recordAt(player.oldest).state.tick);
    player.pause();
    comparer.advance(0, FAST);
    expect(check(earlier, player, comparer.rebuild)).toBe(true);
  });
});

describe('とても遅い機械の Run（1E-03）', () => {
  it('100 倍で、計算が Run に追いつかなくても、表が 5 秒より長く止まらない', () => {
    const earlier = go(start('rod-out-1'), 600, 600, 600);
    const player = start('rod-out-1', { doppler: -1 });
    player.setSpeed(100);
    const comparer = createComparer(player, earlier);
    void comparer.rebuild;
    player.run();
    // 描画 1 回に 1 秒ぶん。毎秒 64 秒ぶんで、Run の 100 秒ぶんに足りない。画面は、毎秒 10 回ほど表を読む
    const times = [0];
    let last = comparer.rebuild;
    for (let count = 1; count <= 64 * 16; count += 1) {
      player.advance(1 / 64, FAST);
      comparer.advance(1 / 64, () => false);
      if (count % 6 > 0 || comparer.rebuild === last) continue;
      last = comparer.rebuild;
      times.push(count / 64);
    }
    const waits = [...times.slice(1), 16].map((time, i) => time - times[i]!);
    expect(Math.max(...waits)).toBeLessThan(5);
  });
});

describe('手の操作をしたか（5.11）', () => {
  it('比べる時刻までの操作だけを数え、記録が捨てられた後も覚えている', () => {
    const earlier = go(start('steady-1', {}, { limit: 4 }), 1, 1, { load: 0.95 }, 1, 1, 1);
    const player = start('steady-1', { doppler: -1 });
    const seen: (boolean | string)[] = [];
    for (let count = 0; count < 5; count += 1) {
      go(player, 1);
      const rebuild = read(createComparer(player, earlier));
      check(earlier, player, rebuild);
      seen.push(rebuild?.kind === 'compared' ? rebuild.before.isOperated : 'lost');
    }
    expect([earlier.oldest, seen]).toEqual([3, ['lost', true, true, true, true]]);
    const other = go(start('steady-1'), 1, 1, { load: 0.95 }, 1);
    expect(compare(other, go(start('steady-1', { doppler: -1 }), 1)).before.isOperated).toBe(false);
    expect(compare(other, go(start('steady-1', { doppler: -1 }), 1, { autoScram: false }))).toMatchObject({ before: { isOperated: false }, after: { isOperated: true } });
  });
  it('組み替える前が、共有 URL で途中から開いたものなら、その時刻を渡す。着くまでは比べられず、わけは、上限で捨てたときと分ける（5.12）', () => {
    const from = go(start('steady-1'), 1, 1, 1);
    const [state, before] = [from.record.state, from.recordAt(2).state];
    const earlier = go(start('steady-1', {}, { opening: { state, before } }), 1, 1);
    expect([earlier.openedAt, hasMoved(earlier)]).toEqual([at(2), true]);
    const player = start('steady-1', { doppler: -1 });
    const seen = [0, 1, 1, 1].map((seconds) => {
      if (seconds > 0) go(player, 1);
      const rebuild = read(createComparer(player, earlier));
      return rebuild?.kind === 'compared' ? [rebuild.since, rebuild.before.openedAt, rebuild.after.openedAt] : rebuild;
    });
    const lost = { kind: 'lost', plant: player.plant, since: at(2), isOpened: true };
    expect(seen).toEqual([lost, lost, [at(2), at(2), null], [at(2), at(2), null]]);
    // 開いた後に、上限で捨てたなら、上限のせい
    const short = go(start('steady-1', {}, { limit: 2, opening: { state, before } }), 1, 1);
    expect(read(createComparer(go(start('steady-1'), 1), short))).toMatchObject({ kind: 'lost', since: at(4), isOpened: false });
    // 始まりからの URL なら、いつもどおり
    const second = go(start('steady-1', {}, { opening: { state: from.recordAt(1).state, before: from.recordAt(0).state } }), 1);
    expect(compare(second, go(start('steady-1', { doppler: -1 }), 1)).before.openedAt).toBeNull();
  });
  it('動かした原子炉だけを、比べる相手にする', () => {
    expect([start('steady-1'), go(start('steady-1'), { load: 0.9 }), go(start('steady-1'), 1, 'back'), go(start('steady-1'), 1, 'back', { load: 0.9 }), go(start('steady-1'), 1, 'reset'), go(start('steady-1', {}, { limit: 1 }), 1)].map(hasMoved)).toEqual([false, false, true, false, false, false]);
  });
});

describe('いつ書き換えるか（5.11）', () => {
  const pass = (player: Player, comparer: ReturnType<typeof createComparer>, frames: number): void => {
    for (let count = 0; count < frames; count += 1) {
      player.advance(1 / 64, FAST);
      comparer.advance(1 / 64, FAST);
    }
  };
  it('Run の間は 1 秒に 1 回。止めれば、すぐいまの記録のものになる', () => {
    const earlier = go(start('rod-out-1'), 600, 600);
    const player = start('rod-out-1', { doppler: -1 });
    const comparer = createComparer(player, earlier);
    const [first] = [comparer.rebuild, comparer.operation];
    player.run();
    comparer.advance(0, FAST);
    const seen = new Map<unknown, number>();
    const operations = new Set<unknown>();
    for (let count = 1; count <= 64 * 5; count += 1) {
      pass(player, comparer, 1);
      if (!seen.has(comparer.rebuild)) seen.set(comparer.rebuild, count);
      operations.add(comparer.operation);
    }
    expect([...seen.values()]).toEqual([1, 64, 128, 192, 256, 320].map((count) => count * TABLE_SECONDS));
    expect(seen.has(first)).toBe(true);
    expect(operations.size).toBe(6);
    pass(player, comparer, 20);
    expect(comparer.operation.after).not.toBe(player.record);
    player.pause();
    comparer.advance(0, FAST);
    expect(comparer.operation).toEqual({ before: player.baseline, after: player.record });
    expect(check(earlier, player, comparer.rebuild)).toBe(true);
  });
  it('Run の途中で初めて見たときも、しばらく見ていなかったときも、いまの記録のもの', () => {
    const player = start('steady-1');
    const comparer = createComparer(player, null);
    player.run();
    pass(player, comparer, 100);
    expect(comparer.operation.after).toBe(player.record);
    pass(player, comparer, 10);
    expect(comparer.operation.after).not.toBe(player.record);
    pass(player, comparer, 200);
    expect(comparer.operation.after).toBe(player.record);
  });
  it('描画の間隔を足した丸めで、1 回ぶん遅れない', () => {
    for (const rate of [30, 60, 75, 90, 120, 144, 240]) {
      const player = start('steady-1');
      const comparer = createComparer(player, null);
      const { operation } = comparer;
      player.run();
      comparer.advance(0, FAST);
      const changed = Array.from({ length: rate }, () => {
        player.advance(1 / rate, FAST);
        comparer.advance(1 / rate, FAST);
        return comparer.operation !== operation;
      });
      expect(changed.indexOf(true), `毎秒 ${rate} 回`).toBe(rate - 1);
    }
  });
  it('止めたまま動かしてから Run すれば、前に見た表は出さない', () => {
    const player = start('steady-1');
    const comparer = createComparer(player, null);
    void comparer.operation;
    player.step();
    comparer.advance(0, FAST);
    settle(player);
    player.run();
    comparer.advance(0, FAST);
    pass(player, comparer, 5);
    expect(comparer.operation.after).toBe(player.record);
  });
  it('止まっていて、いまの記録も同じなら、組み替えの表を作り直さない', () => {
    const player = go(start('rod-out-1', { doppler: -1 }), 60);
    const comparer = createComparer(player, go(start('rod-out-1'), 60));
    const { rebuild } = comparer;
    comparer.advance(0, FAST);
    expect(comparer.rebuild).toBe(rebuild);
    go(player, 1);
    comparer.advance(0, FAST);
    expect(comparer.rebuild).not.toBe(rebuild);
  });
  it('長い計算の途中は、始める前の表を出しておく', () => {
    const player = go(start('steady-1'), 1);
    const comparer = createComparer(player, go(start('steady-1'), 60));
    const before = [comparer.operation, read(comparer)];
    player.nextEvent();
    comparer.advance(0, FAST);
    for (let count = 0; count < 2000 && player.record.position < 3; count += 1) {
      player.advance(1 / 64, () => false);
      comparer.advance(1 / 64, FAST);
    }
    expect([player.motion, player.record.position]).toEqual(['work', 3]);
    expect([comparer.operation, comparer.rebuild]).toEqual(before);
    settle(player);
    comparer.advance(0, FAST);
    expect(comparer.operation.after).toBe(player.record);
  });
  it('長い計算の途中で初めて欄を開いても、計算を始めた記録の表。途中の記録は出さない（1E-02）', () => {
    const earlier = go(start('rod-out-1'), 600, 600, 600);
    const player = go(start('rod-out-1', { doppler: -1 }), 60, 60);
    const { record: from, baseline } = player;
    const expected = compare(earlier, player);
    const comparer = createComparer(player, earlier);
    player.nextEvent();
    for (let count = 0; player.record.position < from.position + 2; count += 1) {
      if (count > 5000) throw new Error('進みません');
      player.advance(1 / 64, () => false);
      comparer.advance(1 / 64, FAST);
    }
    expect([player.motion, player.subject === from]).toEqual(['work', true]);
    expect(comparer.operation).toEqual({ before: baseline, after: from });
    expect(read(comparer)).toEqual(expected);
    settle(player);
    comparer.advance(1 / 64, FAST);
    expect(comparer.operation.after).toBe(player.record);
    expect(check(earlier, player, read(comparer))).toBe(true);
  });
  it('長い計算の後に続けて Run が始まったら、計算の前の表は、すぐ替わる（P24）', () => {
    const earlier = go(start('rod-out-1'), 600, 600, 600);
    const player = go(start('rod-out-1', { doppler: -1 }), 60);
    const comparer = createComparer(player, earlier);
    void [comparer.operation, read(comparer)];
    player.setLength(600);
    player.step();
    player.run(); // 計算の後で始まる
    while (player.motion === 'work') {
      player.advance(1 / 64, () => false);
      comparer.advance(1 / 64, FAST);
      void [comparer.operation, comparer.rebuild];
    }
    expect(player.motion).toBe('run');
    pass(player, comparer, 1);
    expect(comparer.operation.after.position).toBeGreaterThanOrEqual(2);
    const { rebuild } = comparer;
    expect(rebuild?.kind === 'compared' && rebuild.tick).toBeGreaterThanOrEqual(at(600));
  });
  it('止まっている間に「前」を選び直せば、すぐ替わる', () => {
    const player = go(start('steady-1'), 1);
    const comparer = createComparer(player, null);
    expect(comparer.operation.before?.kind).toBe('start');
    player.pickBaseline();
    comparer.advance(0, FAST);
    expect(comparer.operation.before).toEqual({ kind: 'picked', record: player.record });
  });
});

describe('でたらめな組み替えと操作（UI-11）', () => {
  const SAMPLES: readonly SampleId[] = ['steady-1', 'rod-out-1', 'load-drop-1', 'pump-stop-1'];
  it.each(Array.from({ length: 12 }, (_, i) => i + 1))('種 %s: すべての刻みを計算し直した答えと同じ', (seed) => {
    const random = randomNumbers(seed * 31);
    const pick = <T,>(list: readonly T[]): T => list[Math.floor(random() * list.length)] as T;
    const sample = SAMPLES[seed % 4] as SampleId;
    const settings = (): Partial<Settings> => ({ doppler: -5 * random(), moderator: -40 * random(), decay: random() < 0.7, auto: random() < 0.7 });
    const limit = pick([1000, 6, 12]);
    const move = (player: Player): void => {
      const chance = random();
      if (chance < 0.7) go(player, pick([0.1, 1, 1, 60, 60]));
      else if (chance < 0.85) go(player, 'back');
      else if (chance < 0.95) go(player, pick<Change>([{ load: 0.5 + random() / 2 }, { autoScram: random() < 0.5 }, { pumpSpeed: 0.9 + random() / 10 }]));
      else if (player.record.state.scram === null) go(player, { rod: 0.1 + random() / 5 });
    };
    const earlier = start(sample, settings(), { limit });
    for (let count = 0; count < 20; count += 1) move(earlier);
    const player = start(sample, settings(), { limit: pick([1000, 6]) });
    const comparer = createComparer(player, earlier);
    let compared = 0;
    for (let count = 0; count < 25; count += 1) {
      move(player);
      comparer.advance(0, FAST);
      if (random() < 0.7 && check(earlier, player, read(comparer))) compared += 1;
    }
    expect(compared + Number(limit < 1000)).toBeGreaterThan(0);
  });
  it('表を見ない間に古い記録が捨てられ、同じ記録に戻ったら、作り直す', () => {
    const earlier = go(start('rod-out-1'), 60, 60);
    const player = go(start('rod-out-1', { doppler: -1 }, { limit: 5 }), 1, 1, 1, 1);
    const comparer = createComparer(player, earlier);
    expect(read(comparer)).toMatchObject({ since: 0 });
    go(player, 1, 'back');
    comparer.advance(0, FAST);
    expect(read(comparer)).toMatchObject({ tick: at(4), since: at(1) });
    check(earlier, player, read(comparer));
  });
  it('求め直した答えは、1 刻みずつ進めたものとも同じ', () => {
    const player = go(start('rod-out-1', { doppler: -1 }), 60, 60);
    const powers = new Map<number, number>();
    const { state } = replay(player, player.latest, at(20), (tick, power) => void powers.set(tick, power));
    let now = player.recordAt(1).state;
    for (let tick = now.tick; tick < at(20); tick += 1) {
      now = stateAt(player.plant, now, tick + 1);
      expect(powers.get(tick + 1)).toBe(powerOf(player.plant, now));
    }
    expect(state).toEqual(now);
    expect(advance(player.plant, player.recordAt(1).state, 60)).toMatchObject({ state: player.record.state });
  });
});
