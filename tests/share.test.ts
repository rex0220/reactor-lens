// 共有 URL の書き方・検査・開いた履歴（SHR-01〜05、STP-10、設計書 5.12）
import { describe, expect, it } from 'vitest';
import type { State as AnyState } from '../src/engine';
import { createSession, initialState, inspect, LAST_TICK, type Plant, restoreState, SECTION_LENGTHS, type State } from '../src/engine/pwr-only';
import { SAMPLE_IDS, type PwrSampleId as SampleId, SAMPLES } from '../src/samples';
import { decodeShare, encodeShare, MAX_LENGTH, type Shared, type ShareProblem } from '../src/share';
import { plantOf, settingsOf } from '../src/share/experiment';
import { FIGURES, FIRST_LOOK, type Look, SPANS, TABS, wavesOf } from '../src/share/look';
import { openStart, textOf } from '../src/ui/model/opened';
import { createPlayer } from '../src/ui/model/player';
import { FAST_SAMPLE_IDS, randomNumbers } from './helpers';
import { productRecords } from './records';
import { checkReopen, go, opened, play, problem, read, settle, written } from './share-tools';

/** 状態の中の、すべての値。文書の表の順に並べる（5.12）。加圧水型だけ */
const valuesOf = (state: AnyState): readonly unknown[] => {
  if (state.type !== 'pwr') throw new Error('加圧水型の状態ではありません');
  return pwrValues(state);
};
const pwrValues = ({ tick, neutron, precursors, decay, fuel, water, steamSide, flow, pressure, boilingPressure, reliefOpen, rod, load, scram, slow, controls: c }: State): readonly unknown[] => [
  tick, neutron, ...precursors, ...decay, fuel, water, steamSide, flow, pressure, boilingPressure, reliefOpen, rod, load, scram?.reason ?? '', scram?.tick ?? '', c.rod, c.pump, c.pumpSpeed, c.load,
  ...(slow === null ? [] : [slow.iodine, slow.xenon, slow.boron, c.boron]),
  c.autoScram,
];
const isSame = (one: AnyState, other: AnyState): boolean => {
  const [left, right] = [valuesOf(one), valuesOf(other)];
  return left.length === right.length && one.applied === other.applied && left.every((value, i) => Object.is(value, right[i]));
};
/** 1 つの鍵の中身 */
const partOf = (text: string, key: string): string => text.split('&').find((item) => item.startsWith(`${key}=`))!.slice(key.length + 1);
/** 1 つの鍵の、いくつめかの値を書き換える */
const swap = (text: string, key: string, index: number, value: string): string => {
  const values = partOf(text, key).split(',');
  values[index] = value;
  return text.replace(`${key}=${partOf(text, key)}`, `${key}=${values.join()}`);
};

describe('共有 URL の往復（SHR-01・SHR-03・SHR-05）', () => {
  it.each([1, 2, 3, 4])('種 %d: 組み替えと操作を混ぜた、すべての記録と直前の記録が、ビットまで同じに戻り、2,000 文字に収まる', (seed) => {
    const random = randomNumbers(seed + 100);
    const pick = <T>(items: readonly T[]): T => items[Math.floor(random() * items.length)] as T;
    const seen = { rebuilt: 0, cold: 0, scram: 0, start: 0, slow: 0, longest: 0 };
    productRecords(seed, 400, (plant, before, { state }, sample) => {
      const shared: Shared = { sample, plant, opening: { state, before }, look: { figure: pick(FIGURES), wave: pick(wavesOf(plant)), span: pick(SPANS), tab: pick(TABS) }, length: pick(SECTION_LENGTHS) };
      const text = encodeShare(shared);
      if (text === null || text.length > MAX_LENGTH || !/^[\w.:,=&-]+$/.test(text)) throw new Error(`書けない: ${text}`);
      const { plant: found, opening, ...rest } = read(text);
      if (!isSame(opening.state, state) || !isSame(opening.before!, before)) throw new Error(`違う状態: ${text}`);
      if (encodeShare(read(text)) !== text) throw new Error(`書き直すと違う: ${text}`);
      expect(rest).toEqual({ sample, look: shared.look, length: shared.length });
      expect(settingsOf(found)).toEqual(settingsOf(plant));
      if (text.includes('&set=')) seen.rebuilt += 1;
      if (state.decay.length === 0) seen.cold += 1;
      if (state.scram) seen.scram += 1;
      if (state.slow) seen.slow += 1;
      if (before.tick === 0) seen.start += 1;
      seen.longest = Math.max(seen.longest, text.length);
    });
    expect(Math.min(seen.rebuilt, seen.cold, seen.scram, seen.start, seen.slow)).toBeGreaterThan(5);
    expect(seen.longest).toBeGreaterThan(1000);
  });

  it.each(FAST_SAMPLE_IDS)('%s: できごとのある記録も、ほかの記録も、URL を開くと、直前の記録・できごと・熱の収支まで同じで、1 件戻れる（SHR-04）', (sample) => {
    checkReopen(sample, 2);
  });

  it('見え方と 1 区間の長さの、すべての組（SHR-03）', () => {
    let count = 0;
    for (const sample of ['rod-out-1', 'xenon-pit-1'] as const) {
      const player = go(play(sample), 1);
      for (const figure of FIGURES) for (const wave of wavesOf(player.plant)) for (const span of SPANS) for (const tab of TABS) for (const length of SECTION_LENGTHS) {
        const look: Look = { figure, wave, span, tab };
        const found = opened(written(sample, player, look, length));
        expect([found.look, found.player.length]).toEqual([look, length]);
        count += 1;
      }
    }
    // 「キセノン」の波形は、計算する実験だけにある
    expect(count).toBe(3 * (2 + 3) * 5 * 4 * 5);
  });
});

describe('共有 URL の書き方（SHR-01、設計書 5.12）', () => {
  const state = (sample: SampleId, seconds: number): State => go(play(sample), ...Array.from({ length: seconds }, () => 1 as const)).record.state;
  const listed = (each: State): string => valuesOf(each).map((value) => (typeof value === 'boolean' ? (value ? '1' : '0') : String(value))).join();

  it('初めの状態と、初めの見え方は書かない。組み替えたものだけを、決まった順に書く', () => {
    for (const sample of SAMPLE_IDS.pwr) expect(written(sample, play(sample))).toBe(`v=1&e=${sample}`);
    expect(written('rod-out-1', play('rod-out-1'), FIRST_LOOK, 60)).toBe('v=1&e=rod-out-1&len=60');
    expect(written('rod-out-1', play('rod-out-1', { auto: false, decay: false, moderator: -1.5, doppler: 0 }))).toBe('v=1&e=rod-out-1&set=doppler:0,moderator:-1.5,decay:0,auto:0');
    expect(written('steady-1', play('steady-1'), { figure: 'wave', wave: 'heat', span: 600, tab: 'compare' }, 0.1)).toBe('v=1&e=steady-1&fig=wave&wave=heat&span=600&tab=compare&len=0.1');
  });
  it('状態は、33 個（崩壊熱が無ければ 24 個）の値を、決まった順に書く', () => {
    const player = go(play('rod-out-1', { doppler: 0 }), 1, 1);
    const text = written('rod-out-1', player, { ...FIRST_LOOK, figure: 'wave' }, 60);
    expect(text).toBe(`v=1&e=rod-out-1&set=doppler:0&now=${listed(player.record.state)}&last=${listed(player.recordAt(1).state)}&fig=wave&len=60`);
    expect(partOf(text, 'now').split(',')).toHaveLength(33);
    expect(partOf(written('rod-out-1', go(play('rod-out-1', { decay: false }), 1)), 'now').split(',')).toHaveLength(24);
    // スクラムの理由と時刻
    const stopped = go(play('steady-1'), 1);
    stopped.control({ scram: true });
    expect(partOf(written('steady-1', stopped), 'now').split(',').slice(26, 28)).toEqual(['manual', '200']);
    expect(partOf(written('steady-1', stopped), 'last').split(',').slice(26, 28)).toEqual(['', '']);
  });
  it('キセノンとホウ素を計算する実験では、自動スクラムの前に 4 つを足して、37 個（崩壊熱が無ければ 28 個）になる（6.10）', () => {
    const player = go(play('xenon-pit-1'), 1);
    player.control({ boron: 790 });
    go(player, 1);
    const text = written('xenon-pit-1', player, { figure: 'wave', wave: 'slow', span: 172_800, tab: 'values' }, 3600);
    expect(text).toBe(`v=1&e=xenon-pit-1&now=${listed(player.record.state)}&last=${listed(player.recordAt(2).state)}&fig=wave&wave=slow&span=172800&len=3600`);
    const { iodine, xenon, boron } = player.record.state.slow!;
    expect(partOf(text, 'now').split(',').slice(31)).toEqual(['1', String(iodine), String(xenon), String(boron), '790', '1']);
    expect([boron > 10, boron < 11]).toEqual([true, true]); // 濃くしている途中
    expect(partOf(written('xenon-day-1', go(play('xenon-day-1', { decay: false }), 1)), 'now').split(',')).toHaveLength(28);
  });
  it('いちばん長い書き方でも、2,000 文字に収まる（SHR-05）', () => {
    // どの数も、いちばん長い書き方（正の数で 23 文字、負の係数で 24 文字）で、スクラムの理由も、いちばん長いもの
    const number = '-1.2345678901234567e-300';
    const special: Readonly<Record<number, string>> = { 0: String(LAST_TICK), 23: '1', 26: 'high-pressure', 27: String(LAST_TICK), 29: '1', 36: '1' };
    const values = Array.from({ length: 37 }, (_, i) => special[i] ?? number.slice(1)).join();
    const text = `v=1&e=boron-dilute-1&set=doppler:${number},moderator:${number},decay:0,auto:0&now=${values}&last=${values}&fig=reactivity&wave=slow&span=172800&tab=history&len=3600`;
    expect(number).toHaveLength(24);
    expect(text.length).toBeLessThan(MAX_LENGTH);
  });
  it('履歴の始まりでは `last` を書かない。初めの状態に着いた 2 件目以降なら、省かない', () => {
    const player = go(play('steady-1'), 1);
    const late = opened(written('steady-1', go(play('steady-1'), 1, 1)));
    late.player.stepBack();
    expect(late.player.record.position).toBe(0);
    const text = written('steady-1', late.player);
    expect([text.includes('&now=200,'), text.includes('&last=')]).toEqual([true, false]);
    expect(written('steady-1', player)).toContain('&last=0,');
    // 操作して、すぐ戻した記録は、初めと同じ値でも 2 件目
    player.reset();
    player.control({ load: 0.9 });
    player.control({ load: 1 });
    expect(written('steady-1', player)).toBe(`v=1&e=steady-1&now=${listed(state('steady-1', 0))}&last=${listed(player.recordAt(1).state)}`);
  });
  it('記事の短い URL を開ける。鍵の順と、`set` の中の順は問わない', () => {
    const { sample, player, look, notice } = opened('len=60&e=rod-out-1&set=moderator:0,doppler:0&v=1');
    expect([sample, player.record.position, player.record.cause.kind, player.length, look, notice, player.openedAt]).toEqual(['rod-out-1', 0, 'initial', 60, FIRST_LOOK, null, null]);
    expect(settingsOf(player.plant)).toMatchObject({ doppler: 0, moderator: 0, decay: true });
  });
  it('初めの状態と同じ `now` が書いてあっても、断らずに、始まりとして開く', () => {
    const { player } = opened(`v=1&e=steady-1&now=${listed(state('steady-1', 0))}`);
    expect([player.record.cause.kind, player.openedAt]).toEqual(['initial', null]);
  });
});

describe('共有 URL の検査（SHR-02）', () => {
  const full = written('load-drop-1', go(play('load-drop-1', { doppler: -2, decay: false }), 60, 1), { figure: 'wave', wave: 'heat', span: 600, tab: 'history' }, 600);
  const usual = written('steady-1', go(play('steady-1'), 1, 1));
  const slow = written('xenon-day-1', go(play('xenon-day-1'), 1, 1));

  it('もとの文字は読める', () => {
    expect([problem(full), problem(usual), problem(slow)]).toEqual([null, null, null]);
  });

  const cases: Readonly<Record<string, readonly [ShareProblem, ...string[]]>> = {
    '版が無いか、読めない': ['unreadable', '', '&', 'v', 'v=', 'v=0', 'v=01', 'v=1.0', 'v=-1', 'v= 1', 'v=10000', 'v=x', 'e=steady-1', 'V=1&e=steady-1', '#v=1&e=steady-1'],
    '新しい版。ほかの鍵が分からなくても、そう言う': ['newer', 'v=2', 'v=2&e=steady-1', 'v=9999&x=1', 'e=steady-9&v=3', 'v=2&!!!'],
    '鍵が重なる': ['unreadable', 'v=1&v=1&e=steady-1', 'v=1&v=2&e=steady-1', 'v=1&e=steady-1&e=steady-1', 'v=1&e=steady-1&x&x'],
    '知らない鍵': ['unreadable', 'v=1&e=steady-1&x=1', 'v=1&e=steady-1&', 'v=1&&e=steady-1', 'v=1&e=steady-1&len', 'v=1&e=steady-1&__proto__=1', 'v=1&e=steady-1&constructor=1', 'v=1&e=steady-1&speed=10'],
    '実験が無い': ['unreadable', 'v=1', 'v=1&len=60'],
    '知らない実験': ['unknown-sample', 'v=1&e=', 'v=1&e=steady-2', 'v=1&e=Steady-1', 'v=1&e=toString', 'v=1&e=__proto__', 'v=1&e=steady-1%20', 'v=1&e=steady-9&set=x:1'],
    '組み替えの書き方': [
      'unreadable', ...['', 'doppler', 'doppler:', 'doppler:0:0', 'doppler:x', 'doppler:NaN', 'doppler:Infinity', 'doppler:-0', 'doppler:0.0', 'doppler:+1', 'doppler: 0', 'doppler:1e0', 'doppler:0x0', 'doppler:0,doppler:0', 'doppler:0,', ',doppler:0', 'doppler:-2.5', 'moderator:-20', 'decay:1', 'auto:1', 'decay:2', 'decay:false', 'auto:', 'power:50', 'rod:0', 'Doppler:0', '__proto__:0', 'toString:0'].map((set) => `v=1&e=steady-1&set=${set}`),
    ],
    '組み替えの値が範囲の外': ['out-of-range', ...['doppler:0.001', 'doppler:-1e+300', 'moderator:1000', 'moderator:-1000', 'doppler:0,moderator:1e+21'].map((set) => `v=1&e=steady-1&set=${set}`)],
    '見え方と長さ': ['unreadable', ...['fig=plant', 'fig=', 'fig=x', 'fig=Wave', 'wave=power', 'wave=x', 'span=60', 'span=61', 'span=600.0', 'tab=values', 'tab=log', 'len=1', 'len=0.10', 'len=.1', 'len=5', 'len=', 'wave=slow&fig=wave'].map((item) => `v=1&e=steady-1&${item}`), ...['wave=power', 'wave=Slow', 'span=172801', 'len=7200'].map((item) => `v=1&e=xenon-day-1&${item}`)],
    '状態の数が合わない': [
      'unreadable', `${usual},1`, usual.slice(0, -2), 'v=1&e=steady-1&now=', 'v=1&e=steady-1&now=0', usual.replace('&now=', '&now=0,'), 'v=1&e=steady-1&now=&last=',
      // 崩壊熱の数は、原子炉で決まる
      usual.replace('e=steady-1', 'e=steady-1&set=decay:0'), full.replace(',decay:0', ''),
      // キセノンとホウ素の 4 つも、原子炉で決まる
      usual.replace('e=steady-1', 'e=xenon-day-1'), slow.replace('e=xenon-day-1', 'e=steady-1'), slow.slice(0, slow.lastIndexOf(',')), `${slow},1`,
    ],
    '`last` だけがある': ['unreadable', `v=1&e=steady-1&last=${partOf(usual, 'last')}`],
    '長すぎる': ['unreadable', `v=1&e=steady-1&set=doppler:0.${'0'.repeat(MAX_LENGTH)}1`, `v=2&x=${'0'.repeat(MAX_LENGTH)}`],
  };
  it.each(Object.entries(cases))('%s', (_, [expected, ...texts]) => {
    for (const text of texts) expect([text, problem(text)]).toEqual([text, expected]);
  });

  it('長さは、ちょうど 2,000 文字まで読む', () => {
    const long = (length: number): string => `v=2&x=${'0'.repeat(length - 6)}`;
    expect([long(MAX_LENGTH).length, problem(long(MAX_LENGTH)), problem(long(MAX_LENGTH + 1))]).toEqual([2000, 'newer', 'unreadable']);
  });

  it('状態の、どの数も、同じ値の別の書き方と、数でないものを断る。`last` も同じ', () => {
    const wrong = ['', ' ', 'x', 'NaN', 'Infinity', '-0', '+1', '01', '1.0', '1e0', '0x1', '1_0', '１', 'null', 'true'];
    for (const text of [usual, slow]) for (const key of ['now', 'last']) {
      const values = partOf(text, key).split(',');
      values.forEach((value, index) => {
        if (index === 26 || index === 27) return; // スクラムの理由と時刻は、空もある
        for (const other of [...wrong, `${value}0`.replace(/^(\d+)0$/, '$1.0'), ` ${value}`]) expect([key, index, other, problem(swap(text, key, index, other))]).toEqual([key, index, other, 'unreadable']);
      });
      // 理由だけ、時刻だけのスクラム
      expect([problem(swap(text, key, 26, 'manual')), problem(swap(text, key, 27, '0'))]).toEqual(['unreadable', 'unreadable']);
    }
  });

  it('書き方は正しくても、ありえない状態は断る', () => {
    const impossible = (index: number, value: string): string => swap(usual, 'now', index, value);
    const texts = [impossible(0, '-1'), impossible(0, '0.5'), impossible(0, String(LAST_TICK + 1)), impossible(1, '0'), impossible(1, '1e+300'), impossible(2, '0'), impossible(17, '1'), impossible(20, '-1'), impossible(24, '2'), impossible(28, '1.5'), swap(impossible(26, 'other'), 'now', 27, '0'), swap(impossible(26, 'manual'), 'now', 27, '999')];
    for (const text of texts) expect([text, problem(text)]).toEqual([text, 'impossible']);
    expect(problem(swap(usual, 'last', 1, '0'))).toBe('impossible');
    // ヨウ素、キセノン、いまの濃度、目標の濃度（SHR-05）
    for (const [index, value] of [[32, '0'], [32, '11'], [33, '-1'], [33, '11'], [34, '0.5'], [34, '2001'], [35, '0'], [35, '2000.5']] as const) for (const key of ['now', 'last']) {
      expect([key, index, value, problem(swap(slow, key, index, value))]).toEqual([key, index, value, 'impossible']);
    }
    expect(problem(swap(slow, 'now', 35, '790.25'))).toBeNull(); // 範囲の中なら、小数の目標も受け付ける
  });

  it('どこで切れても、例外を出さない。状態は、途中で切れたら読まない', () => {
    for (const text of [full, usual, slow]) {
      const whole = read(text);
      const found: string[] = [];
      for (let length = 0; length < text.length; length += 1) {
        const cut = text.slice(0, length);
        const result = decodeShare(cut);
        if (!result.ok) continue;
        found.push(cut.split('&').at(-1)!.split('=')[0]!);
        const { opening } = result.shared;
        if (cut.includes('&now=')) expect(isSame(opening.state, whole.opening.state)).toBe(true);
        if (cut.includes('&last=')) expect(isSame(opening.before!, whole.opening.before!)).toBe(true);
      }
      // 見分けられないのは、鍵か組み替えの値の区切りで切れたときと、`len=600` が `len=60` で切れたとき
      expect(found).toEqual(text === full ? ['e', 'set', 'set', 'now', 'last', 'fig', 'wave', 'span', 'tab', 'len'] : ['e', 'now']);
    }
  });

  it('でたらめに壊しても、例外を出さず、開けたものは、ありうる状態になる', () => {
    const random = randomNumbers(7);
    const at = (length: number): number => Math.floor(random() * length);
    const letters = '0123456789.,:&=-+eEvn%#x \u3042';
    const count = { ok: 0, no: 0 };
    for (let i = 0; i < 6000; i += 1) {
      let text = [full, usual, slow][at(3)]!;
      for (let times = 1 + at(3); times > 0; times -= 1) {
        const [from, letter] = [at(text.length), letters[at(letters.length)]!];
        text = random() < 0.6 ? text.slice(0, from) + letter + text.slice(from + 1) : random() < 0.5 ? text.slice(0, from) + letter + text.slice(from) : text.slice(0, from) + text.slice(from + 1);
      }
      const result = decodeShare(text);
      count[result.ok ? 'ok' : 'no'] += 1;
      if (!result.ok) continue;
      const { plant, opening } = result.shared;
      expect(Object.values(inspect(plant, opening.state)).filter((value) => typeof value === 'number').every(Number.isFinite)).toBe(true);
      expect(restoreState(plant, opening.state)).not.toBeNull();
    }
    expect([count.ok > 300, count.no > 3000]).toEqual([true, true]);
  });

  it('時刻が上限を超えた状態は、URL にしない', () => {
    const plant: Plant = plantOf('steady-1');
    const at = (tick: number): State => ({ ...initialState(plant), tick });
    const encode = (state: State, before?: State): string | null => encodeShare({ sample: 'steady-1', plant, opening: { state, before }, look: FIRST_LOOK, length: 1 });
    expect([encode(at(LAST_TICK))?.includes(`now=${LAST_TICK},`), encode(at(LAST_TICK + 1)), encode(at(LAST_TICK), at(LAST_TICK + 1))]).toEqual([true, null, null]);
    const { player, look } = opened(encode(at(LAST_TICK - 200))!);
    expect(textOf({ sample: 'steady-1', player: go(player, 1), look })).toContain(`now=${LAST_TICK},`);
    expect(textOf({ sample: 'steady-1', player: go(player, 0.1), look })).toBeNull();
  });
});

describe('共有 URL で開いた履歴（SHR-04、STP-10）', () => {
  it('その後を進めると、もとの履歴と、ビットまで同じになる。Reset は、定義の初めに戻る', () => {
    for (const sample of SAMPLE_IDS.pwr) {
      const player = go(play(sample, { doppler: -2 }), 1, 1, 1, 1, 1);
      const { player: other } = opened(written(sample, player));
      other.setAnimated(false);
      expect(other.openedAt).toBe(800);
      go(player, 60, 0.1, 1);
      go(other, 60, 0.1, 1);
      expect(other.record).toStrictEqual({ ...player.record, position: other.record.position });
      other.reset();
      expect([other.record.state, other.record.cause.kind, other.openedAt, other.latest]).toEqual([initialState(player.plant), 'initial', null, 0]);
    }
  });
  it.each(SAMPLE_IDS.pwr.filter((id) => SAMPLES[id].schedule.length > 0))('%s: 予定の操作の直前で開いて進めると、予定の操作が 1 回だけ入り、もとの履歴と同じになる（2F-02）', (sample) => {
    const player = play(sample);
    player.nextEvent();
    settle(player);
    expect(player.record.state.tick).toBe(2000);
    const { player: other, notice } = opened(written(sample, player));
    other.setAnimated(false);
    expect([notice, other.record.state.tick, other.record.events]).toEqual([null, 2000, []]);
    for (const each of [player, other]) go(each, 1, 1);
    expect(other.record).toStrictEqual({ ...player.record, position: other.record.position });
    expect(Array.from({ length: other.latest + 1 }, (_, position) => other.recordAt(position)).flatMap(({ events }) => events).filter(({ kind }) => kind === 'scheduled')).toHaveLength(1);
  });
  it('2 件目の URL なら、1 件戻ると「始まり」になる。3 件目なら、途中から開いた履歴になる', () => {
    const player = go(play('rod-out-1'), 1);
    const second = opened(written('rod-out-1', player)).player;
    const third = opened(written('rod-out-1', go(player, 1))).player;
    expect([second, third].map((each) => [each.openedAt, each.recordAt(0).cause.kind])).toEqual([[null, 'initial'], [200, 'opened']]);
    expect([play('rod-out-1').openedAt, openStart().player.openedAt]).toEqual([null, null]);
  });
  it('直前の記録がつながらなければ、いまの状態だけで開いて、知らせる', () => {
    const player = go(play('rod-out-1'), 1, 1, 1);
    const text = written('rod-out-1', player);
    const skipped = text.replace(`last=${partOf(text, 'last')}`, `last=${partOf(written('rod-out-1', opened(text).player), 'now')}`);
    const { player: other, notice } = opened(skipped);
    expect([other.latest, other.droppedBefore, other.openedAt, notice]).toEqual([0, true, 600, { kind: 'dropped' }]);
    expect(isSame(other.record.state, player.record.state)).toBe(true);
    expect(written('rod-out-1', other)).toBe(text.slice(0, text.indexOf('&last=')));
  });
  it('古い記録が捨てられて、いまの記録がいちばん古くなったら、直前の記録を書かない', () => {
    const player = createPlayer(plantOf('steady-1'), { limit: 2 });
    player.setAnimated(false);
    go(player, 1, 1, 1);
    expect([player.oldest, written('steady-1', player).includes('&last=')]).toEqual([2, true]);
    player.stepBack();
    expect([player.record.position, written('steady-1', player).includes('&last=')]).toEqual([2, false]);
  });
  it('開いた直前の区間の長さは、`Step` の長さに数えない。`len` が決める', () => {
    const session = createSession(plantOf('steady-1'));
    session.step(600);
    const text = encodeShare({ sample: 'steady-1', plant: session.plant, opening: { state: session.current.state, before: session.record(0).state }, look: FIRST_LOOK, length: 0.1 })!;
    const { player } = opened(text);
    player.setAnimated(false);
    player.step();
    settle(player);
    expect(player.record.state.tick).toBe(120_020);
  });
});
