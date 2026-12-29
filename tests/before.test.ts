import { describe, expect, it } from 'vitest';
import { type Change, createSession, initialState, type Plant, type SectionLength, type SessionOptions, type State } from '../src/engine/pwr-only';
import { plantOf } from '../src/share/experiment';
import type { Before } from '../src/ui/model/before';
import { createPlayer, KEY_SECONDS } from '../src/ui/model/player';
import { randomNumbers } from './helpers';
import type { Player } from './pwr';

// 「操作の前」の記録と、初めの手の操作（UI-11、1RA-06。設計書 5.11）

const ROD = plantOf('rod-out-1');
const STEADY = plantOf('steady-1');
const FAST = (): boolean => true;
function settle(player: Player): void {
  for (let count = 0; player.isBusy; count += 1) {
    if (count > 10_000) throw new Error('終わりません');
    player.advance(1 / 64, FAST);
  }
}
type Move = SectionLength | Change | 'back' | 'pick' | 'next' | 'reset';
function go(player: Player, ...moves: readonly Move[]): Player {
  for (const move of moves) {
    if (typeof move === 'number') {
      player.setLength(move);
      player.step();
    } else if (move === 'back') player.stepBack();
    else if (move === 'pick') player.pickBaseline();
    else if (move === 'next') player.nextEvent();
    else if (move === 'reset') player.reset();
    else player.control(move);
    settle(player);
  }
  return player;
}
const start = (plant: Plant, options?: SessionOptions): Player => {
  const player = createPlayer(plant, options);
  player.setAnimated(false);
  return player;
};
const tell = ({ baseline, plant }: Player): string | null => (baseline === null ? null : `${baseline.kind} ${baseline.record.position} ${baseline.record.state.tick / plant.ticksPerSecond}`);
/** `seconds` 秒の状態 */
function stateAfter(plant: Plant, seconds: number, ...changes: readonly Change[]): State {
  const session = createSession(plant);
  while (session.current.state.tick < seconds * plant.ticksPerSecond) session.step(seconds - session.current.state.tick / plant.ticksPerSecond >= 1 ? 1 : 0.1);
  for (const change of changes) session.control(change);
  return session.current.state;
}

describe('「操作の前」の決め方（1RA-06）', () => {
  it('予定の操作の時刻に着くまでは、始まりの記録。着いたら、その記録で、操作はまだ入っていない（AD-15）', () => {
    const player = start(ROD);
    expect(tell(player)).toBe('start 0 0');
    go(player, 1);
    expect(tell(player)).toBe('start 0 0');
    go(player, 60);
    expect(tell(player)).toBe('scheduled 2 10');
    expect(player.baseline?.record).toBe(player.record);
    expect([player.record.state.applied, player.record.state.controls.rod]).toEqual([0, 0.2]);
    go(player, 60, 600);
    expect(tell(player)).toBe('scheduled 2 10');
  });

  it('予定の操作が無ければ、始まりの記録のまま', () => {
    expect(tell(go(start(STEADY), 60, { load: 0.9 }, 600))).toBe('start 0 0');
  });

  it('着いた後に、同じ時刻で手の操作をしても、着いた記録のまま', () => {
    const player = go(start(ROD), 60, { load: 0.9 }, { load: 0.8 }, 60);
    expect(tell(player)).toBe('scheduled 1 10');
    expect(player.baseline?.record.state.controls.load).toBe(1);
  });

  it('「次のできごとまで」でも、Run でも着く', () => {
    expect(tell(go(start(ROD), 'next'))).toBe('scheduled 1 10');
    expect(tell(go(start(ROD), 'next', 'next'))).toBe('scheduled 1 10');
    const player = start(ROD);
    player.run();
    for (let count = 0; count < 640; count += 1) player.advance(1 / 64, FAST);
    expect([player.motion, tell(player)]).toEqual(['run', 'scheduled 10 10']);
  });

  it('Step Back や履歴で戻っても、後の記録が残っていれば変わらない', () => {
    const player = go(start(ROD), 60, 60, 'back', 'back');
    expect([player.record.position, tell(player)]).toEqual([0, 'scheduled 1 10']);
  });

  it('着く前まで戻って操作すると、始まりの記録に戻り、もう一度着けば、その記録になる', () => {
    const player = go(start(ROD), 1, 60, 60, 'back', 'back', { load: 0.9 });
    expect([player.record.position, tell(player)]).toEqual([2, 'start 0 0']);
    go(player, 60);
    expect(tell(player)).toBe('scheduled 3 10');
    expect(player.baseline?.record.state.controls.load).toBe(0.9);
    // 着いた記録そのものに戻って操作しても、着いた記録は捨てられない
    go(player, 60, 'back', { load: 0.8 });
    expect(tell(player)).toBe('scheduled 3 10');
  });

  it('押して選べば、それが先。捨てられたら、選ぶ前の決め方に戻る', () => {
    const player = go(start(ROD), 60, 60, 'pick', 60);
    expect(tell(player)).toBe('picked 2 60');
    go(player, 'back', { load: 0.9 });
    expect(tell(player)).toBe('picked 2 60');
    go(player, 'back', 'back', { load: 0.9 });
    expect(tell(player)).toBe('scheduled 1 10');
    go(player, 60, 'pick', 'back', 'back', 'back', { load: 0.8 });
    expect(tell(player)).toBe('start 0 0');
  });

  it('Reset では、始まりの記録に戻る', () => {
    for (const player of [go(start(ROD), 60, 60, 'reset'), go(start(ROD), 60, 60, 'pick', 'reset')]) {
      expect([tell(player), player.baseline?.record]).toEqual(['start 0 0', player.record]);
      expect(tell(go(player, 60))).toBe('scheduled 1 10');
    }
  });

  it.each([1, 2, 5])('上限（%s 件）で捨てられても、値も時刻も変わらない。ほかの記録に替わらない', (limit) => {
    const player = start(ROD, { limit });
    const { state } = player.record;
    go(player, 1, 1, 1, 1, 1, 1);
    expect(player.oldest).toBeGreaterThan(0);
    expect([tell(player), player.baseline?.record.state]).toEqual(['start 0 0', state]);
    go(player, 60);
    const reached = player.record.state;
    go(player, 1, 1, 1, 1, 1, 1);
    expect([tell(player), player.baseline?.record.state]).toEqual(['scheduled 7 10', reached]);
    go(player, 'pick');
    const picked = player.record.state;
    go(player, 1, 1, 1, 1, 1, 1);
    expect([tell(player), player.baseline?.record.state]).toEqual(['picked 13 16', picked]);
  });

  it('共有 URL で開いた履歴: 予定の操作の前からなら、いちばん古い記録。ちょうどの時刻なら、その記録。後からなら無い', () => {
    const opened = (seconds: number, before?: number): Player => start(ROD, { opening: { state: stateAfter(ROD, seconds), before: before === undefined ? null : stateAfter(ROD, before) } });
    const early = opened(5);
    expect(tell(early)).toBe('opened 0 5');
    expect(tell(go(early, 60))).toBe('scheduled 1 10');
    expect(tell(opened(10))).toBe('scheduled 0 10');
    expect(tell(opened(10, 9))).toBe('scheduled 1 10');
    expect(tell(opened(11, 10))).toBe('scheduled 0 10');
    const late = opened(12, 11);
    expect([late.oldest, late.latest, tell(late)]).toEqual([0, 1, null]);
    expect(tell(go(late, 1, 60))).toBeNull();
    expect(tell(go(late, 'pick'))).toBe('picked 3 60');
    go(late, 'reset');
    expect(tell(late)).toBe('start 0 0');
    // 予定の操作が無ければ、いつでも、いちばん古い記録
    expect(tell(start(STEADY, { opening: { state: stateAfter(STEADY, 100) } }))).toBe('opened 0 100');
    // 初めの状態なら、始まり
    expect(tell(start(STEADY, { opening: { state: stateAfter(STEADY, 0) } }))).toBe('start 0 0');
  });
});

describe('「この記録を『前』にする」（5.5）', () => {
  it('決まっていないつまみの値は、先に操作の記録にしてから選ぶ', () => {
    const player = go(start(STEADY), 1, 1);
    player.adjust('load', 0.9, false);
    player.advance(KEY_SECONDS / 2, FAST);
    player.pickBaseline();
    expect([player.draft, tell(player), player.baseline?.record.state.controls.load]).toEqual([null, 'picked 3 2', 0.9]);
  });
  it('Run は終えてから選ぶ', () => {
    const player = start(STEADY);
    player.run();
    for (let count = 0; count < 64; count += 1) player.advance(1 / 64, FAST);
    player.pickBaseline();
    expect([player.motion, player.baseline?.record]).toEqual(['still', player.record]);
  });
  it('計算の間に選べば、終わった記録を選ぶ。長くなった後は選べない（P24）', () => {
    const player = start(STEADY);
    player.setLength(600);
    const start10 = (seconds: number): void => {
      player.step();
      player.advance(seconds, () => false);
      expect(player.motion).toBe('work');
      player.pickBaseline();
      expect(player.motion).toBe('work');
    };
    const { baseline } = player;
    start10(0.1);
    expect(player.baseline).toEqual(baseline);
    settle(player);
    expect(player.baseline).toEqual({ kind: 'picked', record: player.recordAt(1) });
    start10(0.4);
    settle(player);
    expect([player.latest, player.baseline?.record.position]).toEqual([2, 1]);
  });
});

describe('初めの手の操作（5.11）', () => {
  it('捨てられた後も覚えておく。戻って操作すれば、新しい操作に替わる。Reset で忘れる', () => {
    const player = start(STEADY, { limit: 4 });
    expect(player.firstControl).toBeNull();
    go(player, 1);
    expect(player.firstControl).toBeNull();
    go(player, { load: 0.9 }, { load: 1 }, 1);
    expect(player.firstControl).toBe(2);
    go(player, 1, 1, 1, 1);
    expect([player.oldest > 2, player.firstControl]).toEqual([true, 2]);
    go(player, 'back', { load: 0.9 });
    expect(player.firstControl).toBe(2); // それより後で操作しても、初めのものは残る
    go(player, 'reset');
    expect(player.firstControl).toBeNull();
    go(player, 1, 1, { pump: false }, 1, 'back', 'back', 'back', { autoScram: false });
    expect([player.record.position, player.firstControl]).toEqual([2, 2]);
  });
  it('予定の操作は、手の操作に数えない。変わらない操作も数えない', () => {
    const player = go(start(ROD), 60, 60, { load: 1 });
    expect([player.latest, player.firstControl]).toEqual([2, null]);
    expect(go(player, { scram: true }).firstControl).toBe(3);
  });
});

describe('でたらめに動かす（1RA-06）', () => {
  /** 表のとおりに、残っている記録と、これまでの記録の控えから決める */
  it.each([1, 2, 3, 4, 5, 6])('種 %s: 決まりを、別に数えたものと同じになる', (seed) => {
    const random = randomNumbers(seed);
    const player = start(seed % 2 === 0 ? ROD : STEADY, { limit: seed > 4 ? 4 : 1000 });
    const due = seed % 2 === 0 ? 10 * ROD.ticksPerSecond : Infinity;
    /** 上限が無いときの、すべての記録の状態と、手の操作か */
    let all: { readonly state: State; readonly isControl: boolean }[] = [{ state: player.record.state, isControl: false }];
    let picked: number | null = null;
    for (let count = 0; count < 150; count += 1) {
      const at = player.record.position;
      const pick = random();
      if (pick < 0.45) {
        go(player, random() < 0.5 ? 1 : random() < 0.9 ? 0.1 : 60);
        if (at === all.length - 1 && player.record.position > at) all.push({ state: player.record.state, isControl: false });
      } else if (pick < 0.7) go(player, 'back');
      else if (pick < 0.8) {
        go(player, 'pick');
        picked = at;
      } else if (pick < 0.98) {
        go(player, { load: Math.round(random() * 100) / 100 });
        if (player.record.position > at) all = [...all.slice(0, at + 1), { state: player.record.state, isControl: true }];
        if (picked !== null && picked > at) picked = null;
      } else {
        go(player, 'reset');
        [all, picked] = [all.slice(0, 1), null];
      }
      const reached = all.findIndex(({ state }) => state.tick === due);
      const [kind, position]: [Before['kind'], number] = picked !== null ? ['picked', picked] : reached >= 0 ? ['scheduled', reached] : ['start', 0];
      expect([player.baseline?.kind, player.baseline?.record.position, player.baseline?.record.state]).toEqual([kind, position, all[position]!.state]);
      const first = all.findIndex(({ isControl }) => isControl);
      expect(player.firstControl).toBe(first === -1 ? null : first);
    }
    expect(initialState(player.plant)).toEqual(all[0]!.state);
  });
});
