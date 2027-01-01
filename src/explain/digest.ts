import type { GlanceOf, Plant, PlantOf, Readings, ReadingsOf, ReactorType, StateOf, XenonRates } from '../engine';
import { joinClimbs, type StartupDigest, watchClimb } from './climb';
import { isRodStill, joinRods, type RodDigest, watchRods } from './rods';
import { joinShares, type VoidShares, watchVoids } from './voids';

// 区間の要約（docs/architecture.md 5.9）。すべての刻みを見て、熱出力の山と谷、そこまでとそこからの幅を覚える。
// 記録の値だけを比べると、途中の山や、反応度の符号の変わり目を見落とす（1B-02・1RB-01・1RB-05）。

/** 画面に書く桁（小数 n 桁。ふつうは 0.1）での値を、整数にしたもの。上がった・下がった・同じは、書いた数字どうしで決める（1RB-07）。丸め方は、書くとき（src/text/format.ts の `fixed`）と同じ */
export const written = (value: number, n: 1 | 2 | 3 = 1): number => Math.round(Number(value.toFixed(n)) * 10 ** n) || 0;
/** 起動の原子炉で、書いた数（8.8）。割合（%）は、1% より小さければ 2 桁、大きければ小数 1 桁。倍率は 3 桁。書くとき（src/text/format.ts の `smallPercent` と `multiple`）と同じ丸め方 */
export const writtenPercent = (value: number): number => {
  const near = Number(value.toPrecision(2));
  return near >= 1 ? Number(value.toFixed(1)) : near;
};
export const writtenTimes = (value: number): number => Number(value.toPrecision(3));

/** ある間の、熱出力（W）と反応度の幅 */
export interface Band {
  readonly low: number;
  readonly high: number;
  readonly lowReactivity: number;
  readonly highReactivity: number;
}
/** 熱出力の、山の頂上か谷の底 */
export interface Turn<T extends ReactorType = ReactorType> {
  readonly at: GlanceOf<T>;
  /** その時刻までと、その時刻からの幅 */
  readonly before: Band;
  readonly after: Band;
}
export interface Digest<T extends ReactorType = ReactorType> {
  readonly first: GlanceOf<T>;
  readonly last: GlanceOf<T>;
  readonly all: Band;
  readonly top: Turn<T>;
  readonly bottom: Turn<T>;
  /** 落ち着いた条件が、続いて当てはまり始めた時刻（刻み）。いま当てはまっていなければ null */
  readonly calm: number | null;
  /** キセノンの増減の 4 つの内訳の、この間の和（6.9）。量は、定格で釣り合ったときを 1 とする。計算しない原子炉では null */
  readonly flows: XenonRates | null;
  /** 泡の割合の動きの内訳（7.9）。加圧水型では null */
  readonly voids: VoidShares | null;
  /** 中性子の山と谷など（8.9）。起動の原子炉でなければ null */
  readonly startup: StartupDigest | null;
  /** 自動の調整が、制御棒をどう動かしたか（9.9）。計算しない原子炉では null */
  readonly rods: RodDigest | null;
}
/** `scale` 倍した `rates` を足す */
const addRates = (sum: XenonRates, rates: XenonRates, scale: number): XenonRates => ({
  fromIodine: sum.fromIodine + rates.fromIodine * scale,
  fromFission: sum.fromFission + rates.fromFission * scale,
  absorbed: sum.absorbed + rates.absorbed * scale,
  decayed: sum.decayed + rates.decayed * scale,
});
const NO_FLOWS: XenonRates = Object.freeze({ fromIodine: 0, fromFission: 0, absorbed: 0, decayed: 0 });

/** 熱のたまる所（加圧水型）。正なら、そこに毎秒たまっていく熱（W）、負なら減っていく熱 */
export interface Stores {
  readonly fuel: number;
  readonly water: number;
  readonly steamSide: number;
}
export const storesOf = ({ power, fuelToWater, waterToSteam, turbine, dump }: ReadingsOf<'pwr'>): Stores => ({
  fuel: power - fuelToWater,
  water: fuelToWater - waterToSteam,
  steamSide: waterToSteam - turbine - dump,
});

/** 熱のたまる所（沸騰水型）。蒸気が押し縮められると、熱は水へ移る */
export interface BwrStores {
  readonly fuel: number;
  readonly steam: number;
  readonly water: number;
}
export const bwrStoresOf = ({ power, fuelToWater, turbine, bypass, relief, steamToWater }: ReadingsOf<'bwr'>): BwrStores => ({
  fuel: power - fuelToWater,
  steam: fuelToWater - turbine - bypass - relief - steamToWater,
  water: steamToWater,
});

/** 「落ち着いている」の条件（1B-04・1RB-03、付録 D.1）。反応度の大きさ、熱の出入りの差（W）、続く長さ（秒） */
const CALM = { reactivity: 0.1e-5, heat: 0.5e6, seconds: 10 } as const;
/**
 * ボイド係数が正なら、いまの反応度と、いまの増え方が `seconds` 秒続いたときの反応度の、どちらも `reactivity` 未満のときだけ、落ち着いているとする（P69）。
 * ずれは、小さいうちから同じ割合で大きくなるので、大きさだけでは見つけられない。`noise` より小さいずれは、丸めの差とみなす
 */
const STEADY = { reactivity: 0.05e-5, seconds: 60, noise: 1e-15 } as const;
const isUnstable = (plant: Plant): boolean => plant.type === 'bwr' && plant.reactivity.void > 0;
/** まだ熱がたまるか減っていると書く大きさ（W）。落ち着いている条件の、裏返し */
export const NOTABLE_STORE = CALM.heat;
const isQuiet = (readings: Readings): boolean =>
  Math.abs(readings.reactivity.total) < CALM.reactivity && Object.values(readings.type === 'bwr' ? bwrStoresOf(readings) : storesOf(readings)).every((rate) => Math.abs(rate) < CALM.heat);
/** 流量・棒・手で決めた弁が、目標に着いているか（7.9）。加圧水型では、条件にしない */
function isArrived(state: StateOf<ReactorType>): boolean {
  if (state.type !== 'bwr') return true;
  const { rod, flow, valve, controls } = state;
  return rod === controls.rod && flow === controls.flow && (controls.valve === null || valve === controls.valve);
}
/** 落ち着いた条件が、十分に長く続いているか */
export const isCalm = ({ ticksPerSecond }: Pick<Plant, 'ticksPerSecond'>, { calm, last }: Pick<Digest, 'calm' | 'last'>): boolean => calm !== null && last.tick - calm >= CALM.seconds * ticksPerSecond;

const point = ({ power, reactivity: { total } }: GlanceOf<ReactorType>): Band => ({ low: power, high: power, lowReactivity: total, highReactivity: total });
const wider = (a: Band, b: Band): Band => ({
  low: Math.min(a.low, b.low),
  high: Math.max(a.high, b.high),
  lowReactivity: Math.min(a.lowReactivity, b.lowReactivity),
  highReactivity: Math.max(a.highReactivity, b.highReactivity),
});

/** 計算の途中を受け取って、要約を作る */
export interface Digester<T extends ReactorType = ReactorType> {
  /** 区間の初めと、すべての刻みで呼ぶ */
  tick(now: GlanceOf<T>): void;
  /** 区間の初め、0.1 秒の目盛り、終わりで呼ぶ */
  mark(state: StateOf<T>, readings: ReadingsOf<T>): void;
  /** まだ何も受け取っていなければ null */
  end(): Digest<T> | null;
}
/**
 * 状態 `from` からの区間の要約を始める。`calm` は、前の記録の要約から引き継ぐ。
 * 予定の操作が入る区間では引き継がない。何もしていない間だけを数えるため。
 */
export function createDigester<T extends ReactorType>(plant: PlantOf<T>, from: StateOf<T>, calm: number | null): Digester<T> {
  const { schedule, tickSeconds, slow } = plant;
  const due = schedule[from.applied];
  let since = due !== undefined && due.tick <= from.tick ? null : calm;
  const isWatched = isUnstable(plant);
  /** 前の目盛りの、時刻と反応度の大きさ。初めの目盛りでは、増え方を見ず、いまの大きさだけを見る */
  let before = { tick: -Infinity, offset: Infinity };
  let first: GlanceOf<T> | null = null;
  let last: GlanceOf<T> | null = null;
  let all: Band | null = null;
  let top: Turn<T> | null = null;
  let bottom: Turn<T> | null = null;
  let flows = slow && NO_FLOWS;
  let past: { readonly tick: number; readonly rates: XenonRates } | null = null;
  const voids = watchVoids<T>(plant);
  const climb = watchClimb<T>(plant);
  const rods = watchRods<T>(plant);
  const see = (turn: Turn<T> | null, isNew: boolean, now: GlanceOf<T>, here: Band, whole: Band): Turn<T> =>
    turn === null || isNew ? { at: now, before: whole, after: here } : { at: turn.at, before: turn.before, after: wider(turn.after, here) };
  return {
    tick(now) {
      const here = point(now);
      first ??= now;
      last = now;
      voids?.tick(now);
      climb?.tick(now);
      rods?.tick(now);
      all = all === null ? here : wider(all, here);
      top = see(top, top !== null && now.power > top.at.power, now, here, all);
      bottom = see(bottom, bottom !== null && now.power < bottom.at.power, now, here, all);
    },
    mark(state, readings) {
      const { tick } = state;
      const offset = Math.abs(readings.reactivity.total);
      const isLeaving = isWatched && offset > STEADY.noise && offset * Math.max(1, offset / before.offset) ** (STEADY.seconds / ((tick - before.tick) * tickSeconds)) >= STEADY.reactivity;
      before = { tick, offset };
      since = isQuiet(readings) && isArrived(state) && isRodStill(plant, state) && !isLeaving ? (since ?? tick) : null;
      if (flows === null || readings.type !== 'pwr' || readings.slow === null) return;
      const { rates } = readings.slow;
      // 前に見たときからの和。その間の速さは、まっすぐ変わったとみなす（台形）
      const half = past === null ? 0 : ((tick - past.tick) * tickSeconds) / 2;
      if (past !== null) flows = addRates(addRates(flows, past.rates, half), rates, half);
      past = { tick, rates };
    },
    end: () => (first === null || last === null || all === null || top === null || bottom === null ? null : Object.freeze({ first, last, all, top, bottom, calm: since, flows, voids: voids === null ? null : voids.end(), startup: climb === null ? null : climb.end(), rods: rods === null ? null : rods.end() })),
  };
}

/** 続いた 2 つの要約を、計算し直さずに 1 つにする。`Run` の間の解説で使う */
export function joinDigests<T extends ReactorType>(a: Digest<T>, b: Digest<T>): Digest<T> {
  const join = (x: Turn<T>, y: Turn<T>, isLater: boolean): Turn<T> => (isLater ? { ...y, before: wider(a.all, y.before) } : { ...x, after: wider(x.after, b.all) });
  return {
    first: a.first,
    last: b.last,
    all: wider(a.all, b.all),
    top: join(a.top, b.top, b.top.at.power > a.top.at.power),
    bottom: join(a.bottom, b.bottom, b.bottom.at.power < a.bottom.at.power),
    calm: b.calm,
    flows: a.flows && b.flows && addRates(a.flows, b.flows, 1),
    voids: a.voids && b.voids && joinShares(a.voids, b.voids),
    startup: a.startup && b.startup && joinClimbs(a.startup, b.startup),
    rods: a.rods && b.rods && joinRods(a.rods, b.rods),
  };
}
