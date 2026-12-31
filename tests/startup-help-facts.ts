// 使い方の案内と README に書く、起動の 2 つの実験の事実（HLP-07）。どれも、製品の計算と、画面と同じ書き方から求める。文と比べるのは tests/help.test.ts
import { expect } from 'vitest';
import { inspect, readStartup } from '../src/engine';
import { NEUTRON_SOURCE, rodShare, VOLUME_LIMIT } from '../src/engine/constants';
import { advance, type Change, initialState, type Plant, type State, withControls } from '../src/engine/pwr-only';
import { SAMPLES } from '../src/samples';
import { plantOf, type Settings, usualOf } from '../src/share/experiment';
import { firstLookOf } from '../src/share/look';
import { TEXTS, tellStory } from '../src/text';
import * as f from '../src/text/format';
import { createPlayer } from '../src/ui/model/player';
import { createTeller } from '../src/ui/model/teller';
import type { Player } from './pwr';
import type { StartupSampleId } from './helpers';

const playerOf = (id: StartupSampleId, changes: Partial<Settings> = {}): Player => {
  const player = createPlayer(plantOf(id, { ...usualOf(id), ...changes }));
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
const secondsOf = ({ record }: Player): number => record.state.tick / 200;
const read = ({ plant, record }: Player) => inspect<'pwr'>(plant, record.state);
const startupOf = ({ plant, record }: Player) => readStartup(plant, record.state)!;
const storyOf = (player: Player, language: 'ja' | 'en'): string => Object.values(tellStory(createTeller(player).story, TEXTS[language])).flat().join('');
/** 解説に出す、倍率（「1.90 倍」「28.4 million times」） */
const multipleOf = (player: Player, language: 'ja' | 'en' = 'ja'): string => {
  const { startup } = TEXTS[language];
  return startup.times(f.multiple(startupOf(player).times, startup.large).text);
};
/** 画面に出す、熱出力の割合 */
const powerOf = (player: Player): string => f.writerFor(player.plant).share(read(player).power / player.plant.rated.power);
/** 操作を入れて、`seconds` 秒進めた状態。範囲の端に着いたら、そこまで */
function operate(plant: Plant, from: State, change: Change, seconds: number): { readonly state: State; readonly end: string | null } {
  const result = withControls(plant, from, change);
  if (result.kind !== 'changed') throw new Error(result.kind);
  let { state } = result;
  const goal = state.tick + seconds * 200;
  while (state.tick < goal) {
    const next = advance(plant, state, 60);
    if (next.kind !== 'advanced') throw new Error(next.kind);
    ({ state } = next);
    const end = next.events.find(({ kind }) => kind === 'range-end');
    if (end) return { state, end: (end as { reason: string }).reason };
  }
  return { state, end: null };
}

/** 案内のとおり、「次のできごとまで」を 4 回押す */
function approachFacts() {
  const player = playerOf('startup-approach-1');
  const start = { ...read(player), ...startupOf(player), controls: player.record.state.controls };
  const stops: number[] = [];
  const settled: { readonly multiple: string; readonly guess: string; readonly times: number; readonly rho: number }[] = [];
  while (settled.length < player.plant.schedule.length) {
    act(player, (now) => now.nextEvent());
    stops.push(secondsOf(player));
    // どこでも、「落ち着いた」ところで止まる
    expect([secondsOf(player), startupOf(player).isSettled]).toEqual([secondsOf(player), true]);
    if (stops.length === 1) continue;
    const [ja, en] = (['ja', 'en'] as const).map((language) => storyOf(player, language));
    const guess = /臨界になる棒の位置は、([\d.]+%) という見込み/.exec(ja!)![1]!;
    expect(en).toContain(`critical with the rods at about ${guess}`);
    settled.push({ multiple: multipleOf(player), guess, times: startupOf(player).times, rho: read(player).reactivity.total });
  }
  const { schedule } = player.plant;
  expect(stops.slice(0, -1)).toEqual(schedule.map(({ tick }) => tick / 200));
  // 抜くたびに増える。熱は出ない
  for (const [i, { times }] of settled.entries()) expect(times).toBeGreaterThan(1.2 * (settled[i - 1]?.times ?? 1));
  expect(read(player).power / player.plant.rated.power).toBeLessThan(1e-8);
  // 落ち着く量は、反応度の大きさに反比例する（「反応度の大きさが半分になると、2 倍」）
  for (const { times, rho } of settled) expect((times * rho) / start.reactivity.total).toBeCloseTo(1, 2);

  // 棒が着いてから、落ち着くまで。臨界に近いほど長い
  const waits: number[] = [];
  let state = initialState(player.plant);
  let arrived = Number.NaN;
  while (state.tick < 910 * 200) {
    const next = advance(player.plant, state, 1);
    if (next.kind !== 'advanced') throw new Error(next.kind);
    ({ state } = next);
    for (const { kind, tick } of next.events) if (kind === 'rod-arrived') arrived = tick / 200;
    // 読み出しは重いので、0.1 秒おき
    if (Number.isFinite(arrived) && state.tick % 20 === 0 && readStartup(player.plant, state)!.isSettled) {
      waits.push(state.tick / 200 - arrived);
      arrived = Number.NaN;
    }
  }
  expect([waits.length, waits.every((wait, i) => wait > 1.2 * (waits[i - 1] ?? 1))]).toEqual([3, true]);

  // 源だけで、始めの量に釣り合っている。落ち着いた所より下から始めると、反応度が負のままでも増える
  expect([start.reactivity.total < 0, start.isSettled, start.neutron > 0]).toEqual([true, true, true]);
  const rising = operate(player.plant, state, { rod: 0.44 }, 60).state;
  expect([readStartup(player.plant, rising)!.stage, inspect(player.plant, rising).neutron > inspect(player.plant, state).neutron]).toEqual(['below', true]);
  // 落ち着いた所より上から始めると、減っていき、0 ではなく、源と釣り合う量で落ち着く
  const falling = operate(player.plant, state, { rod: 1 }, 3600).state;
  expect(readStartup(player.plant, falling)!.times).toBeCloseTo(1, 2);

  // スクラムすると、始めより停止用の棒の分だけ低くなる。その後は、制御棒を動かせない
  const scrammed = operate(player.plant, initialState(player.plant), { scram: true }, 60).state;
  const shut = inspect<'pwr'>(player.plant, scrammed).reactivity.total - start.reactivity.total;
  expect(Math.abs(shut * 1e5 + player.plant.definition.rods.scramWorth + start.reactivity.total * 1e5)).toBeLessThan(1);

  // 熱が出始める前に負荷をかけると、使う熱のほうが多い。冷えて、加圧器の水が、残り 1 m³ まで減ると終わる（P81、4G-02）
  const loaded = inspect<'pwr'>(player.plant, operate(player.plant, initialState(player.plant), { load: player.plant.startup!.loadMax }, 10).state);
  const cooled = operate(player.plant, initialState(player.plant), { load: player.plant.startup!.loadMax }, 600);
  expect([cooled.end, inspect<'pwr'>(player.plant, cooled.state).water < start.water - 5, inspect<'pwr'>(player.plant, cooled.state).pressurizerWater.toFixed(2)]).toEqual(['empty', true, VOLUME_LIMIT.toFixed(2)]);
  // 負荷が 0 なら、熱が出始めるまで、水の温度は動かない
  expect(Math.abs(read(player).water - start.water)).toBeLessThan(1e-3);

  // 始めの温度で臨界になる位置を、「定格運転」の値から計算する（P70）。冷えた分だけ増えた反応度を、制御棒で打ち消す位置
  const { core, rods: usual, start: rated } = SAMPLES['steady-1'];
  const hot = inspect<'pwr'>(plantOf('steady-1'), initialState(plantOf('steady-1')));
  const gained = core.doppler * (start.fuel - hot.fuel) + core.moderator * (start.water - hot.water);
  let [out, into] = [rated.rod / 100, 1];
  while (into - out > 1e-9) {
    const middle = (out + into) / 2;
    if (usual.worth * (rodShare(middle) - rodShare(rated.rod / 100)) < gained) out = middle;
    else into = middle;
  }

  const { definition } = player.plant;
  const { rods, start: begins } = definition;
  if (!('critical' in begins)) throw new Error('起動の定義ではない');
  return {
    presses: stops.length,
    schedule: definition.schedule.map(({ at, set }) => ({ at, rod: `${set.rod}%` })),
    multiples: settled.map(({ multiple }) => multiple),
    guesses: settled.map(({ guess }) => guess),
    critical: `${begins.critical}%`,
    calculated: `${(out * 100).toFixed(2)}%`,
    start: {
      reactivity: f.pcm(start.reactivity.total),
      share: f.writerFor(player.plant).share(start.power / player.plant.rated.power),
      temperature: [start.fuel, start.water].map((kelvins) => f.celsius(kelvins, 1)),
      pressure: f.pressure(start.pressure),
      rod: f.knobPercent(start.controls.rod!),
      load: f.knobPercent(start.controls.load),
    },
    loadMax: f.knobPercent(player.plant.startup!.loadMax),
    /** 停止用の棒の分（pcm） */
    shutdownRods: Math.round(rods.scramWorth + start.reactivity.total * 1e5),
    source: NEUTRON_SOURCE,
    look: firstLookOf(player.plant),
    /** 文に書く、向きと、入り切り */
    ways: {
      isAllIn: start.controls.rod === 1,
      /** 臨界に近づくと、1 を、源と釣り合うときの倍率で割った値が、0 に近づく。臨界（棒 42.6%）のすぐ手前まで */
      isInverseNearer: [0.6, 0.54, 0.5, 0.44, 0.43, 0.4261].map((rod) => 1 / readStartup(player.plant, { ...initialState(player.plant), rod })!.goal!).every((inverse, i, all) => inverse > 0 && inverse < (all[i - 1] ?? 1) && (i < all.length - 1 || inverse < 0.001)),
      isLoadMore: loaded.turbine > loaded.power,
      isShutdownIn: shut < 0,
      isRodRefused: withControls(player.plant, scrammed, { rod: 0.5 }).kind === 'refused',
    },
  };
}

/** 案内のとおり、10 分の `Step` で、1 時間後まで進める */
function criticalFacts() {
  const player = playerOf('startup-critical-1');
  const start = read(player);
  act(player, (now) => now.setLength(600));
  let presses = 0;
  let reached = Number.NaN;
  let begun = 0;
  let multipleAt = 0;
  const at = new Map<number, { readonly times: number; readonly tenfold: number | string | null; readonly power: string; readonly now: ReturnType<typeof read> }>();
  while (secondsOf(player) < 3600) {
    act(player, (now) => now.step());
    presses += 1;
    for (const { kind, tick } of player.record.events) if (kind === 'critical') [reached, begun, multipleAt] = [tick / 200, secondsOf(player), startupOf(player).times];
    at.set(secondsOf(player), { times: startupOf(player).times, tenfold: startupOf(player).tenfold, power: powerOf(player), now: read(player) });
  }
  // 臨界に届いたところで、区間が終わる
  expect(begun - reached).toBeGreaterThanOrEqual(0);
  expect(begun - reached).toBeLessThan(0.006);
  // 臨界に届いた瞬間の倍率は、源と釣り合う前の、決まった値。逆数は 0 にならない（4G-01）
  expect(multipleAt).toBeCloseTo(10.6, 1);
  const [ten, twenty, hour] = [600, 1200, 3600].map((seconds) => at.get(seconds)!) as [NonNullable<ReturnType<typeof at.get>>, NonNullable<ReturnType<typeof at.get>>, NonNullable<ReturnType<typeof at.get>>];
  // 10 分から 20 分までの、10 倍あたりの時間と、画面に出す、20 分の値。どちらも、分に丸めると同じ
  const measured = 600 / Math.log10(twenty.times / ten.times);
  const minutes = [measured, ten.tenfold as number, twenty.tenfold as number].map((seconds) => Math.round(seconds / 60));
  expect(new Set(minutes).size).toBe(1);
  // 20 分では、温度も反応度も、ほとんど動いていない（0.1 ℃ と 1% より小さい）
  expect(Math.max(twenty.now.fuel - start.fuel, twenty.now.water - start.water)).toBeLessThan(0.1);
  expect(twenty.now.reactivity.total / ten.now.reactivity.total).toBeGreaterThan(0.99);
  // 1 時間では、燃料と水が温まり、反応度は、ほとんど 0。熱は、すべて 2 次系の弁が逃がす
  expect([hour.now.fuel > start.fuel + 5, hour.now.water > start.water + 0.5, Math.abs(hour.now.reactivity.total) < 0.5e-5, hour.now.turbine, Math.abs(hour.now.dump / hour.now.power - 1) < 1e-3]).toEqual([true, true, true, 0, true]);
  const { plant } = player;
  const { rod } = player.record.state;
  let { state } = player.record;
  // 「ほぼ落ち着きます」: その後の 1 時間でも、書いた数は変わらない
  const later = operate(plant, state, { autoScram: false }, 3600).state;
  expect(f.writerFor(plant).share(inspect(plant, later).power / plant.rated.power)).toBe(hour.power);
  const loads = [0.05, 0.1].map((load) => {
    const result = operate(plant, state, { load }, 1800);
    ({ state } = result);
    expect([result.end, state.rod, state.scram]).toEqual([null, rod, null]);
    return { load: f.knobPercent(load), power: f.writerFor(plant).share(inspect(plant, state).power / plant.rated.power) };
  });

  // 2 つの係数を 0 にすると、増えるのが止まらず、起動の条件でスクラムする
  const free = playerOf('startup-critical-1', { doppler: 0, moderator: 0 });
  act(free, (now) => now.setLength(600));
  let isRising = true;
  for (let count = 0; free.record.state.scram === null; count += 1) {
    if (count > 10) throw new Error('スクラムしない');
    const { neutron } = read(free);
    act(free, (now) => now.step());
    isRising &&= read(free).neutron > neutron;
  }
  expect(free.record.state.scram.reason).toBe('startup-power');
  return {
    presses,
    rod: `${plant.definition.schedule[0]!.set.rod}%`,
    at: plant.definition.schedule[0]!.at,
    reachedMinutes: Math.round(reached / 60),
    minutes: minutes[0]!,
    early: twenty.power,
    multiple: { ja: multipleOf(player), en: multipleOf(player, 'en') },
    power: hour.power,
    isWarmer: hour.now.fuel > start.fuel,
    isLower: hour.now.reactivity.total < twenty.now.reactivity.total,
    loads,
    free: { isRising, minutes: Math.round(free.record.state.scram.tick / 200 / 60), limit: f.percent(plant.trips.startupPower!, 1) },
  };
}

export const startupFacts = () => ({ approach: approachFacts(), critical: criticalFacts() });
export type StartupFacts = ReturnType<typeof startupFacts>;
