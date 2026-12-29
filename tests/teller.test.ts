import { describe, expect, it } from 'vitest';
import { isMajor, type Plant } from '../src/engine/pwr-only';
import { type PwrSampleId as SampleId, SAMPLES } from '../src/samples';
import { createPlayer, type Speed } from '../src/ui/model/player';
import { createTeller, type Teller } from '../src/ui/model/teller';
import { type Json, plantOf, put } from './helpers';
import { counts, judge, type Lead, readable } from './judge';
import { leadTo, settle } from './story-tools';
import type { Player, Story } from './pwr';

// 解説を、いつ書き換えるか（UI-05。設計書 5.9 の「いつ書き換えるか」）。何を書くかは explain.test.ts で調べる。

const FAST = (): boolean => true;
const SLOW = (): boolean => false;
/** 描画の間隔。2 進数で割り切れるので、足しても丸まらない */
const GAP = 1 / 64;
/** 解説を残す秒数（設計書 5.9） */
const [KEEP_SECONDS, KEEP_MAJOR_SECONDS] = [1, 2];

interface Written {
  readonly story: Story;
  /** 書き換えた時刻（秒）と、そのときの、いまの記録 */
  readonly time: number;
  readonly position: number;
}
function stage(id: SampleId, change: (json: Json) => void = () => undefined, limit?: number) {
  const json = structuredClone(SAMPLES[id]) as Json;
  change(json);
  const plant: Plant = plantOf(json);
  const player: Player = createPlayer(plant, limit === undefined ? {} : { limit });
  const teller: Teller<'pwr'> = createTeller(player);
  /** 画面と同じ順に進める。書き換えるたびに `written` に足す */
  const written: Written[] = [];
  let time = 0;
  const advance = (hasTime = FAST): void => {
    const before = teller.story;
    player.advance(GAP, hasTime);
    teller.advance(GAP);
    time += GAP;
    if (teller.story !== before) written.push({ story: teller.story, time, position: player.record.position });
  };
  return {
    plant,
    player,
    teller,
    written,
    advance,
    pass(seconds: number): void {
      for (let count = Math.round(seconds / GAP); count > 0; count -= 1) advance();
    },
    act(change: (player: Player) => void): void {
      change(player);
      teller.advance(0);
    },
    settle(): void {
      for (let count = 0; player.isBusy; count += 1) {
        if (count > 10_000) throw new Error('終わりません');
        advance();
      }
    },
    run(speed: Speed, stops = true): void {
      this.act((it) => it.setSpeed(speed));
      this.act((it) => it.setStopsAtEvents(stops));
      this.act((it) => it.run());
    },
  };
}
type Stage = ReturnType<typeof stage>;
const spanOf = ({ headline }: Story): readonly [number, number] => {
  if (headline.kind !== 'section') throw new Error(`区間ではありません（${headline.kind}）`);
  return [headline.from, headline.to];
};
/** その時刻で終わる、いちばん古い記録 */
const positionAt = ({ player }: Stage, tick: number): number => {
  for (let at = player.oldest; at <= player.latest; at += 1) if (player.recordAt(at).state.tick === tick) return at;
  throw new Error(`${tick} の記録がありません`);
};
/** 書いた解説を、その間のすべての刻みの値と比べる。`start` は、書き始めの 1 つ前の記録。`leadIn` は、その前の 10 秒 */
function check(at: Stage, story: Story, start: number | null = null, leadIn: (() => Lead) | null = null): void {
  const [first, to] = spanOf(story).map((tick) => positionAt(at, tick)) as [number, number];
  const from = start ?? first;
  judge(at.plant, at.player.recordAt(from), Array.from({ length: to - from }, (_, i) => at.player.recordAt(from + 1 + i)), story, counts(), leadIn ?? (() => leadTo(at.player, from)));
  readable(story);
}

describe('止まっている間の解説（UI-05、AD-24）', () => {
  it('いつも、いまの記録 1 件の解説。変わらない間は、同じ値', () => {
    const at = stage('rod-out-1');
    expect(at.teller.story.headline).toEqual({ kind: 'start', tick: 0 });
    at.act((player) => player.step());
    // 図が追いつく前に、記録の解説を出す
    expect([at.player.motion, spanOf(at.teller.story)]).toEqual(['follow', [0, 200]]);
    const { story } = at.teller;
    at.settle();
    expect([at.teller.story === story, at.written]).toEqual([true, []]);
    at.act((player) => player.control({ load: 0.9 }));
    expect(at.teller.story).toMatchObject({ headline: { kind: 'control', tick: 200 }, topics: [{ kind: 'changed' }, { kind: 'pending' }] });
    at.act((player) => player.stepBack());
    expect(at.teller.story).toEqual(story);
    at.act((player) => player.reset());
    expect(at.teller.story.headline).toEqual({ kind: 'start', tick: 0 });
  });

  it('過去位置で操作した後は、捨てた記録の解説も要約も使わない（1A-07）', () => {
    const at = stage('steady-1');
    const step = (): Story => {
      at.act((player) => player.step());
      at.settle();
      return at.teller.story;
    };
    step();
    const old = step();
    at.act((player) => player.seek(1));
    at.act((player) => player.control({ rod: 0.19 }));
    const next = step();
    expect([spanOf(next), next.topics.map(({ kind }) => kind)]).toEqual([spanOf(old), expect.arrayContaining(['power'])]);
    expect(old.topics.map(({ kind }) => kind)).toEqual(['calm']);
    check(at, next, 2); // 同じ時刻の、操作の記録の後から
  });

  it('「次のできごとまで」と長い Step の計算中は、始める前の解説を残す（ENG-08）', () => {
    const at = stage('pump-stop-1');
    const { story } = at.teller;
    at.act((player) => player.nextEvent());
    at.advance(SLOW);
    expect([at.player.motion, at.teller.story === story]).toEqual(['work', true]);
    at.settle();
    expect(spanOf(at.teller.story)).toEqual([0, 2000]);
    // スクラムの後は、次の 1 時間まで、何件もの記録が足される
    at.act((player) => player.nextEvent());
    at.settle();
    const scrammed = at.teller.story;
    const from = at.player.record.position;
    at.act((player) => player.nextEvent());
    while (at.player.motion === 'work' && at.player.record.position < from + 2) {
      at.advance(SLOW);
      if (at.player.motion === 'work') expect(at.teller.story).toBe(scrammed);
    }
    expect([at.player.motion, at.player.record.position]).toEqual(['work', from + 2]);
    at.settle();
    expect(at.teller.story.headline).toMatchObject({ kind: 'section', to: at.player.record.state.tick });
  });
});

describe('長い計算の途中の解説の相手（5.9）', () => {
  const working = (at: Stage): void => {
    for (let count = 0; count < 20; count += 1) at.advance(SLOW);
    expect(at.player.motion).toBe('work');
  };
  it('Run から始めても、計算を始めた記録の解説。Run の前の解説には戻らない', () => {
    const at = stage('steady-1');
    at.run(10);
    at.pass(2.5);
    at.act((player) => player.nextEvent());
    const { subject } = at.player;
    expect(subject.position).toBeGreaterThan(20);
    working(at);
    expect(spanOf(at.teller.story)).toEqual([at.player.recordAt(subject.position - 1).state.tick, subject.state.tick]);
  });
  it('つまみの値を決めてから始めた計算なら、その操作の解説', () => {
    const at = stage('steady-1');
    at.act((player) => player.step());
    at.settle();
    at.act((player) => player.adjust('load', 0.9, true));
    at.act((player) => player.nextEvent());
    working(at);
    expect(at.teller.story).toMatchObject({ headline: { kind: 'control', tick: 200 }, topics: [{ kind: 'changed' }, { kind: 'pending' }] });
    readable(at.teller.story);
  });
  it('計算を始めた記録が、上限で捨てられても、書ける', () => {
    for (const limit of [1, 2]) {
      const at = stage('steady-1', undefined, limit);
      at.act((player) => player.nextEvent());
      const late = createTeller(at.player);
      while (at.player.oldest === 0) at.advance(SLOW);
      expect([at.player.motion, at.player.subject.position]).toEqual(['work', 0]);
      for (const { story } of [at.teller, late]) {
        expect(story.headline).toEqual({ kind: 'start', tick: 0 });
        readable(story);
      }
      at.settle();
      expect(at.teller.story.headline.kind).toBe(limit === 1 ? 'oldest' : 'section');
    }
  });
});

describe('計算を区切ったときの要約（1A-07・1RA-04）', () => {
  /** 記録 1 件の解説を、すべての刻みの値と比べる。要約が無ければ、上がり下がりを書けない */
  const checkAll = (at: Stage): void => {
    for (let position = at.player.oldest + 1; position <= at.player.latest; position += 1) {
      at.act((player) => player.seek(position));
      if (at.player.record.cause.kind !== 'section') continue;
      check(at, at.teller.story);
      expect(at.teller.story.topics.map(({ kind }) => kind)).not.toContain('standing');
    }
  };
  it('「次のできごとまで」で足した、すべての記録に、その区間だけの要約が付く', () => {
    const at = stage('rod-out-1');
    for (let count = 0; count < 2; count += 1) {
      at.act((player) => player.nextEvent());
      at.settle();
    }
    expect(at.player.latest).toBeGreaterThan(3);
    checkAll(at);
  });
  it('途中で止めた計算の分は、次の区間に混ざらない', () => {
    const at = stage('rod-out-1');
    at.act((player) => player.nextEvent());
    at.settle();
    at.act((player) => player.setLength(600));
    at.act((player) => player.step());
    for (let count = 0; count < 30; count += 1) at.advance(SLOW); // 山を越えるまで計算する
    expect(at.player.motion).toBe('work');
    at.act((player) => player.pause());
    at.settle();
    at.act((player) => player.setLength(0.1));
    at.act((player) => player.step());
    at.settle();
    expect(spanOf(at.teller.story)).toEqual([2000, 2020]);
    checkAll(at);
  });
  it('いちばん古い記録には、要約を付けない。戻ったときも、前と後を書かない', () => {
    const one = stage('rod-out-1', undefined, 1);
    one.act((player) => player.step());
    one.settle();
    expect([one.player.record.position, one.player.digestOf(one.player.record)]).toEqual([1, null]);
    const two = stage('rod-out-1', undefined, 2);
    two.act((player) => player.step());
    two.settle();
    expect(two.teller.story.headline.kind).toBe('section');
    two.player.step(); // 解説を読まないまま、いちばん古い記録になる
    while (two.player.isBusy) two.player.advance(GAP, FAST);
    two.player.stepBack();
    expect([two.player.record.position, two.player.oldest, two.teller.story.headline.kind]).toEqual([1, 1, 'oldest']);
  });
});

describe('Run の間の解説（UI-05、設計書 5.9）', () => {
  it.each([[1, 20], [10, 12], [100, 12], [1000, 8]] as const)('%s 倍: 1 秒ごとに、前に書いた後のすべてを、切れ目なく書く', (speed, seconds) => {
    const at = stage('rod-out-1');
    at.run(speed, false);
    at.pass(seconds);
    const { written } = at;
    expect(written.length).toBeGreaterThan(seconds * 0.8);
    written.forEach(({ story, time, position }, i) => {
      const [from, to] = spanOf(story);
      // 相手は、いまの記録まで。前に書いた所から続く
      expect([positionAt(at, to), from]).toEqual([position, i === 0 ? expect.any(Number) : spanOf(written[i - 1]!.story)[1]]);
      if (i > 0) expect(time - written[i - 1]!.time).toBeGreaterThanOrEqual(KEEP_SECONDS);
      if (i > 0) expect(time - written[i - 1]!.time).toBeLessThan(KEEP_SECONDS + 0.15);
      check(at, story);
    });
    expect(spanOf(written[0]!.story)[0]).toBeLessThanOrEqual(RUN_STARTS[speed]);
  });

  it('大きなできごとは、すぐ書いて 2 秒残す。その間のできごとは、2 秒たった後にまとめて書く', () => {
    const at = stage('pump-stop-1');
    at.run(1, false);
    at.act((player) => player.setSpeed(10));
    at.pass(8);
    const index = at.written.findIndex(({ story: { headline } }) => headline.kind === 'section' && headline.major?.kind === 'scram');
    const [before, scram, next] = at.written.slice(index - 1, index + 2) as [Written, Written, Written];
    // スクラムの記録で終わる
    expect(at.player.recordAt(scram.position).events.some(isMajor)).toBe(true);
    expect(scram.time - before.time).toBeLessThan(KEEP_SECONDS);
    expect(next.time - scram.time).toBeGreaterThanOrEqual(KEEP_MAJOR_SECONDS);
    expect(next.time - scram.time).toBeLessThan(KEEP_MAJOR_SECONDS + 0.15);
    expect(spanOf(next.story)[0]).toBe(spanOf(scram.story)[1]);
    for (const { story } of at.written) check(at, story);
  });

  it('続けて起きた大きなできごとも、1 つ目を 2 秒残してから、残りをまとめて書く', () => {
    // 負荷を 0 にすると、逃がし弁が開き、圧力高でスクラムし、弁が閉じる
    const at = stage('load-drop-1', put('schedule[0].set.load', 0));
    at.run(10, false);
    at.pass(12);
    const majors = at.written.filter(({ story: { headline } }) => headline.kind === 'section' && headline.major !== null);
    expect(majors.map(({ story }) => (story.headline.kind === 'section' ? story.headline.major?.kind : null))).toEqual(['relief-open', 'scram']);
    const after = at.written[at.written.indexOf(majors[0]!) + 1]!;
    expect(after.time - majors[0]!.time).toBeGreaterThanOrEqual(KEEP_MAJOR_SECONDS);
    const all = Array.from({ length: at.player.latest }, (_, i) => at.player.recordAt(i + 1)).flatMap(({ events }) => events).filter(isMajor);
    expect(all.map(({ kind }) => kind)).toEqual(['relief-open', 'scram']);
    for (const { story } of at.written) check(at, story);
  });

  it('2 秒の間に、いくつも起きたら、いちばん新しい大きなできごとまでを書く', () => {
    // 自動スクラムを切ると、逃がし弁が、続けて何度も開く
    const at = stage('load-drop-1', (json) => (put('schedule[0].set.load', 0)(json), put('start.autoScram', false)(json)));
    at.run(10, false);
    const [seen, wanted]: [number[], number[]] = [[], []];
    for (let count = 0; count < 12 / GAP; count += 1) {
      const { length } = at.written;
      at.advance();
      const one = at.written.at(-1);
      if (at.written.length === length || one?.story.headline.kind !== 'section' || one.story.headline.major === null) continue;
      seen.push(spanOf(one.story)[1]);
      let last = at.player.record.position;
      while (!at.player.recordAt(last).events.some(isMajor)) last -= 1;
      wanted.push(at.player.recordAt(last).state.tick);
    }
    expect(seen).toEqual(wanted);
    expect(at.written.some(({ story: { topics } }) => topics.some((topic) => topic.kind === 'relief' && topic.opened > 1))).toBe(true);
    for (const { story } of at.written) check(at, story);
  });

  it('止まったら、いまの記録 1 件の解説に戻る。できごとで止まっても、Pause でも', () => {
    const at = stage('pump-stop-1');
    at.run(10);
    at.settle();
    expect(at.teller.story.headline).toMatchObject({ kind: 'section', major: { kind: 'scram' } });
    const { record } = at.player;
    expect(spanOf(at.teller.story)).toEqual([at.player.recordAt(record.position - 1).state.tick, record.state.tick]);
    at.run(10, false);
    at.pass(2.5);
    at.act((player) => player.pause());
    const now = at.player.record;
    expect(spanOf(at.teller.story)).toEqual([at.player.recordAt(now.position - 1).state.tick, now.state.tick]);
  });

  it('Run の間の操作は、次に書くときに、一緒に書く', () => {
    const at = stage('steady-1');
    at.run(10);
    at.pass(1.5);
    const count = at.written.length;
    at.act((player) => player.control({ load: 0.95 }));
    expect(at.written.length).toBe(count);
    at.pass(1);
    const { story } = at.written[count]!;
    expect(story.topics[0]).toMatchObject({ kind: 'changed', changes: [{ what: { kind: 'control', change: { load: 0.95 } } }] });
    check(at, story);
  });

  it('過去の記録をたどる Run でも、同じように書く', () => {
    const at = stage('rod-out-1');
    at.run(10);
    at.pass(4);
    at.act((player) => player.pause());
    const latest = at.player.latest;
    at.act((player) => player.seek(0));
    at.written.length = 0;
    at.run(10);
    at.pass(3);
    expect([at.player.latest, at.written.length]).toEqual([latest, 3]);
    for (const { story } of at.written) check(at, story);
  });

  it('残す記録が少なくても、残っているところから書く（STP-06）', () => {
    const at = stage('rod-out-1', undefined, 5);
    // 捨てた記録も残っているもの。書き始めの前の 10 秒を、ここから求める
    const { player: whole } = stage('rod-out-1');
    whole.setLength(1);
    at.run(100, false);
    for (let second = 1; second <= 4; second += 1) {
      const count = at.written.length;
      while (at.written.length === count) at.advance();
      const [from, to] = spanOf(at.teller.story);
      expect([from, to]).toEqual([at.player.recordAt(at.player.oldest).state.tick, at.player.record.state.tick]);
      while (whole.record.state.tick < from) {
        whole.step();
        settle(whole);
      }
      check(at, at.teller.story, null, () => leadTo(whole, whole.latest));
    }
  });
});

/** 速さごとの、`Run` を始めて 1 件目の記録の終わり（刻み） */
const RUN_STARTS: Readonly<Record<Speed, number>> = { 1: 20, 10: 200, 100: 200, 1000: 2000 };
