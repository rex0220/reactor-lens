import { inspect, type PlantOf, type StateOf } from '../../engine';
import { fuelColor, waterColor } from './plant';

// 沸騰水型の系統図の形（docs/architecture.md 7.8）。文字の大きさ、流れの印、水と燃料の色は、加圧水型（plant.ts）と同じ。

type Plant = PlantOf<'bwr'>;
type State = StateOf<'bwr'>;

/** 炉心の場所（図の目盛り） */
export const BWR_CORE = { left: 142, top: 190, width: 96, height: 96 } as const;

/** 泡の升の、縦と横の数 */
const CELLS = 10;
/** 升の 1 辺（図の目盛り） */
const CELL = BWR_CORE.width / CELLS;
/** 1 つの丸が、升に占めてよい割合。升に内接する円より、わずかに小さい */
const MOST = (Math.PI / 4) * 0.98;
/** いちばん上の段と、いちばん下の段の、大きさの重み */
const [TOP, BOTTOM] = [1.6, 0.4];
/** 升の中での、丸の中心のずれ（−1〜1）。格子に見えないように、升ごとに決めておく */
const scatter = (n: number): number => (((n * n * 37 + n * 101 + 17) % 997) / 997) * 2 - 1;

/** 泡の丸。中心は小数 2 桁、半径は小数 3 桁に丸めてある */
export interface Bubble {
  readonly x: number;
  readonly y: number;
  readonly r: number;
}
/**
 * 泡の割合 `share` を、丸の大きさで表す（P63）。面積の合計 ÷ 炉心の面積が、泡の割合になる。
 * 上の段ほど大きくし、升からはみ出す分は、空きのある段へ、空きに比例して配る。どの升も一杯になったら（76.97%）、そこで止める。
 */
export function bubblesFor(share: number): readonly Bubble[] {
  const wanted = Array.from({ length: CELLS }, (_, row) => (TOP + ((BOTTOM - TOP) * row) / (CELLS - 1)) * share);
  const kept = wanted.map((each) => Math.min(each, MOST));
  const room = kept.reduce((sum, each) => sum + MOST - each, 0);
  // 空きに比例して配るので、もらった段は、一杯を超えない
  const given = room === 0 ? 0 : Math.min(wanted.reduce((sum, each, row) => sum + each - (kept[row] as number), 0) / room, 1);
  const rows = kept.map((each) => each + (MOST - each) * given);
  return rows.flatMap((each, row) => {
    const radius = CELL * Math.sqrt(each / Math.PI);
    const slack = CELL / 2 - radius;
    return Array.from({ length: CELLS }, (_, column) => {
      const n = row * CELLS + column;
      const [x, y] = [BWR_CORE.left + CELL * (column + 0.5) + slack * scatter(n), BWR_CORE.top + CELL * (row + 0.5) + slack * scatter(n + 500)];
      return { x: Number(x.toFixed(2)), y: Number(y.toFixed(2)), r: Number(radius.toFixed(3)) };
    });
  });
}

/** 流れの大きさ。定格を 1 とする。蒸気と給水は、運ぶ熱で表す */
export interface BwrFlows {
  readonly recirculation: number;
  /** タービンの弁を通った蒸気のうち、タービンへ行くものと、復水器への弁へ行くもの */
  readonly turbine: number;
  readonly bypass: number;
  readonly relief: number;
}
export function bwrFlowsOf(plant: Plant, state: State): BwrFlows {
  const { flow, turbine, bypass, relief } = inspect(plant, state);
  const { power } = plant.rated;
  return { recirculation: flow, turbine: turbine / power, bypass: bypass / power, relief: relief / power };
}

/** 図に描く値 */
export interface BwrDrawing {
  /** 棒の位置。0 が全部抜いた位置、1 が全部入れた位置 */
  readonly rod: number;
  readonly fuel: string;
  readonly glow: number;
  /** 水と蒸気の色。どちらも沸点なので、同じ */
  readonly water: string;
  readonly bubbles: readonly Bubble[];
  /** タービンの弁の開きと、弁を全部開いたときに対する割合 */
  readonly valve: number;
  readonly gap: number;
  /** 圧力の調整が切れていて、手で決めた開きか */
  readonly isFixed: boolean;
  /** 逃がし弁の開き。全部開いたときを 1 とする。蒸気の量ではない（3B-09） */
  readonly relief: number;
  readonly flows: BwrFlows;
}
export function bwrDrawingOf(plant: Plant, state: State): BwrDrawing {
  const { fuel, neutron, boilingPoint, relief, rod, valve, void: share } = inspect(plant, state);
  return {
    rod,
    fuel: fuelColor(fuel),
    glow: Math.min(neutron, 1),
    water: waterColor(boilingPoint),
    bubbles: bubblesFor(share),
    valve,
    gap: Math.min(valve / plant.turbine.valveMax, 1),
    isFixed: state.controls.valve !== null,
    relief: relief / plant.vessel.reliefFlow,
    flows: bwrFlowsOf(plant, state),
  };
}
