import type { ControlsOf, NoTenfold, RangeEndOf, ReactorType, ScramReason, SectionLength } from '../engine';
import type { BwrPending, BwrPlace, Compared, Drive, Part, Pending, Place, Reason, Side, XenonPart } from '../explain';
import type { SampleId } from '../samples';
import type { SettingKey } from '../share/experiment';
import type { ShareProblem } from '../share';
import type { Figure, Span, Tab, Wave } from '../share/look';
import type { BwrDestinationWords, BwrReliefWords, PressureWords, ReasonWords } from './bwr-story';
import type { LargeUnits } from './format';
import type { RodRuleWords } from './rod-control';
import type { AmountWords, CauseWords, LackWords, MovedWords, RodReactivityWords, StillWords, WaterWords } from './rod-story';
import type { ChangeWords, GapWords, PointWords, ReachedWords, TurnWords, WarmedWords } from './startup-story';
import type { DestinationWords, OffsetWords, ReliefWords, XenonWords } from './story';
import type { LegWords } from './story-parts';

// 画面の文（docs/architecture.md 5.9）。en.ts は、これと同じ形にする。
// 数値は、書き方をそろえるため、文字にしてから渡す。

/** 名前の後に添える、そのときの値 */
const among = (value: string | null): string => (value === null ? '' : `（${value}）`);
/** 前と後。同じ数字なら、1 つだけ書く */
const along = (from: string, to: string): string => (from === to ? to : `${from} → ${to}`);
/** 熱の行き先と、たまる所 */
const PLACES = { turbine: 'タービン', dump: '2 次系の弁', fuel: '燃料', water: '1 次系の水', steamSide: '2 次側' } satisfies Record<Place, string>;
const GOING: Readonly<Record<Place, string>> = { turbine: 'タービン', dump: '2 次系の弁', fuel: '燃料にたまる', water: '1 次系の水にたまる', steamSide: '2 次側にたまる' };
const COMPARED: Readonly<Record<Compared, string>> = { power: '熱出力', fuel: '燃料', water: '1 次系の水', void: '泡の割合' };
/** 沸騰水型の、熱の行き先と、たまる所 */
const BWR_PLACES = { turbine: 'タービン', bypass: '復水器', relief: '逃がし弁', fuel: '燃料', steam: '原子炉の蒸気', water: '原子炉の水' } satisfies Record<BwrPlace, string>;
const BWR_GOING: Readonly<Record<BwrPlace, string>> = { ...BWR_PLACES, fuel: '燃料にたまる', steam: '原子炉の蒸気にたまる', water: '原子炉の水にたまる' };
/** 泡の割合を動かしたわけ。後ろに「ため」か「分」が付く */
function reasonIn({ cause, way, flow: [from, to] }: ReasonWords): string {
  const grew = way > 0 ? '増えた' : '減った';
  switch (cause) {
    case 'heat':
      return `燃料から水に伝わる熱が${way === 0 ? '動いた' : grew}`;
    case 'flow':
      return `再循環の流量が${way === 0 ? '動いた' : ` ${from} から ${to} に${grew}`}`;
    case 'pressure':
      return `圧力が${way === 0 ? '動いた' : way > 0 ? '上がった' : '下がった'}`;
    case 'late':
      return '少し前までの変化が遅れて出た';
  }
}
/** キセノンの増減の内訳と、温度で反応度を動かすもの */
const FLOWS = { fromIodine: 'ヨウ素から', fromFission: '核分裂から直接', absorbed: '中性子を吸って', decayed: '自然に壊れて' } satisfies Record<XenonPart, string>;
const raised = (isRaising: boolean): string => (isRaising ? '増やし' : '減らし');
const heated = (part: 'doppler' | 'moderator' | 'both', isRaising: boolean): string =>
  `${{ doppler: '燃料', moderator: '1 次系の水', both: '1 次系の水と燃料' }[part]}が${isRaising ? '冷えて' : '温まって'}`;

/** 倍率。数に、大きい数の単位が付いていれば、間を空けない */
const times = (multiple: string): string => (/[万億]$/.test(multiple) ? `${multiple}倍` : `${multiple} 倍`);
/** 反応度の、前と後（起動の解説） */
const moved = (what: string, { from, to, isUp }: ChangeWords): string => (from === null ? `${what}は ${to} pcm のままです。` : `${what}は ${from} から ${to} pcm に${isUp ? '上' : '下'}がりました。`);
const gapsOf = ({ fuel, water }: GapWords): string => `始めとの温度の差は、燃料が ${fuel}、水が ${water} です。`;
const WARMED = { fuel: '燃料が', water: '水が', both: '燃料と水が' } as const;
/** 制御棒を入れる・抜く（自動の調整の解説）。`stem` は「ます」に、`past` は「た」に続く形まで */
const RODS = { in: { stem: '入れ', past: '入れた', on: '入れて', end: '入れき' }, out: { stem: '抜き', past: '抜いた', on: '抜いて', end: '抜きき' } } as const satisfies Record<Side, object>;
const causeOf = (side: Side, words: CauseWords): string =>
  words.cause === 'warmth' ? `水が目標より ${words.gap} ℃ ${side === 'in' ? '熱' : '冷た'}かった` : `核分裂の出力と負荷の差（${words.now} ポイント）が、少し前までをならした差（${words.usual} ポイント）より、出力の${side === 'in' ? '多い' : '少ない'}ほうにあった`;
const spanOf = (range: MovedWords['range']): string => (range === null ? '' : `この間、${range[0]} から ${range[1]} の間を動いています。`);
const mixed = ({ list, rest, isMixed }: RodReactivityWords): string => `${list.map(([part, value], i) => `${part} ${value}${i === 0 && isMixed ? '（手で動かした分も含みます）' : ''}`).join('、')}${rest === null ? '' : `、ほかに ${rest}`}`;
const sumOf = ({ error, lead, total }: StillWords): string => (lead === null ? `温度と目標の差は ${error}` : `温度と目標の差 ${error} と、食い違いの分 ${lead} の合計は ${total}`);

export const ja = {
  title: 'Reactor Lens',
  language: '言語',
  time: { hour: '時間', minute: '分', second: '秒' },
  sample: '実験',
  /** 炉型の名前。`name` は画面のどこかにいつも出し、`group` は実験の一覧の見出し（UI-17） */
  types: { pwr: { name: '加圧水型', group: '加圧水型' }, bwr: { name: '沸騰水型', group: '沸騰水型' } } satisfies Record<ReactorType, { readonly name: string; readonly group: string }>,
  samples: {
    'steady-1': '定格運転',
    'rod-out-1': '制御棒を少し抜く',
    'load-drop-1': '負荷を急に減らす',
    'pump-stop-1': 'ポンプが止まる',
    'xenon-pit-1': '止めた後のキセノン',
    'xenon-day-1': '負荷を下げて 1 日おく',
    'boron-dilute-1': 'ホウ素を薄める',
    'startup-approach-1': '臨界に近づける',
    'startup-critical-1': '臨界を越える',
    'auto-step-1': '自動で温度を合わせる',
    'auto-night-1': '夜に下げて、朝に戻す',
    'bwr-steady-1': '定格運転',
    'bwr-flow-1': '再循環の流量を下げる',
    'bwr-valve-1': '圧力の調整を止める',
    'bwr-void-1': '正のボイド係数',
  } satisfies Record<SampleId, string>,
  /** 続けて書く文の間 */
  gap: '',
  share: {
    copy: 'URL をコピー',
    copyNote: 'いまの状態を、図の見え方ごと開ける URL をコピーします。',
    copied: 'コピーしました',
    manual: '自動でコピーできませんでした。この URL を、選んでコピーしてください。',
    address: 'コピーする URL',
    beyond: 'この状態は URL にできません。時刻が URL で扱える範囲を超えているか、ここから先を計算できない状態です。',
    problems: {
      unreadable: '共有 URL を読めませんでした。途中で切れているか、書き換わっています。',
      newer: 'この共有 URL は、新しい版の Reactor Lens で作られています。ページを読み直すと、開けることがあります。',
      'unknown-sample': 'この共有 URL の実験は、この版の Reactor Lens にはありません。',
      'out-of-range': 'この共有 URL は、組み替えの値が範囲の外なので、開けません。',
      impossible: 'この共有 URL は、ありえない状態を指しているので、開けません。',
    } satisfies Record<ShareProblem, string>,
    /** 開けなかったときに、代わりに出しているもの */
    instead: { start: '定格運転を出しています。', same: '画面は、そのままです。' },
    dropped: '共有 URL の 1 つ前の記録は、いまの状態とつながらないので、使えませんでした。いまの状態だけを開きました。',
    close: '閉じる',
  },
  controls: {
    title: '操作',
    run: '▶ Run',
    pause: '⏸ Pause',
    end: '■ 止める',
    stepBack: '◀ Step Back',
    step: 'Step ▶',
    nextEvent: '次のできごとまで',
    nextEventNote: 'スクラム、逃がし弁が開く、予定の操作の直前、のどれかまで進めます。何も起きなければ、次の 1 時間の目盛りで止まります。',
    /** キセノンとホウ素を計算する実験での、「次のできごとまで」と「できごとで止める」の説明 */
    slowNotes: {
      nextEvent: 'スクラム、逃がし弁が開く、棒を全部抜いても臨界に届かなくなる、また届くようになる、予定の操作の直前、のどれかまで進めます。何も起きなければ、次の 24 時間の目盛りで止まります。',
      stopsAtEvents: 'スクラムしたとき、逃がし弁が開いたとき、棒を全部抜いても臨界に届かなくなったときと、また届くようになったときに、Run を止めます。計算の範囲の端では、いつも止まります。',
    },
    /** 制御棒の自動の調整を計算する実験での、同じ説明。キセノンを計算しない実験と、する実験 */
    autoNotes: {
      fast: {
        nextEvent: 'スクラム、逃がし弁が開く、自動の調整が動かす制御棒が端に着く、予定の操作の直前、のどれかまで進めます。何も起きなければ、次の 1 時間の目盛りで止まります。',
        stopsAtEvents: 'スクラムしたとき、逃がし弁が開いたとき、自動の調整が動かす制御棒が端に着いたときに、Run を止めます。計算の範囲の端では、いつも止まります。',
      },
      slow: {
        nextEvent: 'スクラム、逃がし弁が開く、自動の調整が動かす制御棒が端に着く、棒を全部抜いても臨界に届かなくなる、また届くようになる、予定の操作の直前、のどれかまで進めます。何も起きなければ、次の 24 時間の目盛りで止まります。',
        stopsAtEvents: 'スクラムしたとき、逃がし弁が開いたとき、自動の調整が動かす制御棒が端に着いたとき、棒を全部抜いても臨界に届かなくなったときと、また届くようになったときに、Run を止めます。計算の範囲の端では、いつも止まります。',
      },
    },
    reset: 'Reset',
    resetNote: '初めの状態に戻します。',
    more: 'ほかの操作',
    length: '1 区間',
    lengthNote: 'Step 1 回で進む長さ',
    lengths: { 0.1: '0.1 秒', 1: '1 秒', 60: '1 分', 600: '10 分', 3600: '1 時間' } satisfies Record<SectionLength, string>,
    speed: '速さ',
    speedNote: (speed: string) => `Run の速さ。実際の ${speed} 倍`,
    /** 1 つ目だけに「倍」を付ける。並べたとき、短くするため */
    speeds: { 1: '1 倍', 10: '10', 100: '100', 1000: '1000' },
    stopsAtEvents: 'できごとで止める',
    stopsAtEventsNote: 'スクラムしたときと、逃がし弁が開いたときに、Run を止めます。計算の範囲の端では、いつも止まります。',
    before: '直前へ',
    /** 「直前へ」で選ぶできごと。左は、ボタンの字。右は、読み上げの名前 */
    landmarks: { scram: ['スクラム', 'スクラムの直前へ'], 'relief-open': ['逃がし弁', '逃がし弁が開く直前へ'], 'range-end': ['範囲の端', '範囲の端の直前へ'], 'rod-limit': ['棒が端', '制御棒が端に着く直前へ'] },
    beforeNote: (time: string) => `いまより前で、いちばん近いものの、1 つ前の記録（${time}）へ移ります。`,
    beforeNone: 'いまより前の、残っている記録には、ありません。',
    history: '履歴',
    /** 残っている、いちばん古い記録の時刻 */
    oldest: (time: string) => `${time}〜`,
    historyText: (time: string, position: string, latest: string) => `${time}、${position} / ${latest}`,
    rod: '制御棒',
    /** 制御棒を、自動の調整にまかせているときと、手で動かすとき */
    rodAuto: '自動',
    rodManual: '手動',
    /** 自動の調整のスイッチの、字と、読み上げの名前と、説明 */
    rodSwitch: ['自動', '制御棒の自動の調整'],
    rodSwitchNote: '水の温度と、出力と負荷の差に合わせて、制御棒を動かします。切ると、制御棒は、いまの位置で止まり、手で動かせます。',
    /** 制御棒を手で動かせないわけ */
    rodDriven: 'いまは、自動の調整が動かしています。手で動かすには、「自動」を切ってください。',
    load: '負荷',
    /** 決めた負荷に、まだ着いていないときの、いまの負荷 */
    loadNow: (value: string) => `いま ${value}`,
    pump: 'ポンプ',
    pumpSpeed: 'ポンプの回転',
    autoScram: '自動スクラム',
    boron: 'ホウ素',
    boronGoal: 'ホウ素の目標の濃度（ppm）',
    boronLess: (ppm: string) => `ホウ素の目標を ${ppm} ppm 下げる`,
    boronMore: (ppm: string) => `ホウ素の目標を ${ppm} ppm 上げる`,
    boronWrong: (min: string, max: string) => `${min}〜${max} の整数を書いてください`,
    scram: 'スクラム',
    scramNote: '全部の制御棒を落として、核分裂を止めます。',
    /** 押せないわけ */
    locked: '計算の途中です。終わるまで待つか、「止める」を押してください。',
    atOldest: 'いま、残っている、いちばん古い記録にいます。',
    single: '記録は、まだ 1 つだけです。',
    scrammed: 'スクラムした後は、動かせません。Step Back で戻るか、Reset でやり直してください。',
    on: '入',
    off: '切',
  },
  /** 見どころ（UI-33、設計書 10.2）。`[名前]` は、画面にある名前 */
  guide: {
    head: '見どころ: ',
    /** 先の記録が残っているとき（P137） */
    headLater: '見どころ（[Reset] の後で）: ',
    /** 操作をたたむ、狭い窓だけに添える */
    folded: 'ここに出ていない操作は、[ほかの操作] を押すと出ます。',
    /** 案内を開くボタン（UI-34） */
    open: '案内でくわしく',
    rows: {
      'steady-1': '[制御棒]・[負荷]・[ポンプ] のどれかを動かしてから、[次のできごとまで] を押します。[熱出力] と温度が、どう変わるかを見てください。',
      'rod-out-1': '[1 区間] で [10 分] を選び、[Step] を 2 回押します。制御棒を少し抜くと、[熱出力] がどこまで上がり、その後どうなるかを見てください。',
      'load-drop-1': '[1 区間] で [10 分] を選び、[Step] を 2 回押します。負荷を下げると、制御棒を動かさないのに、[熱出力] がどう変わるかを見てください。',
      'pump-stop-1': '[次のできごとまで] を 3 回押します（2 回目でスクラムします）。スクラムから約 1 時間たっても、熱がどれだけ出て、どこへ行くかを見てください。',
      'xenon-pit-1': '[次のできごとまで] を 4 回押します。止めた後に、制御棒を全部抜いても臨界に届かない時間が、いつ始まり、いつ終わるかを見てください。',
      'xenon-day-1': '[1 区間] で [1 時間] を選び、[Step] をくり返し押します。[熱出力] が落ち着いた後も、1 次系の水の温度が、どう動き続けるかを見てください。',
      'boron-dilute-1': '[1 区間] で [10 分] を選び、[Step] を 2 回押します。ホウ素を薄めた後に変わっているのが、[熱出力] か、1 次系の水の温度かを見てください。',
      'startup-approach-1': '[次のできごとまで] を 4 回押します。制御棒を抜くたびに、[中性子の倍率] と、臨界になる棒の位置の見込みが、どう変わるかを見てください。',
      'startup-critical-1': '[次のできごとまで] を 3 回押します（2 回目で臨界に届きます）。その後、中性子がどこまで増え、何がそれを止めるかを見てください。',
      'auto-step-1': '[1 区間] で [10 分] を選び、[Step] を 2 回押します。負荷を下げると、制御棒が自動でどちらへ動き、[1 次系の温度] が目標にどれだけ近づくかを見てください。',
      'auto-night-1': '[次のできごとまで] を 4 回押してから、図の上で [波形]・[自動の調整]・[1 日] を選びます。夜と朝に、制御棒の位置と水の温度が、どう動いたかを見てください。',
      'bwr-steady-1': '[流量] か [制御棒] を動かしてから、[次のできごとまで] を押します。[泡の割合] と [熱出力] が、どう変わるかを見てください。',
      'bwr-flow-1': '[1 区間] で [10 分] を選び、[Step] を 2 回押します。流量を下げると、制御棒を動かさないのに、[泡の割合] と [熱出力] がどう変わるかを見てください。',
      'bwr-valve-1': '[次のできごとまで] を 2 回押します。蒸気の出口を絞ると、[原子炉の圧力]・[泡の割合]・[熱出力] が、それぞれどちらへ動くかを見てください。',
      'bwr-void-1': 'ボイド係数を正にした、仮の原子炉です。[次のできごとまで] を 2 回押し、制御棒をわずかに抜くと、[泡の割合] と [熱出力] がどうなるかを見てください。',
    } satisfies Record<SampleId, string>,
  },
  story: {
    title: '解説',
    working: (time: string) => `計算しています（${time}）。`,
    range: (from: string, to: string) => `${from} → ${to}`,
    major: (event: string, range: string) => `${event}（${range}）`,
    headlines: {
      start: (time: string) => `始まり（${time}）`,
      opened: (time: string) => `共有 URL で開いた状態（${time}）`,
      oldest: (time: string) => `残っている、いちばん古い記録（${time}）`,
      control: (time: string) => `${time}で操作`,
    },
    at: (event: string, time: string) => `${time}に${event}`,
    /** 並べて、1 つの文にする */
    sentence: (list: readonly string[]) => `${list.join('、')}。`,
    events: (list: readonly string[], others: string | null) => `できごと: ${list.join('、')}${others === null ? '' : `、その前に ${others} 件`}`,
    ends: {
      prompt: (value: string) => `反応度が、即発臨界の ${value} に届きました。その先の出力の跳ね上がりは、炉心を 1 点とみなすこの計算では見せられないので、ここで終わります。`,
      boiling: (value: string) => `炉心の出口の水が、沸点の ${value} に届きました。1 次系は水だけとして計算しているので、沸いた後は計算できず、ここで終わります。`,
      fuel: (value: string) => `燃料の平均の温度が、上限に決めた ${value} に届きました。その先の燃料の様子は計算しないので、ここで終わります。`,
      pressure: (value: string) => `1 次系の圧力が、加圧器の安全弁が開く ${value} に届きました。安全弁の働きは計算していないので、ここで終わります。`,
      full: (value: string) => `加圧器の蒸気が、残り ${value} まで減りました。その先の圧力は、この計算では求められないので、ここで終わります。`,
      empty: (value: string) => `加圧器の水が、残り ${value} まで減りました。その先の圧力は、この計算では求められないので、ここで終わります。`,
    } satisfies Record<RangeEndOf<'pwr'>, (value: string) => string>,
    scram: {
      manual: '手動でスクラムしました。',
      scheduled: '予定の操作で、スクラムしました。',
      /** `value` は、そのときの値。条件と同じ数字なら null */
      trips: {
        power: (limit: string, value: string | null) => `核分裂の出力${among(value)}が ${limit} を超えたので、自動スクラムが働きました。`,
        'startup-power': (limit: string, value: string | null) => `核分裂の出力${among(value)}が、起動のときの条件の ${limit} を超えたので、自動スクラムが働きました。`,
        'high-pressure': (limit: string, value: string | null) => `1 次系の圧力${among(value)}が ${limit} を超えたので、自動スクラムが働きました。`,
        'low-pressure': (limit: string, value: string | null) => `1 次系の圧力${among(value)}が ${limit} を下回ったので、自動スクラムが働きました。`,
        'low-flow': (limit: string, value: string | null) => `1 次系の流量${among(value)}が ${limit} を下回ったので、自動スクラムが働きました。`,
      } satisfies Record<Exclude<ScramReason, 'manual'>, (limit: string, value: string | null) => string>,
      falling: '全部の制御棒が落ち始めたところです。',
      partly: (share: string) => `制御棒は、反応度の効き目で ${share} まで入りました。`,
      fallen: '全部の制御棒が落ち切りました。',
    },
    relief: ({ opened, closed, isOpen, open, close }: ReliefWords) => {
      if (opened + closed > 2) return `逃がし弁が ${opened} 回開きました。圧力が ${open} に届くと開き、${close} まで下がると閉じます。いまは${isOpen ? '開いて' : '閉じて'}います。`;
      if (closed === 0) return `1 次系の圧力が ${open} に届いて、逃がし弁が開きました。蒸気を逃がして圧力を下げ、${close} で閉じます。`;
      if (opened === 0) return `1 次系の圧力が ${close} まで下がって、逃がし弁が閉じました。`;
      return isOpen ? `逃がし弁は ${close} で閉じましたが、圧力がまた ${open} に届いて開きました。` : `1 次系の圧力が ${open} に届いて逃がし弁が開き、${close} まで下がって閉じました。`;
    },
    idleLoad: 'スクラムの後はタービンが止まっているので、負荷は効きません。',
    pending: (what: readonly string[]) => `時間は進んでいないので、${what.join('と、')}は、まだ変わっていません。`,
    pendings: { rods: '棒の位置と反応度', load: 'タービンの負荷', flow: '1 次系の流量', boron: 'ホウ素の濃度と反応度' } satisfies Record<Pending, string>,
    autoScram: { on: '条件を超えたら、自動でスクラムします。', off: '条件を超えても、自動ではスクラムしません。' },
    /** 熱は、単位まで受け取る */
    heat: {
      both: (power: string, share: string, fission: string, decay: string) => `熱出力は ${power}（定格の ${share}）です。内訳は、核分裂が ${fission}、崩壊熱が ${decay} です。`,
      decayOnly: (decay: string, share: string) => `核分裂はほぼ止まっていますが、崩壊熱が ${decay}（定格の ${share}）出続けています。`,
      fissionOnly: (power: string, share: string) => `熱出力は ${power}（定格の ${share}）で、すべて核分裂の熱です。崩壊熱は、無しにしてあります。`,
      none: (power: string) => `核分裂はほぼ止まり、熱出力は ${power} です。崩壊熱は、無しにしてあります。`,
    },
    cooling: {
      drives: {
        pump: (flow: string) => `ポンプが、水を回し続けています（流量 ${flow}）。`,
        coasting: (flow: string) => `ポンプは止まりましたが、水はまだ勢いで流れています（流量 ${flow}）。`,
        natural: (flow: string) => `ポンプは止まったままです。温まった水が浮く力で、定格の ${flow} の流れが続いています（自然循環）。`,
        faint: () => 'ポンプは止まったままで、水はほとんど流れていません（流量 0.1% 未満）。',
      } satisfies Record<Drive, (flow: string) => string>,
      going: (list: readonly DestinationWords[]) => `いまの熱の行き先は、${list.map(({ place, heat }) => `${GOING[place]} ${heat}`).join('、')} です。`,
      coming: (list: readonly DestinationWords[]) => `${list.map(({ place, heat }) => `${PLACES[place]}にたまっていた熱が ${heat}`).join('、')} 出ています。`,
      none: '熱の動きは、ごくわずか（0.1 MW 未満）です。',
    },
    legs: {
      sign: ({ way, power: [p, q], reactivity: [a, b] }: LegWords) => `反応度が${way === 'up' ? '正' : '負'}（${along(a, b)} pcm）なので、熱出力は ${p} から ${q} に${way === 'up' ? '上' : '下'}がりました。`,
      still: ({ way, power: [p, q], reactivity: [a, b] }: LegWords) =>
        `反応度はまだ${way === 'up' ? '負' : '正'}ですが、${a} から ${b} pcm に${way === 'up' ? '増えた' : '減った'}ので、熱出力は ${p} から ${q} に${way === 'up' ? '上' : '下'}がりました。`,
      through: ({ way, power: [p, q], reactivity: [a, b] }: LegWords) => `反応度が ${a} から ${b} pcm に${way === 'up' ? '増えた' : '減った'}ので、熱出力は ${p} から ${q} に${way === 'up' ? '上' : '下'}がりました。`,
      same: ({ power: [, q], reactivity: [a, b] }: LegWords) => `熱出力は ${q} のままです。反応度は ${along(a, b)} pcm です。`,
      facts: ({ power: [p, q], reactivity: [a, b] }: LegWords) => `熱出力は、初めが ${p}、終わりが ${q} です。反応度は ${along(a, b)} pcm です。`,
    } satisfies Record<Reason, (words: LegWords) => string>,
    extreme: {
      peak: (time: string, power: string) => `途中（${time}）で、熱出力は最大の ${power} になりました。`,
      trough: (time: string, power: string) => `途中（${time}）で、熱出力は最小の ${power} になりました。`,
    },
    before: (told: string) => `そこまでは、${told}`,
    after: (told: string) => `その後は、${told}`,
    mover: (isUp: boolean, part: string, change: string) => `反応度を${isUp ? '増やした' : '減らした'}のは、主に${part}（${change}）です。`,
    causes: {
      rods: (from: string, to: string) => `制御棒が ${from} から ${to} に動きました。`,
      doppler: (from: string, to: string, isUp: boolean) => `燃料が ${from} から ${to} に${isUp ? '温まり' : '冷え'}ました。`,
      moderator: (from: string, to: string, isUp: boolean) => `1 次系の水が ${from} から ${to} に${isUp ? '温まり' : '冷え'}ました。`,
      xenon: (from: string, to: string, isUp: boolean) => `キセノンの量が ${from} から ${to} に${isUp ? '増え' : '減り'}ました。`,
      boron: (from: string, to: string, isUp: boolean) => `ホウ素が ${from} から ${to} に${isUp ? '濃く' : '薄く'}なりました。`,
    } satisfies Record<Part, (from: string, to: string, isUp: boolean) => string>,
    calm: {
      main: (power: string, reactivity: string) => `落ち着いています。熱出力は ${power}、反応度は ${reactivity} pcm です。`,
      balance: (power: string, turbine: string) => `出る熱の ${power} と、タービンが使う熱の ${turbine} が、釣り合っています。`,
      balanceWithDump: (power: string, turbine: string, dump: string) => `出る熱の ${power} と、出ていく熱（タービン ${turbine}、2 次系の弁 ${dump}）が、釣り合っています。`,
      split: (electric: string, waste: string) => `そのうち ${electric} が電気に、${waste} が捨てる熱になります。`,
    },
    since: {
      lessons: {
        rods: (power: string) => `制御棒を動かしましたが、負荷が同じなので、熱出力は始めと同じ ${power} です。変わったのは温度です。`,
        load: () => '制御棒の位置は始めと同じですが、熱出力は、負荷に見合う大きさに変わりました。',
        boron: (power: string) => `ホウ素の濃度を変えましたが、制御棒を動かしたときと同じく、負荷が同じなので、熱出力は始めと同じ ${power} です。変わったのは温度です。`,
        /** 自動の調整が入っていて、負荷も棒の位置も、始めと違う */
        auto: (power: string) => `落ち着いた熱出力は、負荷と同じ ${power} です。制御棒の位置で変わったのは、水の温度です。`,
      },
      main: (list: readonly (readonly [key: Compared, from: string, to: string])[]) => `始めと比べて、${list.map(([key, from, to]) => `${COMPARED[key]}は ${from} から ${to}`).join('、')} に変わりました。`,
      parts: (list: readonly (readonly [part: string, value: string])[]) => `反応度は、${list.map(([part, value]) => `${part} ${value}`).join('、')} pcm が打ち消し合っています。`,
    },
    xenon: {
      moved: ({ isUp, from, to, change }: XenonWords) => `キセノンの量（定格の釣り合いを 1 とする）は ${from} から ${to} に${isUp ? '増えて' : '減って'}、反応度を ${change} pcm ${raised(!isUp)}ました。`,
      /** 書いた桁で足すと、最後の 1 桁が、量の差とずれることがある（P41） */
      flows: (flows: XenonWords['flows']) => `内訳（丸めた値）は、${(Object.keys(FLOWS) as XenonPart[]).map((part) => `${FLOWS[part]} ${flows[part]}`).join('、')} です。`,
      /** 区間と、いまの向きが逆 */
      turned: (isRaising: boolean, pace: string) => `いまは逆に、1 時間に ${pace} pcm の速さで、反応度を${raised(isRaising)}ています。`,
      pace: (isRaising: boolean, pace: string) => `キセノンは、いま、1 時間に ${pace} pcm の速さで、反応度を${raised(isRaising)}ています。`,
      /** その向きで、いちばん大きい内訳。量の、1 時間あたり */
      main: {
        fromIodine: (rate: string) => `増える分が、減る分を上回っています。増える分のうち、いちばん大きいのは、${FLOWS.fromIodine}増える分（量で、1 時間に ${rate}）です。`,
        fromFission: (rate: string) => `増える分が、減る分を上回っています。増える分のうち、いちばん大きいのは、${FLOWS.fromFission}増える分（量で、1 時間に ${rate}）です。`,
        absorbed: (rate: string) => `減る分が、増える分を上回っています。減る分のうち、いちばん大きいのは、${FLOWS.absorbed}減る分（量で、1 時間に ${rate}）です。`,
        decayed: (rate: string) => `減る分が、増える分を上回っています。減る分のうち、いちばん大きいのは、${FLOWS.decayed}減る分（量で、1 時間に ${rate}）です。`,
      } satisfies Record<XenonPart, (rate: string) => string>,
      goesOn: 'キセノンは、まだ、ゆっくり動き続けます。',
    },
    /** キセノンの動きを、温度の動きが打ち消した */
    offset: {
      balance: ({ isXenonUp, xenon, causes }: OffsetWords) =>
        `キセノンが反応度を ${xenon} pcm ${raised(!isXenonUp)}、${causes.map(({ part, isRaising, change }) => `${heated(part, isRaising)} ${change} pcm ${raised(isRaising)}`).join('、')}ました。合わせると、ほぼ 0 です。`,
      result: ({ power, water: [from, to] }: OffsetWords) =>
        `熱出力は ${power.join('〜')} ${power.length > 1 ? 'の間' : 'のまま'}で、1 次系の水は ${from === to ? `${to} から、ほとんど動いていません` : `${from} から ${to} になりました`}。`,
    },
    /** 棒を全部抜いたときの反応度。`short` は、全部抜いても臨界に届かない。`edge` は、書いた桁で 0 */
    rodsOut: {
      crossed: {
        enough: (time: string) => `${time}に、棒を全部抜いたときの反応度が 0 以上になり、全部抜けば、臨界に届くようになりました。`,
        short: (time: string) => `${time}に、棒を全部抜いたときの反応度が 0 を下回り、全部抜いても、臨界に届かなくなりました。`,
      },
      now: (value: string) => `いまは ${value} pcm です。`,
      enough: (value: string) => `棒を全部抜いたときの反応度は ${value} pcm です。0 以上なので、全部抜けば、臨界に届きます。`,
      short: (value: string) => `棒を全部抜いたときの反応度は ${value} pcm です。負なので、全部抜いても、臨界に届きません。`,
      edge: (value: string) => `棒を全部抜いたときの反応度は ${value} pcm です。臨界に届くかどうかの、ちょうど境です。`,
    },
    /** スクラムの後に、臨界に戻った */
    back: {
      lasting: (fission: string, before: string | null, after: string) => `制御棒は入ったままなのに、核分裂が続いています。核分裂の熱は ${fission} MW、反応度は ${along(before ?? after, after)} pcm です。`,
      crossed: (before: string, after: string) => `制御棒は入ったままなのに、反応度が 0 を超えました（${before} → ${after} pcm）。`,
      positive: (value: string) => `制御棒は入ったままなのに、反応度が正（${value} pcm）になっています。`,
      fission: (heat: string) => `核分裂の熱は ${heat} MW です。`,
      faint: '核分裂の熱は、まだ、ごくわずか（0.1 MW 未満）です。',
      raised: (list: readonly (readonly [part: string, value: string])[]) => `始めから反応度を増やしたのは、主に、${list.map(([part, value]) => `${part}（${value}）`).join('と')}です。`,
    },
    unsettled: {
      filling: (place: string, rate: string) => `まだ落ち着いていません。${place}に、毎秒 ${rate} MJ の熱がたまっています。`,
      emptying: (place: string, rate: string) => `まだ落ち着いていません。${place}にたまっていた熱が、毎秒 ${rate} MJ ずつ減っています。`,
    },
    places: { fuel: PLACES.fuel, water: PLACES.water, steamSide: PLACES.steamSide },
    standing: (power: string, reactivity: string) => `熱出力は ${power}、反応度は ${reactivity} pcm です。`,
    planned: (time: string, change: string) => `${time}に、予定の操作が入ります（${change}）。`,
    guide: (step: string, run: string) => `「${step}」で 1 区間ずつ、「${run}」で続けて進みます。`,
  },
  /** 制御棒の自動の調整の解説（設計書 9.9）。温度は単位まで、量はポイントの数だけ */
  rodStory: {
    auto: {
      on: (goal: string, start: string) => `制御棒の自動の調整が入っています。水の温度の目標は、いまの負荷では ${goal} です。水の温度と目標の差に、核分裂の出力と負荷の食い違いの分を足した大きさが、${start} に届くと、制御棒を動かします。`,
      off: '制御棒の自動の調整は、切ってあります。制御棒は、手で動かします。',
    },
    route: {
      amounts: (list: readonly AmountWords[], turns: number | null) =>
        `自動の調整は、制御棒を${list.map(({ side, amount }, i) => `${amount === null ? 'わずかに' : `${i === 0 ? ' ' : ''}${amount} ポイント`}${RODS[side].stem}`).join('、')}ました${turns === null ? '' : `（途中で、向きを ${turns} 回変えました）`}。`,
      turned: (side: Side, from: string, turn: string, to: string) => `自動の調整が、制御棒を ${from} から ${turn} まで${RODS[side].past}後、${to} まで${RODS[side === 'in' ? 'out' : 'in'].stem}ました。`,
      moved: ({ side, from, to, turns, range }: MovedWords) =>
        turns === null ? `自動の調整が、制御棒を ${from} から ${to} まで${RODS[side].stem}ました。` : `自動の調整が、制御棒を ${from} から ${to} に動かしました。途中で、向きを ${turns} 回変えています。${spanOf(range)}`,
      slight: (side: Side, rod: string) => `自動の調整が、制御棒をわずかに${RODS[side].stem}ました（${rod}）。`,
      returned: (rod: string, turns: number, range: MovedWords['range']) => `自動の調整は、向きを ${turns} 回変えて、制御棒を同じ位置（${rod}）に戻しました。${spanOf(range)}`,
    },
    /** `other` は、もう 1 つのわけ。少なければ null */
    why: (side: Side, main: CauseWords, other: CauseWords | null) =>
      other === null ? `${RODS[side].past}のは、おもに、${causeOf(side, main)}ためです（${main.time}）。` : `${RODS[side].past}のは、${causeOf(side, main)}こと（${main.time}）と、${causeOf(side, other)}こと（${other.time}）のためです。`,
    goal: (from: string, to: string, isUp: boolean) => `負荷に合わせて、目標は ${from} から ${to} に${isUp ? '上' : '下'}がりました。`,
    limit: (side: Side, time: string) => `${time}に、制御棒を${RODS[side].end}りました。`,
    end: {
      manual: 'その後、自動の調整を切りました。',
      /** `time` は、着いた時刻。その間に着いたのでなければ null */
      stuck: (side: Side, time: string | null) => (time === null ? `いまは${RODS[side].end}った所にあり、その先へは動けません。` : `${time}に${RODS[side].end}り、そこで止まりました。`),
      moving: (side: Side) => `いまも${RODS[side].on}います。`,
      starting: (side: Side) => `いまは、${RODS[side].stem}始めるところです。`,
      limit: (side: Side, time: string | null) => `${time === null ? '' : `${time}に`}${RODS[side].end}った所で止まりました。`,
      cut: '動かしている途中で、自動の調整を切りました。入れ直した後は、まだ動かしていません。',
      below: (stop: string) => `温度と目標の差と、食い違いの分の合計が、大きさで ${stop} を下回った所で止まりました。`,
      now: (total: string, start: string, isNear: boolean) => `いまの合計は ${total} で、${isNear ? `大きさが、動かし始める ${start} の、すぐ手前です` : `大きさが、動かし始める ${start} に届いていません`}。`,
    },
    reactivity: {
      alone: (words: RodReactivityWords) => `反応度も、制御棒の分${words.isMixed ? '（手で動かした分も含みます）' : ''}だけ、${words.total} pcm 動きました。`,
      /** 棒の分と合計の数が違うとき */
      mostly: ({ rods, total, isMixed }: RodReactivityWords) => `反応度は、おもに制御棒の分（${rods} pcm${isMixed ? '。手で動かした分も含みます' : ''}）で、差し引き ${total} pcm 動きました。`,
      cancelled: (words: RodReactivityWords) => `反応度は、${mixed(words)} pcm が打ち消し合い、合わせて ${words.total} pcm でした。`,
      net: (words: RodReactivityWords) => `反応度は、${mixed(words)} pcm で、差し引き ${words.total} pcm 動きました。`,
      against: (part: string) => `${part}と制御棒の分は、打ち消し合う向きです。`,
    },
    stuck: {
      main: (side: Side) => `制御棒は${RODS[side].end}っていて、これ以上は、反応度を${side === 'out' ? '足せ' : '引け'}ません。`,
      water: ({ water, gap, isHotter }: WaterWords) => (gap === null ? `水は、目標とほぼ同じ ${water} です。` : `水は、目標より ${gap} ${isHotter ? '高' : '低'}い ${water} です。`),
      /** 始めと比べた反応度 */
      parts: (list: readonly { readonly part: 'moderator' | 'xenon' | 'boron'; readonly isRaising: boolean; readonly change: string }[]) =>
        `始めと比べて、反応度を、${list.map(({ part, isRaising, change }) => `${part === 'moderator' ? `水が${isRaising ? '冷えた' : '温まった'}分（減速材）が` : part === 'xenon' ? 'キセノンが' : 'ホウ素が'} ${change} pcm ${raised(isRaising)}`).join('、')}ています。`,
    },
    lack: {
      main: ({ most, time, now, isNow }: LackWords) =>
        `蒸気の圧力が下がり、タービンの弁を全開にしても、使える熱が、負荷に届き${now === null ? 'ませんでした' : 'ません'}。${now !== null && isNow !== false ? `足りないのは、いま${isNow ? 'が最大で' : ''}、定格の ${most} です。` : `足りないのは、最大で定格の ${most}（${time}）${now === null ? 'でした。いまは、足りています。' : `、いまは ${now} です。`}`}`,
    },
    still: {
      short: (words: StillWords, start: string) => `${sumOf(words)} です。大きさが、動かし始める ${start} に届いていないので、自動の調整は、制御棒を動かしません。`,
      near: (words: StillWords, start: string) => `${sumOf(words)} です。大きさが、動かし始める ${start} の、すぐ手前なので、自動の調整は、制御棒をまだ動かしません。`,
      reached: (words: StillWords, side: Side, start: string) => `${sumOf(words)} です。大きさが、動かし始める ${start} に届いたので、自動の調整は、これから制御棒を${RODS[side].stem}ます。`,
      going: (words: StillWords, side: Side, stop: string) => `${sumOf(words)} です。自動の調整は、大きさが ${stop} を下回るまで、制御棒を${RODS[side].stem}続けます。`,
    },
    held: (rod: string) => `自動の調整を切ったので、制御棒は、いまの ${rod} で止まります。この後は、手で動かせます。`,
    /** 段落の終わりに添える文 */
    additions: {
      load: (goal: string, now: string, isUp: boolean, time: string) => `負荷は ${goal} へ${isUp ? '上' : '下'}がる途中で、いま ${now} です（着くまで ${time}）。`,
      lack: (most: string, isNow: boolean) => `タービンが使える熱は、負荷に足りま${isNow ? 'せん' : 'せんでした'}（最大で、定格の ${most}）。`,
    },
  },
  events: {
    scheduled: (change: string) => `予定の操作: ${change}`,
    skipped: (names: string) => `（スクラムの後なので、${names}の操作は、行っていません）`,
    joint: '、',
    arrow: (from: string, to: string) => `${from} → ${to}`,
    withValue: (value: string) => `（${value}）`,
    values: { fission: (value: string) => `核分裂 ${value}`, flow: (value: string) => `流量 ${value}` },
    rodArrived: '制御棒が目標に着いた',
    rodLimit: { out: '制御棒を抜ききった', in: '制御棒を入れきった' },
    /** 自動の調整を、手で入れた、切った、切って別の位置へ動かした */
    rodControl: { on: '自動の調整を入れた', off: (rod: string) => `自動の調整を切った（制御棒は ${rod}）`, moved: (rod: string) => `自動の調整を切り、制御棒を ${rod} へ` },
    boronArrived: 'ホウ素が目標の濃度に着いた',
    /** 棒を全部抜いたときの反応度が、0 以上になったか、負になったか */
    rodsOut: { enough: '棒を全部抜けば、臨界に届くようになった', short: '棒を全部抜いても、臨界に届かなくなった' },
    reliefOpen: '逃がし弁が開いた',
    reliefClose: '逃がし弁が閉じた',
    critical: '臨界に届いた',
    scram: (reason: string) => `スクラム: ${reason}`,
    rangeEnd: (reason: string) => `計算の範囲の端: ${reason}`,
    scrams: {
      power: '核分裂の出力が高すぎる',
      'startup-power': '核分裂の出力が、起動のときの条件より高い',
      'high-pressure': '圧力が高すぎる',
      'low-pressure': '圧力が低すぎる',
      'low-flow': '流量が低すぎる',
      manual: '手動',
    } satisfies Record<ScramReason, string>,
    ends: {
      prompt: '反応度が、即発臨界に届いた',
      boiling: '炉心の出口の水が、沸点に届いた',
      fuel: '燃料の平均の温度が、上限に届いた',
      pressure: '1 次系の圧力が、上限に届いた',
      full: '加圧器が、ほぼ水で満ちた',
      empty: '加圧器の水が、ほぼ無くなった',
    } satisfies Record<RangeEndOf<'pwr'>, string>,
  },
  stops: {
    atEnd: (reason: string) => `計算の範囲の端にいるので、これより先へは進めません（${reason}）。Step Back で戻るか、Reset でやり直してください。`,
    neutron: 'この先は、中性子の式が解けないので、計算できません。Step Back で戻るか、Reset でやり直してください。',
    'not-finite': 'この先は、温度・流量・圧力が求まらないので、計算できません。Step Back で戻るか、Reset でやり直してください。',
    scheduled: '予定の操作の直前です。',
    mark: '1 時間の目盛りまで、大きなできごとは起きませんでした。',
    slowMark: '24 時間の目盛りまで、大きなできごとは起きませんでした。',
    latest: 'いちばん新しい記録に着きました。',
    interrupted: '途中で止めました。',
  },
  /** 組み替える値の名前と、入り切りの書き方 */
  settings: {
    names: { doppler: 'ドップラーの係数', moderator: '減速材の係数', void: 'ボイド係数', decay: '崩壊熱', auto: '自動スクラムの始めの値', rodAuto: '自動の調整の始めの値' } satisfies Record<SettingKey, string>,
    decay: { on: '有り', off: '無し' },
  },
  changes: {
    title: '標準と違う値',
    none: 'なし',
    standard: (value: string) => `（標準 ${value}）`,
    restore: '戻す',
    restart: '戻して始めから',
    /** 読み上げの名前。左は、ボタンの字 */
    action: (label: string, name: string) => `${name}を${label}`,
  },
  figures: {
    title: '大きく見る図',
    names: { plant: '系統図', reactivity: '反応度', wave: '波形' } satisfies Record<Figure, string>,
  },
  plant: {
    note: '部品の形と大きさ、落ちている棒の位置は模式。水と蒸気と燃料の色は温度、白い印の長さは流れの大きさ。灰色の管は、温度を計算していない。',
    rods: '制御棒',
    inserted: (value: string) => `挿入 ${value}`,
    /** 制御棒を、自動の調整が動かしているか。右は、読み上げの字 */
    rodModes: { auto: ['自動', '自動'], in: ['自動 ↓', '自動で入れている'], out: ['自動 ↑', '自動で抜いている'], manual: ['手動', '手動'] },
    fuel: '燃料',
    fission: '核分裂',
    outlet: '出口',
    inlet: '入口',
    pressurizer: '加圧器',
    relief: '逃がし弁',
    open: '開',
    shut: '閉',
    pump: 'ポンプ',
    flow: '流量',
    steamGenerator: '蒸気発生器',
    turbine: 'タービン',
    generator: '発電機',
    condenser: '復水器',
    waste: '排熱',
    dump: '2 次系の弁',
  },
  reactivity: {
    heading: '反応度の内訳（pcm）',
    parts: { rods: '制御棒', doppler: 'ドップラー', moderator: '減速材', xenon: 'キセノン', boron: 'ホウ素', total: '合計', rodsOut: '全部抜くと' },
    note: '始めの釣り合いからの変化（pcm）。',
    rodsOut: '枠だけの棒は、棒を全部抜いたときの反応度。合計には入らない。',
    noSlow: 'この実験では、キセノンとホウ素を計算していません。',
    before: '1 つ前の記録',
    prompt: (value: string) => `即発臨界 ${value}`,
  },
  wave: {
    title: '波形に出す値',
    names: { power: '出力と反応度', heat: '温度と圧力', slow: 'キセノン', level: '起動', rods: '自動の調整' } satisfies Record<Wave, string>,
    heading: (name: string, span: string) => `波形: ${name}（${span}）`,
    span: '横軸の長さ',
    spans: { 60: '1 分', 600: '10 分', 3600: '1 時間', 86400: '1 日', 172800: '2 日' } satisfies Record<Span, string>,
    quantities: { power: '熱出力', neutron: '核分裂の出力', level: '核分裂の出力', electric: '発電', reactivity: '反応度の合計', fuel: '燃料の平均の温度', water: '1 次系の平均の温度', pressure: '1 次系の圧力', iodine: 'ヨウ素の量', xenon: 'キセノンの量', rodsOut: '棒を全部抜いたときの反応度', goal: '目標の温度', rod: '制御棒の挿入' },
    rated: '定格を 100 とする',
    /** 水の温度と、目標の温度の段 */
    withGoal: '1 次系の温度、破線は目標',
    balanced: '定格で釣り合った量を 1 とする',
    lane: (name: string, unit: string) => `${name}（${unit}）`,
    marks: { operation: '操作', scram: 'スクラム', relief: '逃がし弁', end: '範囲の端', short: '臨界に届かない', enough: '臨界に届く', critical: '臨界', out: '抜ききった', in: '入れきった' },
    joint: '・',
    /** 名前が入り切らないとき */
    others: (name: string) => `${name} ほか`,
    decay: '核分裂の出力が下がっても、崩壊熱が残るので、熱出力は同じ割合では下がらない。',
    scaled: '縦の範囲は、出ている線に合わせて変わる。',
    level: '出力の段は、1 目盛りごとに 10 倍。縦の範囲は、出ている線に合わせて変わる。',
    dropped: (time: string) => `${time}より前の記録は、上限で捨てられました。`,
    opened: (time: string) => `共有 URL で開いたので、${time}より前の記録はありません。`,
  },
  meters: {
    title: '計測',
    power: '熱出力',
    electric: '発電',
    reactivity: '反応度',
    fuel: '燃料の平均の温度',
    pressure: '1 次系の圧力',
    margin: '沸騰までの余裕',
    powerNote: (share: string, fission: string, decay: string) => `${share}、核分裂 ${fission}、崩壊熱 ${decay}`,
    electricNote: (share: string) => `定格の ${share}`,
    reactivityNote: (ratio: string, delayed: string) => `${delayed} pcm の ${ratio} 倍`,
    fuelNote: (water: string) => `1 次系の平均 ${water}`,
    pressureNote: (rated: string) => `定格 ${rated}`,
    marginNote: (boiling: string) => `沸点 ${boiling}`,
    /** 制御棒の自動の調整を計算する原子炉だけ */
    water: '1 次系の温度',
    waterNote: (goal: string) => `目標 ${goal}`,
  },
  tabs: { title: '詳しい値', names: { values: '値', rebuild: '組み替え', compare: '前と後', history: '履歴' } satisfies Record<Tab, string> },
  values: {
    balance: (from: string, to: string) => `この区間の熱の収支（${from} → ${to}）`,
    noBalance: '始まりの状態と、操作だけの記録には、熱の収支がありません。時間が過ぎていないためです。',
    openedBalance: '共有 URL で開いた状態には、1 つ前の記録が無いので、熱の収支がありません。',
    droppedBalance: 'この記録より前は、上限で捨てられました。そのため、熱の収支は残っていません。',
    fission: '核分裂で出た熱',
    decay: '崩壊熱',
    usedByTurbine: 'タービンが使った熱',
    lostByDump: '2 次系の弁から逃げた熱',
    storedInFuel: '燃料にたまった熱',
    storedInWater: '1 次系の水にたまった熱',
    storedInSteamSide: '2 次側にたまった熱',
    residual: '残り（計算の誤差）',
    residualNote: '出た熱から、出ていった熱と、たまった熱を引いた残り。0 なら、収支が合っています。',
    now: 'この瞬間の値',
    fuelToWater: '燃料から水へ',
    waterToSteam: '水から 2 次側へ',
    turbine: 'タービンが使う熱',
    dump: '2 次系の弁から',
    waste: '捨てる熱',
    wasteNote: 'タービンが使う熱のうち電気にならないぶんと、2 次系の弁から逃げる熱。復水器から海などへ捨てます。',
    efficiency: '効率（決めた値）',
    efficiencyNote: 'タービンが使う熱のうち、電気になる割合。計算した値ではなく、決めた値です。',
    inlet: '炉心の入口',
    outlet: '炉心の出口',
    steamSide: '2 次側の温度',
    flow: '1 次系の流量',
    slow: 'キセノンとホウ素（量は、定格で釣り合ったときを 1 とする）',
    rodsOut: '棒を全部抜いたときの反応度',
    rodsOutNote: 'いまの温度・キセノン・ホウ素のまま、棒を全部抜いたとしたときの反応度です。負なら、棒を全部抜いても、臨界に届きません。',
    iodine: 'ヨウ素の量',
    xenon: 'キセノンの量',
    boron: 'ホウ素の濃度',
    boronGoal: 'ホウ素の目標',
    rates: 'キセノンの増減（1 時間あたり）',
    fromIodine: 'ヨウ素から',
    fromFission: '核分裂から直接',
    absorbed: '中性子を吸って',
    decayed: '自然に壊れて',
    pressurizerWater: '加圧器の水',
    rodControl: {
      title: '制御棒の自動の調整',
      goal: '目標の温度',
      /** `none` と `full` は、負荷が 0% と 100% のときの目標 */
      goalNote: (none: string, full: string) => `いまの負荷での、1 次系の平均の温度の目標。負荷が 0% なら ${none}、100% なら ${full} で、間はまっすぐ結びます。`,
      error: '温度と目標の差',
      lead: '食い違いの分',
      leadNote: '核分裂の出力と負荷の差の、変わったばかりの分を、温度に直した値。差が変わらなくなれば、0 に近づきます。',
      total: '合計',
      totalNote: '温度と目標の差と、食い違いの分を足した値。正なら制御棒を入れ、負なら抜きます。',
      motion: '制御棒の動き',
      motions: { in: '入れている', out: '抜いている', still: '動かない', 'stuck-in': 'もう入らない', 'stuck-out': 'もう抜けない', manual: '手動', scrammed: 'スクラムの後' },
      load: 'いまの負荷',
      rule: ({ start, stop, slowTo, slow, fastFrom, fast }: RodRuleWords) => `自動の調整の決まり: 合計の大きさが ${start} に届くと動かし始め、${stop} を下回ると止める。動かす速さは、${slowTo} までは 1 分に ${slow} ポイント、${fastFrom} から上は 1 分に ${fast} ポイントで、間はまっすぐ結ぶ。`,
    },
    trips: (power: string, high: string, low: string, flow: string) => `自動スクラムの条件: 核分裂の出力が ${power} を超える。1 次系の圧力が ${high} を超えるか、${low} を下回る。流量が ${flow} を下回る。`,
    tripsOff: 'いまは、自動スクラムを切ってあります。',
  },
  rebuild: {
    apply: 'この値で、始めからやり直す',
    note: '押すまでは、何も変わりません。やり直すと、操作で変えた値は、始めの値に戻ります。自動スクラムは、いまの入り切りを引き継ぎます。',
    /** 制御棒の自動の調整を計算する原子炉での、同じ注意 */
    autoNote: '押すまでは、何も変わりません。やり直すと、操作で変えた値は、始めの値に戻ります。自動の調整と自動スクラムは、いまの入り切りを引き継ぎます。',
    lesson: '係数を 0 にするか、崩壊熱を無しにすると、その働きが無いときの動きを見られます。',
    range: (min: string, max: string) => `${min}〜${max}`,
    wrong: (min: string, max: string) => `${min} から ${max} までの数にしてください`,
    /** 押せないわけ */
    same: 'いまの原子炉と同じ値です。どれかを変えると、押せます。',
    autoSame: 'いまの原子炉と同じ値です。どれかを変えるか、自動の調整を入り切りすると、押せます。',
    outside: '数でないか、範囲の外の値があります。',
    decay: '崩壊熱を出す',
  },
  compare: {
    title: '比べ方',
    names: { operation: '操作の前と、いま', rebuild: '組み替えの前と後' },
    columns: { item: '値', before: '前', now: 'いま', after: '後', change: '差' },
    /** 値の名前に、単位などを添える */
    named: (name: string, note: string) => `${name}（${note}）`,
    joint: '、',
    quantities: {
      power: '熱出力',
      electric: '発電',
      rods: '反応度: 制御棒',
      doppler: '反応度: ドップラー',
      moderator: '反応度: 減速材',
      xenon: '反応度: キセノン',
      boron: '反応度: ホウ素',
      rodsOut: '棒を全部抜いたとき',
      fuel: '燃料の平均の温度',
      water: '1 次系の平均の温度',
      /** 目標の 2 つは、制御棒の自動の調整を計算する原子炉だけ */
      goal: '目標の温度',
      error: '温度と目標の差',
      pressure: '1 次系の圧力',
      margin: '沸騰までの余裕',
      flow: '1 次系の流量',
      /** 起動の原子炉だけ */
      times: '中性子の倍率',
    },
    timesUnit: '倍',
    pick: 'この記録を「前」にする',
    kinds: { picked: '「前」は、選んだ記録です。', scheduled: '「前」は、予定の操作が入る直前の記録です。', start: '「前」は、始まりの記録です。', opened: '「前」は、共有 URL で開いた、いちばん古い記録です。' },
    noBefore: 'この履歴には、操作の前の記録がありません。「この記録を『前』にする」を押すと、いまの記録を「前」にして、その後と比べられます。',
    noEarlier: '組み替えると、組み替える前の原子炉と、同じ時刻の値を並べます。組み替える前に、比べたい時刻まで動かしてください。',
    pending: '計算しています。',
    lost: (time: string, limit: string) => `${time}より前の記録が残っていないので、比べられません。履歴に残るのは、新しい ${limit} 件までです。`,
    unchanged: { name: '変えた値', value: 'なし' },
    highest: '熱出力の最大',
    since: (time: string) => `${time}から`,
    scram: { name: 'スクラム', none: 'していない', at: (time: string, reason: string) => `${time}（${reason}）` },
    end: { name: '計算の範囲の端', none: '届いていない' },
    operated: '途中で操作を変えたので、条件が違います。',
    /** 組み替える前が、共有 URL で途中から開いたもの */
    opened: (time: string) => `組み替える前は、共有 URL で ${time}の状態から開きました。それより前に操作を変えていたかは、分かりません。`,
    beforeOpened: (time: string) => `組み替える前は、共有 URL で ${time}の状態から開いたので、それより前の時刻では比べられません。`,
    short: (time: string) => `組み替える前は、${time}までしか動かしていないので、その時刻で比べています。`,
  },
  history: {
    none: '残っている記録に、できごとはありません。',
    note: '押すと、その記録へ移ります。',
    control: (change: string) => `操作: ${change}`,
    planned: (change: string) => `${change} の予定`,
    plannedSkips: (names: string) => `（スクラムの後なので、${names}の操作は、行いません）`,
    older: (count: string) => `もっと古い ${count} 件も出す`,
  },
  /** 起動の実験だけの文（設計書 8.8）。ここに無いものは、上と同じ */
  startup: {
    /** 「次のできごとまで」と「できごとで止める」の説明 */
    notes: {
      nextEvent: 'スクラム、逃がし弁が開く、臨界に届く、予定の操作の直前、のどれかまで進めます。何も起きなければ、次の 1 時間の目盛りで止まります。',
      stopsAtEvents: 'スクラムしたとき、逃がし弁が開いたとき、臨界に届いたときに、Run を止めます。計算の範囲の端では、いつも止まります。',
    },
    /** 倍率の、大きい数の単位 */
    large: [[1e8, ' 億'], [1e4, ' 万']] as LargeUnits,
    times,
    /** 「10⁻⁸」の読み上げ */
    power: (exponent: string) => `10 の${exponent.startsWith('-') ? `マイナス ${exponent.slice(1)}` : ` ${exponent}`} 乗`,
    /** 10 倍になるまでの時間と、出さないわけ */
    tenfold: {
      under: '1 秒未満',
      none: { settled: 'ほぼ落ち着いた', falling: '増えていない', slow: '増え方は、ごくわずか' } satisfies Record<NoTenfold, string>,
    },
    meters: {
      times: '中性子の倍率',
      /** 倍率の数を受け取る。英語では、欄に入らないので、数だけを書く */
      value: times,
      goal: (multiple: string) => `釣り合う量は ${times(multiple)}`,
      near: '臨界のすぐ手前',
      rising: '釣り合う量は無い',
      hot: '始めを 1 とする',
      tenfold: (time: string) => `いまの増え方で、10 倍まで ${time}`,
    },
    reactivityNote: '0 は臨界。制御棒は、始めの温度で臨界になる位置からの変化。ドップラーと減速材は、始めの温度からの変化（pcm）。',
    values: {
      title: '起動（中性子の倍率は、始めを 1 とする）',
      times: '中性子の倍率',
      goal: '源と釣り合う量',
      goalNote: 'いまの反応度のままなら、中性子が落ち着く量。臨界の手前にだけ、あります。',
      /** 釣り合う量を書かないわけ */
      near: '臨界のすぐ手前',
      rising: '無い',
      hot: '熱が出ている間は、出さない',
      tenfold: 'いまの増え方で、10 倍になるまで',
      scrammed: 'スクラムの後は、出さない',
      unknown: '計算できない',
      ratio: '反応度と、遅発中性子の割合',
      zeroRod: '始めの温度で臨界になる棒の位置',
      trips: (startup: string, usual: string) => `${startup} は、起動のときの条件です（定格で動かすときは ${usual}）。`,
    },
    /** 解説（設計書 8.9）。倍率は「14.9 倍」のように、単位まで受け取る */
    story: {
      stopped: (under: string) => `制御棒が全部入っていて、反応度は、臨界より ${under} pcm 低い値です。中性子は、源が出す分と釣り合う量で落ち着いています。この量を、1 倍とします。`,
      reached: ({ time, rod, times: multiple, cause, isBack, fallen }: ReachedWords) =>
        `${time}に、${cause === null ? '' : cause === 'rods' ? '制御棒を抜いて、' : '水が冷えて、'}臨界に届きました（棒 ${rod}、始めの ${multiple}）。${isBack ? 'その後、反応度が負に戻り、いまは臨界の手前です。' : fallen === null ? 'ここから先は、釣り合う量がありません。' : `いまの反応度は ${fallen} pcm です。`}`,
      multiples: {
        now: (to: string) => `中性子は、始めの ${to}です。`,
        same: (to: string) => `中性子は、始めの ${to}のままです。`,
        moved: (from: string, to: string, isUp: boolean) => `中性子は、始めの ${from}から ${to}に${isUp ? '増え' : '減り'}ました。`,
        turned: ({ isPeak, time, from, turn, to }: TurnWords) => `中性子は、始めの ${from}から、いったん ${turn}まで${isPeak ? '増えて' : '減って'}（${time}）、${to}になりました。`,
      },
      shift: {
        same: (total: string, isCold: boolean) => `${isCold ? '熱がまだほとんど出ていないので、' : ''}反応度は ${total} pcm のまま、変わりません。`,
        /** 合計が動いていないか、温度の分のわずかな動き（書いた桁より下）で逆に動いていれば、「ので」と書かない */
        rods: (total: ChangeWords, isOut: boolean) => (total.from === null || total.isUp !== isOut ? `制御棒を${isOut ? '抜き' : '入れ'}ましたが、${moved('反応度', total)}` : `制御棒を${isOut ? '抜いた' : '入れた'}ので、${moved('反応度', total)}`),
        /** 温度の分の合計。書いた桁で 0 なら null */
        warmth: (value: string | null) => (value === null ? '温度の分は、まだほとんどありません。' : `温度の分は ${value} pcm のままです。`),
        returned: (isOut: boolean, rod: string, farthest: string, total: string) => `制御棒を ${rod} まで${isOut ? '抜いて' : '入れて'}、戻しました。反応度は、途中で ${farthest} pcm まで${isOut ? '上' : '下'}がり、いまは ${total} pcm です。`,
        warmed: ({ warmed, isSlight, gaps, total, doppler, moderator }: WarmedWords) =>
          `${isSlight && warmed.length > 1 ? 'どちらもわずかに（0.1 ℃ より小さく）、' : ''}${warmed.map(({ what, isUp }) => `${WARMED[what]}${isSlight && warmed.length === 1 ? '、わずかに（0.1 ℃ より小さく）' : ''}${isUp ? '温まり' : '冷え'}`).join('、')}ました。${gaps === null ? '' : gapsOf(gaps)}${moved('反応度', total)}温度の分は、ドップラー ${doppler}、減速材 ${moderator} pcm です。`,
        loaded: '熱がほとんど出ていないので、かけた負荷の分だけ、冷えていきます。',
        both: (rods: ChangeWords, warmth: ChangeWords, total: ChangeWords) =>
          `反応度の、制御棒の分は ${rods.from ?? rods.to} から ${rods.to}、温度の分は ${warmth.from ?? warmth.to} から ${warmth.to} pcm に動きました。${total.from === null ? '打ち消し合って、' : '合わせて、'}${moved('反応度', total)}`,
        wandered: (low: string, high: string, total: string) => `反応度は、途中で ${low} と ${high} pcm の間を動いて、いまは ${total} pcm です。`,
      },
      heading: {
        edge: (way: 'moving' | 'up' | 'down' | null) => `臨界のすぐ手前です。${way === null ? '' : { moving: '棒は、まだ動いています。', up: '源の分だけ、増え続けます。', down: 'いまは、減っています。' }[way]}`,
        moving: (goal: string) => `棒が動いているので、源と釣り合う量も動いています（いまは ${goal}）。`,
        settled: (goal: string) => `ほぼ落ち着いています。源と釣り合う ${goal}との差は、1% より小さい値です。`,
        heat: (goal: string, isWarming: boolean, isFlat: boolean) =>
          `源と釣り合う、いまの量（${goal}）の近くです。${isFlat ? `この先、水が${isWarming ? '温まって' : '冷えて'}いきますが、温度の係数がどちらも 0 なので、その量は変わりません。` : `ただし、この先、水が${isWarming ? '温まって' : '冷えて'}いき、その量も動きます。`}`,
        passing: (goal: string, way: 'up' | 'down' | null) => `${way === null ? '' : `いまは${way === 'up' ? '増えて' : '減って'}いて、`}源と釣り合う ${goal}の近くを通っています。まだ、落ち着いていません。`,
        tripping: (goal: string) => `源と釣り合う、いまの量（${goal}）の近くです。ただし、いまの操作のままでは、10 分以内に自動スクラムが働きます。`,
        away: (goal: string, way: 'up' | 'down' | null, isToward: boolean) =>
          way === null ? `源と釣り合うのは、${goal}です。` : `いまは${way === 'up' ? '増えて' : '減って'}${isToward ? `いて、源と釣り合う ${goal}へ向かっています。` : `いますが、源と釣り合うのは ${goal}です。`}`,
      },
      pace: {
        time: (time: string) => `いまの増え方で、10 倍まで ${time}です。`,
        none: { settled: 'ほぼ落ち着いています。', falling: 'いまは、増えていません。', slow: 'いまの増え方は、ごくわずかです。' } satisfies Record<NoTenfold, string>,
      },
      /** 熱が出始めるまでの、増え方 */
      average: (time: string, multiple: string, tenfold: string) => `熱が出始めるまでの ${time}で、${multiple}になりました。平均すると、${tenfold}ごとに 10 倍です。`,
      guess: {
        points: ([one, two]: readonly [PointWords, PointWords]) => `源と釣り合う量は、棒 ${one.rod} で ${one.times}、${two.rod} で ${two.times}です。`,
        rod: (rod: string, isWarmed: boolean) => `この 2 点から、${isWarmed ? 'いまの水の温度で' : ''}臨界になる棒の位置は、${rod} という見込みになります。`,
        beyond: 'この 2 点からは、棒を全部抜いても届かない、という見込みになります。',
        caution: '棒の効き目は、位置によって違います。臨界から遠いほど、見込みは外れやすくなります。',
        none: {
          warmth: '水の温度が始めと違うので、臨界になる棒の位置の見込みは立ちません。この温度のまま、倍率が 1.1 倍以上変わる所まで棒を動かして落ち着かせると、立ちます。',
          little: 'まだほとんど増えていないので、臨界になる棒の位置の見込みは立ちません。',
        },
      },
      /** 落ち着いた後の釣り合い。タービンが熱を使っていないとき */
      balanceByDump: (power: string, dump: string) => `出る熱の ${power} と、2 次系の弁が逃がす熱の ${dump} が、釣り合っています。`,
      warmth: {
        small: '始めとの温度の差は、まだ 0.1 ℃ より小さいままです。',
        gaps: gapsOf,
        parts: ([rods, doppler, moderator]: readonly [string, string, string], total: string) => `反応度は、制御棒 ${rods}、ドップラー ${doppler}、減速材 ${moderator} で、合わせて ${total} pcm です。`,
        flat: (total: string) => `温度の係数がどちらも 0 なので、温度が変わっても、反応度は動きません（${total} pcm）。`,
      },
    },
  },
  /** 沸騰水型だけの文。ここに無いものは、上と同じ */
  bwr: {
    controls: {
      /** 操作の名前。「圧力の調整」は、弁の開きを決めていないこと */
      names: { rod: '制御棒', flow: '再循環の流量', valve: 'タービンの弁', autoScram: '自動スクラム' } satisfies Record<keyof ControlsOf<'bwr'>, string>,
      regulator: '圧力の調整',
      /** 操作の欄に見せる、短い名前。読み上げは、上の名前 */
      short: { flow: '流量', valve: '弁' },
      regulatorNote: '圧力に合わせて、タービンの弁を動かします。切ると、弁は、いまの開きで止まり、手で動かせます。',
      /** 弁を動かせないわけ */
      regulated: 'いまは、圧力の調整が動かしています。手で動かすには、「圧力の調整」を切ってください。',
      scrammedValve: 'スクラムした後は、圧力の調整が弁を動かします。手では動かせません。Step Back で戻るか、Reset でやり直してください。',
      scramNote: '全部の制御棒を下から入れて、核分裂を止めます。',
      /** 標準と違う値に書く、弁の標準 */
      free: '圧力の調整にまかせる',
    },
    events: {
      flowArrived: '再循環の流量が目標に着いた',
      valveArrived: 'タービンの弁が目標に着いた',
      ends: {
        prompt: '反応度が、即発臨界に届いた',
        fuel: '燃料の平均の温度が、上限に届いた',
        pressure: '原子炉の圧力が、上限に届いた',
        depressurized: '原子炉の圧力が、下限に届いた',
      } satisfies Record<RangeEndOf<'bwr'>, string>,
    },
    /** 標準と違う値に添える断り（UI-23） */
    positive: 'ボイド係数は、ふつうの沸騰水型では負です。これは、ボイド係数を正にした、仮の原子炉です。',
    plant: {
      note: '部品の形、水面の高さ（水位は計算していない）、上ほど大きい泡は模式。泡の面積の合計が、泡の割合。水と蒸気と燃料の色は温度、白い印の長さは流れの大きさ。灰色の管は、温度を計算していない。',
      pressure: '圧力',
      void: '泡の割合',
      pump: '再循環ポンプ',
      valve: 'タービンの弁',
      opening: (value: string) => `開き ${value}`,
      underOne: '1% 未満',
      /** 圧力の調整が切れている */
      fixed: '固定',
      bypass: '復水器への弁',
    },
    reactivity: { void: '泡', noSlow: '沸騰水型の実験では、キセノンを計算していません。' },
    wave: { heat: '温度・圧力・泡', pressure: '原子炉の圧力', void: '泡の割合', flow: '再循環の流量' },
    meters: { pressure: '原子炉の圧力', void: '泡の割合', fuelNote: (rated: string) => `定格 ${rated}` },
    values: {
      lostByBypass: '復水器への弁から逃げた熱',
      lostByRelief: '逃がし弁から逃げた熱',
      storedInSteam: '蒸気にたまった熱',
      storedInWater: '水にたまった熱',
      steamToWater: '蒸気から水へ',
      bypass: '復水器への弁から',
      relief: '逃がし弁から',
      wasteNote: 'タービンが使う熱のうち電気にならないぶんと、復水器への弁から逃げる熱。復水器から海などへ捨てます。',
      valve: 'タービンの弁の開き',
      valveGoal: '圧力の調整の目標の開き',
      valveGoalNote: 'いまの圧力から決まる、弁の開き。圧力の調整を切っている間は、弁は、これに従いません。',
      flow: '再循環の流量',
      exitQuality: '炉心の出口の、蒸気の割合（重さ）',
      balancedVoid: '釣り合いの泡の割合',
      balancedVoidNote: 'いまの熱・流量・圧力が続いたときに、泡の割合が落ち着く値。泡は、少し遅れて、この値に近づきます。',
      trips: (power: string, high: string) => `自動スクラムの条件: 核分裂の出力が ${power} を超える。原子炉の圧力が ${high} を超える。`,
    },
    /** 解説。加圧水型と同じ言い回しで足りるものは、上の `story` を使う */
    story: {
      ends: {
        pressure: (value: string) => `原子炉の圧力が ${value} になり、安全弁が開く圧力に届きました。安全弁の働きは計算していないので、ここで終わります。`,
        depressurized: (value: string) => `原子炉の圧力が ${value} まで下がりました。水と蒸気の性質の式を確かめた範囲から外れるので、ここで終わります。`,
      } satisfies Record<Exclude<RangeEndOf<'bwr'>, 'prompt' | 'fuel'>, (value: string) => string>,
      highPressure: (limit: string, value: string | null) => `原子炉の圧力${among(value)}が ${limit} を超えたので、自動スクラムが働きました。`,
      rods: {
        waiting: (rod: string) => `これから、全部の制御棒が、下から入ります。いまの位置は、挿入 ${rod} です。`,
        entering: (rod: string) => `全部の制御棒が、下から入っている途中です。いまの位置は、挿入 ${rod} です。`,
        entered: '全部の制御棒が、下から入り切りました。',
      },
      relief: ({ opened, closed, isOpen, open }: BwrReliefWords) => {
        if (opened + closed > 2) return `逃がし弁が ${opened} 回開きました。原子炉の圧力が ${open} を超えると開き始め、圧力が高いほど大きく開きます。いまは${isOpen ? '開いて' : '閉じて'}います。`;
        if (closed === 0) return `原子炉の圧力が ${open} を超えて、逃がし弁が開き始めました。圧力が高いほど大きく開き、${open} まで下がると閉じます。`;
        if (opened === 0) return `原子炉の圧力が ${open} まで下がって、逃がし弁が閉じました。`;
        return isOpen ? `逃がし弁はいったん閉じましたが、原子炉の圧力がまた ${open} を超えて、開き始めました。` : `原子炉の圧力が ${open} を超えて逃がし弁が開き、${open} まで下がって閉じました。`;
      },
      pendings: { rods: '棒の位置と反応度', flow: '再循環の流量', valve: 'タービンの弁の開き' } satisfies Record<BwrPending, string>,
      held: (valve: string) => `タービンの弁を、いまの開き（${valve}）で止めました。`,
      cause: (from: string, to: string, isUp: boolean) => `泡の割合が ${from} から ${to} に${isUp ? '増え' : '減り'}ました。`,
      pressure: ({ isUp, from, to, isExplained, isRelieving }: PressureWords) =>
        `${isExplained ? `炉心で出る蒸気が、弁${isRelieving ? 'と逃がし弁' : ''}から出ていく蒸気より${isUp ? '多かった' : '少なかった'}ので、` : ''}原子炉の圧力は ${from} から ${to} に${isUp ? '上' : '下'}がりました。`,
      bubbles: (isUp: boolean, from: string, to: string) => `泡の割合は ${from} から ${to} に${isUp ? '増え' : '減り'}ました。`,
      /** 書いた桁で足すと、最後の 1 桁が、泡の割合の差とずれることがある（P41） */
      reasons: {
        main: (words: ReasonWords) => `主に、${reasonIn(words)}ためです（丸めた内訳で ${words.change} ポイント）。`,
        also: (words: ReasonWords) => `${reasonIn(words)}分も、泡を${raised(words.isRaising)}ました（${words.change} ポイント）。`,
        against: (words: ReasonWords) => `${reasonIn(words)}分は、逆に、泡を${raised(words.isRaising)}ました（${words.change} ポイント）。`,
      },
      effect: (isUp: boolean, isRaising: boolean, change: string) => `泡が${isUp ? '増えた' : '減った'}分は、反応度を ${change} pcm ${raised(isRaising)}ました。`,
      noEffect: 'ボイド係数が 0 なので、泡の割合の変化は、反応度に影響しません。',
      /** スクラムの後の、蒸気の行き先 */
      routes: {
        turbine: (valve: string) => `弁の開きは ${valve} で、蒸気は、まだタービンへ流れています。`,
        bypass: (valve: string) => `弁の開きは ${valve} で、蒸気は、タービンを通さずに、復水器へ流しています。`,
        closed: (valve: string) => `弁の開きは ${valve} で、蒸気は、ほとんど出ていっていません。`,
      },
      going: (list: readonly BwrDestinationWords[]) => `いまの熱の行き先は、${list.map(({ place, heat }) => `${BWR_GOING[place]} ${heat}`).join('、')} です。`,
      coming: (list: readonly BwrDestinationWords[]) => `${list.map(({ place, heat }) => `${BWR_PLACES[place]}にたまっていた熱が ${heat}`).join('、')} 出ています。`,
      places: { fuel: BWR_PLACES.fuel, steam: BWR_PLACES.steam, water: BWR_PLACES.water },
      balanceWithRelief: (power: string, turbine: string, relief: string) => `出る熱の ${power} と、出ていく熱（タービン ${turbine}、逃がし弁 ${relief}）が、釣り合っています。`,
      /** 逃がし弁からも出ているときの、タービンの分の内訳（3D-04） */
      split: (electric: string, waste: string) => `タービンに入った熱のうち、${electric} が電気に、${waste} が捨てる熱になります。`,
      lessons: {
        /** `isRaising` は、泡が反応度を増やしたか。燃料は、その逆 */
        flow: (isRaising: boolean) => `制御棒は始めと同じ位置のまま、再循環の流量で、熱出力が変わりました。泡が${raised(isRaising)}た反応度を、燃料が${isRaising ? '温まって' : '冷えて'}打ち消しています。`,
        rods: '始めと違うのは、制御棒の位置だけです。加圧水型と違い、タービンの弁が圧力に合わせて動くので、熱出力は、始めの大きさに戻りきりません。',
      },
      /** ボイド係数が正になりうるしくみ（UI-23） */
      mechanism: '水は、中性子を遅くする一方で、少し吸いもするので、水のほかに中性子を遅くするものがあれば、泡が増えて水が減ったときに、吸われる分が減り、係数が正になることがあります。',
    },
    compare: { voidReactivity: '反応度: 泡', void: '泡の割合', pressure: '原子炉の圧力', flow: '再循環の流量', valve: 'タービンの弁の開き' },
  },
};
