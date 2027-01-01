import type { EventOf, NoTenfold, PlantOf, RangeEndOf, ReactorType, ReadingsOf, ScramReason, XenonRates } from '../engine';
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

/** 中性子の倍率の動き（8.9）。始めの核分裂の出力を 1 とする */
export interface Multiples {
  /** 区間の前。分からなければ null */
  readonly from: number | null;
  readonly to: number;
  /** 書いた数字の向き */
  readonly move: -1 | 0 | 1;
  /** 書いた数字で、前と後の外に出た、途中の山か谷 */
  readonly turn: { readonly kind: 'peak' | 'trough'; readonly tick: number; readonly times: number } | null;
}
/** 臨界に届いたこと。`rod` と `times` は、そのときの棒の位置と倍率 */
export interface Reached {
  readonly tick: number;
  readonly rod: number;
  readonly times: number;
  /** それまでに、反応度を増やしたもの。`water` は、燃料と水が冷えた分。書いた桁で増えていなければ null */
  readonly cause: 'rods' | 'water' | null;
  /** その後、反応度が負に戻り、いまは臨界の手前か */
  readonly isBack: boolean;
  /** いまは熱が出ていて、反応度が書いた桁で負なら、その値。源と釣り合う量があるので、「無い」とは書かない。ほかは null */
  readonly fallen: number | null;
}
/** 反応度の、前と後 */
export type Change = readonly [from: number, to: number];
/** 始めとの、温度の差（K）と、それが動かした反応度 */
export interface Warmth {
  readonly fuel: number;
  readonly water: number;
  readonly doppler: number;
  readonly moderator: number;
}
/** 区間の間の、反応度の動き（8.9）。動いたかは、書いた桁で決める */
export type Shift =
  /** どこでも同じ。`isCold` は、燃料と水の温度が、書いた桁で始めと同じで、温度の分も 0 */
  | { readonly kind: 'same'; readonly total: number; readonly isCold: boolean }
  /** 棒の分だけが動いた。`isOut` は、抜いたか。`warmth` は、温度の分の合計 */
  | { readonly kind: 'rods'; readonly isOut: boolean; readonly total: Change; readonly warmth: number }
  /** 棒を `rod` まで動かして、戻した。`farthest` は、その間でいちばん離れた反応度 */
  | { readonly kind: 'returned'; readonly isOut: boolean; readonly rod: number; readonly farthest: number; readonly total: number }
  /**
   * 温度の分だけが動いた。`warmth` は、いまの値。`ways` は、燃料と水の温度の、書いた数字の向き。
   * どちらも書いた桁で動いていなければ、`isSlight` で、`ways` は、丸める前の値の向き。`isLoaded` は、熱がほとんど出ていないのに、負荷が熱を持ち出している
   */
  | { readonly kind: 'warmed'; readonly total: Change; readonly warmth: Warmth; readonly ways: readonly [fuel: -1 | 0 | 1, water: -1 | 0 | 1]; readonly isSlight: boolean; readonly isLoaded: boolean }
  | { readonly kind: 'both'; readonly rods: Change; readonly warmth: Change; readonly total: Change; readonly isLoaded: boolean }
  /** 前と後は同じだが、途中で動いた */
  | { readonly kind: 'wandered'; readonly low: number; readonly high: number; readonly total: number };
/** 臨界の手前で、中性子が向かう先（8.9）。`goal` は、源と釣り合う量の倍率。`way` は、いまの増える向きで、分からなければ null */
export type Heading =
  /** 釣り合う量を求められないほど、臨界に近い */
  | { readonly kind: 'edge'; readonly isMoving: boolean; readonly way: 'up' | 'down' | null }
  /** 棒が動いている */
  | { readonly kind: 'moving'; readonly goal: number }
  | { readonly kind: 'settled'; readonly goal: number }
  /** 釣り合う量に近いが、この先、温度が動く。`isWarming` は、水が温まっていくか。`isFlat` は、温度の係数がどちらも 0 */
  | { readonly kind: 'heat'; readonly goal: number; readonly isWarming: boolean; readonly isFlat: boolean }
  /** 釣り合う量を通り過ぎる途中 */
  | { readonly kind: 'passing'; readonly goal: number; readonly way: 'up' | 'down' | null }
  /** 釣り合う量に近いが、いまの操作のままでは、10 分以内に自動スクラムが働く */
  | { readonly kind: 'tripping'; readonly goal: number }
  /** `isToward` は、いまの向きの先に、釣り合う量があるか */
  | { readonly kind: 'away'; readonly goal: number; readonly way: 'up' | 'down' | null; readonly isToward: boolean };
/** 臨界の見込みに使う点。`goal` は、源と釣り合う量の倍率、`warmth` は、温度の分の反応度 */
export interface Point {
  readonly rod: number;
  readonly goal: number;
  readonly warmth: number;
}
/** 起動の原子炉だけの話題（8.9） */
export type StartupTopic =
  /** 止まっている始まり */
  | { readonly kind: 'stopped'; readonly reactivity: number }
  /** 臨界の手前の、中性子の動きと、向かう先。`shift` は、反応度が書いた桁で動いたときだけ */
  | { readonly kind: 'neutrons'; readonly reached: Reached | null; readonly multiples: Multiples; readonly shift: Shift | null; readonly heading: Heading }
  /** 臨界の棒の位置の見込み。`points` は、結んだ 2 点。`rod` が負なら、全部抜いても届かない。`isWarmed` は、水の温度が、書いた桁で始めと違うか */
  | { readonly kind: 'guess'; readonly points: readonly [Point, Point]; readonly rod: number; readonly isWarmed: boolean }
  /** 見込みが立たない。わけは、水の温度が違うか、まだほとんど増えていないか */
  | { readonly kind: 'no-guess'; readonly why: 'warmth' | 'little' }
  /** 臨界を越えた後の増え方。`average` は、熱が出始めるまでの、10 倍以上になった間。`shift` は、熱が出始めたら null（`warmth` の話題に書く） */
  | {
      readonly kind: 'growth';
      readonly reached: Reached | null;
      readonly multiples: Multiples;
      readonly pace: number | NoTenfold | null;
      readonly average: { readonly seconds: number; readonly times: number } | null;
      readonly shift: Shift | null;
    }
  /** 熱が出た後の、温まった分と反応度の内訳。`isFlat` は、温度の係数がどちらも 0 */
  | { readonly kind: 'warmth'; readonly warmth: Warmth; readonly rods: number; readonly total: number; readonly isFlat: boolean };

/** 制御棒を動かす向き。入れるほうと、抜くほう */
export type Side = 'in' | 'out';
/** 自動の調整が棒を動かしたわけ（AD-60）。`warmth` は、水の温度と目標の差。`mismatch` は、核分裂の出力と負荷の食い違い */
export type RodCause = 'warmth' | 'mismatch';
/** わけに添える値。`error` は、温度の差（K）。`mismatch` は、核分裂の出力から負荷を引いた差、`usual` は、それを少し前までならした差（定格を 1 とする） */
export interface RodMoment {
  readonly tick: number;
  readonly error: number;
  readonly mismatch: number;
  readonly usual: number;
}
/** 棒の位置の書き方（9.9 の表）。位置は、挿入率。`range` は、動いた幅で、前と後の位置の外に出たときだけ */
export type RodRoute =
  /** 手で動かした分か、スクラムの分が混ざるので、入れた量と、抜いた量で書く */
  | { readonly kind: 'amounts'; readonly in: number; readonly out: number; readonly turns: number }
  /** `side` に `turn` まで動かしてから、戻した */
  | { readonly kind: 'turned'; readonly side: Side; readonly from: number; readonly turn: number; readonly to: number }
  | { readonly kind: 'moved'; readonly side: Side; readonly from: number; readonly to: number; readonly turns: number; readonly range: readonly [low: number, high: number] | null }
  /** 書いた桁では、同じ位置 */
  | { readonly kind: 'slight'; readonly side: Side; readonly rod: number }
  | { readonly kind: 'returned'; readonly rod: number; readonly turns: number; readonly range: readonly [low: number, high: number] | null };
/** 区間の終わりの、自動の調整のようす（9.9 の表） */
export type RodEnd =
  | { readonly kind: 'scrammed' | 'manual' }
  /** 端にいて、その先へ動かそうとしている */
  | { readonly kind: 'stuck'; readonly side: Side }
  /** `moving` は、いまも動かしている。`starting` は、これから動かし始める */
  | { readonly kind: 'moving' | 'starting'; readonly side: Side }
  /** 端に着いて止まった。いまは、その先へ動かそうとしていない */
  | { readonly kind: 'limit'; readonly side: Side }
  /** 動かしている途中で切った。入れ直した後は、動かしていない */
  | { readonly kind: 'cut' }
  /** 合計が、止まる境を下回って止まった。`total` は、いまの合計（K）。`isNear` は、書いた桁では、動かし始める境と同じか */
  | { readonly kind: 'below'; readonly total: number; readonly isNear: boolean };
/** 棒の動いた区間の、反応度の内訳の差。`rest` は、並べなかった分の和で、書いた桁で 0 なら null */
export interface RodReactivity {
  /** 棒の分だけ、おもに棒の分（ほかの分は、合計の数にだけ出る）、打ち消し合った、差し引き */
  readonly how: 'alone' | 'mostly' | 'cancelled' | 'net';
  readonly rods: number;
  readonly listed: readonly { readonly part: Part; readonly change: number }[];
  readonly rest: number | null;
  readonly total: number;
  /** 棒の分と逆の向きで、いちばん大きい内訳が、キセノンかホウ素なら、それ */
  readonly against: 'xenon' | 'boron' | null;
  /** 棒の分に、手で動かした分も入っているか */
  readonly isMixed: boolean;
}
/** 制御棒の自動の調整の話題（9.9） */
export type RodTopic =
  /** 始まりの記録。`goal` は、いまの目標の温度（K）。切って始めるなら null */
  | { readonly kind: 'rods-auto'; readonly goal: number | null }
  /** 自動の調整が、棒を動かした。`goal` は、わけが温度で、目標が書いた桁で動いたときの、前と後（K）。`limit` は、区間の中で最後に端に着いたできごと */
  | {
      readonly kind: 'rods-moved';
      readonly route: RodRoute;
      readonly why: { readonly side: Side; readonly causes: readonly { readonly cause: RodCause; readonly at: RodMoment }[] };
      readonly goal: readonly [from: number, to: number] | null;
      readonly limit: Extract<EventOf<'pwr'>, { kind: 'rod-limit' }> | null;
      readonly end: RodEnd;
      readonly reactivity: RodReactivity | null;
    }
  /**
   * もう動かせないことと、タービンが使える熱が負荷に足りないこと。両方とも null にはならない。
   * `parts` は、始めからの反応度で、書いた桁で 0 のものは除く。`size` は、区間の中の最大（定格を 1 とする）で、`isNow` は、いまが最大か。前の記録を見ないので分からなければ null
   */
  | {
      readonly kind: 'rods-limit';
      readonly stuck: { readonly side: Side; readonly error: number; readonly water: number; readonly parts: readonly { readonly part: 'moderator' | 'xenon' | 'boron'; readonly reactivity: number }[] } | null;
      readonly lack: { readonly size: number; readonly tick: number; readonly now: number; readonly isNow: boolean | null } | null;
    }
  /**
   * 動かしていないわけ。`short` は、合計が、動かし始める境に届いていない。`near` は、そのすぐ手前。
   * `reached` は、届いたので、これから動かす。`going` は、前が分からないときの、動かしている途中。`lead` は、書いた桁で 0 なら null
   */
  | { readonly kind: 'rods-still'; readonly state: 'short' | 'near' | 'reached' | 'going'; readonly side: Side; readonly error: number; readonly lead: number | null; readonly total: number }
  /** 切っただけなので、棒は、いまの位置で止まる */
  | { readonly kind: 'rods-held'; readonly rod: number };
/** 段落の終わりに添える文（9.9）。`at` は、段落の番号 */
export type Addition =
  /** 負荷が `goal` へ動いている途中。`seconds` は、着くまでの秒数 */
  | { readonly at: number; readonly kind: 'load'; readonly goal: number; readonly load: number; readonly seconds: number }
  /** 「足りない」の段落が入らなかったときの、足りない大きさ */
  | { readonly at: number; readonly kind: 'lack'; readonly size: number; readonly now: number };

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
  | StartupTopic
  | RodTopic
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
  | { readonly kind: 'since'; readonly differences: readonly Difference[]; readonly power: number; readonly reactivity: Readings['reactivity']; readonly lesson: 'rods' | 'load' | 'boron' | 'auto' | null }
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
  /** 段落の終わりに添えること。自動の調整を計算する原子炉だけ */
  readonly additions: readonly Addition[];
  /** 話題に書いていないできごと。新しいものだけを、古い順に並べる */
  readonly others: readonly Happened<T>[];
  /** 並べ切れなかった、古いできごとの数 */
  readonly omitted: number;
}
