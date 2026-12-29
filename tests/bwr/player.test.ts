// 沸騰水型の再生（STP-15・STP-16、UI-09・UI-11。設計書 5.5・7.8）。記録の列は、`createSession()` をじかに動かした列と、ビットまで比べる
import { describe, expect, it } from 'vitest';
import { type ChangeOf, createSession, type HistoryRecord, inspect, type PlantOf, type SectionLength, type StateOf } from '../../src/engine';
import type { BwrPlant } from '../../src/engine/definition/bwr-compile';
import { type BwrSampleId } from '../../src/samples';
import { plantOf } from '../../src/share/experiment';
import { TEXTS, tellStory } from '../../src/text';
import { createComparer } from '../../src/ui/model/compare';
import { BWR_QUANTITIES, TOLERANCE, valueAt } from '../../src/ui/model/line';
import { createPlayer, isBwr, KEY_SECONDS, LONG_SECONDS, type Player as AnyPlayer, type Speed } from '../../src/ui/model/player';
import { createTeller } from '../../src/ui/model/teller';
import { bwr, chooser, type Put, runTicks } from './helpers';

type Player = AnyPlayer<'bwr'>;
type Change = ChangeOf<'bwr'>;
type State = StateOf<'bwr'>;
type Move = SectionLength | Change | ((state: State) => Change);

const steady = plantOf('bwr-steady-1');
const plantWith = (...changes: readonly Put[]): PlantOf<'bwr'> => bwr(...changes);
const listOf = (player: Player): HistoryRecord<'bwr'>[] => Array.from({ length: player.latest - player.oldest + 1 }, (_, i) => player.recordAt(player.oldest + i));
/** じかに動かした記録の列。数字は `step()` の長さ、ほかは操作。操作は、そのときの状態から決めてもよい */
function direct(plant: PlantOf<'bwr'>, moves: readonly Move[]): HistoryRecord<'bwr'>[] {
  const session = createSession<'bwr'>(plant);
  for (const move of moves) {
    if (typeof move === 'number') session.step(move);
    else session.control(typeof move === 'function' ? move(session.current.state) : move);
  }
  return Array.from({ length: session.latest + 1 }, (_, position) => session.record(position));
}
/** 切った瞬間の開きで、弁を止める */
const hold = ({ valve }: State): Change => ({ valve });
const FAST = (): boolean => true;
const SLOW = (): boolean => false;
/** 次の 1 件を始めるだけで、計算する時間は無い描画 */
const once = (): (() => boolean) => {
  let left = 1;
  return () => (left -= 1) >= 0;
};
function pass(player: Player, seconds: number, hasTime = FAST): void {
  for (let count = Math.round(seconds * 64); count > 0; count -= 1) player.advance(1 / 64, hasTime);
}
function settle(player: Player, hasTime = FAST): void {
  for (let count = 0; player.isBusy; count += 1) {
    if (count > 10_000) throw new Error('終わりません');
    player.advance(1 / 64, hasTime);
  }
}
/** `Step` を続ける。予定の操作の時刻でも、区間が切れる */
const go = (player: Player, ...lengths: readonly SectionLength[]): Player => {
  for (const length of lengths) {
    player.setLength(length);
    player.step();
    settle(player);
  }
  return player;
};
const controls = (player: Player) => player.record.state.controls;

describe('圧力の調整の入り切り（STP-15、設計書 7.8）', () => {
  it('切ると、切った瞬間の開きが、そのまま弁の目標になる。入れると、まかせる', () => {
    const player = createPlayer(plantOf('bwr-flow-1'));
    expect([isBwr(player), player.planned]).toEqual([true, { regulator: true, autoScram: true, position: 0 }]);
    go(player, 60, 1, 1); // 10 秒に、流量を下げ始める
    const { valve } = player.record.state;
    expect(valve * 100).not.toBe(Math.round(valve * 100)); // 1% に丸めない（P54、付録 F.8）
    player.regulate(false);
    expect([controls(player).valve, player.planned.regulator]).toEqual([valve, false]);
    // もう切れていれば、入っていれば、何もしない
    player.regulate(false);
    expect(player.latest).toBe(4);
    go(player, 1);
    expect(player.record.state.valve).toBe(valve);
    // 手で決めた開きへ動いている途中でも、途中の開きで止めない
    const moving = createPlayer(steady);
    moving.regulate(false);
    moving.control({ valve: 0.5 });
    go(moving, 0.1);
    moving.regulate(false);
    expect([controls(moving).valve, moving.record.state.valve > 0.5, moving.latest]).toEqual([0.5, true, 3]);
    player.regulate(true);
    player.regulate(true);
    expect([controls(player).valve, player.latest]).toEqual([null, 6]);
    expect(listOf(player)).toStrictEqual(direct(plantOf('bwr-flow-1'), [60, 1, 1, hold, 1, { valve: null }]));
  });

  it('`Run` の間に切ると、始めた 1 件を終えたときの開きを使い、`Run` を続ける', () => {
    const player = createPlayer(plantOf('bwr-flow-1'));
    go(player, 60);
    player.setSpeed(1000); // 1 件が 60 秒。描画 1 回では終わらない
    player.run();
    player.advance(0.001, once());
    const before = player.record;
    player.regulate(false);
    const held = player.record;
    expect([player.motion, before.position]).toEqual(['run', 1]);
    expect(controls(player).valve).not.toBe(before.state.valve);
    expect([...listOf(player), held]).toStrictEqual([...direct(plantOf('bwr-flow-1'), [60, 60, hold]), held]);
  });

  it('計算の間に押せば、覚えておいて、終わったときの開きで切る。長くなった後は、受け付けない', () => {
    const start = (): Player => {
      const player = createPlayer(plantOf('bwr-flow-1'));
      go(player, 60);
      player.setLength(600);
      player.step(); // 600 秒ぶんは、描画 1 回では終わらない
      return player;
    };
    const player = start();
    expect(player.motion).toBe('work');
    player.regulate(false);
    expect([player.planned.regulator, controls(player).valve, player.latest]).toEqual([false, null, 1]);
    settle(player);
    expect(listOf(player)).toStrictEqual(direct(plantOf('bwr-flow-1'), [60, 600, hold]));
    const late = start();
    pass(late, LONG_SECONDS + 0.1, SLOW);
    expect(late.working).not.toBeNull();
    late.regulate(false);
    settle(late);
    expect([controls(late).valve, late.latest]).toEqual([null, 2]);
  });

  it('加圧水型では、何もしない', () => {
    const player = createPlayer(plantOf('steady-1'));
    player.regulate(false);
    expect([isBwr(player), player.latest, player.planned]).toEqual([false, 0, { pump: true, autoScram: true, position: 0 }]);
  });
});

describe('まだ決まっていない、弁と流量の値（3B-07）', () => {
  /** 圧力の調整を切り、`Run` を始めたなら、その後で、つまみをつかんだまま動かしている */
  const holding = (plant: PlantOf<'bwr'>, key: 'valve' | 'flow' | 'rod', value: number, isRunning = false): Player => {
    const player = createPlayer(plant);
    player.regulate(false);
    if (isRunning) player.run();
    player.adjust(key, value, true);
    expect(player.draft).toMatchObject({ key, value });
    return player;
  };
  /** 圧力の調整が切れたまま出力が上がり、自動でスクラムする原子炉 */
  const rising = plantWith(['schedule', [{ at: 0.5, set: { rod: 0 } }]]);
  const planned = plantWith(['schedule', [{ at: 0.5, set: { scram: true } }]]);

  it.each([['自動', rising, 'power'], ['予定の操作', planned, 'manual']] as const)('%sでスクラムすると、弁の値は取り消し、流量の値はそのまま待つ', (_, plant, reason) => {
    const trip = (player: Player): void => {
      for (let count = 0; player.record.state.scram === null; count += 1) {
        if (count > 5000) throw new Error('スクラムしません');
        player.advance(1 / 64, FAST);
      }
      expect(player.record.state.scram?.reason).toBe(reason);
    };
    const valve = holding(plant, 'valve', 0.9, true);
    trip(valve);
    expect([valve.draft, controls(valve).valve]).toEqual([null, null]);
    const { latest } = valve;
    valve.release('valve');
    expect(valve.latest).toBe(latest); // 離しても、何も入らない
    const flow = holding(plant, 'flow', 0.8, true);
    trip(flow);
    expect(flow.draft).toMatchObject({ key: 'flow', value: 0.8 });
    expect(controls(flow).flow).toBe(1);
    flow.release('flow');
    expect([flow.draft, controls(flow).flow, flow.record.cause.kind]).toEqual([null, 0.8, 'control']);
    const rod = holding(plant, 'rod', 0.1, true);
    trip(rod);
    expect([rod.draft, controls(rod).rod]).toEqual([null, 1]);
  });

  it('手動のスクラムは、弁の値も流量の値も、先に決めて記録にしてから行う', () => {
    for (const [key, value] of [['valve', 0.9], ['flow', 0.8]] as const) {
      const player = holding(steady, key, value);
      player.control({ scram: true });
      expect([player.draft, listOf(player)]).toEqual([null, direct(steady, [hold, { [key]: value }, { scram: true }])]);
    }
  });

  it('圧力の調整の入り切りと、ほかのつまみも、先に決めてから行う', () => {
    for (const [key, value] of [['valve', 0.9], ['flow', 0.8]] as const) {
      const player = holding(steady, key, value);
      player.regulate(true);
      expect([player.draft, listOf(player)]).toEqual([null, direct(steady, [hold, { [key]: value }, { valve: null }])]);
    }
    // 調整が入っているときの流量。切るのは、その値を決めた後
    const free = createPlayer(steady);
    free.adjust('flow', 0.8, true);
    free.regulate(false);
    expect(listOf(free)).toEqual(direct(steady, [{ flow: 0.8 }, hold]));
    const other = holding(steady, 'valve', 0.9);
    other.adjust('flow', 0.7, true);
    expect(controls(other).valve).toBe(0.9);
    expect(other.draft).toMatchObject({ key: 'flow', value: 0.7 });
  });

  it('計算の間に動かした弁の値は、待つ間にスクラムしたら入れない。調整が入っている間の弁も、動かない', () => {
    const player = createPlayer(rising);
    player.regulate(false);
    go(player, 1);
    player.setLength(600);
    player.step();
    expect(player.motion).toBe('work');
    player.adjust('valve', 0.9, false);
    player.adjust('flow', 0.8, false);
    settle(player);
    expect([player.record.state.scram?.reason, controls(player)]).toEqual(['power', { rod: 1, flow: 0.8, valve: null, autoScram: true }]);
    const free = createPlayer(steady);
    free.adjust('valve', 0.9, false);
    pass(free, KEY_SECONDS + 0.1);
    expect([free.draft, free.latest]).toEqual([null, 0]);
  });

  it('流量のつまみは、キーなら 0.3 秒後に記録になる。Reset は、どちらの値も取り消す', () => {
    const player = createPlayer(steady);
    player.adjust('flow', 0.9, false);
    pass(player, KEY_SECONDS - 0.1);
    expect(player.latest).toBe(0);
    pass(player, 0.2);
    expect(listOf(player)).toEqual(direct(steady, [{ flow: 0.9 }]));
    for (const key of ['valve', 'flow'] as const) {
      const held = holding(steady, key, 0.8);
      held.reset();
      expect([held.draft, held.latest, controls(held)]).toEqual([null, 0, { rod: 0.15, flow: 1, valve: null, autoScram: true }]);
    }
  });
});

describe('描画の間隔と、記録（ENG-02、AD-24）', () => {
  it('描画の間隔をでたらめに変えても、つまみと入り切りを含めて、記録の列が同じ', () => {
    const runWith = (seed: number, speed: Speed): HistoryRecord<'bwr'>[] => {
      const { random } = chooser(seed);
      const player = createPlayer(plantOf('bwr-flow-1'));
      player.setSpeed(speed);
      player.setStopsAtEvents(false);
      player.run();
      const acts: readonly (readonly [seconds: number, go: () => void])[] = [
        [1.03, () => player.regulate(false)], [2.51, () => player.adjust('valve', 0.93, true)], [3.07, () => player.release('valve')], [4.02, () => player.regulate(true)], [5.5, () => player.adjust('flow', 0.75, false)], [7.3, () => player.control({ scram: true })],
      ];
      let now = 0;
      for (const [at, go] of [...acts, [8, () => player.pause()] as const]) {
        while (at - now > 1e-9) {
          const gap = Math.min(random() * 0.05, at - now);
          now += gap;
          player.advance(gap, seed % 2 === 0 ? FAST : () => random() < 0.9);
        }
        go();
      }
      return listOf(player);
    };
    for (const speed of [1, 10] as const) {
      const [first, ...others] = [2, 4, 6].map((seed) => runWith(seed, speed));
      expect(first!.length).toBeGreaterThan(50);
      for (const other of others) expect(other).toStrictEqual(first);
    }
  });
});

describe('できごと・波形の線・前と後・解説（UI-08・09・11・19）', () => {
  it('流量と弁が着いたことを、できごとに足す。「直前へ」には足さない', () => {
    const valve = go(createPlayer(plantOf('bwr-valve-1')), 60, 60);
    expect(valve.notes.map(({ what }) => what.kind)).toEqual(['scheduled', 'valve-arrived', 'scram']);
    expect((['scram', 'relief-open', 'range-end'] as const).map((kind) => valve.before(kind))).toEqual([1, null, null]);
    const flow = createPlayer(steady);
    flow.control({ flow: 0.99 });
    go(flow, 60);
    expect(flow.notes.map(({ what }) => what.kind)).toEqual(['control', 'flow-arrived']);
  });

  it('直線で結んだ線は、どの刻みの値からも、許すずれの中。10 分の 1 件でも、点は 300 個まで', () => {
    for (const id of ['bwr-flow-1', 'bwr-valve-1', 'bwr-void-1'] as const satisfies readonly BwrSampleId[]) {
      const plant = plantOf(id);
      const player = createPlayer(plant);
      while (player.record.state.tick < 600 * 200) go(player, 600);
      const line = [player.pointOf(player.recordAt(0).state)];
      for (const record of listOf(player)) {
        const { points } = player.lineOf(record);
        expect(points.length).toBeLessThanOrEqual(300);
        line.push(...points);
      }
      let at = 0;
      const worst: Record<string, number> = Object.fromEntries(BWR_QUANTITIES.map((key) => [key, 0]));
      runTicks(plant as BwrPlant, 600, (state) => {
        // 点は 0.1 秒ごとの状態から選ぶ
        if (state.tick % 20 !== 0) return;
        while (line[at + 1]!.tick < state.tick) at += 1;
        const [from, to, now] = [line[at]!, line[at + 1]!, player.pointOf(state as State)];
        for (const key of BWR_QUANTITIES) {
          const straight = valueAt(from, key) + ((valueAt(to, key) - valueAt(from, key)) * (state.tick - from.tick)) / (to.tick - from.tick);
          worst[key] = Math.max(worst[key]!, Math.abs(straight - valueAt(now, key)) / TOLERANCE[key]);
        }
      });
      for (const key of BWR_QUANTITIES) expect([id, key, worst[key]! <= 1 + 1e-6]).toEqual([id, key, true]);
    }
  });

  it('線の点は、読み出しの値。水の温度と、キセノンの値は無い', () => {
    const player = go(createPlayer(plantOf('bwr-flow-1')), 60);
    const { state } = player.record;
    const now = inspect(player.plant, state);
    const point = player.pointOf(state);
    expect(Object.keys(point).sort()).toEqual(['tick', ...BWR_QUANTITIES].sort());
    expect([point.power, point.electric, point.void, point.flow, point.fuel, point.pressure, point.reactivity]).toEqual([now.power / 3e9, now.electric / 1e9, now.void, now.flow, now.fuel, now.pressure, now.reactivity.total]);
    expect(player.lineOf(player.record).points.at(-1)).toEqual(point);
  });

  it('組み替えの前と後を、同じ時刻で比べる。途中の時刻でも、計算し直した値と同じ', () => {
    const usual = plantOf('bwr-void-1');
    const earlier = go(createPlayer(usual), 60, 60);
    const player = go(createPlayer(plantOf('bwr-void-1', { doppler: -1.8, void: -100, decay: true, auto: true })), 60, 1);
    const comparer = createComparer(player as unknown as AnyPlayer, earlier as unknown as AnyPlayer);
    let { rebuild } = comparer;
    for (let count = 0; rebuild?.kind === 'pending' && count < 100; count += 1) {
      comparer.advance(0, FAST);
      ({ rebuild } = comparer);
    }
    if (rebuild?.kind !== 'compared') throw new Error('比べられません');
    const { tick } = player.record.state;
    expect([rebuild.tick, rebuild.after.state]).toEqual([tick, player.record.state]);
    let highest = 0;
    const { state } = runTicks(usual as BwrPlant, tick / 200, (now) => (highest = Math.max(highest, inspect(usual, now as State).power)));
    expect(rebuild.before.state).toStrictEqual(state);
    expect(rebuild.before.highest).toBeCloseTo(Math.max(highest, 3e9), 3);
  });

  it('解説は、操作と、いまの値を書く。圧力の調整を切った操作には、止めた開きを添える', () => {
    const player = createPlayer(plantOf('bwr-flow-1'));
    const told = (): string => {
      const { headline, topics, events } = tellStory(createTeller(player).story, TEXTS.ja);
      return [headline, ...topics, events].join('\n');
    };
    expect(told()).toContain('10 秒');
    go(player, 60, 1, 1);
    player.regulate(false);
    const opening = (Math.round(player.record.state.valve * 1e4) / 100).toFixed(2).replace(/0$/, '');
    expect(told()).toContain(`圧力の調整 入 → 切、タービンの弁 ${opening}`);
    player.regulate(true);
    expect(told()).toContain('圧力の調整 切 → 入');
    const scrammed = go(createPlayer(plantOf('bwr-valve-1')), 60, 60);
    expect(tellStory(createTeller(scrammed).story, TEXTS.ja).headline).toContain('スクラム: 圧力が高すぎる');
  });
});
