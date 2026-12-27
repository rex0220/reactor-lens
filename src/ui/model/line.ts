import { type HistoryRecord, inspect, type Plant, type State } from '../../engine';

// 波形に残す点（docs/architecture.md 5.8、AD-25）。
//
// 0.1 秒ごとの状態を受け取り、直線で結んでもほとんどずれない点だけを、記録そのものに結び付ける。

/** 波形に描く値 */
export const QUANTITIES = ['power', 'neutron', 'electric', 'reactivity', 'fuel', 'water', 'pressure'] as const;
export type Quantity = (typeof QUANTITIES)[number];
/** ある時刻（刻み）の値。熱出力・核分裂の出力・発電は、定格を 1 とする。反応度は比、温度は K、圧力は Pa */
export type Point = { readonly tick: number } & Readonly<Record<Quantity, number>>;

/** 直線で結んだときに許すずれ。出力 0.05%、反応度 0.1 pcm、燃料 0.2 ℃、1 次系 0.02 ℃、圧力 0.002 MPa */
export const TOLERANCE: Readonly<Record<Quantity, number>> = { power: 0.0005, neutron: 0.0005, electric: 0.0005, reactivity: 0.000001, fuel: 0.2, water: 0.02, pressure: 2000 };

/** 記録 1 件の線 */
export interface Line {
  /** 1 つ前の記録より後の点。時刻の順で、最後は、この記録の状態 */
  readonly points: readonly Point[];
  /** この区間での、反応度の内訳と合計の、大きさの最大 */
  readonly reach: number;
}

interface Sample {
  readonly point: Point;
  readonly reach: number;
}
function sampleOf(plant: Plant, state: State): Sample {
  const { power, neutron, electric, reactivity: rho, fuel, water, pressure } = inspect(plant, state);
  const { rated } = plant;
  return {
    point: { tick: state.tick, power: power / rated.power, neutron, electric: electric / rated.electric, reactivity: rho.total, fuel, water, pressure },
    reach: Math.max(Math.abs(rho.rods), Math.abs(rho.doppler), Math.abs(rho.moderator), Math.abs(rho.total)),
  };
}
export const pointOf = (plant: Plant, state: State): Point => sampleOf(plant, state).point;

/** 残した点から引ける線の、傾きの幅 */
interface Slopes {
  readonly low: number;
  readonly high: number;
}

/** 点を 1 つずつ受け取り、結んだ線が `TOLERANCE` より離れない点だけを残す。初めの点は、いつも残す */
function createThinner(): { readonly add: (point: Point) => void; readonly end: () => readonly Point[] } {
  const kept: Point[] = [];
  let last: Point | null = null;
  let slopes: Slopes[] = [];
  const open = (point: Point): void => {
    kept.push(point);
    slopes = QUANTITIES.map(() => ({ low: -Infinity, high: Infinity }));
  };
  return {
    add(point) {
      if (last === null) open(point);
      else {
        const slope = (from: Point, key: Quantity, shift = 0): number => (point[key] + shift - from[key]) / (point.tick - from.tick);
        let anchor = kept.at(-1) as Point;
        if (QUANTITIES.some((key, i) => slope(anchor, key) < (slopes[i] as Slopes).low || slope(anchor, key) > (slopes[i] as Slopes).high)) {
          open(last); // ここまでを 1 本にし、1 つ前の点から引き直す
          anchor = last;
        }
        slopes = slopes.map(({ low, high }, i) => {
          const key = QUANTITIES[i] as Quantity;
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
  let thinner = createThinner();
  let reach = 0;
  const drop = (): void => {
    thinner = createThinner();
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
