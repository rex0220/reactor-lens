// 解説のテストで使う道具（UI-05・UI-15）
import { type Change, type HistoryRecord, inspect, type Plant, type SectionLength, type State, stateAt } from '../src/engine';
import { type Digest, explain, joinDigests, type Story, type Topic } from '../src/explain';
import { createPlayer, type Player } from '../src/ui/model/player';
import { createTeller } from '../src/ui/model/teller';
import { SAMPLES } from '../src/samples';
import { plantOf, type SlowSampleId } from './helpers';
import { quickly } from './jump';
import { type Counts, counts, judge, readable, storesIn, trace, type Traced } from './judge';
import { waterWatch } from './judge-slow';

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

/**
 * 記録を足しながら、解説を、すべての刻みの値と比べる。ふつうは、いまの記録 1 件。
 * `from` を渡せば、その次からいまの記録までをまとめて書く（`Run` の間と同じ。`joinDigests`）
 */
export function checker(sum: Counts): (at: ReturnType<typeof stage>, from?: number, traced?: Traced) => void {
  /** 操作をしないで進んだ間の、0.1 秒ごとの状態。新しい 10 秒ぶんだけを残す */
  let recent: readonly State[] = [];
  let isStart = true;
  let wasCalm = false;
  let watch: ReturnType<typeof waterWatch> | null = null;
  return ({ player, tell }, from = player.record.position - 1, traced = undefined) => {
    const { plant, record } = player;
    const { state } = record;
    const before = player.recordAt(from);
    const records = Array.from({ length: record.position - from }, (_, i) => player.recordAt(from + 1 + i)) as [HistoryRecord, ...HistoryRecord[]];
    const joined = (): Story => {
      const digests = records.filter(({ cause }) => cause.kind === 'section').map((each) => player.digestOf(each) as Digest);
      return explain({ plant, before, records, digest: digests.reduce((all, digest) => joinDigests(all, digest)) });
    };
    const story = records.length === 1 ? tell() : joined();
    readable(story);
    const { isCalm, states } = judge(plant, before, records, story, sum, traced);
    const since = state.tick - 10 * plant.ticksPerSecond;
    const isOperated = before.cause.kind === 'control' || records.some(({ cause, events }) => cause.kind === 'control' || events.some(({ kind }) => kind === 'scheduled'));
    if (isOperated) [recent, isStart] = [[], false];
    recent = [...recent, ...states].filter(({ tick }) => tick >= since);
    if (isCalm) {
      // 10 秒前から、反応度も熱の出入りも、ほとんど無い（1B-04・1RB-03）。始まりは、ずっと前から釣り合っている
      if (!isStart && (recent[0] as State).tick > since) throw new Error(`操作してから 10 秒たたないのに、落ち着いていると書いた（${state.tick}）`);
      for (const each of recent) {
        const largest = Math.max(...Object.values(storesIn(plant, each)).map(Math.abs));
        if (Math.abs(inspect(plant, each).reactivity.total) >= 0.1e-5 || largest >= 0.5e6) throw new Error(`${each.tick} で、まだ落ち着いていない（${state.tick}）`);
      }
      // 操作をしなければ、その後の 60 秒で、熱出力が 0.05% 以上動かない。重いので、落ち着いたばかりの所と、ときどきだけ見る
      if (!wasCalm || sum.calm % 25 === 0) stays(plant, state);
    }
    if (plant.slow !== null) {
      watch ??= waterWatch(plant, sum.slow);
      watch(states, state, isCalm, isOperated);
    }
    wasCalm = isCalm;
  };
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
function stays(plant: Plant, from: State): void {
  const end = from.tick + 60 * plant.ticksPerSecond;
  if ((plant.schedule[from.applied]?.tick ?? Infinity) < end) return;
  for (let state = from; state.tick < end; ) {
    state = stateAt(plant, state, state.tick + 12 * plant.ticksPerSecond);
    const moved = Math.abs(inspect(plant, state).power - inspect(plant, from).power) / plant.rated.power;
    if (moved >= 0.0005) throw new Error(`落ち着いていると書いた後に、熱出力が ${moved} 動いた（${from.tick} → ${state.tick}）`);
  }
}

