import { type HistoryRecord, inspect, type Plant, type PlantOf, readRodControl, type State, type StateOf } from '../../engine';

// 波形に残す点（docs/architecture.md 5.8・7.8・9.8、AD-25）。
//
// 0.1 秒ごとの状態を受け取り、直線で結んでもほとんどずれない点だけを、記録そのものに結び付ける。

/** 波形に描く値。どちらの炉型にもあるもの */
const SHARED = ['power', 'neutron', 'electric', 'reactivity', 'fuel', 'pressure'] as const;
/** 加圧水型の値 */
export const QUANTITIES = [...SHARED, 'water'] as const;
/** キセノンとホウ素を計算する原子炉だけの値。ヨウ素とキセノンの量、棒を全部抜いたときの反応度（6.8） */
export const SLOW_QUANTITIES = ['iodine', 'xenon', 'rodsOut'] as const;
/** 起動の原子炉だけの値。核分裂の出力が、10 の何乗か（8.8） */
export const STARTUP_QUANTITIES = ['level'] as const;
/** 制御棒の自動の調整を計算する原子炉だけの値。目標の温度と、制御棒の位置（9.8） */
export const AUTO_QUANTITIES = ['goal', 'rod'] as const;
/** 沸騰水型の値。泡の割合と、再循環の流量（7.8） */
export const BWR_QUANTITIES = [...SHARED, 'void', 'flow'] as const;
export type Quantity = (typeof QUANTITIES)[number] | (typeof SLOW_QUANTITIES)[number] | (typeof STARTUP_QUANTITIES)[number] | (typeof AUTO_QUANTITIES)[number] | (typeof BWR_QUANTITIES)[number];
/** その原子炉の値 */
export const quantitiesOf = ({ type, slow, startup, rodControl }: Pick<Plant, 'type' | 'slow' | 'startup' | 'rodControl'>): readonly Quantity[] =>
  type === 'bwr' ? BWR_QUANTITIES : [...QUANTITIES, ...(slow === null ? [] : SLOW_QUANTITIES), ...(startup === null ? [] : STARTUP_QUANTITIES), ...(rodControl === null ? [] : AUTO_QUANTITIES)];
/** ある時刻（刻み）の値。熱出力・核分裂の出力・発電・流量は、定格を 1 とする。反応度と泡の割合と棒の位置は比、温度は K、圧力は Pa。ヨウ素とキセノンは、定格で釣り合った量を 1 とする。`level` は、核分裂の出力の、10 を底とする対数 */
export type Point = { readonly tick: number } & Readonly<Record<(typeof SHARED)[number], number>> & Partial<Readonly<Record<Quantity, number>>>;
/** その点の値。その原子炉に無い値を読まないこと */
export const valueAt = (point: Point, key: Quantity): number => point[key] as number;

/** 直線で結んだときに許すずれ。出力 0.05%、反応度 0.1 pcm、燃料 0.2 ℃、1 次系 0.02 ℃、圧力 0.002 MPa、ヨウ素とキセノンの量 0.001、泡の割合 0.02 ポイント、流量 0.05%、出力の対数 0.01（2.3%）、目標の温度 0.02 ℃、棒の位置 0.05 ポイント */
export const TOLERANCE: Readonly<Record<Quantity, number>> = { power: 0.0005, neutron: 0.0005, electric: 0.0005, reactivity: 0.000001, fuel: 0.2, water: 0.02, pressure: 2000, iodine: 0.001, xenon: 0.001, rodsOut: 0.000001, void: 0.0002, flow: 0.0005, level: 0.01, goal: 0.02, rod: 0.0005 };

/** 記録 1 件の線 */
export interface Line {
  /** 1 つ前の記録より後の点。時刻の順で、最後は、この記録の状態 */
  readonly points: readonly Point[];
  /** この区間での、反応度の図の棒の、大きさの最大 */
  readonly reach: number;
}

interface Sample {
  readonly point: Point;
  readonly reach: number;
}
function sampleOf(plant: Plant, state: State): Sample {
  const readings = inspect(plant, state);
  const { power, neutron, electric, reactivity: rho, fuel, pressure } = readings;
  const { rated } = plant;
  const shared = { tick: state.tick, power: power / rated.power, neutron, electric: electric / rated.electric, reactivity: rho.total, fuel, pressure };
  const reach = Math.max(...Object.values(rho).map(Math.abs)); // キセノンとホウ素は、計算しなければ 0
  if (readings.type === 'bwr') return { point: { ...shared, void: readings.void, flow: readings.flow }, reach };
  const { water, slow, rodsOut } = readings;
  const control = readRodControl(plant as PlantOf<'pwr'>, state as StateOf<'pwr'>);
  const point: Point = { ...shared, water, ...(plant.startup === null ? {} : { level: Math.log10(neutron) }), ...(control === null ? {} : { goal: control.goal, rod: state.rod }) };
  // 「全部抜くと」の棒は、計算する原子炉の図だけにある
  return slow === null ? { point, reach } : { point: { ...point, iodine: slow.iodine, xenon: slow.xenon, rodsOut }, reach: Math.max(reach, Math.abs(rodsOut)) };
}
export const pointOf = (plant: Plant, state: State): Point => sampleOf(plant, state).point;

/** 残した点から引ける線の、傾きの幅 */
interface Slopes {
  readonly low: number;
  readonly high: number;
}

/** 点を 1 つずつ受け取り、`keys` のどの値も、結んだ線が `TOLERANCE` より離れない点だけを残す。初めの点は、いつも残す */
function createThinner(keys: readonly Quantity[]): { readonly add: (point: Point) => void; readonly end: () => readonly Point[] } {
  const kept: Point[] = [];
  let last: Point | null = null;
  let slopes: Slopes[] = [];
  const open = (point: Point): void => {
    kept.push(point);
    slopes = keys.map(() => ({ low: -Infinity, high: Infinity }));
  };
  return {
    add(point) {
      if (last === null) open(point);
      else {
        const slope = (from: Point, key: Quantity, shift = 0): number => (valueAt(point, key) + shift - valueAt(from, key)) / (point.tick - from.tick);
        let anchor = kept.at(-1) as Point;
        if (keys.some((key, i) => slope(anchor, key) < (slopes[i] as Slopes).low || slope(anchor, key) > (slopes[i] as Slopes).high)) {
          open(last); // ここまでを 1 本にし、1 つ前の点から引き直す
          anchor = last;
        }
        slopes = slopes.map(({ low, high }, i) => {
          const key = keys[i] as Quantity;
          return { low: Math.max(low, slope(anchor, key, -TOLERANCE[key])), high: Math.min(high, slope(anchor, key, TOLERANCE[key])) };
        });
      }
      last = point;
    },
    end() {
      if (last !== null && last !== kept.at(-1)) kept.push(last);
      return kept;
    },
  };
}

export interface Lines {
  /** 計算の途中の状態を受け取る。区間の初めの状態から、時刻の順に渡す */
  add(state: State): void;
  /** 区間の記録が足された。受け取った点を、その記録に結び付ける */
  attach(record: HistoryRecord, oldest: number): void;
  /** 受け取った点を捨てる。計算を途中でやめたとき */
  drop(): void;
  of(record: HistoryRecord): Line;
}

export function createLines(plant: Plant): Lines {
  // 番号でなく、記録に結び付ける。過去位置で操作した後の新しい記録が、捨てた記録の線を使わないように（1A-07）
  const kept = new WeakMap<HistoryRecord, Line>();
  const keys = quantitiesOf(plant);
  let thinner = createThinner(keys);
  let reach = 0;
  const drop = (): void => {
    thinner = createThinner(keys);
    reach = 0;
  };
  return {
    add(state) {
      const sample = sampleOf(plant, state);
      thinner.add(sample.point);
      reach = Math.max(reach, sample.reach);
    },
    attach(record, oldest) {
      const [, ...points] = thinner.end(); // 初めの点は、1 つ前の記録の状態と同じ値
      // いちばん古い記録は「始まり」に作り替えられていて、戻れない区間の線を持たせない（1RA-04）
      if (points.length > 0 && record.position > oldest) kept.set(record, Object.freeze({ points: Object.freeze(points), reach }));
      drop();
    },
    drop,
    of(record) {
      const line = kept.get(record);
      if (line !== undefined) return line;
      const sample = sampleOf(plant, record.state);
      const single: Line = Object.freeze({ points: Object.freeze([sample.point]), reach: sample.reach });
      kept.set(record, single);
      return single;
    },
  };
}
