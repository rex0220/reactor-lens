import type { EventOf, PlantOf, RangeEndOf, ReactorType, ReadingsOf, ScramReason, XenonRates } from '../engine';
import type { Happened } from './happenings';
import type { Extreme, Leg, Part, PartOf } from './leg';
import type { VoidCause } from './voids';

type Readings = ReadingsOf<'pwr'>;

// 解説の見出しと話題（docs/architecture.md 5.9）。種類と数値だけで、文字を含まない。文は src/text/story.ts が作る。
// 時刻は刻み、割合は比、ほかは SI 単位。

export type Headline<T extends ReactorType = ReactorType> =
  /** 始まり、共有 URL で開いた状態、残っているいちばん古い記録 */
  | { readonly kind: 'start' | 'opened' | 'oldest'; readonly tick: number }
  | { readonly kind: 'control'; readonly tick: number }
  /** `major` は、その間の大きなできごと */
  | { readonly kind: 'section'; readonly from: number; readonly to: number; readonly major: EventOf<T> | null };

/** 操作の後、まだ変わっていないもの */
export type Pending = 'rods' | 'load' | 'flow' | 'boron';
/** 流れを動かしているもの。`faint` は、ポンプが切れていて、書いた桁で 0 */
export type Drive = 'pump' | 'coasting' | 'natural' | 'faint';
/** 熱の行き先。たまる所は、負なら、たまっていた熱が出ている */
export type Place = 'turbine' | 'dump' | 'fuel' | 'water' | 'steamSide';
export interface Destination {
  readonly place: Place;
  readonly heat: number;
}
/** 始めと比べる値。熱出力と泡の割合は比、温度は K。水は加圧水型、泡は沸騰水型だけ */
export type Compared = 'power' | 'fuel' | 'water' | 'void';
export interface Difference {
  readonly key: Compared;
  readonly from: number;
  readonly to: number;
}
/** キセノンの増減の内訳 */
export type XenonPart = keyof XenonRates;

/** 逃がし弁が開いた回数と、閉じた回数 */
export interface ReliefTopic {
  readonly kind: 'relief';
  readonly opened: number;
  readonly closed: number;
  readonly isOpen: boolean;
}
/** 止まった後の熱（W）。崩壊熱を無しにしてあれば、`decay` は null */
export interface HeatTopic {
  readonly kind: 'heat';
  readonly power: number;
  readonly share: number;
  readonly fission: number | null;
  readonly decay: number | null;
}
/** 熱出力と反応度の動き。`extreme` があれば、`half` は、そこまでか、そこからか */
export type PowerTopic<T extends ReactorType> =
  | { readonly kind: 'power'; readonly leg: Leg<PartOf<T>>; readonly extreme: null; readonly half: null }
  | { readonly kind: 'power'; readonly leg: Leg<PartOf<T>>; readonly extreme: Extreme; readonly half: 'before' | 'after' };

/** どちらの炉型でも書く話題 */
type SharedTopic<T extends ReactorType> =
  /** 手の操作と予定の操作。`isIdle` は、スクラムの後なので、負荷が効かない（加圧水型だけ） */
  | { readonly kind: 'changed'; readonly changes: readonly Happened<T>[]; readonly isIdle: boolean }
  | { readonly kind: 'auto-scram'; readonly isOn: boolean }
  /** 前が分からないときの、いまの値 */
  | { readonly kind: 'standing'; readonly power: number; readonly reactivity: number }
  /** 次の予定の操作 */
  | { readonly kind: 'planned'; readonly next: Happened<T> }
  | { readonly kind: 'guide' }
  | ReliefTopic
  | HeatTopic
  | PowerTopic<T>;
/** 加圧水型の話題 */
export type Topic =
  | SharedTopic<'pwr'>
  /** 計算の範囲の端。`readings` は、届いた所の値 */
  | { readonly kind: 'end'; readonly reason: RangeEndOf<'pwr'>; readonly readings: Readings }
  /** `value` は、条件に使う値（核分裂の出力か流量の比、圧力）。`dropped` は、いままでに入った反応度の割合 */
  | { readonly kind: 'scram'; readonly reason: ScramReason; readonly isScheduled: boolean; readonly value: number | null; readonly dropped: number }
  /** 操作だけの記録で、まだ変わっていないもの */
  | { readonly kind: 'pending'; readonly what: readonly Pending[] }
  /** 止まった後の冷やし方。`isFaint` は、どの行き先も小さいので、いちばん大きいものだけを細かく書く */
  | { readonly kind: 'cooling'; readonly drive: Drive; readonly flow: number; readonly destinations: readonly Destination[]; readonly isFaint: boolean }
  /** 落ち着いている */
  | { readonly kind: 'calm'; readonly readings: Readings; readonly share: number }
  /** 落ち着いた所の、始めとの違い。`lesson` は、いまの操作の値と熱出力で決まる、見どころ */
  | { readonly kind: 'since'; readonly differences: readonly Difference[]; readonly power: number; readonly reactivity: Readings['reactivity']; readonly lesson: 'rods' | 'load' | 'boron' | null }
  /** まだ落ち着いていない。いちばん熱がたまるか、減っている所 */
  | { readonly kind: 'unsettled'; readonly place: 'fuel' | 'water' | 'steamSide'; readonly rate: number }
  /** 区間のキセノンの動き（6.9）。量は、定格で釣り合ったときを 1 とする。`change` は反応度の差、`turn` は、区間と向きが逆のときの、いまの速さ（反応度、1 時間あたり） */
  | { readonly kind: 'xenon'; readonly from: number; readonly to: number; readonly change: number; readonly flows: XenonRates; readonly turn: number | null }
  /** キセノンの、いまの速さ。`pace` は反応度の、`main` はその向きでいちばん大きい内訳の、1 時間あたり */
  | { readonly kind: 'xenon-pace'; readonly pace: number; readonly main: { readonly part: XenonPart; readonly rate: number } }
  /** キセノンの反応度の差 `xenon` を、温度の動き `causes` が打ち消した。`power` は、その間の熱出力の幅 */
  | {
      readonly kind: 'offset';
      readonly xenon: number;
      readonly causes: readonly { readonly part: 'doppler' | 'moderator'; readonly change: number }[];
      readonly power: readonly [low: number, high: number];
      readonly water: readonly [from: number, to: number];
    }
  /** スクラムの後の、棒を全部抜いたときの反応度。`crossing` は、その間に 0 をまたいだできごと */
  | { readonly kind: 'rods-out'; readonly reactivity: number; readonly crossing: Extract<EventOf<'pwr'>, { kind: 'rods-out' }> | null }
  /** スクラムの後に、臨界に戻った。`isLasting` は、核分裂の熱が目に付く大きさか。`from` は、前が分からなければ null。`raised` は、始めから反応度を増やした内訳 */
  | {
      readonly kind: 'back';
      readonly isLasting: boolean;
      readonly fission: number;
      readonly from: number | null;
      readonly to: number;
      readonly raised: readonly { readonly part: Part; readonly reactivity: number }[];
    };

type BwrReadings = ReadingsOf<'bwr'>;
/** 操作の後、まだ変わっていないもの（沸騰水型） */
export type BwrPending = 'rods' | 'flow' | 'valve';
/** 熱の行き先とたまる所（沸騰水型）。`bypass` は、復水器への弁 */
export type BwrPlace = 'turbine' | 'bypass' | 'relief' | 'fuel' | 'steam' | 'water';
/** 泡の割合を動かしたわけ 1 つ。`change` は、泡の割合を動かした分（比）。`way` は、わけになった量の、書いた数字の向き。`change` の向きと合わなければ 0 */
export interface VoidReason {
  readonly cause: VoidCause;
  readonly change: number;
  readonly way: -1 | 0 | 1;
}
/** 沸騰水型の話題（7.9） */
export type BwrTopic =
  | SharedTopic<'bwr'>
  | { readonly kind: 'end'; readonly reason: RangeEndOf<'bwr'>; readonly pressure: number }
  /** `rod` は、いまの棒の位置。`stage` は、まだ動き始めていない、入っている途中、入り切った（3D-02） */
  | { readonly kind: 'scram'; readonly reason: BwrScramReason; readonly isScheduled: boolean; readonly value: number | null; readonly rod: number; readonly stage: 'waiting' | 'entering' | 'entered' }
  /** 操作だけの記録で、まだ変わっていないもの */
  | { readonly kind: 'pending'; readonly what: readonly BwrPending[] }
  /** 圧力の調整を切って、弁を、いまの開きで止めた */
  | { readonly kind: 'held'; readonly valve: number }
  /** 圧力と泡（UI-22）。書いた桁で変わったものだけを書く。両方とも null にはならない */
  | {
      readonly kind: 'voids';
      /** `isGaining` は、炉心で出る蒸気のほうが、出ていく蒸気より多いか。圧力の向きと合わなければ null */
      readonly pressure: { readonly from: number; readonly to: number; readonly isGaining: boolean | null; readonly isRelieving: boolean } | null;
      /** `reasons` は、いちばん大きいわけから。`reactivity` は、泡が動かした反応度。ボイド係数が 0 なら 'none'、書いた桁で動かなければ null */
      readonly bubbles: { readonly from: number; readonly to: number; readonly flow: readonly [from: number, to: number]; readonly reasons: readonly VoidReason[]; readonly reactivity: number | 'none' | null } | null;
    }
  /** 熱出力に山か谷があるのに、段落が 1 つしか残っていないとき。わけは書かない */
  | { readonly kind: 'bend'; readonly extreme: Extreme; readonly power: readonly [from: number, to: number]; readonly reactivity: readonly [from: number, to: number] }
  /** スクラムの後の、蒸気の行き先。`isFaint` は、どの行き先も小さいので、いちばん大きいものだけを細かく書く */
  | { readonly kind: 'steam'; readonly route: 'turbine' | 'bypass' | 'closed'; readonly valve: number; readonly destinations: readonly { readonly place: BwrPlace; readonly heat: number }[]; readonly isFaint: boolean }
  /** 落ち着いている */
  | { readonly kind: 'calm'; readonly readings: BwrReadings; readonly share: number }
  /** 落ち着いた所の、始めとの違い */
  | { readonly kind: 'since'; readonly differences: readonly Difference[]; readonly reactivity: BwrReadings['reactivity']; readonly lesson: 'flow' | 'rods' | null }
  | { readonly kind: 'unsettled'; readonly place: 'fuel' | 'steam' | 'water'; readonly rate: number }
  /** ボイド係数を正にした、仮の原子炉の断り（UI-23） */
  | { readonly kind: 'positive' };
/** スクラムのわけ（沸騰水型） */
export type BwrScramReason = Extract<EventOf<'bwr'>, { kind: 'scram' }>['reason'];

export interface Story<T extends ReactorType = ReactorType> {
  readonly plant: PlantOf<T>;
  readonly headline: Headline<T>;
  readonly topics: readonly { readonly pwr: Topic; readonly bwr: BwrTopic }[T][];
  /** 話題に書いていないできごと。新しいものだけを、古い順に並べる */
  readonly others: readonly Happened<T>[];
  /** 並べ切れなかった、古いできごとの数 */
  readonly omitted: number;
}
