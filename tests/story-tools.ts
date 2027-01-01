// 解説のテストで使う道具（UI-05・UI-15）
import { type Change, type HistoryRecord, inspect, type Plant, readRodControl, type SectionLength, type State, stateAt } from '../src/engine/pwr-only';
import { reactorOf } from '../src/engine/reactors';
import { explain, findPast, joinDigests, type Point, pointOf, type Topic } from '../src/explain';
import { createPlayer } from '../src/ui/model/player';
import { createTeller } from '../src/ui/model/teller';
import { SAMPLES } from '../src/samples';
import { plantOf, type SlowSampleId } from './helpers';
import { quickly } from './jump';
import { type Counts, counts, isOperation, judge, latest, type Lead, readable, trace, type Traced } from './judge';
import { judgeHand } from './judge-auto';
import { waterWatch } from './judge-slow';
import type { Digest, Player, Story } from './pwr';

const FAST = (): boolean => true;
export function settle(player: Player): void {
  for (let count = 0; player.isBusy; count += 1) {
    if (count > 10_000) throw new Error('終わりません');
    player.advance(1, FAST);
  }
}
/** 止まっている画面と同じ組み合わせ */
export function stage(plant: Plant, from?: State) {
  const player = createPlayer(plant, from === undefined ? {} : { opening: { state: from } });
  player.setAnimated(false);
  const teller = createTeller(player);
  const tell = (): Story => {
    settle(player);
    teller.advance(0);
    return teller.story;
  };
  return {
    player,
    tell,
    step(length: SectionLength): Story {
      player.setLength(length);
      player.step();
      return tell();
    },
    control(change: Change): Story {
      player.control(change);
      return tell();
    },
    next(): Story {
      player.nextEvent();
      return tell();
    },
    /** `seconds` 秒まで、1 分・1 秒・0.1 秒ずつ進める */
    goTo(seconds: number): Story {
      const now = (): number => player.record.state.tick / plant.ticksPerSecond;
      while (now() < seconds - 1e-9) {
        const rest = seconds - now();
        this.step(([60, 1, 0.1] as const).find((length) => Math.abs(now() / length - Math.round(now() / length)) < 1e-9 && length <= rest + 1e-9) ?? 0.1);
      }
      return tell();
    },
  };
}
export const topicOf = <K extends Topic['kind']>(story: Story, kind: K): Extract<Topic, { kind: K }> => {
  const found = story.topics.find((topic): topic is Extract<Topic, { kind: K }> => topic.kind === kind);
  if (found === undefined) throw new Error(`${kind} がありません（${story.topics.map((topic) => topic.kind).join()}）`);
  return found;
};
export const kindsOf = (story: Story): string[] => story.topics.map(({ kind }) => kind);

/** `position` の記録までの、操作も予定の操作も無かった間。記録をさかのぼって、計算し直す */
export function leadTo({ plant, recordAt, oldest }: Player, position: number): Lead {
  let states: readonly State[] = [];
  for (let at = position; ; at -= 1) {
    const record = recordAt(at);
    if (record.cause.kind === 'initial') return { states, isBalanced: true };
    // 履歴のいちばん古い記録と、開いた状態は、その前が分からない
    if (record.cause.kind !== 'section' || at === oldest) return { states, isBalanced: false };
    const before = recordAt(at - 1);
    states = [...trace(plant, before, [record]).states, ...states];
    if (isOperation(record) || latest(plant, states).isLong) return { states, isBalanced: false };
  }
}

/**
 * 記録を足しながら、解説を、すべての刻みの値と比べる。ふつうは、いまの記録 1 件。
 * `from` を渡せば、その次からいまの記録までをまとめて書く（`Run` の間と同じ。`joinDigests`）
 */
export function checker(sum: Counts): (at: ReturnType<typeof stage>, from?: number, traced?: Traced) => void {
  /** 前に調べた記録と、そこまでの 10 秒。続きを調べるときは、さかのぼらない */
  let past: { readonly record: HistoryRecord; readonly lead: Lead } | null = null;
  let wasCalm = false;
  let watch: ReturnType<typeof waterWatch> | null = null;
  /** 状態ごとの、見込みに使う点の控え */
  const points = new WeakMap<State, Point | null>();
  const pointAt = (plant: Plant, state: State): Point | null => {
    if (!points.has(state)) points.set(state, pointOf<'pwr'>(plant, state));
    return points.get(state)!;
  };
  return ({ player, tell }, from = player.record.position - 1, traced = undefined) => {
    const { plant, record } = player;
    const { state } = record;
    const before = player.recordAt(from);
    const records = Array.from({ length: record.position - from }, (_, i) => player.recordAt(from + 1 + i)) as [HistoryRecord, ...HistoryRecord[]];
    function* history(): Iterable<State> {
      for (let at = record.position - 1; at >= player.oldest; at -= 1) yield player.recordAt(at).state;
    }
    function* pasts(): Iterable<Point | null> {
      for (const each of history()) yield pointAt(plant, each);
    }
    const joined = (): Story => {
      const digests = records.filter(({ cause }) => cause.kind === 'section').map((each) => player.digestOf(each) as Digest);
      return explain({ plant, before, records, digest: digests.reduce((all, digest) => joinDigests(all, digest)), past: findPast<'pwr'>(plant, pointAt(plant, state), pasts()) });
    };
    const story = records.length === 1 ? tell() : joined();
    readable(story);
    let lead = past?.record === before ? past.lead : null;
    const leadIn = (): Lead => (lead ??= leadTo(player, from));
    const { isCalm, states } = judge(plant, before, records, story, sum, leadIn, traced, history);
    const isOperated = before.cause.kind === 'control' || records.some(isOperation);
    // 10 秒より短い区間は、その前の分も合わせて覚える
    const own = latest(plant, states);
    if (records.length > 1) past = null;
    else if (own.isLong || isOperated) past = { record, lead: { states: own.states, isBalanced: false } };
    else past = { record, lead: { states: latest(plant, [...leadIn().states, ...states]).states, isBalanced: leadIn().isBalanced } };
    // 操作をしなければ、その後の 60 秒で、熱出力が 0.05% 以上動かない。重いので、落ち着いたばかりの所と、ときどきだけ見る
    if (isCalm && (!wasCalm || sum.calm % 25 === 0)) stays(plant, state, sum);
    if (plant.slow !== null) {
      watch ??= waterWatch(plant, sum.slow);
      watch(states, state, isCalm, isOperated);
    }
    wasCalm = isCalm;
  };
}
/** 操作だけの、いまの記録の解説を、いまの値と比べる。自動の調整を計算する原子炉だけ（9.12） */
export function checkHand({ player, tell }: ReturnType<typeof stage>, { auto }: Counts): void {
  const { plant, record } = player;
  if (plant.rodControl === null || record.cause.kind !== 'control') return;
  const story = tell();
  readable(story);
  const claim = (isTrue: boolean, what: string): void => {
    if (!isTrue) throw new Error(`${what}（${JSON.stringify(record.cause)}、${story.topics.map(({ kind }) => kind).join()}）`);
  };
  judgeHand(plant, player.recordAt(record.position - 1).state, record, story, reactorOf<'pwr'>(plant).glanceAt(plant, record.state), claim, auto);
}
/** 0.1 秒の刻みの原子炉。何十時間も進めるため。製品の刻みでは、explain-valley.test.ts と explain-calm.test.ts で調べる */
export const quick = (id: SlowSampleId): Plant => quickly(plantOf(SAMPLES[id]));
/** 話題の数。区間の長さごと */
export type Told = Readonly<Record<string, unknown>>;
/**
 * `lengths` の初めの長さの区間で `end` 秒まで進めて、どの区間も調べる。残りの長さの分は、その間の記録をまとめて書いて調べる。計算が 1 回で済む。
 * 初めの `skip` 秒までは、10 分ずつ進めるだけ。計算の範囲の端に届いたら、終わる
 */
export function walk(plant: Plant, lengths: readonly [SectionLength, ...SectionLength[]], end: number, skip = 0): readonly Told[] {
  const at = stage(plant);
  const { player } = at;
  const seconds = (): number => player.record.state.tick / plant.ticksPerSecond;
  while (seconds() < skip) at.step(600);
  const groups = lengths.map((length) => {
    const sum = counts();
    return { length, sum, check: checker(sum), from: player.record.position, parts: [] as Traced[] };
  });
  while (seconds() < end && inspect(plant, player.record.state).end === null) {
    const old = player.record;
    at.step(lengths[0]);
    const part = trace(plant, old, [player.record]);
    groups.forEach((group, i) => {
      group.parts.push(part);
      if (i > 0 && Math.abs(seconds() % group.length) > 1e-9) return;
      group.check(at, group.from, group.parts.length === 1 ? part : { glances: group.parts.flatMap(({ glances }) => glances), states: group.parts.flatMap(({ states }) => states) });
      group.from = player.record.position;
      group.parts = [];
    });
  }
  return groups.map(({ sum: { sections, slow: { topics, turns, quietCrossings, offsets, water } } }) => ({ sections, ...topics, turns, quietCrossings, offsets, water }));
}
/** 「落ち着いている」と書いた後に、自動の調整が棒を動かしてよいのは、合計が、動かし始める境の、この差（℃）まで近いときだけ（9.9） */
const CLOSE = 0.02;
export const MOVED_AFTER_CALM = '落ち着いた後の 60 秒で動いた（境のすぐ手前）';
function stays(plant: Plant, from: State, { auto }: Counts): void {
  const end = from.tick + 60 * plant.ticksPerSecond;
  if ((plant.schedule[from.applied]?.tick ?? Infinity) < end) return;
  // 棒が動いて、もとの位置に戻っても見つけられるように、自動の調整では、すべての刻みを見る
  const reach = plant.rodControl === null ? 12 * plant.ticksPerSecond : 1;
  for (let state = from; state.tick < end; ) {
    state = stateAt(plant, state, state.tick + reach);
    if (plant.rodControl !== null && state.rod !== from.rod) {
      if (Math.abs(readRodControl(plant, from)!.total) < plant.rodControl.start - CLOSE) throw new Error(`落ち着いていると書いた後に、自動の調整が棒を動かした（${from.tick} → ${state.tick}）`);
      auto[MOVED_AFTER_CALM] = (auto[MOVED_AFTER_CALM] ?? 0) + 1;
      return;
    }
    if ((state.tick - from.tick) % (12 * plant.ticksPerSecond) !== 0) continue;
    const moved = Math.abs(inspect(plant, state).power - inspect(plant, from).power) / plant.rated.power;
    if (moved >= 0.0005) throw new Error(`落ち着いていると書いた後に、熱出力が ${moved} 動いた（${from.tick} → ${state.tick}）`);
  }
}

