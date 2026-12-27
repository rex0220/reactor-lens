import { describe, expect, it } from 'vitest';
import { type Change, createSession, type HistoryRecord, parsePlant, type Plant, type SectionLength, type Session, type State } from '../src/engine';
import { type SampleId, SAMPLES } from '../src/samples';
import { createPlayer, KEY_SECONDS, type KnobKey, LONG_SECONDS, type Player, RUN_LENGTHS, SPEEDS } from '../src/ui/model/player';
import { changed, type Json, plantOf, randomNumbers } from './helpers';

// 再生（UI-02・STP-05〜08。設計書 5.5、AD-24）。記録の列は、`createSession()` をじかに動かした列と、ビットまで比べる。

const sampleOf = (id: SampleId): Plant => {
  const result = parsePlant(SAMPLES[id]);
  if (!result.ok) throw new Error(id);
  return result.plant;
};
const PLANTS = { steady: sampleOf('steady-1'), rod: sampleOf('rod-out-1'), pump: sampleOf('pump-stop-1') };
const recordsOf = ({ oldest, latest, ...rest }: Pick<Player, 'oldest' | 'latest'> & { readonly at: (position: number) => HistoryRecord }): HistoryRecord[] => Array.from({ length: latest - oldest + 1 }, (_, i) => rest.at(oldest + i));
const listOf = (player: Player): HistoryRecord[] => recordsOf({ oldest: player.oldest, latest: player.latest, at: player.recordAt });
/** じかに動かした記録の列。数字は `step()` の長さ、ほかは操作 */
function direct(plant: Plant, moves: readonly (SectionLength | Change | ((session: Session) => void))[]): HistoryRecord[] {
  const session = createSession(plant);
  for (const move of moves) {
    if (typeof move === 'number') session.step(move);
    else if (typeof move === 'function') move(session);
    else session.control(move);
  }
  return recordsOf({ oldest: session.oldest, latest: session.latest, at: session.record });
}
const times = <T,>(count: number, value: T): T[] => Array.from({ length: count }, () => value);

const FAST = (): boolean => true;
const SLOW = (): boolean => false;
/** `seconds` 秒進める。描画の間隔は、2 進数で割り切れる 1/64 秒にして、丸めで回数が変わらないようにする */
function pass(player: Player, seconds: number, hasTime = FAST): void {
  for (let count = Math.round(seconds * 64); count > 0; count -= 1) player.advance(1 / 64, hasTime);
}
/** 動きが終わるまで進める */
function settle(player: Player, hasTime = FAST): void {
  for (let count = 0; player.isBusy; count += 1) {
    if (count > 10_000) throw new Error('終わりません');
    player.advance(1 / 64, hasTime);
  }
}
const secondsOf = (player: Player, state: State = player.shown.state): number => state.tick / player.plant.ticksPerSecond;

describe('できごとの控え（UI-08・UI-09）', () => {
  const kinds = (player: Player): string[] => player.notes.map(({ position, what }) => `${position} ${what.kind}`);
  it('過去位置で操作すると、捨てた記録の控えも消える。Reset では、すべて消える', () => {
    const player = createPlayer(PLANTS.pump);
    for (let count = 0; count < 2; count += 1) {
      player.nextEvent();
      settle(player);
    }
    expect([kinds(player), player.before('scram')]).toEqual([['2 scheduled', '2 scram'], 1]);
    player.seek(1);
    expect([kinds(player), player.before('scram')]).toEqual([['2 scheduled', '2 scram'], null]);
    player.control({ load: 0.9 });
    expect([kinds(player), player.before('scram')]).toEqual([['2 control'], null]);
    player.control({ scram: true });
    expect([kinds(player), player.before('scram')]).toEqual([['2 control', '3 scram'], 2]);
    player.reset();
    expect([kinds(player), player.before('scram')]).toEqual([[], null]);
    player.control({ load: 0.8 });
    expect(kinds(player)).toEqual(['1 control']);
  });
});

describe('Run（UI-02、STP-06）', () => {
  it.each([[1, 0.1], [10, 1], [100, 1], [1000, 60]] as const)('%s 倍は、%s 秒ずつの記録を、計算の中の時間 ÷ 速さで見せる', (speed, length) => {
    expect(RUN_LENGTHS[speed]).toBe(length);
    const player = createPlayer(PLANTS.steady);
    player.setSpeed(speed);
    player.run();
    pass(player, 1);
    // 1 秒で、計算の中の `speed` 秒ぶんを見せ終え、次の 1 件を見せ始めている
    expect([Math.floor(secondsOf(player)), player.motion]).toEqual([speed, 'run']);
    expect(listOf(player)).toEqual(direct(PLANTS.steady, times(player.latest, length)));
    expect(player.latest).toBe(Math.ceil(speed / length));
  });

  it('描画の間隔をでたらめに変えても、つまみの操作を含めて、記録の列が同じ', () => {
    const play = (gap: () => number): Player => {
      const player = createPlayer(PLANTS.rod);
      const go = (until: number, from: number): void => {
        for (let now = from; now < until; ) {
          const next = Math.min(now + gap(), until);
          player.advance(next - now, FAST);
          now = next;
        }
      };
      player.run(); // 10 倍
      go(0.734, 0);
      player.adjust('load', 0.9, false); // キー。0.3 秒後に決まる
      go(1.25, 0.734);
      player.setSpeed(1);
      player.adjust('rod', 0.21, false);
      go(1.4, 1.25);
      player.adjust('rod', 0.22, false); // 待ち時間は、数え直し
      go(2.5, 1.4);
      player.setSpeed(1000);
      go(2.9, 2.5);
      player.pause();
      return player;
    };
    const steady = play(() => 1 / 60);
    const list = listOf(steady);
    expect(list.filter(({ cause }) => cause.kind === 'control').map(({ cause }) => cause.kind === 'control' && cause.change)).toEqual([{ load: 0.9 }, { rod: 0.22 }]);
    for (let seed = 1; seed <= 12; seed += 1) {
      const random = randomNumbers(seed);
      expect(listOf(play(() => (random() < 0.2 ? 0.1 : 0.0005 + random() * 0.05)))).toEqual(list);
    }
  });

  it.each(SPEEDS)('計算が追いつかなくても、%s 倍の記録の列は同じで、遅れるだけ', (speed) => {
    const run = (hasTime: () => boolean): HistoryRecord[] => {
      const player = createPlayer(PLANTS.rod);
      player.setSpeed(speed);
      player.run();
      pass(player, 1, hasTime);
      player.pause();
      return listOf(player);
    };
    const [fast, slow] = [run(FAST), run(SLOW)];
    expect(slow.length).toBeGreaterThan(1);
    expect(slow.length).toBeLessThanOrEqual(fast.length);
    expect(slow).toEqual(fast.slice(0, slow.length));
  });

  it('1 件の計算が描画 1 回に収まらなくても、平均で足りていれば、選んだ速さで進む', () => {
    const player = createPlayer(PLANTS.steady);
    player.setSpeed(1000);
    player.run();
    // 1 件は 60 回に区切って計算する。描画 1 回に 40 回ぶんだけできる機械で、描画は毎秒 40 回
    for (let i = 0; i < 80; i += 1) {
      let left = 40;
      player.advance(1 / 40, () => (left -= 1) > 0);
    }
    expect([player.latest >= 32, player.latest <= 34]).toEqual([true, true]); // 2 秒で 33.3 件
  });

  it('計算の途中でつまみが決まっても、始めた 1 件を終えてから記録にする。計算の速さで、記録の区切りが変わらない', () => {
    const player = createPlayer(PLANTS.steady);
    player.setSpeed(1000);
    player.run();
    player.advance(0.01, SLOW);
    expect(player.latest).toBe(0); // 1 分ぶんのうち、1 秒ぶんだけ計算した
    player.control({ load: 0.9 });
    expect([listOf(player), player.motion]).toEqual([direct(PLANTS.steady, [60, { load: 0.9 }]), 'run']);
  });

  it('描画の間隔の、ごく短い端数も捨てない。つまみの値が入る記録が変わらない', () => {
    const list = (gaps: readonly number[]): HistoryRecord[] => {
      const player = createPlayer(PLANTS.steady);
      player.run();
      for (const gap of gaps) player.advance(gap, FAST);
      player.adjust('load', 0.9, false);
      player.advance(KEY_SECONDS, FAST);
      return listOf(player);
    };
    expect(list(times(3, 0.1 + 9e-10))).toEqual(list([0.3 + 2.7e-9]));
  });

  it('1 件を見せ終えたちょうどの時刻では、まだ次を始めない', () => {
    const player = createPlayer(PLANTS.steady);
    player.run();
    player.advance(0.1, FAST);
    expect([player.latest, player.shown.state === player.record.state, player.motion]).toEqual([1, true, 'run']);
  });

  it('見せている状態は、計算で受け取ったものそのままで、時刻が戻らない。記録より先に進まない', () => {
    const player = createPlayer(PLANTS.rod);
    player.setSpeed(10);
    player.run();
    const session = createSession(PLANTS.rod);
    // 予定の操作の時刻には、入れる前と後の 2 つの状態がある
    const computed: State[] = [session.current.state];
    for (let i = 0; i < 20; i += 1) while (session.startStep(1, { onState: (state) => void computed.push(state) }).next() === null);
    let before = 0;
    for (let i = 0; i < 100; i += 1) {
      player.advance(1 / 64, FAST);
      const { state } = player.shown;
      expect(computed.filter(({ tick }) => tick === state.tick)).toContainEqual(state);
      expect(state.tick).toBeGreaterThanOrEqual(before);
      expect(state.tick).toBeLessThanOrEqual(player.record.state.tick);
      expect(player.record.state.tick - state.tick).toBeLessThanOrEqual(PLANTS.rod.ticksPerSecond); // 遅れは 1 件まで
      before = state.tick;
    }
    expect(before).toBeGreaterThan(14 * PLANTS.rod.ticksPerSecond);
  });

  it('Pause は、そこまでの記録で止まり、いまの記録を出す', () => {
    const player = createPlayer(PLANTS.rod);
    player.run();
    pass(player, 0.55);
    expect(player.shown.state).not.toBe(player.record.state);
    player.pause();
    expect([player.motion, player.isMoving, player.isBusy, player.shown.state === player.record.state]).toEqual(['still', false, false, true]);
    expect(listOf(player)).toEqual(direct(PLANTS.rod, times(6, 1)));
  });
});

describe('大きなできごとで止める（UI-02）', () => {
  it('スクラムした記録を見せ終えてから止まる。もう一度押せば、続きから動く', () => {
    const player = createPlayer(PLANTS.pump);
    player.run();
    settle(player);
    expect(player.record.events.map(({ kind }) => kind)).toEqual(['scram']);
    expect([secondsOf(player, player.record.state), player.shown.state === player.record.state, player.stop]).toEqual([11.13, true, null]);
    player.run();
    pass(player, 1);
    expect([player.motion, player.latest]).toEqual(['run', 23]); // 21.13 秒を見せている。22 秒までの記録がある
  });

  it('スクラムした記録を見せている途中で操作しても、そこで止まる', () => {
    for (const stops of [true, false]) {
      const player = createPlayer(PLANTS.pump);
      player.setStopsAtEvents(stops);
      player.run();
      player.advance(1.105, FAST); // 11 秒から 11.13 秒までの途中
      expect([player.motion, player.record.events.map(({ kind }) => kind)]).toEqual(['run', ['scram']]);
      player.control({ load: 0.9 });
      expect([player.motion, player.record.cause.kind]).toEqual([stops ? 'still' : 'run', 'control']);
    }
  });

  it('切れば、スクラムでは止まらず、記録は同じ', () => {
    const player = createPlayer(PLANTS.pump);
    player.setStopsAtEvents(false);
    player.run();
    pass(player, 3);
    expect(player.motion).toBe('run');
    expect(listOf(player)).toEqual(direct(PLANTS.pump, times(player.latest, 1)));
  });

  it('予定の操作では止まらない', () => {
    const player = createPlayer(PLANTS.rod);
    player.run();
    pass(player, 1.5);
    expect(player.recordAt(11).events.map(({ kind }) => kind)).toEqual(['scheduled']);
    expect(player.motion).toBe('run');
  });

  /** 自動スクラムを切って、ポンプを止める。範囲の端に届く */
  const reckless = plantOf(changed((json: Json) => Object.assign(json, { schedule: [], start: { power: 100, rod: 20, autoScram: false } })));
  it.each([true, false])('範囲の端では、いつも止まる（できごとで止める: %s）。その先へは進めず、わけを返す', (stops) => {
    const player = createPlayer(reckless);
    player.setStopsAtEvents(stops);
    player.control({ pump: false });
    for (let i = 0; i < 9 && player.record.events.at(-1)?.kind !== 'range-end'; i += 1) {
      player.run(); // できごとで止めるなら、途中で、逃がし弁が開いた記録でも止まる
      settle(player);
    }
    expect(player.record.events.at(-1)?.kind).toBe('range-end');
    expect(player.stop).toBeNull(); // わけは、できごとの一覧に出る
    const { latest } = player;
    for (const go of [player.run, player.step, player.nextEvent]) {
      go();
      settle(player);
      expect([player.stop?.kind, player.latest, player.motion]).toEqual(['at-end', latest, 'still']);
    }
    player.stepBack();
    expect(player.stop).toBeNull(); // 次の操作で消える
  });

  it('過去の記録をたどるときも、スクラムの記録で止まる', () => {
    const player = createPlayer(PLANTS.pump);
    player.setStopsAtEvents(false);
    player.run();
    pass(player, 2);
    player.setStopsAtEvents(true);
    player.seek(0);
    player.run();
    settle(player);
    expect(player.record.position).toBe(12);
  });
});

describe('Step（STP-03・05・06）', () => {
  it('記録はすぐ進み、図は 0.4 秒で追いつく。途中は、0.1 秒ごとの状態', () => {
    const player = createPlayer(PLANTS.rod);
    player.step();
    expect([player.latest, player.motion, player.shown.state.tick, player.isMoving]).toEqual([1, 'follow', 0, true]);
    const seen = new Set<number>();
    while (player.isBusy) {
      player.advance(1 / 64, FAST);
      seen.add(secondsOf(player));
    }
    expect([...seen]).toEqual([0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1]);
    const again = createPlayer(PLANTS.rod);
    again.step();
    again.advance(0.2, FAST);
    expect(secondsOf(again)).toBe(0.5);
    again.advance(0.201, FAST);
    expect([again.motion, again.shown.state === again.record.state]).toEqual(['still', true]);
  });

  it('過去の記録をたどるときは、すぐ出す', () => {
    const player = createPlayer(PLANTS.rod);
    player.step();
    player.step();
    player.stepBack();
    expect([player.record.position, player.shown.state === player.recordAt(1).state, player.motion]).toEqual([1, true, 'still']);
    player.step();
    expect([player.record.position, player.shown.state === player.recordAt(2).state, player.motion]).toEqual([2, true, 'still']);
    player.seek(0);
    expect(player.shown).toEqual({ state: player.recordAt(0).state, position: 0 });
    player.seek(99); // 範囲の外なら、いちばん近いところ
    expect(player.record.position).toBe(2);
    player.seek(-5);
    expect(player.record.position).toBe(0);
  });

  it('見せている途中で押すと、打ち切って、次の 1 件に進む', () => {
    const player = createPlayer(PLANTS.rod);
    for (let i = 0; i < 5; i += 1) {
      player.step();
      player.advance(0.1, FAST);
    }
    settle(player);
    expect(listOf(player)).toEqual(direct(PLANTS.rod, times(5, 1)));
  });

  it('長い計算は、描画の間に進める。長くかかれば、いまの時刻を知らせ、「止める」で途中の区間を捨てる', () => {
    const player = createPlayer(PLANTS.rod);
    player.setLength(600);
    player.step();
    expect([player.motion, player.latest, player.working, player.shown.state.tick]).toEqual(['work', 0, null, 0]);
    for (let i = 0; i < 4; i += 1) player.advance(LONG_SECONDS / 4, SLOW);
    expect(player.working?.tick).toBeGreaterThan(0);
    // 計算の間は、「止める」と Reset のほかは、何もしない
    for (const go of [player.run, player.step, player.stepBack, player.nextEvent, () => player.seek(0), () => player.control({ load: 0.5 }), () => player.adjust('load', 0.5, false)]) {
      go();
      expect([player.motion, player.draft, player.record.position]).toEqual(['work', null, 0]);
    }
    player.pause();
    expect([player.motion, player.latest, player.working]).toEqual(['still', 0, null]);
    player.step();
    settle(player, SLOW);
    expect(listOf(player)).toEqual(direct(PLANTS.rod, [600])); // やめた計算は、何も残していない
  });

  it('次のできごとまで: 予定の操作の直前で止まり、次はスクラムで止まる。わけが残る', () => {
    const player = createPlayer(PLANTS.pump);
    player.nextEvent();
    settle(player);
    expect([secondsOf(player), player.stop?.kind, player.shown.state === player.record.state]).toEqual([10, 'scheduled', true]);
    player.nextEvent();
    settle(player);
    expect([player.record.events.at(-1)?.kind, player.stop?.kind]).toEqual(['scram', 'event']);
    const session = createSession(PLANTS.pump);
    session.nextEvent();
    session.nextEvent();
    expect(player.record).toEqual(session.current);
  });

  it('次のできごとまでを途中で止めると、済んだ記録は残る', () => {
    const player = createPlayer(PLANTS.steady);
    player.nextEvent();
    for (let i = 0; i < 650; i += 1) player.advance(0.01, SLOW); // 1 回に 1 秒ぶん。2 つ目の 10 分の途中
    player.setAnimated(false); // 途中で切り替えても、始めたところのまま
    expect([player.motion, player.shown.state.tick]).toEqual(['work', 0]);
    player.pause();
    expect(listOf(player)).toEqual(direct(PLANTS.steady, [600]));
    expect(player.shown.state).toBe(player.record.state);
  });
});

describe('過去からの Run（STP-05、1A-05）', () => {
  it('10 分の記録を 1 倍でたどるとき、1 件 0.5 秒で見せる。途中の操作は、いまの記録を出してから行う', () => {
    const player = createPlayer(PLANTS.steady);
    player.setLength(600);
    for (let i = 0; i < 3; i += 1) {
      player.step();
      settle(player);
    }
    player.seek(0);
    player.setSpeed(1);
    player.run();
    player.advance(0.25, FAST);
    expect([player.record.position, player.shown.state.tick]).toEqual([1, 0]); // 途中の状態は残っていないので、前の記録を出しておく
    player.advance(0.25, FAST);
    player.advance(0.01, FAST);
    expect([player.record.position, secondsOf(player)]).toEqual([2, 600]);
    player.control({ load: 0.9 });
    expect([player.shown.state === player.record.state, secondsOf(player), player.latest, player.motion]).toEqual([true, 1200, 3, 'run']);
    player.pause();
    expect(listOf(player)).toEqual(direct(PLANTS.steady, [600, 600, { load: 0.9 }]));
  });

  it('最新まで着いたら、続けて計算する', () => {
    const player = createPlayer(PLANTS.steady);
    for (let i = 0; i < 3; i += 1) player.step();
    player.seek(0);
    player.run();
    pass(player, 0.6);
    player.pause();
    expect(player.latest).toBeGreaterThan(3);
    expect(listOf(player)).toEqual(direct(PLANTS.steady, times(player.latest, 1)));
  });
});

describe('つまみ（STP-07・08、1RA-05）', () => {
  const start = (moves = 3): Player => {
    const player = createPlayer(PLANTS.steady);
    for (let i = 0; i < moves; i += 1) player.step();
    player.pause();
    return player;
  };
  const steps = times(3, 1 as const);

  it('つかんでいる間は、いつまでも記録にしない。離すと 1 件になる', () => {
    const player = start();
    for (const value of [0.95, 0.9, 0.85]) player.adjust('load', value, true);
    pass(player, 5);
    expect([player.draft?.value, player.latest, player.isBusy]).toEqual([0.85, 3, false]);
    player.release();
    expect([player.draft, listOf(player)]).toEqual([null, direct(PLANTS.steady, [...steps, { load: 0.85 }])]);
  });

  it('キーなら、最後に押してから 0.3 秒後に記録になる', () => {
    const player = start();
    player.adjust('rod', 0.205, false);
    player.advance(KEY_SECONDS - 0.01, FAST);
    player.adjust('rod', 0.21, false);
    player.advance(KEY_SECONDS - 0.01, FAST);
    expect(player.latest).toBe(3);
    player.advance(0.01, FAST);
    expect([player.isBusy, listOf(player)]).toEqual([false, direct(PLANTS.steady, [...steps, { rod: 0.21 }])]);
  });

  it('いまの値と同じなら、記録を足さず、後の記録も捨てない', () => {
    const player = start();
    player.seek(1);
    player.adjust('load', 0.9, true);
    player.adjust('load', 1, true);
    player.release();
    player.control({ pump: true });
    expect([player.record.position, player.latest]).toEqual([1, 3]);
  });

  /** 「先に決めて、押されたことをする」。待ち時間の途中と、決まる直前の両方で試す */
  const FIRST: readonly (readonly [string, (player: Player) => void, Parameters<typeof direct>[1]])[] = [
    ['Step', (p) => p.step(), [...steps, { load: 0.9 }, 1]],
    ['Step Back は、決めた操作をすぐ取り消す', (p) => p.stepBack(), [...steps, { load: 0.9 }]],
    ['履歴', (p) => p.seek(0), [...steps, { load: 0.9 }]],
    ['次のできごとまで', (p) => p.nextEvent(), [...steps, { load: 0.9 }, (s) => void s.nextEvent()]],
    ['ほかの入り切り', (p) => p.control({ autoScram: false }), [...steps, { load: 0.9 }, { autoScram: false }]],
    ['ほかのつまみ', (p) => (p.adjust('pumpSpeed', 0.95, true), p.release()), [...steps, { load: 0.9 }, { pumpSpeed: 0.95 }]],
    ['手動のスクラム', (p) => p.control({ scram: true }), [...steps, { load: 0.9 }, { scram: true }]],
  ];
  it.each(FIRST.flatMap((row) => [0.1, KEY_SECONDS - 1e-6].map((wait) => [row[0], wait, row[1], row[2]] as const)))('決まる前に「%s」（%s 秒後）なら、先に決めて、それからする', (_, wait, go, expected) => {
    const player = start();
    player.adjust('load', 0.9, false);
    player.advance(wait, FAST);
    go(player);
    expect(player.draft).toBeNull();
    settle(player);
    expect(listOf(player)).toEqual(direct(PLANTS.steady, expected));
  });
  it('決まる前に Step Back なら、決めた操作の前に戻る。履歴なら、選んだ記録に移る', () => {
    const player = start();
    player.adjust('load', 0.9, false);
    player.stepBack();
    expect([player.record.position, player.latest]).toEqual([3, 4]);
    player.adjust('load', 0.8, false); // 過去位置で決めると、後の記録が捨てられる
    player.seek(1);
    expect([player.record.position, player.latest, player.recordAt(4).state.controls.load]).toEqual([1, 4, 0.8]);
  });
  it('決まる前に Run なら、先に決めてから動かす', () => {
    const player = start();
    player.adjust('load', 0.9, false);
    player.run();
    pass(player, 0.5);
    player.pause();
    expect(listOf(player)).toEqual(direct(PLANTS.steady, [...steps, { load: 0.9 }, ...times(player.latest - 4, 1 as const)]));
  });

  it('Run で次の記録に進んでも、Pause しても、決まっていない値は待つ', () => {
    const player = start();
    player.run();
    player.adjust('load', 0.9, true);
    pass(player, 1);
    expect(player.draft?.value).toBe(0.9);
    player.pause();
    const { latest } = player;
    expect([player.draft?.value, latest > 10]).toEqual([0.9, true]);
    player.release();
    expect(listOf(player)).toEqual(direct(PLANTS.steady, [...times(latest, 1 as const), { load: 0.9 }]));
  });

  it('決まる時刻と、記録を見せ終える時刻が同じなら、つまみの値を先にする', () => {
    const player = createPlayer(PLANTS.steady);
    player.run(); // 1 件 0.1 秒
    player.adjust('load', 0.9, false); // 0.3 秒後に決まる
    player.advance(0.35, FAST);
    expect(listOf(player).map(({ cause }) => cause.kind)).toEqual(['initial', 'section', 'section', 'section', 'control', 'section']);
  });

  it('Reset は、決まっていない値を取り消す', () => {
    const player = start();
    player.adjust('load', 0.9, false);
    player.reset();
    pass(player, 1);
    expect([player.draft, listOf(player)]).toEqual([null, direct(PLANTS.steady, [])]);
  });

  it.each([['rod', 0.3, false], ['load', 0.9, true], ['pumpSpeed', 0.9, true]] as const satisfies readonly (readonly [KnobKey, number, boolean])[])('自動でスクラムすると、制御棒の値だけを取り消す（%s）', (key, value, isKept) => {
    const player = createPlayer(PLANTS.pump);
    player.run();
    pass(player, 1);
    player.adjust(key, value, true);
    settle(player);
    expect(player.record.state.scram).not.toBeNull();
    expect(player.draft?.value).toBe(isKept ? value : undefined);
    player.release();
    expect(player.record.cause.kind).toBe(isKept ? 'control' : 'section');
  });
  it('手動のスクラムを押すと、つかんでいた制御棒の値を先に決める', () => {
    const player = start();
    player.adjust('rod', 0.3, true);
    player.control({ scram: true });
    expect([player.draft, listOf(player)]).toEqual([null, direct(PLANTS.steady, [...steps, { rod: 0.3 }, { scram: true }])]);
  });

  it('スクラムの後、制御棒のつまみは動かない', () => {
    const player = start();
    player.control({ scram: true });
    player.adjust('rod', 0.3, false);
    expect([player.draft, player.isBusy]).toEqual([null, false]);
  });

  it('つまみと入り切りは、Run を続ける。手動のスクラムは、できごとで止めるなら止まる', () => {
    for (const [change, stops, motion] of [[{ load: 0.9 }, true, 'run'], [{ pump: false }, true, 'run'], [{ scram: true }, true, 'still'], [{ scram: true }, false, 'run']] as const) {
      const player = createPlayer(PLANTS.steady);
      player.setStopsAtEvents(stops);
      player.run();
      pass(player, 0.5);
      player.control(change);
      expect([player.motion, player.shown.state === player.record.state, player.record.cause.kind]).toEqual([motion, true, 'control']);
    }
  });

  it('速さと 1 区間の長さは、記録も、つまみの待ち時間も変えない（HLP-03）', () => {
    const player = start();
    player.adjust('load', 0.9, false);
    player.advance(0.2, FAST);
    player.setSpeed(1000);
    player.setLength(600);
    player.setStopsAtEvents(false);
    player.setAnimated(false);
    expect([player.draft?.value, player.latest]).toEqual([0.9, 3]);
    player.advance(0.1, FAST);
    expect([player.draft, player.latest]).toEqual([null, 4]);
  });
});

describe('「視差効果を減らす」（UI-12、1B-10）', () => {
  it('Step も Run も、記録の値だけを出す。記録の列は変わらない', () => {
    const player = createPlayer(PLANTS.rod);
    player.setAnimated(false);
    player.step();
    expect([player.motion, player.isMoving, player.shown.state === player.record.state]).toEqual(['still', false, true]);
    player.run();
    for (let i = 0; i < 100; i += 1) {
      player.advance(1 / 64, FAST);
      expect([player.isMoving, player.shown.state === player.record.state]).toEqual([false, true]);
    }
    player.pause();
    expect(listOf(player)).toEqual(direct(PLANTS.rod, times(player.latest, 1)));
  });

  it('途中で切り替えると、見せているものを打ち切る', () => {
    const player = createPlayer(PLANTS.rod);
    player.step();
    player.advance(0.1, FAST);
    player.setAnimated(false);
    expect([player.motion, player.shown.state === player.record.state]).toEqual(['still', true]);
  });
});

describe('Reset（STP-10）', () => {
  it.each([['Run', (p: Player) => p.run()], ['長い Step', (p: Player) => (p.setLength(600), p.step())], ['次のできごとまで', (p: Player) => p.nextEvent()]] as const)('%s の途中でも、初めに戻って止まる', (_, go) => {
    const player = createPlayer(PLANTS.pump);
    player.step();
    go(player);
    pass(player, 0.1, SLOW);
    player.reset();
    expect([player.motion, player.stop, listOf(player), player.shown.state === player.record.state, player.isMoving]).toEqual(['still', null, direct(PLANTS.pump, []), true, false]);
    pass(player, 1);
    expect(player.latest).toBe(0);
  });
});
