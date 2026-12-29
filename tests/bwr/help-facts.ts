// 使い方の案内と README に書く、沸騰水型の 4 つの実験の事実（HLP-06）。どれも、製品の計算から求める。文と比べるのは tests/help.test.ts
import { expect } from 'vitest';
import { inspect } from '../../src/engine';
import type { BwrSampleId } from '../../src/samples';
import { plantOf, type Settings, usualOf } from '../../src/share/experiment';
import * as f from '../../src/text/format';
import { bwr, runTicks } from './helpers';

/** 見どころを見る長さ（秒）。どの実験も、ここまでに落ち着くか、スクラムする */
const SECONDS = 600;
const OPERATED_AT = 10;

/** 実験を、初めの 600 秒か、スクラムするまで動かす。山と底は、すべての刻みから探す */
function watch(id: BwrSampleId, changes: Partial<Settings> = {}, seconds = SECONDS) {
  const plant = plantOf(id, { ...usualOf(id), ...changes });
  if (plant.type !== 'bwr') throw new Error('沸騰水型ではない');
  const shareOf = (state: Parameters<typeof inspect<'bwr'>>[1]): number => inspect<'bwr'>(plant, state).power / plant.rated.power;
  let [top, bottom, last, fallen] = [0, Infinity, 0, 0];
  let first: ReturnType<typeof inspect<'bwr'>> | null = null;
  const { state, events } = runTicks(plant, seconds, (now, before) => {
    first ??= inspect<'bwr'>(plant, before);
    const share = shareOf(now);
    [top, bottom, last, fallen] = [Math.max(top, share), Math.min(bottom, share), share, Math.max(fallen, last - share)];
    return now.scram === null;
  });
  const end = inspect<'bwr'>(plant, state);
  // fallen は、1 刻みで下がった、いちばん大きい量
  return { plant, state, events, fallen, start: first!, end, share: f.percent(shareOf(state), 1), top: f.percent(top, 1), bottom: f.percent(bottom, 1) };
}
/** 操作から、できごとまでの秒 */
const after = (tick: number): string => (tick / 200 - OPERATED_AT).toFixed(2);

export function bwrFacts() {
  // 定格運転: 600 秒たっても、圧力も泡も反応度も、そのまま
  const steady = watch('bwr-steady-1');
  expect(steady.end).toStrictEqual(steady.start);
  expect(steady.end.reactivity.total).toBe(0);

  // 流量を下げる: 泡が増えて反応度が下がり、燃料が冷えて戻す。棒は動かない
  const flow = watch('bwr-flow-1');
  expect([flow.end.rod, flow.end.reactivity.rods]).toEqual([flow.start.rod, 0]);
  expect([flow.end.reactivity.void < 0, flow.end.reactivity.doppler > 0, f.pcm(flow.end.reactivity.total)]).toEqual([true, true, f.pcm(0)]);
  const arrived = flow.events.find(({ kind }) => kind === 'flow-arrived')!;
  // 10 分より先も、同じ高さのまま（「落ち着きます」「始めから 10 分までに」）
  expect(watch('bwr-flow-1', {}, 3600).share).toBe(flow.share);

  // 圧力の調整を止める: 圧力が上がり、泡が減り、反応度と出力が上がる
  const valve = watch('bwr-valve-1');
  expect([valve.end.pressure > valve.start.pressure, valve.end.void < valve.start.void, valve.end.reactivity.void > 0]).toEqual([true, true, true]);
  expect(valve.state.scram!.reason).toBe('high-pressure');

  // 正のボイド係数: 出力と泡が、一緒に増える
  const positive = watch('bwr-void-1');
  expect([positive.end.void > positive.start.void, positive.end.reactivity.void > 0, positive.state.scram!.reason]).toEqual([true, true, 'power']);
  // 操作の後、スクラムするまで、出力は一度も下がらない（「上がり続けて」）
  expect(positive.fallen).toBeLessThan(1e-9);
  const [negative, small] = [-100, 10].map((value) => watch('bwr-void-1', { void: value })) as [ReturnType<typeof watch>, ReturnType<typeof watch>];
  for (const { state } of [negative, small]) expect(state.scram).toBeNull();
  // +10 では、燃料が温まって下げるぶんのほうが、泡が増えて上げるぶんより大きい
  expect([small.end.reactivity.void > 0, -small.end.reactivity.doppler > small.end.reactivity.void]).toEqual([true, true]);
  // 棒を抜いても、流量を変えても、元の高さには戻らない
  for (const { share } of [flow, negative, small]) expect(share).not.toBe('100.0%');

  // 流量を増やすと、減らしたときの逆（「原子炉のことば」の「再循環の流量」）
  const faster = runTicks(bwr(['schedule', [{ at: 10, set: { flow: 102 } }]]), SECONDS).state;
  // 圧力の調整が無いとき。弁を 0.1% だけ絞って、そのままにすると、圧力と出力が、一緒に上がり続ける（動かした直後の揺れが済んだ、60 秒から見る）
  const holding = bwr(['schedule', [{ at: 10, set: { valve: 99.9, autoScram: false } }]]);
  const [held, later] = [60, 300].map((seconds) => inspect<'bwr'>(holding, runTicks(holding, seconds).state)) as [typeof steady.end, typeof steady.end];
  // スクラムの後、蒸気が定格の 25% を下回っている間だけ、タービンを通さず、復水器への弁を通る。その間は、発電が 0（3G-02）。
  // スクラムしてしばらくは、タービンを通る。10 分後は、崩壊熱がほとんど
  const routes = new Set<string>();
  const stopped = inspect<'bwr'>(
    valve.plant,
    runTicks(valve.plant, SECONDS, (now) => {
      if (now.scram === null) return true;
      const { turbine, bypass, electric } = inspect<'bwr'>(valve.plant, now);
      const isLow = turbine + bypass < 0.25 * valve.plant.rated.power;
      expect([turbine === 0, bypass > 0, electric === 0]).toEqual([isLow, isLow, isLow]);
      routes.add(isLow ? 'condenser' : 'turbine');
      return true;
    }).state,
  );
  expect([[...routes], stopped.turbine, stopped.decayPower / stopped.power > 0.99]).toEqual([['turbine', 'condenser'], 0, true]);
  // 熱出力の山は、スクラムの、3 秒前から直前までの間（「スクラムの少し前に」。3G-03）
  const peak = { tick: 0, share: 0 };
  runTicks(valve.plant, SECONDS, (now) => {
    const { power } = inspect<'bwr'>(valve.plant, now);
    if (power > peak.share) Object.assign(peak, { tick: now.tick, share: power });
    return now.scram === null;
  });
  const early = (valve.state.scram!.tick - peak.tick) / 200;
  expect([early > 1, early < 3]).toEqual([true, true]);

  /** 増えたか、減ったか。文の言葉を、これで選ぶ。`reactivity` は、泡のぶんの反応度 */
  const change = (from: typeof steady.end, to: typeof steady.end): { readonly void: boolean; readonly reactivity: boolean; readonly power: boolean } => {
    // どちらの向きにも、小さな誤差ではなく動いている
    const up = (pick: (now: typeof from) => number, least: number): boolean => {
      expect(Math.abs(pick(to) - pick(from))).toBeGreaterThan(least);
      return pick(to) > pick(from);
    };
    return { void: up((now) => now.void, 1e-4), reactivity: up((now) => now.reactivity.void, 1e-5), power: up((now) => now.power / steady.plant.rated.power, 1e-3) };
  };
  /** 圧力と弁の開きは、動かない実験があるので、別に求める */
  const isHigher = (from: typeof steady.end, to: typeof steady.end): { readonly pressure: boolean; readonly valve: boolean } => ({ pressure: to.pressure > from.pressure + 1e3, valve: to.valve > from.valve });
  /** 係数を +100 にして、同じ操作をした、動き始め。スクラムする前に見る（3G-01） */
  const upside = (id: BwrSampleId, seconds: number) => {
    const { state, start, end } = watch(id, { void: 100 }, seconds);
    expect(state.scram).toBeNull();
    return { ...change(start, end), ...isHigher(start, end) };
  };
  const ways = {
    reversed: { slower: upside('bwr-flow-1', 11), closed: upside('bwr-valve-1', 15) },
    slower: change(flow.start, flow.end),
    faster: change(steady.end, inspect<'bwr'>(steady.plant, faster)),
    closed: { ...change(valve.start, valve.end), ...isHigher(valve.start, valve.end) },
    held: { ...change(held, later), ...isHigher(held, later) },
    pulled: { ...change(negative.start, negative.end), ...isHigher(negative.start, negative.end) },
    positive: change(positive.start, positive.end),
  };

  return {
    ways,
    void: f.percent(steady.end.void, 1),
    bypass: f.percent(steady.plant.turbine.bypass / steady.plant.rated.power, 0),
    flow: { seconds: Math.round(arrived.tick / 200 - OPERATED_AT), low: flow.bottom, settled: flow.share, fuel: [f.celsius(flow.start.fuel, 1), f.celsius(flow.end.fuel, 1)], void: [f.percent(flow.start.void, 1), f.percent(flow.end.void, 1)] },
    valve: { top: valve.top, after: after(valve.state.scram!.tick), limit: f.pressure(valve.plant.trips.highPressure, 3) },
    positive: { after: after(positive.state.scram!.tick), limit: f.percent(positive.plant.trips.power, 1), negative: { top: negative.top, settled: negative.share }, small: small.share },
  };
}
export type BwrFacts = ReturnType<typeof bwrFacts>;
