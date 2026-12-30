// 起動の実験の、共有 URL（SHR-01〜05・08。設計書 8.10）
import { describe, expect, it } from 'vitest';
import { inspect, readStartup, type State } from '../src/engine/pwr-only';
import { encodeShare, MAX_LENGTH, type Shared } from '../src/share';
import { settingsOf } from '../src/share/experiment';
import { carryLook, FIGURES, FIRST_LOOK, firstLookOf, SPANS, TABS, wavesOf } from '../src/share/look';
import { SECTION_LENGTHS } from '../src/engine';
import { randomNumbers, SLOW_SAMPLE_IDS, STARTUP_SAMPLE_IDS, USUAL_SAMPLE_IDS } from './helpers';
import { startupRecords } from './records';
import { checkReopen, go, isSame, opened, partOf, play, problem, read, swap, valuesOf, written } from './share-tools';

const [APPROACH, CRITICAL] = STARTUP_SAMPLE_IDS;
const FIRST = { figure: 'plant', wave: 'level', span: 3600, tab: 'values' } as const;

describe('起動の URL の往復（SHR-01・SHR-02・SHR-05）', () => {
  it.each([1, 2])('種 %d: 組み替えと操作を混ぜた、すべての記録と直前の記録が、ビットまで同じに戻り、2,000 文字に収まる', (seed) => {
    const random = randomNumbers(seed + 200);
    const pick = <T>(items: readonly T[]): T => items[Math.floor(random() * items.length)] as T;
    const seen = { rebuilt: 0, cold: 0, scram: 0, tiny: 0, hot: 0, longest: 0, highest: 0, boiling: 0 };
    startupRecords(seed, 300, (plant, before, { state }, sample) => {
      const look = { figure: pick(FIGURES), wave: pick(wavesOf(plant)), span: pick(SPANS), tab: pick(TABS) };
      const shared: Shared = { sample, plant, opening: { state, before }, look, length: pick(SECTION_LENGTHS) };
      const text = encodeShare(shared);
      if (text === null || text.length > MAX_LENGTH || !/^[\w.:,=&-]+$/.test(text)) throw new Error(`書けない: ${text}`);
      const { plant: found, opening, ...rest } = read(text);
      if (!isSame(opening.state, state) || !isSame(opening.before!, before)) throw new Error(`違う状態: ${text}`);
      if (encodeShare(read(text)) !== text) throw new Error(`書き直すと違う: ${text}`);
      expect(rest).toEqual({ sample, look, length: shared.length });
      expect(settingsOf(found)).toEqual(settingsOf(plant));
      const { end, boilingMargin } = inspect(plant, state);
      if (text.includes('&set=')) seen.rebuilt += 1;
      if (state.decay.length === 0) seen.cold += 1;
      if (state.scram) seen.scram += 1;
      if (/e-\d\d?/.test(partOf(text, 'now'))) seen.tiny += 1;
      if (readStartup(plant, state)!.stage === 'hot') seen.hot += 1;
      if (end === 'boiling' && boilingMargin < 0) seen.boiling += 1;
      seen.longest = Math.max(seen.longest, text.length);
      seen.highest = Math.max(seen.highest, state.neutron);
    });
    expect(Math.min(seen.rebuilt, seen.cold, seen.scram, seen.tiny, seen.hot)).toBeGreaterThan(5);
    // 出力が定格の 10 倍（いままでの原子炉の上限）を超えた状態と、沸騰の端を行き過ぎた状態も通る。いちばん極端な状態は、次のテストで固定する
    expect([seen.boiling > 0, seen.highest > 10, seen.longest > 1000]).toEqual([true, true, true]);
  });

  // 付録 G.8 の、出力がいちばん大きくなる条件と、沸騰の端をいちばん行き過ぎる条件（付録 B.21 の 4C-04）
  it.each([
    ['出力が定格の 138 倍', { moderator: -10 }, {}, ({ neutron }: State) => neutron > 138, -1.783],
    ['沸騰の端を 2.5 K 行き過ぎる', { moderator: -20 }, { pumpSpeed: 0.5 }, ({ neutron }: State) => neutron > 68, -2.54],
  ] as const)('%s 状態も、直前の記録とつながったまま、ビットまで同じに戻る', (_, core, controls, isHigh, margin) => {
    const player = play(CRITICAL, { ...core, doppler: 0, decay: false, auto: false });
    for (let i = 0; i < 11; i += 1) go(player, 1); // 10 秒の予定の操作の後
    player.control({ ...controls, rod: 0 });
    while (inspect(player.plant, player.record.state).end === null) go(player, 1);
    const { state, events, energy } = player.record;
    expect([isHigh(state as State), inspect(player.plant, state).end]).toEqual([true, 'boiling']);
    expect(inspect(player.plant, state as State).boilingMargin).toBeCloseTo(margin, 2);
    const text = written(CRITICAL, player);
    expect(text.length).toBeLessThanOrEqual(MAX_LENGTH);
    const { player: other, notice } = opened(text);
    expect(notice).toBeNull();
    expect([isSame(other.record.state, state), other.record.events, other.record.energy]).toEqual([true, events, energy]);
    const before = player.recordAt(player.record.position - 1).state;
    expect(isSame(other.recordAt(other.record.position - 1).state, before)).toBe(true);
    expect(written(CRITICAL, other)).toBe(text);
  });

  it.each(STARTUP_SAMPLE_IDS)('%s: できごとのある記録も、ほかの記録も、URL を開くと、直前の記録・できごと・熱の収支まで同じで、1 件戻れる（SHR-04）', (sample) => {
    const kinds = checkReopen(sample, 4);
    expect(kinds).toContain('scram');
  });

  it('臨界に届いた記録と、その前後も、同じに開く（SHR-04・STP-18）', () => {
    const player = play(CRITICAL);
    player.nextEvent();
    go(player, 0.1);
    for (let i = 0; i < 2; i += 1) go(player, 60);
    const kinds = player.record.events.map(({ kind }) => kind);
    expect(kinds).toContain('critical');
    const { player: other, notice } = opened(written(CRITICAL, player));
    expect([notice, other.record.events, other.record.energy]).toEqual([null, player.record.events, player.record.energy]);
    expect(other.record.state).toStrictEqual(player.record.state);
  });
});

describe('起動の URL の書き方（SHR-01・SHR-03）', () => {
  it('初めの状態と、起動の初めの見え方は書かない。書いてあれば断る。ほかの実験の初めの見え方は、書く', () => {
    for (const sample of STARTUP_SAMPLE_IDS) {
      const player = play(sample);
      expect(wavesOf(player.plant)).toEqual(['level', 'power', 'heat']);
      expect([firstLookOf(player.plant), written(sample, player)]).toEqual([FIRST, `v=1&e=${sample}`]);
      expect(opened(`v=1&e=${sample}`).look).toEqual(FIRST);
      expect(written(sample, player, FIRST_LOOK)).toBe(`v=1&e=${sample}&wave=power&span=60`);
      expect(opened(`v=1&e=${sample}&wave=power&span=60`).look).toEqual(FIRST_LOOK);
      for (const item of ['wave=level', 'span=3600', 'wave=slow', 'wave=Level', 'fig=plant', 'tab=values', 'len=1']) expect([item, problem(`v=1&e=${sample}&${item}`)]).toEqual([item, 'unreadable']);
    }
  });

  it('`wave=level` は、ほかの実験に書くと断る。いままでの実験の初めの見え方は、変わらない（SHR-08）', () => {
    for (const sample of [...USUAL_SAMPLE_IDS, 'bwr-steady-1'] as const) {
      expect([problem(`v=1&e=${sample}&wave=level`), problem(`v=1&e=${sample}&wave=level&fig=wave`)]).toEqual(['unreadable', 'unreadable']);
      expect(opened(`v=1&e=${sample}`).look).toEqual({ figure: 'plant', wave: 'power', span: 60, tab: 'values' });
      expect(opened(`v=1&e=${sample}&span=3600`).look.span).toBe(3600);
    }
  });

  it('状態は、いままでの加圧水型と同じ 33 個（崩壊熱が無ければ 24 個）', () => {
    const player = go(play(CRITICAL), 60, 60);
    const text = written(CRITICAL, player);
    const listed = valuesOf(player.record.state).map((value) => (typeof value === 'boolean' ? (value ? '1' : '0') : String(value))).join();
    expect([partOf(text, 'now'), partOf(text, 'now').split(',').length]).toEqual([listed, 33]);
    expect(partOf(written(CRITICAL, go(play(CRITICAL, { decay: false }), 60)), 'now').split(',')).toHaveLength(24);
  });
});

describe('起動の URL の検査（SHR-02・STP-17・PHY-29）', () => {
  const text = written(CRITICAL, go(play(CRITICAL), 60, 60, 60));
  const [NEUTRON, LOAD, REASON, AT, GOAL] = [1, 25, 26, 27, 31];
  const neutron = Number(partOf(text, 'now').split(',')[NEUTRON]);

  it('負荷は 10% まで。出力は、正で、定格の 1,000 倍まで。スクラムのわけに、起動の条件がある', () => {
    expect(problem(text)).toBeNull();
    expect([problem(swap(text, 'now', LOAD, '0.1')), problem(swap(text, 'now', LOAD, '0.10001')), problem(swap(text, 'now', GOAL, '0.1')), problem(swap(text, 'now', GOAL, '1'))]).toEqual([null, 'impossible', null, 'impossible']);
    for (const value of ['0', '-1e-9', '1001', '1e+300']) expect([value, problem(swap(text, 'now', NEUTRON, value))]).toEqual([value, 'impossible']);
    const tripped = (reason: string): string => swap(swap(text, 'now', REASON, reason), 'now', AT, '100');
    expect([problem(tripped('startup-power')), problem(tripped('manual')), problem(tripped('other'))]).toEqual([null, null, 'impossible']);
    const usual = written('steady-1', go(play('steady-1'), 1));
    expect(problem(swap(swap(usual, 'now', REASON, 'startup-power'), 'now', AT, '100'))).toBe('impossible');
  });

  it('実験の名前だけを、いままでのものに替えても開かない。逆も開かない（SHR-08）', () => {
    const usual = written('steady-1', go(play('steady-1'), 1));
    expect(problem(usual.replace('e=steady-1', `e=${APPROACH}`))).toBe('impossible');
    for (const sample of SLOW_SAMPLE_IDS) expect(problem(text.replace(CRITICAL, sample))).toBe('unreadable');
  });

  it('書き換えて直前とつながらなくなった記録は、いまの状態だけで開いて、知らせる', () => {
    const other = opened(swap(text, 'last', NEUTRON, String(neutron * 0.5)));
    expect(other.notice).not.toBeNull();
    expect(valuesOf(other.player.record.state as State)).toEqual(valuesOf(read(text).opening.state));
  });
});

describe('見え方の引き継ぎ（UI-25、P79）', () => {
  it('起動とほかの間を行き来したら、組と横軸だけを、行き先の初めのものにする。選べない組も、行き先の初めのものにする', () => {
    const [startup, usual, slow] = [CRITICAL, 'steady-1', 'xenon-pit-1'].map((id) => play(id as typeof CRITICAL).plant);
    const look = { figure: 'wave', wave: 'heat', span: 600, tab: 'compare' } as const;
    expect(carryLook(look, startup!, startup!)).toBe(look);
    expect(carryLook(look, usual!, slow!)).toBe(look);
    expect(carryLook(look, startup!, slow!)).toEqual({ ...look, wave: 'power', span: 60 });
    expect(carryLook(look, slow!, startup!)).toEqual({ ...look, wave: 'level', span: 3600 });
    expect(carryLook({ ...look, wave: 'slow' }, slow!, usual!)).toEqual({ ...look, wave: 'power' });
  });
});
