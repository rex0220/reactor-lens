// 使い方の案内と README に書く、制御棒の自動の調整の 2 つの実験の事実（HLP-08）。どれも、製品の計算と、画面と同じ書き方から求める。文と比べるのは tests/help.test.ts
import { expect } from 'vitest';
import { inspect, readRodControl } from '../src/engine';
import { AUTO_LOAD_RANGE } from '../src/engine/constants';
import { initialState, type Plant, type Readings, type State } from '../src/engine/pwr-only';
import { SAMPLES } from '../src/samples';
import { plantOf, type Settings, usualOf } from '../src/share/experiment';
import { firstLookOf } from '../src/share/look';
import * as f from '../src/text/format';
import { createPlayer } from '../src/ui/model/player';
import { autoCaseJson } from './checks/auto-outcomes';
import { type AutoSampleId, plantOf as plantFrom } from './helpers';
import { quickly } from './jump';
import type { Player } from './pwr';
import { runTicks } from './run';

const playerOf = (id: AutoSampleId, changes: Partial<Settings> = {}): Player => {
  const made = plantOf(id, { ...usualOf(id), ...changes });
  // 1 日進める実験の刻みは、0.1 秒にする。文に書く桁まで製品の刻みと同じことは、auto-samples.test.ts の値で確かめている。6 時間後の棒の位置だけは、桁が違うので、製品の刻みで求める
  const player = createPlayer(id === 'auto-night-1' ? quickly(made) : made);
  player.setAnimated(false);
  return player;
};
/** 動かして、終わるまで計算する */
const act = (player: Player, go: (player: Player) => void): Player => {
  go(player);
  for (let count = 0; player.isBusy; count += 1) {
    if (count > 100_000) throw new Error('終わらない');
    player.advance(0.05, () => true);
  }
  return player;
};
const secondsOf = ({ plant, record }: Player): number => record.state.tick / plant.ticksPerSecond;
const read = ({ plant, record }: Player): Readings => inspect<'pwr'>(plant, record.state);
const controlOf = ({ plant, record }: Player) => readRodControl(plant, record.state)!;
const powerOf = (player: Player): string => f.percent(read(player).power / player.plant.rated.power, 1);
const rodOf = ({ record }: Player): string => f.percent(record.state.rod, 1);
/** 水の温度と目標の差が `least` ℃ より大きいのに、それと逆の向きへ棒が動く刻みがあるか。熱ければ入れ、冷たければ抜くのが、ふつうの向き（P121） */
const movesAgainst = (plant: Plant, seconds: number, least: number): boolean => {
  let found = false;
  runTicks(plant, seconds, (now) => {
    const { way, error } = readRodControl(plant, now)!;
    found ||= way * error < -least;
    return !found;
  });
  return found;
};

/** 案内のとおり、10 分の `Step` を 2 回押して、10 分まで進める。自動の調整を切って、始めからやり直し、同じ時刻まで進める（P114） */
function stepFacts() {
  const tenMinutes = (player: Player): Player => {
    act(player, (now) => now.setLength(600));
    for (const at of [10, 600]) expect(secondsOf(act(player, (now) => now.step()))).toBe(at);
    return player;
  };
  const player = playerOf('auto-step-1');
  const { plant } = player;
  expect([player.record.state.controls.rod, firstLookOf(plant)]).toEqual([null, expect.objectContaining({ wave: 'rods', span: 600 })]);
  const rods = [rodOf(player), rodOf(tenMinutes(player))];
  const [now, control] = [read(player), controlOf(player)];
  const off = tenMinutes(playerOf('auto-step-1', { rodAuto: false }));
  // 落ち着いている。その後の 50 分でも、書いた数は変わらない
  const later = read(act(act(player, (each) => each.setLength(3600)), (each) => each.step()));
  expect([secondsOf(player), f.percent(later.power / plant.rated.power, 1), f.celsius(later.water, 1)]).toEqual([3600, f.percent(now.power / plant.rated.power, 1), f.celsius(now.water, 1)]);

  // 2 つの係数を 0 にする。自動の調整があれば、向きを変え続けて、負荷の近くにとどまる。無ければ、出力は下がらない
  const flat = playerOf('auto-step-1', { doppler: 0, moderator: 0 }).plant;
  let [low, high, turns, way] = [1, 0, 0, 0];
  const swings = runTicks(flat, 3600, (state) => {
    if (state.tick < 600 * flat.ticksPerSecond) return;
    [low, high] = [Math.min(low, state.neutron), Math.max(high, state.neutron)];
    const next = state.rodControl!.way;
    if (next !== 0 && next !== way) [turns, way] = [turns + 1, next];
  });
  expect([swings.state.scram, turns > 20]).toEqual([null, true]);
  const free = tenMinutes(playerOf('auto-step-1', { doppler: 0, moderator: 0, rodAuto: false }));
  return {
    at: plant.definition.schedule[0]!.at,
    load: `${plant.definition.schedule[0]!.set.load}%`,
    rods: rods as [string, string],
    power: powerOf(player),
    water: f.celsius(now.water, 1),
    goal: f.celsius(control.goal, 1),
    off: { power: powerOf(off), water: f.celsius(read(off).water, 1), isHotter: read(off).water > initialState(plant).water + 1 },
    flat: { low: low * 100, high: high * 100, free: powerOf(free) },
  };
}

/** 案内のとおり、「次のできごとまで」を 4 回押して、24 時間まで進める */
function nightFacts() {
  const HOUR = 3600;
  const player = playerOf('auto-night-1');
  const { plant } = player;
  expect([player.record.state.controls.rod, firstLookOf(plant)]).toEqual([null, expect.objectContaining({ wave: 'rods', span: 86_400 })]);
  const stops: number[] = [];
  while (secondsOf(player) < 24 * HOUR) {
    act(player, (now) => now.nextEvent());
    stops.push(secondsOf(player));
  }
  const { schedule } = plant.definition;
  const [down, up] = schedule as [(typeof schedule)[number], (typeof schedule)[number]];
  // 下げる直前、戻す直前、抜ききった所、24 時間
  expect([stops.length, stops[0], stops[1], stops[3]]).toEqual([4, down.at, up.at, 24 * HOUR]);

  /** 始めから、1 刻みずつ。`goal` は目標、`lack` は、タービンが使える熱の足りない大きさ */
  const watch = (from: Plant, seconds: number) => {
    const at = new Map<number, { readonly rod: number; readonly xenon: number }>();
    let [lacking, most, low, high, gap, least] = [0, 0, Infinity, 0, 0, 1];
    let [isCold, isMorning, isAgainst] = [true, true, false];
    const { state } = runTicks(from, seconds, (now: State) => {
      const { lack, error, way } = readRodControl(from, now)!;
      isAgainst ||= way * error < 0;
      if (lack > 0) {
        lacking += 1;
        isCold &&= error < 0;
        isMorning &&= now.tick > up.at * from.ticksPerSecond;
      }
      if (now.tick % (600 * from.ticksPerSecond) === 0) at.set(now.tick / from.ticksPerSecond, { rod: now.rod, xenon: now.slow!.xenon });
      [most, low, high, gap, least] = [Math.max(most, lack), Math.min(low, now.water), Math.max(high, now.water), Math.min(gap, error), Math.min(least, now.rod)];
    });
    return { at, state, least, lacking, minutes: lacking / from.ticksPerSecond / 60, most: f.percent(most, 1), low: f.celsius(low, 1), high: f.celsius(high, 1), gap, isCold, isMorning, isAgainst };
  };
  const day = watch(plant, 24 * HOUR);
  const at = (hours: number): { readonly rod: number; readonly xenon: number } => day.at.get(hours * HOUR)!;
  const six = f.percent(runTicks(plantOf('auto-night-1'), 6 * HOUR).state.rod, 1);
  // 夜の間は抜けていき、抜ききってからは、また入る。6 時間後の位置は、刻みで 0.5 ポイントまで違う（9.7）
  expect([at(1).rod > at(3).rod, at(3).rod > at(6).rod, at(9).rod, at(10).rod > 0.1, at(16).rod > at(10).rod]).toEqual([true, true, 0, true, true]);
  expect(Math.abs(at(6).rod - Number.parseFloat(six) / 100)).toBeLessThan(0.005);

  // 3 時間後に、ホウ素を薄める。案内のとおり、1 時間の `Step` で進める
  const boron = playerOf('auto-night-1');
  act(boron, (now) => now.setLength(3600));
  while (secondsOf(boron) < 3 * HOUR) act(boron, (now) => now.step());
  expect(secondsOf(boron)).toBe(3 * HOUR);
  const ppm = 740;
  act(boron, (now) => now.control({ boron: ppm }));
  while (secondsOf(boron) < 24 * HOUR) act(boron, (now) => now.step());
  // 負荷に届いているか、抜ききらないかは、区間の終わりだけでなく、すべての刻みで見る（付録 B.27 の 5G-03）。同じ操作を予定に書いた定義で計算し、終わりが同じになることも確かめる
  const diluted = watch(quickly(plantFrom(autoCaseJson('夜に下げて、朝に戻す、3 時間後に 740 ppm', null))), 24 * HOUR);
  expect([diluted.state.rod, diluted.state.water, diluted.state.slow!.boron]).toEqual([boron.record.state.rod, boron.record.state.water, ppm]);
  const off = watch(playerOf('auto-night-1', { rodAuto: false }).plant, 24 * HOUR);
  return {
    presses: stops.length,
    loads: [down, up].map(({ set }) => `${set.load}%`) as [string, string],
    at: down.at,
    hours: up.at / HOUR,
    rate: `${plant.definition.secondary.loadRamp}%`,
    limitMinutes: Math.round((stops[2]! - up.at) / 60),
    early: f.percent(at(1 / 6).rod, 1),
    six,
    gap: f.fixed(-day.gap, 1),
    lack: { minutes: Math.round(day.minutes), most: day.most },
    boron: { ppm, isAllOut: diluted.least === 0, isShort: diluted.lacking > 0 },
    off: { low: off.low, high: off.high },
    /** キセノンが、抜けていく間は増え、また入る間は減る。熱が足りないのは、朝に戻し始めた後の、水が目標より冷たい間だけ。棒は、水が熱ければ入れ、冷たければ抜く */
    ways: { isRising: at(6).xenon > at(1).xenon, isFalling: at(16).xenon < at(9).xenon, isShortWhenCold: day.isCold, isShortInMorning: day.isMorning, isAgainst: day.isAgainst },
  };
}

/** 決まりの数と、範囲 */
function ruleFacts() {
  const { plant } = playerOf('auto-step-1');
  const state = initialState(plant);
  const goals = [0, 1].map((load) => f.celsius(readRodControl(plant, { ...state, load })!.goal, 1));
  const rodControl = plant.definition.rodControl!;
  /** 水だけを、目標から `gap` ℃ 離したときの、動かす向きと速さ */
  const drive = (gap: number): { readonly way: number; readonly rate: number } => readRodControl(plant, { ...state, water: state.water + gap })!;
  const [hot, hotter, cold] = [drive(1), drive(3), drive(-1)];
  // 負荷を下げて 0.5 秒。食い違いは、もう変わっていて、水は、まだほとんど動いていない
  const early = runTicks(plant, 10.5).state;
  const moved = readRodControl(plant, early)!;
  // 係数を 0 にしたときと、負荷を 15% まで下げたときは、温度の差と逆の向きにも動く（P121）
  const swinging = playerOf('auto-step-1', { doppler: 0, moderator: 0 }).plant;
  const dropped = plantFrom({ ...structuredClone(SAMPLES['auto-step-1']), schedule: [{ at: 10, set: { load: AUTO_LOAD_RANGE.min } }] });
  // 落ち着いた所でも、目標とぴったり同じではない
  const end = readRodControl(plant, runTicks(plant, 600).state)!;
  return {
    goals: goals as [string, string],
    start: `${rodControl.start} ℃`,
    stop: `${rodControl.stop} ℃`,
    load: AUTO_LOAD_RANGE,
    steps: [rodControl.slowest, rodControl.fastest] as const,
    stroke: plant.definition.rods.strokeTime,
    ways: {
      isInWhenHot: hot.way === 1,
      isOutWhenCold: cold.way === -1,
      isGapFirst: moved.lead > 0.5 && Math.abs(early.water - state.water) < 0.05,
      isFasterWhenLarge: hotter.rate > hot.rate,
      isStill: end.way === 0 && Math.abs(end.error) > 0.1,
      isAgainst: { usually: movesAgainst(plant, 600, 0), swinging: movesAgainst(swinging, 600, 1), dropped: movesAgainst(dropped, 600, 1) },
    },
  };
}

export const autoFacts = () => ({ step: stepFacts(), night: nightFacts(), rule: ruleFacts() });
export type AutoFacts = ReturnType<typeof autoFacts>;
