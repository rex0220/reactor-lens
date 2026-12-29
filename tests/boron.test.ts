// ホウ素の数の欄の、決まっていない値（UI-16、設計書 6.8 の表）。欄そのものは、tests/ui/boron.test.tsx で試す
import { describe, expect, it } from 'vitest';
import { plantOf } from '../src/share/experiment';
import { createPlayer, KEY_SECONDS, LONG_SECONDS } from '../src/ui/model/player';
import type { Player } from './pwr';

const FAST = (): boolean => true;
const SLOW = (): boolean => false;
const PLANT = plantOf('xenon-day-1');
const settle = (player: Player): void => {
  while (player.isBusy) player.advance(1 / 64, FAST);
};
const start = (): Player => {
  const player = createPlayer(PLANT);
  player.setAnimated(false);
  player.step();
  settle(player);
  return player;
};
const goalOf = ({ record }: Player): number | null => record.state.controls.boron;
/** 欄で Enter を押した。打った数を、待たずに決める */
const enter = (player: Player, value: number): void => {
  player.adjust('boron', value, false);
  player.release('boron');
};

describe('ホウ素の目標の、決まっていない値（UI-16）', () => {
  it('打っている間は、いつまでも待つ。Enter ですぐ決まり、欄を離れると 0.3 秒後に決まる', () => {
    const player = start();
    for (const value of [7, 79, 790]) player.adjust('boron', value, true);
    for (let i = 0; i < 100; i += 1) player.advance(0.1, FAST);
    expect([player.draft?.key, player.draft?.value, goalOf(player), player.latest]).toEqual(['boron', 790, 800, 1]);
    enter(player, 790);
    expect([player.draft, goalOf(player), player.latest]).toEqual([null, 790, 2]);

    player.adjust('boron', 780, true);
    player.adjust('boron', 780, false);
    player.advance(KEY_SECONDS - 0.01, FAST);
    expect([player.draft?.value, goalOf(player)]).toEqual([780, 790]);
    player.advance(0.02, FAST);
    expect([player.draft, goalOf(player), player.latest]).toEqual([null, 780, 3]);
  });
  it('続けて押した ±10 は、1 件にまとまる。小数の目標でも、丸めない', () => {
    const player = start();
    player.control({ boron: 795.24 });
    for (const change of [-10, -10, 10, -10]) {
      player.adjust('boron', (player.draft?.value ?? goalOf(player)!) + change, false);
      player.advance(KEY_SECONDS / 2, FAST);
    }
    settle(player);
    expect([goalOf(player), player.latest]).toEqual([795.24 - 20, 3]);
  });
  it('いまの目標と同じ値は、記録にしない。だから、Enter の後に欄を離れても、2 回は決まらない', () => {
    const player = start();
    enter(player, 790);
    player.adjust('boron', 790, false);
    settle(player);
    expect(player.latest).toBe(2);
  });
  it('取り消すと、何も記録にしない。ほかのつまみの値は、取り消さない', () => {
    const player = start();
    player.adjust('boron', 790, true);
    player.forget('boron');
    expect([player.draft, player.isBusy]).toEqual([null, false]);
    player.adjust('load', 0.9, false);
    player.forget('boron');
    expect(player.draft).toMatchObject({ key: 'load', value: 0.9 });
    settle(player);
    expect([player.latest, player.record.state.controls]).toMatchObject([2, { load: 0.9, boron: 800 }]);
  });
  it.each<[string, (player: Player) => void, number, number]>([
    ['Step', (p) => p.step(), 790, 3],
    ['Step Back', (p) => p.stepBack(), 800, 1],
    ['ほかの操作', (p) => p.control({ load: 0.9 }), 790, 3],
    ['スクラム', (p) => p.control({ scram: true }), 790, 3],
    ['ほかのつまみ', (p) => p.adjust('load', 0.9, false), 790, 3],
    ['URL のコピー', (p) => p.present(() => undefined), 790, 2],
    ['Reset', (p) => p.reset(), 800, 0],
  ])('打っている途中に「%s」なら、つまみと同じ順で決まる', (_, go, goal, position) => {
    const player = start();
    player.adjust('boron', 790, true);
    go(player);
    settle(player);
    expect([goalOf(player), player.record.position, player.draft]).toEqual([goal, position, null]);
  });
  it('打っている途中でも、Run は続き、決まった値は、そこから効く', () => {
    const player = start();
    player.run();
    player.adjust('boron', 790, true);
    for (let i = 0; i < 64; i += 1) player.advance(1 / 64, FAST);
    expect([player.motion, player.draft?.value, goalOf(player)]).toEqual(['run', 790, 800]);
    enter(player, 790);
    expect([player.motion, goalOf(player), player.record.cause.kind]).toEqual(['run', 790, 'control']);
  });
  it('スクラムの後も変えられる。自動のスクラムでも、決まっていない値を取り消さない', () => {
    const player = createPlayer(plantOf('xenon-pit-1'));
    player.setAnimated(false);
    player.run();
    player.adjust('boron', 500, true);
    while (player.record.state.scram === null) player.advance(1 / 64, FAST);
    expect(player.draft).toMatchObject({ key: 'boron', value: 500 });
    enter(player, 500);
    expect([goalOf(player), player.record.state.scram?.reason]).toEqual([500, 'manual']);
  });
});

describe('計算の間に打った数（5.5、2RB-05）', () => {
  /** 10 分の計算を始めたところ。描画の時間は、足りない */
  const working = (): Player => {
    const player = start();
    player.setLength(600);
    player.step();
    expect([player.motion, player.working]).toEqual(['work', null]);
    return player;
  };
  const long = (player: Player): void => {
    player.advance(LONG_SECONDS, SLOW);
    expect(player.working).not.toBeNull();
  };
  it('計算が短く終われば、打っている途中の数は、そのまま待つ', () => {
    const player = working();
    player.adjust('boron', 79, true);
    expect(player.draft).toEqual({ key: 'boron', value: 79 });
    while (player.motion === 'work') player.advance(1 / 1024, FAST);
    player.advance(5, FAST);
    expect([player.draft?.value, goalOf(player), player.isBusy]).toEqual([79, 800, false]);
  });
  it('長くなったら、打っている途中の数は取り消す。「790」の途中の「79」は決まらない', () => {
    const player = working();
    player.adjust('boron', 7, true);
    player.adjust('boron', 79, true);
    long(player);
    expect(player.draft).toBeNull();
    settle(player);
    expect([goalOf(player), player.draft, player.latest]).toEqual([800, null, 2]);
  });
  it.each<[string, (player: Player) => void, number]>([
    ['Enter', (p) => (p.adjust('boron', 790, true), enter(p, 790)), 790],
    ['欄を離れた', (p) => (p.adjust('boron', 790, true), p.adjust('boron', 790, false)), 790],
    ['±10', (p) => p.adjust('boron', 810, false), 810],
  ])('長くなっても、%s 後の数は、計算の後に決まる', (_, go, goal) => {
    const player = working();
    go(player);
    long(player);
    settle(player);
    expect([goalOf(player), player.latest]).toEqual([goal, 3]);
  });
  it('待つ間に取り消した数は、決まらない。先に動かしたつまみの値は残る', () => {
    const player = working();
    player.adjust('load', 0.95, false);
    player.adjust('boron', 790, true);
    player.forget('boron');
    settle(player);
    expect([goalOf(player), player.record.state.controls.load]).toEqual([800, 0.95]);
    const cut = working();
    cut.adjust('load', 0.95, false);
    cut.adjust('boron', 79, true);
    long(cut);
    settle(cut);
    expect([goalOf(cut), cut.record.state.controls.load]).toEqual([800, 0.95]);
  });
  it('0.3 秒を過ぎても、その描画で終われば、押せないところは見せていないので、打っている数は残る（2E-02）', () => {
    for (const over of [-0.001, 0.001, 0.5]) {
      const player = working();
      player.advance(LONG_SECONDS - 0.02, SLOW);
      player.adjust('boron', 79, true);
      expect(player.working).toBeNull();
      player.advance(0.02 + over, FAST);
      expect([player.motion, player.working]).toEqual(['still', null]);
      for (let i = 0; i < 100; i += 1) player.advance(0.1, FAST);
      expect([over, player.draft?.value, goalOf(player), player.latest]).toEqual([over, 79, 800, 2]);
    }
  });
  it('続けて始まった次の計算で、押せないところを見せたら、取り消す（2E-02）', () => {
    const player = working();
    player.advance(LONG_SECONDS - 0.02, SLOW);
    player.step();
    player.adjust('boron', 79, true);
    player.advance(0.021, FAST); // 1 つ目が終わり、2 つ目が始まる
    expect([player.motion, player.working !== null, player.draft]).toEqual(['work', true, null]);
    settle(player);
    expect([goalOf(player), player.draft, player.latest]).toEqual([800, null, 3]);
  });
  it('長くなった後に打った数は、受け付けない', () => {
    const player = working();
    long(player);
    player.adjust('boron', 790, true);
    player.forget('boron');
    expect(player.draft).toBeNull();
    settle(player);
    expect(goalOf(player)).toBe(800);
  });
});
