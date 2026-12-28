import { inspect, type Plant, rodShare, type State } from '../../engine/pwr-only';

// 系統図の形（docs/architecture.md 5.7）。部品の形と大きさ、印の速さは模式で、位置と色と長さだけを、計算の値で決める。

/** 1 次系と 2 次系を、左右に並べる形と、上下に並べる形 */
export type Shape = 'wide' | 'tall';
export const SHAPES: Readonly<Record<Shape, { readonly width: number; readonly height: number }>> = {
  wide: { width: 802, height: 396 },
  tall: { width: 518, height: 682 },
};
/** 図の中の文字の大きさ。ページの文字を 1 とする。ふつうの設定（16 ピクセル）で、画面の上で 12 ピクセルになる */
const TEXT_SHARE = 0.75;
/** 文字の大きさの下限（図の目盛り） */
const LEAST_TEXT = 12;
/** 名前を書ける大きさと、数値を書ける大きさの上限。超えたら省く。ページの文字を大きくした狭い窓では、数値どうしも重なるため */
const LARGEST_NAMED = 20;
const LARGEST_TEXT: Readonly<Record<Shape, number>> = { wide: 38, tall: 34 };

export interface Frame {
  readonly shape: Shape;
  /** 文字の大きさ（図の目盛り） */
  readonly text: number;
  /** 名前を省くか */
  readonly isShort: boolean;
  /** 文字を何も出さないか。小さい図か、文字が図より大きすぎるとき。値は、計測と値の欄で見られる */
  readonly isBare: boolean;
  readonly viewBox: string;
}

/** 欄に合わせた並びと大きさ。大きく描けるほうを選ぶ。`rootText` は、ページの文字の大きさ（ピクセル） */
export function frameFor({ width, height }: { readonly width: number; readonly height: number }, isSmall: boolean, rootText = 16): Frame {
  const fit = (shape: Shape): number => Math.min(width / SHAPES[shape].width, height / SHAPES[shape].height);
  const shape = fit('tall') > fit('wide') ? 'tall' : 'wide';
  const scale = fit(shape);
  const text = Math.max((TEXT_SHARE * rootText) / scale, LEAST_TEXT);
  const isShort = text > LARGEST_NAMED;
  const [w, h] = [width / scale, height / scale];
  const { width: own, height: ownHeight } = SHAPES[shape];
  const left = isSmall ? 0 : isShort ? 26 : 12; // 左の端の数値は、左へ伸びる
  return {
    shape,
    text,
    isShort,
    isBare: isSmall || text > LARGEST_TEXT[shape],
    viewBox: `${-left - (w - own) / 2} ${-(h - ownHeight) / 2} ${w} ${h}`,
  };
}

/** 反応度の割合 `share` が入る、棒の位置。効き目の式（`rodShare`）を逆に解く。0 が全部抜いた位置、1 が全部入れた位置 */
export function insertionFor(share: number): number {
  if (share <= 0) return 0;
  if (share >= 1) return 1;
  let [low, high] = [0, 1];
  for (let i = 0; i < 40; i += 1) {
    const middle = (low + high) / 2;
    if (rodShare(middle) < share) low = middle;
    else high = middle;
  }
  return (low + high) / 2;
}

const BLUE = [47, 120, 184] as const;
const RED = [224, 96, 74] as const;
/** 青から赤までの色。範囲の外は、端の色 */
function between(kelvin: number, low: number, high: number): string {
  const share = Math.min(Math.max((kelvin - 273.15 - low) / (high - low), 0), 1);
  return `rgb(${BLUE.map((from, i) => Math.round(from + ((RED[i] as number) - from) * share)).join(' ')})`;
}
/** 水と蒸気の色。1 次系も 2 次系も同じ目盛りにする。別々にすると、同じ色が違う温度になる */
export const waterColor = (kelvin: number): string => between(kelvin, 275, 345);
export const fuelColor = (kelvin: number): string => between(kelvin, 300, 1000);

/** 流れの印の間隔。印は、この長さごとに 1 つ並ぶ */
export const PITCH = 44;
/** 定格の流れの印の長さと、頭打ちにする長さ。隣の印とつながると、流れに見えない */
const RATED_DASH = 21;
const LONGEST_DASH = 36;
/** 流れの大きさ `flow`（定格を 1 とする）に比例した、印の長さ。下駄を履かせると、少ない流れを多く見せる（1D-02） */
export const dashFor = (flow: number): number => Math.min(RATED_DASH * flow, LONGEST_DASH);

/** 流れの大きさ。定格を 1 とする。2 次系は、運ぶ熱で表す */
export interface Flows {
  readonly primary: number;
  /** タービンへ行く蒸気 */
  readonly turbine: number;
  /** 2 次系の弁から逃げる蒸気 */
  readonly dump: number;
}

/** 図に描く値 */
export interface Drawing {
  /** 動かす棒と、停止用の棒の位置。0 が全部抜いた位置、1 が全部入れた位置 */
  readonly rod: number;
  readonly shutdown: number;
  /** 燃料の色と、核分裂の出力による明るさ（0〜1） */
  readonly fuel: string;
  readonly glow: number;
  readonly hot: string;
  readonly cold: string;
  readonly steam: string;
  /** 加圧器の水の色。いまの圧力の沸点に近い */
  readonly pressurizer: string;
  /** 加圧器の中の、水の割合（0〜1） */
  readonly level: number;
  readonly isReliefOpen: boolean;
  readonly isPumpOn: boolean;
  readonly flows: Flows;
}

export function flowsOf(plant: Plant, state: State): Flows {
  const { flow, turbine, dump } = inspect(plant, state);
  const { power } = plant.rated;
  return { primary: flow, turbine: turbine / power, dump: dump / power };
}

export function drawingOf(plant: Plant, state: State): Drawing {
  const { dropped, fuel, neutron, outlet, inlet, steamSide, pressurizerWater, boilingPoint } = inspect(plant, state);
  const { water, steam } = plant.definition.pressurizer;
  // 棒の位置は、計算では求めていない。入った反応度から、同じ割合だけ落ちたものとして描く
  const fallen = dropped === null ? 0 : insertionFor(dropped);
  return {
    rod: state.rod + (1 - state.rod) * fallen,
    shutdown: fallen,
    fuel: fuelColor(fuel),
    glow: Math.min(neutron, 1),
    hot: waterColor(outlet),
    cold: waterColor(inlet),
    steam: waterColor(steamSide),
    pressurizer: waterColor(boilingPoint),
    level: Math.min(Math.max(pressurizerWater / (water + steam), 0), 1),
    isReliefOpen: state.reliefOpen,
    isPumpOn: state.controls.pump,
    flows: flowsOf(plant, state),
  };
}

/** 定格の流れの印が、1 秒に進む長さ（図の目盛り）。見やすさのために決めた値 */
const MARK_SPEED = 90;

/** 流れの印のずれ。図が時間を追って動いている間だけ進む（5.7） */
export interface Drift {
  /** 印のずれ（図の目盛り）。`PITCH` 未満 */
  readonly offsets: Flows;
  advance(seconds: number): void;
}
export function createDrift(player: { readonly plant: Plant; readonly shown: { readonly state: State }; readonly isMoving: boolean }): Drift {
  let offsets: Flows = { primary: 0, turbine: 0, dump: 0 };
  return {
    get offsets() {
      return offsets;
    },
    advance(seconds) {
      if (!player.isMoving) return;
      const flows = flowsOf(player.plant, player.shown.state);
      const next = (key: keyof Flows): number => (offsets[key] + flows[key] * MARK_SPEED * seconds) % PITCH;
      offsets = { primary: next('primary'), turbine: next('turbine'), dump: next('dump') };
    },
  };
}
