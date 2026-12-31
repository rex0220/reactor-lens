import { type ChangeOf, type Computation, type Controls, type ControlsOf, createSession, type Done, type EventOf, type HistoryRecord, isMajor, type Opening, type Plant, type PlantOf, type ReactorType, type SectionLength, type Session, type SessionOptions, type StateOf, type Stop, withControls } from '../../engine';
import type { Digest } from '../../explain';
import { FIRST_LENGTH } from '../../share/look';
import { type Before, createMemory } from './before';
import { createDigests } from './digests';
import { createNotes, type Landmark, type Note } from './landmarks';
import { createLines, type Line, type Point, pointOf } from './line';

// 再生（docs/architecture.md 5.5・7.8・9.8、AD-24）。過ぎた秒数を受け取って進める。時計も DOM も使わない。
//
// 操作すると、記録（`session.current`）が先に進み、図（`shown`）は後から追いつく。

/** `Run` の速さ。実際の何倍か */
export const SPEEDS = [1, 10, 100, 1000] as const;
export type Speed = (typeof SPEEDS)[number];
/** `Run` の 1 件の長さ（秒）。`Step` の「1 区間」とは別に決める（STP-06） */
export const RUN_LENGTHS: Readonly<Record<Speed, SectionLength>> = { 1: 0.1, 10: 1, 100: 1, 1000: 60 };

/** `Step` の途中を見せる秒数 */
const STEP_SECONDS = 0.4;
/** `Run` で過去の記録 1 件を見せる秒数の上限。10 分の記録を 1 倍でたどることもある */
const LONGEST_SECONDS = 0.5;
/** つまみをキーで動かしてから、記録にするまでの秒数 */
export const KEY_SECONDS = 0.3;
/** 計算がこれより長くかかったら、「止める」に替え、ほかの操作を押せなくする秒数。それまでに押したことは、覚えておく（P24） */
export const LONG_SECONDS = 0.3;
/** 計算が追いつかないときに、次の描画へ持ち越す秒数の上限 */
const LONGEST_CARRY = 0.1;
/** これより短い差は、同時とみなす秒数。秒の足し引きの丸めで、順を替えないため */
const SAME_MOMENT = 1e-9;
/** 描画の時間が残っているかを見るまでに、続けて計算する刻み。1 秒ぶんなので、0.1 秒と 1 秒の `Step` は、押したときに終わる */
const CHUNK_SECONDS = 1;

/** still は止まっている。run は `Run`。follow は、`Step` の記録に図が追いつく途中。work は、`Step` か「次のできごとまで」の計算の途中 */
export type Motion = 'still' | 'run' | 'follow' | 'work';

/** つまみで変えられる値。流量と弁は、沸騰水型だけ。負荷とポンプの回転は、加圧水型だけ */
export type KnobKey = 'rod' | 'load' | 'pumpSpeed' | 'flow' | 'valve';
/** つまみか、ホウ素の数の欄の、まだ記録にしていない値。ホウ素は目標の濃度（ppm） */
export interface Draft {
  readonly key: KnobKey | 'boron';
  readonly value: number;
}

/** 操作の欄に出す、入り切りと、履歴の位置 */
export interface Planned {
  /** ポンプ。加圧水型だけ */
  readonly pump?: boolean;
  /** 圧力の調整。沸騰水型だけ */
  readonly regulator?: boolean;
  /** 制御棒の自動の調整。それを計算する原子炉だけ */
  readonly rodAuto?: boolean;
  readonly autoScram: boolean;
  readonly position: number;
}

/** 図と計測に出す瞬間 */
export interface Shown<T extends ReactorType = ReactorType> {
  readonly state: StateOf<T>;
  /** 見せている記録の番号。途中を見せているなら、その区間の終わりの記録 */
  readonly position: number;
}

/** `T` は炉型。省けば、どちらの炉型でもよい */
export interface Player<T extends ReactorType = ReactorType> {
  readonly plant: PlantOf<T>;
  /** 操作と共有 URL の相手になる、いまの記録 */
  readonly record: HistoryRecord<T>;
  /** 解説と「前と後」の相手。長い計算の途中は、計算を始めた記録。ほかは、いまの記録 */
  readonly subject: HistoryRecord<T>;
  readonly oldest: number;
  readonly latest: number;
  /** 残っている記録を読む。位置は動かさない。範囲の外なら例外 */
  recordAt(position: number): HistoryRecord<T>;
  readonly motion: Motion;
  /** 変わったときだけ、別の値になる */
  readonly shown: Shown<T>;
  /** 図が、時間を追って動いているか。流れの印は、この間だけ動かす（5.7） */
  readonly isMoving: boolean;
  readonly speed: Speed;
  /** `Step` の 1 区間の長さ（秒） */
  readonly length: SectionLength;
  /** 大きなできごとで、`Run` を止めるか（UI-02） */
  readonly stopsAtEvents: boolean;
  /** 長くかかっている計算の、いま計算している時刻（刻み）。短ければ null */
  readonly working: { readonly tick: number } | null;
  /** 「次のできごとまで」が止まったわけか、進めなかったわけ。次の操作で消える */
  readonly stop: Stop<T> | null;
  /** まだ記録にしていない、つまみの値。計算の間に動かしたものなら、終わってから待ち始める */
  readonly draft: Draft | null;
  /** 操作の欄に出す、入り切りと、履歴の位置。計算の間に選んだものは、まだ行っていなくても、選んだとおりに出す（5.5、1S-03） */
  readonly planned: Planned;
  /** 時間を進める必要があるか */
  readonly isBusy: boolean;
  /** 残っている記録の、できごとと手の操作（5.10）。古い順。変わらない間は、同じ値 */
  readonly notes: readonly Note<T>[];
  /** 波形に描く、記録 1 件の線（5.8） */
  lineOf(record: HistoryRecord<T>): Line;
  /** 波形に描く、その状態の値 */
  pointOf(state: StateOf<T>): Point;
  /** 区間の記録の要約（5.9）。ほかの記録では null */
  digestOf(record: HistoryRecord<T>): Digest<T> | null;
  /** 「直前へ」で移る記録の番号。無ければ null（UI-09） */
  before(kind: Landmark): number | null;
  /** 「操作の前」とする記録（5.11）。無ければ null */
  readonly baseline: Before<T> | null;
  /** 初めの手の操作の記録の番号。その記録が捨てられた後も覚えている。操作していなければ null */
  readonly firstControl: number | null;
  /** 共有 URL で途中から開いたなら、履歴の始まりの時刻（刻み）。それより前のことは分からない。始まりから動かしていれば null（5.12） */
  readonly openedAt: number | null;
  /** 共有 URL の直前の記録を、つながらないので使わなかったか */
  readonly droppedBefore: boolean;

  run(): void;
  /** `Run` を、そこまでの記録で止める。計算の途中なら、途中の区間を捨てて終える */
  pause(): void;
  step(): void;
  stepBack(): void;
  /** 次のできごとまで進む（STP-03） */
  nextEvent(): void;
  /** 残っている記録へ移る。範囲の外なら、いちばん近いところへ */
  seek(position: number): void;
  /** 「直前へ」。無ければ、何もしない（UI-09） */
  seekBefore(kind: Landmark): void;
  /** 操作の値を変えて、記録にする。`Run` は続ける */
  control(change: ChangeOf<T>): void;
  /**
   * 圧力の調整を入り切りする（沸騰水型。STP-15）。切ると、切った瞬間の開きが、弁の目標になる。
   * `Run` の間は、始めた 1 件を終えてから切るので、そのときの開きを使う。もう切れていれば、何もしない。加圧水型でも、何もしない。
   */
  regulate(isOn: boolean): void;
  /** 制御棒の自動の調整を入り切りする（STP-19）。切ると、切った瞬間の位置が、制御棒の目標になる。決まりは、圧力の調整と同じ。計算しない原子炉では、何もしない */
  automate(isOn: boolean): void;
  /** つまみを動かす。`isHeld` は、つかんでいる間と、数の欄に打っている間。キーで動かしたときと、欄を離れたときは、少し待って記録にする */
  adjust(key: Draft['key'], value: number, isHeld: boolean): void;
  /** つまみ `key` を離した。数の欄なら、Enter を押した。ほかのつまみの、まだ動かしている値は決めない（3F-03） */
  release(key: Draft['key']): void;
  /** まだ記録にしていない値を取り消す。数の欄で、Esc を押したか、読めない数を書いた（6.8） */
  forget(key: Draft['key']): void;
  /** いまの記録を「前」にする（5.11） */
  pickBaseline(): void;
  reset(): void;
  /**
   * すぐに `go` を行う。計算を始めたばかりなら、覚えておき、終わってから押した順に行う。`LONG_SECONDS` を過ぎていれば、行わない（5.5）。
   * 記録を動かす上の操作は、どれも、これを通る。`pause` と `reset` は通らず、覚えたことも捨てる。
   */
  whenFree(go: () => void): void;
  /** いまの記録を図に出してから、`go` を行う。URL のコピーのためで、つまみの値も先に記録にする。`Run` は続ける（5.12） */
  present(go: () => void): void;

  /** 速さは、次の 1 件から効く。記録も、つまみの待ち時間も変えない */
  setSpeed(speed: Speed): void;
  setLength(length: SectionLength): void;
  setStopsAtEvents(stops: boolean): void;
  /** 途中を見せるか。「視差効果を減らす」なら見せない（UI-12） */
  setAnimated(isAnimated: boolean): void;
  /** `seconds` 秒進める。`hasTime` は、この描画でまだ計算してよいか */
  advance(seconds: number, hasTime: () => boolean): void;
}

/** 沸騰水型の再生か */
export const isBwr = (player: Player): player is Player<'bwr'> => player.plant.type === 'bwr';

/** 履歴の件数の上限と、途中の状態。途中の値は、再生が自分で見る */
export interface PlayerOptions<T extends ReactorType = ReactorType> extends Pick<SessionOptions, 'limit'> {
  readonly opening?: Omit<Opening<T>, 'watcher'>;
}

/** 計算の間に押されたこと */
interface Waiting {
  readonly go: () => void;
  /** つまみか数の欄を変えたなら、その前の値から、変えた後の値を返す。取り消したなら null */
  readonly edit?: (last: Draft | null) => Draft | null;
  /** 入り切りと、履歴の位置を選んだなら、その値 */
  readonly planned?: Partial<Planned>;
}

/** 図に見せる 1 区間。`states` は、計算の途中で受け取った状態で、時刻の順 */
interface Leg<T extends ReactorType> {
  readonly states: readonly StateOf<T>[];
  readonly from: number;
  readonly to: number;
  /** 見せる長さ（秒） */
  readonly seconds: number;
}
/** 見せ始めてから `spent` 秒の状態。間の値は補わず、その時刻までに受け取った、いちばん新しいものを返す（5.5） */
function stateIn<T extends ReactorType>({ states, from, to, seconds }: Leg<T>, spent: number): StateOf<T> {
  const tick = from + (to - from) * Math.min(spent / seconds, 1);
  const next = states.findIndex((state) => state.tick > tick);
  return states[Math.max((next === -1 ? states.length : next) - 1, 0)] as StateOf<T>;
}

/** 計算の途中。`finish` は、終わったときに 1 回だけ呼ぶ */
interface Task<T extends ReactorType> {
  readonly computation: Computation<Done<T> | Stop<T>>;
  /** 途中の状態 */
  readonly states: StateOf<T>[];
  readonly finish: () => void;
}

/** 入り切りの、いまの値 */
const switchesOf = ({ type, rodControl }: Plant, controls: Controls): Omit<Planned, 'position'> => {
  const { rod, autoScram, pump, valve } = controls as Pick<ControlsOf<'pwr'>, 'rod' | 'autoScram'> & Partial<ControlsOf<'pwr'> & ControlsOf<'bwr'>>;
  return type === 'bwr' ? { regulator: valve === null, autoScram } : { pump: pump as boolean, autoScram, ...(rodControl !== null && { rodAuto: rod === null }) };
};

export function createPlayer<T extends ReactorType>(plant: PlantOf<T>, { opening, ...options }: PlayerOptions<T> = {}): Player<T> {
  const lines = createLines(plant);
  const digests = createDigests<T>(plant, () => session.current);
  /** 計算の途中で受け取ったものから、波形の線と、区間の要約を作る */
  const watch = (state: StateOf<T>): void => {
    lines.add(state);
    digests.mark(state);
  };
  /** 受け取ったものを、いまの記録に結び付ける */
  const attach = (): void => {
    lines.attach(session.current, session.oldest);
    digests.attach(session.current, session.oldest);
  };
  if (opening?.before) digests.open(opening.before);
  const session: Session<T> = createSession<T>(plant, opening ? { ...options, opening: { ...opening, watcher: { onTick: digests.tick, onState: watch } } } : options);
  attach(); // 直前の記録とつながっていれば、計算し直した区間のもの。つながらなければ、いまの記録がいちばん古いので、捨てられる
  const notes = createNotes<T>(session);
  const memory = createMemory<T>(session);
  const first = session.record(session.oldest);
  let openedAt = opening === undefined || first.cause.kind === 'initial' ? null : first.state.tick;
  const chunk = CHUNK_SECONDS * plant.ticksPerSecond;
  let motion: Motion = 'still';
  let speed: Speed = 10;
  let length = FIRST_LENGTH;
  let stopsAtEvents = true;
  let isAnimated = true;
  let stop: Stop<T> | null = null;
  /** 図に見せている区間。`spent` 秒見せた */
  let leg: Leg<T> | null = null;
  let spent = 0;
  /** 過ぎたのに、短すぎてまだ見せていない秒数。捨てると、描画の間隔で記録が変わる */
  let carry = 0;
  let task: Task<T> | null = null;
  /** `Step` か「次のできごとまで」の計算を始めた記録と、計算している秒数。計算していなければ 0 */
  let base = session.current;
  let worked = 0;
  /** その間に、操作を押せないように見せたか。つまみを離したことも、欄を離れたことも、届かない（2E-02・P42） */
  let wasShut = false;
  /** 計算の間に押されたこと。押された順 */
  let waiting: Waiting[] = [];
  /** 終わったばかりの区間か、たどった記録のできごと */
  let happened: readonly EventOf<T>[] = [];
  /** `wait` は、記録にするまでの秒数。つかんでいる間は null */
  let draft: (Draft & { readonly wait: number | null }) | null = null;
  let shown: Shown<T> = { state: session.current.state, position: session.current.position };

  /** 図に見せる瞬間を求め直す */
  const look = (): void => {
    if (motion === 'work') return; // 終わるまで、始めたところを見せる
    const { state: last, position } = session.current;
    const state = leg !== null && isAnimated ? stateIn(leg, spent) : last;
    if (shown.state !== state || shown.position !== position) shown = { state, position };
  };
  const drop = (): void => {
    lines.drop();
    digests.drop();
  };
  /** 動きも計算も打ち切り、いまの記録を見せる。覚えたことは残す */
  const settle = (): void => {
    task?.computation.interrupt();
    task = null;
    drop();
    motion = 'still';
    leg = null;
    [spent, carry] = [0, 0];
    look();
  };
  /** いま動かせないつまみか。スクラムの後か、自動の調整が動かしている制御棒と、圧力の調整が動かしている弁。スクラムすると、弁は調整に戻る（7.8・9.8） */
  const isFixed = (key: Draft['key']): boolean => {
    const { scram, controls } = session.current.state;
    return key === 'rod' ? scram !== null || controls.rod === null : key === 'valve' && (controls as Partial<ControlsOf<'bwr'>>).valve === null;
  };
  /** 見せ終えた記録で、`Run` を止めるか。範囲の端では、いつも止まる */
  const isStop = (): boolean => happened.some((event) => event.kind === 'range-end' || (stopsAtEvents && isMajor(event)));
  /** 1 件を見せ終えた */
  const endLeg = (): void => {
    leg = null;
    spent = 0;
    if (motion === 'follow' || (motion === 'run' && isStop())) motion = 'still';
  };

  /** 計算を進める。終わるか、描画の時間を使い切ったら戻る。終われば true */
  const compute = (hasTime: () => boolean): boolean => {
    while (task !== null) {
      const { computation, finish } = task;
      const before = session.current;
      const end = computation.next(chunk);
      // 1 回の `next()` は、区間の終わりを越えない。記録が替わっていれば、1 区間を計算し終えたか、過去の記録をたどった
      if (session.current !== before) {
        attach();
        memory.added();
      }
      if (end !== null) {
        drop();
        task = null;
        if (end.kind === 'done') happened = end.events;
        stop = end.kind === 'done' ? null : end;
        // 動かせなくなったつまみの、決まっていない値を取り消す（5.5・7.8）
        if (draft !== null && isFixed(draft.key)) draft = null;
        finish();
        return true;
      }
      if (!hasTime()) return false;
    }
    return true;
  };
  /** 最新位置なら 1 区間を計算し、過去位置なら次の記録へ移る。終わったら、`secondsFor` の長さで見せる */
  const stepTask = (sectionLength: SectionLength, secondsFor: (elapsed: number, isPast: boolean) => number): Task<T> => {
    const from = session.current;
    const states: StateOf<T>[] = [];
    const finish = (): void => {
      const { state: to, cause } = session.current;
      const elapsed = (to.tick - from.state.tick) / plant.ticksPerSecond;
      const seconds = stop === null && cause.kind === 'section' ? secondsFor(elapsed, states.length === 0) : 0;
      // 過去の記録には、途中の状態が残っていない。見せる時間が過ぎるまで、前の記録を出しておく
      leg = seconds > 0 ? { states: states.length > 0 ? states : [from.state], from: from.state.tick, to: to.tick, seconds } : null;
      spent = 0;
    };
    const onState = (state: StateOf<T>): void => {
      states.push(state);
      watch(state);
    };
    return { computation: session.startStep(sectionLength, { onTick: digests.tick, onState }), states, finish };
  };

  /** `Run` の、始めた 1 件を計算する。まだ途中なら false */
  const finishOne = (hasTime: () => boolean): boolean => {
    if (!compute(hasTime)) return false;
    if (stop !== null) motion = 'still';
    else if (leg === null) endLeg(); // 操作の記録には、見せるものが無い
    return true;
  };
  /** `Run` の次の 1 件。まだ計算の途中なら false */
  const runOn = (hasTime: () => boolean): boolean => {
    if (task === null) {
      if (!hasTime()) return false;
      const pace = speed;
      task = stepTask(RUN_LENGTHS[pace], (elapsed, isPast) => (isPast ? Math.min(elapsed / pace, LONGEST_SECONDS) : elapsed / pace));
    }
    return finishOne(hasTime);
  };
  /** `seconds` 秒ぶん見せる */
  const play = (seconds: number, hasTime: () => boolean): void => {
    let rest = carry + seconds;
    carry = 0;
    while (rest > SAME_MOMENT && (motion === 'run' || motion === 'follow')) {
      if (leg === null) {
        if (!runOn(hasTime)) {
          // 計算が追いつかなければ、残りの時間は少しだけ持ち越す。すべて捨てると、描画 1 回に収まらないたびに遅れる
          carry = Math.min(rest, LONGEST_CARRY);
          return;
        }
        continue;
      }
      const left = leg.seconds - spent;
      if (rest < left - SAME_MOMENT) {
        spent += rest;
        return;
      }
      rest -= left; // 丸めのぶん、わずかに負になることがある。捨てずに、次へ持ち越す
      endLeg();
    }
    if (motion === 'run') carry = rest;
  };

  /** 操作の値を記録にする。`Run` は続ける。`changeIn` は、そのときの状態から、変える値を返す */
  const apply = (changeIn: (state: StateOf<T>) => ChangeOf<T>): void => {
    // 先に始めた 1 件を終えてから、値が変わるかを見る。途中で捨てるか、計算する前の値と比べると、計算の速さで記録が変わる（1C-01）
    if (motion === 'run' && task !== null) finishOne(() => true);
    const change = changeIn(session.current.state);
    if (withControls<T>(session.plant, session.current.state, change).kind !== 'changed') return;
    if (motion !== 'run') settle();
    else if (leg !== null) endLeg();
    stop = null;
    notes.forgetLater();
    memory.forgetLater();
    session.control(change);
    memory.added();
    if (change.scram === true && stopsAtEvents) motion = 'still';
    look();
  };
  /** つまみの値を記録にする */
  const commit = (): void => {
    if (draft === null) return;
    const { key, value } = draft;
    draft = null;
    apply(() => ({ [key]: value }) as ChangeOf<T>);
  };
  /** 記録を動かす操作を始める */
  const begin = (): void => {
    settle();
    commit();
    stop = null;
  };
  const forgetWaiting = (): void => {
    waiting = [];
    worked = 0;
    wasShut = false;
  };
  const whenFree = (go: () => void, shown: Omit<Waiting, 'go'> = {}): void => {
    if (motion !== 'work') go();
    else if (worked < LONG_SECONDS) waiting.push({ go, ...shown });
  };
  const without = (last: Draft | null, key: Draft['key']): Draft | null => (last?.key === key ? null : last);
  const seek = (position: number): void => {
    begin();
    // つまみの値を記録にしたとき、後の記録が捨てられていることがある
    session.seek(Math.max(session.oldest, Math.min(position, session.latest)));
    look();
  };
  const workOn = (hasTime: () => boolean): void => {
    if (!compute(hasTime)) return;
    if (leg !== null && isAnimated) motion = 'follow';
    else settle();
    look();
  };
  /** 計算の間に押されたことを、順に行う。続けて計算が始まれば、1 つの長い計算とみなす */
  const catchUp = (): void => {
    const already = worked;
    while (motion !== 'work') {
      const [next, ...rest] = waiting;
      if (next === undefined) {
        worked = 0;
        wasShut = false;
        return;
      }
      waiting = rest;
      next.go();
      worked = already;
    }
  };
  const isShut = (): boolean => motion === 'work' && worked >= LONG_SECONDS;
  /** 計算を始める。短ければ、ここで終わる */
  const work = (next: Task<T>): void => {
    base = session.current;
    task = next;
    motion = 'work';
    worked = 0;
    workOn(() => false);
  };

  return {
    plant,
    get record() {
      return session.current;
    },
    get subject() {
      return motion === 'work' ? base : session.current;
    },
    get oldest() {
      return session.oldest;
    },
    get latest() {
      return session.latest;
    },
    recordAt: session.record,
    get motion() {
      return motion;
    },
    get shown() {
      return shown;
    },
    get isMoving() {
      return leg !== null && isAnimated;
    },
    get speed() {
      return speed;
    },
    get length() {
      return length;
    },
    get stopsAtEvents() {
      return stopsAtEvents;
    },
    get working() {
      return isShut() ? { tick: task?.states.at(-1)?.tick ?? session.current.state.tick } : null;
    },
    get stop() {
      return stop;
    },
    get draft() {
      return waiting.reduce<Draft | null>((last, { edit }) => (edit === undefined ? last : edit(last)), draft);
    },
    get planned() {
      const { position, state } = session.current;
      const last = waiting.reduce<Planned>((shown, { planned }) => ({ ...shown, ...planned }), { ...switchesOf(plant, state.controls), position });
      return { ...last, position: Math.max(last.position, session.oldest) }; // 長い計算の間に、上限で捨てられることがある
    },
    get isBusy() {
      return motion !== 'still' || (draft !== null && draft.wait !== null);
    },
    get notes() {
      return notes.all();
    },
    lineOf: lines.of,
    pointOf: (state) => pointOf(plant, state),
    digestOf: digests.of,
    before: notes.before,
    get baseline() {
      return memory.before;
    },
    get firstControl() {
      return memory.firstControl;
    },
    droppedBefore: session.droppedBefore,
    get openedAt() {
      return openedAt;
    },

    run: () =>
      whenFree(() => {
        begin();
        motion = 'run';
      }),
    pause() {
      forgetWaiting();
      settle();
    },
    step() {
      const own = length; // 待つ間に変えても、押したときの長さで進む
      whenFree(() => {
        begin();
        work(stepTask(own, (_, isPast) => (isPast ? 0 : STEP_SECONDS)));
      });
    },
    stepBack: () =>
      whenFree(() => {
        begin();
        session.stepBack();
        look();
      }),
    nextEvent: () =>
      whenFree(() => {
        begin();
        work({ computation: session.startNextEvent({ onTick: digests.tick, onState: watch }), states: [], finish: () => undefined });
      }),
    seek: (position) => whenFree(() => seek(position), { planned: { position } }),
    seekBefore: (kind) =>
      whenFree(() => {
        const position = notes.before(kind);
        if (position !== null) seek(position);
      }),
    control(change) {
      const { rod, pump, autoScram, valve }: Partial<Pick<ChangeOf<'pwr'>, 'rod' | 'pump' | 'autoScram'> & Pick<ChangeOf<'bwr'>, 'valve'>> = change;
      whenFree(
        () => {
          commit();
          apply(() => change);
        },
        { planned: { ...(pump !== undefined && { pump }), ...(valve !== undefined && { regulator: valve === null }), ...(rod !== undefined && plant.rodControl !== null && { rodAuto: rod === null }), ...(autoScram !== undefined && { autoScram }) } },
      );
    },
    regulate(isOn) {
      if (plant.type !== 'bwr') return;
      whenFree(
        () => {
          commit();
          apply((now) => {
            const { controls, valve } = now as unknown as StateOf<'bwr'>;
            const isFree = controls.valve === null;
            return (isOn === isFree ? {} : { valve: isOn ? null : valve }) as ChangeOf<T>;
          });
        },
        { planned: { regulator: isOn } },
      );
    },
    automate(isOn) {
      if (plant.rodControl === null) return;
      whenFree(
        () => {
          commit();
          apply(({ controls, rod }) => (isOn === (controls.rod === null) ? {} : { rod: isOn ? null : rod }) as ChangeOf<T>);
        },
        { planned: { rodAuto: isOn } },
      );
    },
    adjust(key, value, isHeld) {
      const own = { key, value };
      // 打っている途中の数は、待つ間に長い計算になったら、取り消す。「790」の途中の「79」を決めないため（2RB-05）
      const isCut = (): boolean => key === 'boron' && isHeld && wasShut;
      whenFree(
        () => {
          if (isFixed(key)) return;
          if (draft !== null && draft.key !== key) commit();
          // 待つ間に長い計算になると、つまみが押せなくなり、離したことが届かない
          draft = isCut() ? null : { ...own, wait: isHeld && !wasShut ? null : KEY_SECONDS };
        },
        { edit: (last) => (isCut() ? without(last, key) : own) },
      );
    },
    release: (key) =>
      whenFree(() => {
        if (draft?.key === key) commit();
      }),
    forget: (key) =>
      whenFree(
        () => {
          if (draft?.key === key) draft = null;
        },
        { edit: (last) => without(last, key) },
      ),
    pickBaseline: () =>
      whenFree(() => {
        begin();
        memory.pick();
      }),
    whenFree: (go) => whenFree(go),
    present: (go) =>
      whenFree(() => {
        commit();
        if (motion !== 'run') settle();
        else if (leg !== null) endLeg();
        look();
        go();
      }),
    reset() {
      openedAt = null;
      draft = null;
      stop = null;
      forgetWaiting();
      settle();
      session.reset();
      notes.forgetLater();
      memory.restart();
      look();
    },

    setSpeed(next) {
      speed = next;
    },
    setLength(next) {
      length = next;
    },
    setStopsAtEvents(next) {
      stopsAtEvents = next;
    },
    setAnimated(next) {
      isAnimated = next;
      if (!next && motion === 'follow') settle();
      look();
    },
    advance(seconds, hasTime) {
      if (motion === 'work') {
        worked += seconds;
        workOn(hasTime);
        catchUp();
        // この描画の終わりに、まだ計算していれば、押せないところを見せる
        wasShut ||= isShut();
        return;
      }
      // 描画 1 回ごとに、少しは必ず計算する。時間を使い切っていても、止まったままにならない
      let isFirst = true;
      const mayGoOn = (): boolean => {
        const may = isFirst || hasTime();
        isFirst = false;
        return may;
      };
      let rest = seconds;
      // つまみの待ち時間が先に終われば、そこで記録にしてから、続きを見せる
      while (draft !== null && draft.wait !== null && draft.wait <= rest + SAME_MOMENT) {
        const { wait } = draft;
        play(wait, mayGoOn);
        rest = Math.max(rest - wait, 0);
        commit();
      }
      if (draft !== null && draft.wait !== null) draft = { ...draft, wait: draft.wait - rest };
      play(rest, mayGoOn);
      look();
    },
  };
}
