// 制御棒の自動の調整の入り切りと、再生（STP-19・UI-09・UI-32。設計書 9.5・9.8）。記録の列は、`createSession()` をじかに動かした列と、ビットまで比べる
import { describe, expect, it } from 'vitest';
import { type Change, createSession, type HistoryRecord, type Plant, type SectionLength, type State } from '../src/engine/pwr-only';
import { type PwrSampleId, SAMPLE_IDS } from '../src/samples';
import { plantOf } from '../src/share/experiment';
import { createPlayer, LONG_SECONDS } from '../src/ui/model/player';
import type { Player } from './pwr';

type Move = SectionLength | Change | ((state: State) => Change);
const plantFor = (id: PwrSampleId): Plant => plantOf(id) as unknown as Plant;
const start = (id: PwrSampleId = 'auto-step-1'): Player => createPlayer(plantOf(id)) as unknown as Player;
const FAST = (): boolean => true;
const SLOW = (): boolean => false;
/** 次の 1 件を始めるだけで、計算する時間は無い描画 */
const once = (): (() => boolean) => {
  let left = 1;
  return () => (left -= 1) >= 0;
};
const pass = (player: Player, seconds: number, hasTime = FAST): void => {
  for (let count = Math.round(seconds * 64); count > 0; count -= 1) player.advance(1 / 64, hasTime);
};
const settle = (player: Player): void => {
  for (let count = 0; player.isBusy; count += 1) {
    if (count > 10_000) throw new Error('終わりません');
    player.advance(1 / 64, FAST);
  }
};
const go = (player: Player, ...lengths: readonly SectionLength[]): Player => {
  for (const length of lengths) {
    player.setLength(length);
    player.step();
    settle(player);
  }
  return player;
};
const listOf = (player: Player): HistoryRecord[] => Array.from({ length: player.latest + 1 }, (_, i) => player.recordAt(i));
/** じかに動かした記録の列。数字は `step()` の長さ、ほかは操作。操作は、そのときの状態から決めてもよい */
function direct(id: PwrSampleId, moves: readonly Move[]): HistoryRecord[] {
  const session = createSession(plantFor(id));
  for (const move of moves) {
    if (typeof move === 'number') session.step(move);
    else session.control(typeof move === 'function' ? move(session.current.state) : move);
  }
  return Array.from({ length: session.latest + 1 }, (_, position) => session.record(position));
}
/** 切った瞬間の位置で、棒を止める */
const hold = ({ rod }: State): Change => ({ rod });
const goal = (player: Player): number | null => player.record.state.controls.rod;

describe('自動の調整の入り切り（STP-19）', () => {
  it('切ると、切った瞬間の位置が、そのまま制御棒の目標になる。入れると、まかせる', () => {
    const player = start();
    expect(player.planned).toEqual({ pump: true, rodAuto: true, autoScram: true, position: 0 });
    go(player, 60, 1, 1, 1); // 13 秒。棒を入れている途中
    const { rod } = player.record.state;
    expect([rod * 200 === Math.round(rod * 200), player.record.state.rodControl!.way]).toEqual([false, 1]); // 0.5% に丸めない
    player.automate(false);
    expect([goal(player), player.planned.rodAuto]).toEqual([rod, false]);
    // もう切れていれば、入っていれば、何もしない
    player.automate(false);
    expect(player.latest).toBe(5);
    go(player, 1);
    expect(player.record.state.rod).toBe(rod);
    // 手で決めた位置へ動いている途中でも、途中の位置で止めない
    const moving = start();
    moving.automate(false);
    moving.control({ rod: 0.5 });
    go(moving, 1);
    moving.automate(false);
    expect([goal(moving), moving.record.state.rod < 0.5, moving.latest]).toEqual([0.5, true, 3]);
    player.automate(true);
    player.automate(true);
    expect([goal(player), player.latest]).toEqual([null, 7]);
    expect(listOf(player)).toStrictEqual(direct('auto-step-1', [60, 1, 1, 1, hold, 1, { rod: null }]));
  });

  it('`Run` の間に切ると、始めた 1 件を終えたときの位置を使い、`Run` を続ける', () => {
    const player = start();
    go(player, 60);
    player.setSpeed(1000); // 1 件が 60 秒。描画 1 回では終わらない
    player.run();
    player.advance(0.001, once());
    const before = player.record;
    player.automate(false);
    const held = player.record;
    expect([player.motion, before.position]).toEqual(['run', 1]);
    expect([goal(player) === before.state.rod, goal(player)]).toEqual([false, held.state.rod]);
    expect([...listOf(player), held]).toStrictEqual([...direct('auto-step-1', [60, 60, hold]), held]);
  });

  it('計算の間に押せば、覚えておいて、終わったときの位置で切る。長くなった後は、受け付けない', () => {
    const working = (): Player => {
      const player = start();
      go(player, 60);
      player.setLength(600);
      player.step(); // 600 秒ぶんは、描画 1 回では終わらない
      return player;
    };
    const player = working();
    expect(player.motion).toBe('work');
    player.automate(false);
    expect([player.planned.rodAuto, goal(player), player.latest]).toEqual([false, null, 1]);
    settle(player);
    expect(listOf(player)).toStrictEqual(direct('auto-step-1', [60, 600, hold]));
    // 計算の間に、切って入れ直しても、押した順に入る
    const twice = working();
    twice.automate(false);
    twice.automate(true);
    expect(twice.planned.rodAuto).toBe(true);
    settle(twice);
    expect(listOf(twice)).toStrictEqual(direct('auto-step-1', [60, 600, hold, { rod: null }]));
    const late = working();
    pass(late, LONG_SECONDS + 0.1, SLOW);
    expect(late.working).not.toBeNull();
    late.automate(false);
    settle(late);
    expect([goal(late), late.latest]).toEqual([null, 2]);
  });

  it('計算の間に「標準に戻す」で入れ直しても、スイッチは、すぐに入る', () => {
    const player = start();
    player.automate(false);
    go(player, 60);
    player.setLength(600);
    player.step();
    player.control({ rod: null });
    expect([player.planned.rodAuto, goal(player)]).toEqual([true, expect.any(Number)]);
    settle(player);
    expect(goal(player)).toBeNull();
  });

  it('まだ決めていない負荷があれば、それを先に記録にしてから切る', () => {
    const player = start();
    go(player, 60, 1, 1);
    player.adjust('load', 0.7, true); // つかんだまま
    player.automate(false);
    settle(player);
    expect(listOf(player)).toStrictEqual(direct('auto-step-1', [60, 1, 1, { load: 0.7 }, hold]));
  });

  it('自動の間と、スクラムの後は、制御棒のつまみを動かしても、何も起きない', () => {
    const player = start();
    player.adjust('rod', 0.5, true);
    player.release('rod');
    settle(player);
    expect([player.latest, goal(player)]).toEqual([0, null]);
    player.automate(false);
    player.adjust('rod', 0.5, false);
    pass(player, 1);
    expect([player.latest, goal(player)]).toEqual([2, 0.5]);
    player.control({ scram: true });
    player.automate(true);
    player.adjust('rod', 0.3, false);
    pass(player, 1);
    expect([player.latest, player.record.state.scram !== null]).toEqual([3, true]);
  });

  it('それを計算しない実験では、何もしない。スイッチの値も無い', () => {
    for (const id of SAMPLE_IDS.pwr.filter((each) => !each.startsWith('auto-'))) {
      const player = start(id);
      player.automate(false);
      player.automate(true);
      player.control({ rod: 0.3 });
      expect([id, player.latest, player.planned]).toEqual([id, 1, { pump: true, autoScram: true, position: 1 }]);
    }
  });
});
