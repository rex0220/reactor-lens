// 沸騰水型の共有 URL（SHR-01〜05・07、設計書 7.10）
import { describe, expect, it } from 'vitest';
import { createSession, type HistoryRecord, initialState, LAST_TICK, SECTION_LENGTHS, type StateOf } from '../../src/engine';
import { type BwrSampleId, SAMPLE_IDS } from '../../src/samples';
import { encodeShare, MAX_LENGTH, type Shared } from '../../src/share';
import { plantOf, settingsOf, usualOf } from '../../src/share/experiment';
import { FIGURES, FIRST_LOOK, SPANS, TABS, wavesOf } from '../../src/share/look';
import { checkReopen, go, opened, play, problem, read, settle, written } from '../share-tools';
import { chooser, tick } from './helpers';

type State = StateOf<'bwr'>;
/** 状態の値を、設計書 7.10 の順に並べる。済んだ予定の操作の数だけは、書かない */
const valuesOf = ({ tick: at, neutron, precursors, decay, fuel, void: bubbles, pressure, boilingPressure, flow, valve, rod, scram, controls: c }: State): readonly unknown[] => [
  at, neutron, ...precursors, ...decay, fuel, bubbles, pressure, boilingPressure, flow, valve, rod, scram?.reason ?? '', scram?.tick ?? '', c.rod, c.flow, c.valve ?? '', Number(c.autoScram),
];
const listed = (state: State): string => valuesOf(state).map(String).join();
const partOf = (text: string, key: string): string => text.split('&').find((item) => item.startsWith(`${key}=`))!.slice(key.length + 1);
/** 1 つの鍵の、いくつめかの値を書き換える */
const swap = (text: string, key: string, index: number, value: string): string => {
  const values = partOf(text, key).split(',');
  values[index] = value;
  return text.replace(`&${key}=${partOf(text, key)}`, `&${key}=${values.join()}`);
};
/** 値の場所。設計書 7.10 の並び */
const AT = { tick: 0, neutron: 1, fuel: 17, void: 18, pressure: 19, boiling: 20, flow: 21, valve: 22, rod: 23, reason: 24, scramTick: 25, rodGoal: 26, flowGoal: 27, valveGoal: 28, auto: 29 } as const;

describe('書き方（SHR-01）', () => {
  it('初めの状態と、初めの見え方は書かない。組み替えたものだけを、決まった順に書く', () => {
    for (const sample of SAMPLE_IDS.bwr) expect(written(sample, play(sample))).toBe(`v=1&e=${sample}`);
    expect(written('bwr-steady-1', play('bwr-steady-1', { auto: false, decay: false, void: 50, doppler: 0 }))).toBe('v=1&e=bwr-steady-1&set=doppler:0,void:50,decay:0,auto:0');
    expect(written('bwr-void-1', play('bwr-void-1', { void: -100 }))).toBe('v=1&e=bwr-void-1&set=void:-100');
    expect(written('bwr-flow-1', play('bwr-flow-1'), { figure: 'wave', wave: 'heat', span: 600, tab: 'compare' }, 0.1)).toBe('v=1&e=bwr-flow-1&fig=wave&wave=heat&span=600&tab=compare&len=0.1');
  });

  it('状態は、30 個（崩壊熱が無ければ 21 個）の値を、決まった順に書く。弁は、圧力の調整にまかせていれば空', () => {
    const player = go(play('bwr-steady-1'), 1);
    player.control({ flow: 0.8 });
    go(player, 1);
    const [now, last] = [player.record.state, player.recordAt(2).state];
    const text = written('bwr-steady-1', player);
    expect(text).toBe(`v=1&e=bwr-steady-1&now=${listed(now)}&last=${listed(last)}`);
    const values = partOf(text, 'now').split(',');
    expect([values.length, partOf(written('bwr-steady-1', go(play('bwr-steady-1', { decay: false }), 1)), 'now').split(',').length]).toEqual([30, 21]);
    expect([values[AT.tick], values[AT.reason], values[AT.scramTick], values[AT.rodGoal], values[AT.flowGoal], values[AT.valveGoal], values[AT.auto]]).toEqual(['400', '', '', '0.15', '0.8', '', '1']);
    expect([Number(values[AT.fuel]) - 273.15, Number(values[AT.pressure]) / 1e6]).toEqual([expect.closeTo(700, 0), expect.closeTo(7.03, 1)]);
    // 調整を切ると、切った瞬間の開き。その後、スクラムの理由と時刻が入り、弁は空に戻る（P49）
    player.regulate(false);
    expect(partOf(written('bwr-steady-1', player), 'now').split(',')[AT.valveGoal]).toBe(String(now.valve));
    player.control({ scram: true });
    expect(partOf(written('bwr-steady-1', player), 'now').split(',').slice(AT.reason)).toEqual(['manual', '400', '1', '0.8', '', '1']);
  });

  it('いちばん長い書き方でも、加圧水型より短く、2,000 文字に収まる（SHR-05）', () => {
    const number = '-1.2345678901234567e-300';
    const special: Readonly<Record<number, string>> = { [AT.tick]: String(LAST_TICK), [AT.reason]: 'high-pressure', [AT.scramTick]: String(LAST_TICK), [AT.auto]: '1' };
    const values = Array.from({ length: 30 }, (_, i) => special[i] ?? number.slice(1)).join();
    const text = `v=1&e=bwr-steady-1&set=doppler:${number},void:${number},decay:0,auto:0&now=${values}&last=${values}&fig=reactivity&wave=heat&span=172800&tab=history&len=3600`;
    expect(text.length).toBeLessThan(1609); // 加圧水型の 33 個の、いちばん長い書き方
    expect(text.length).toBeLessThan(MAX_LENGTH);
  });
});

/** 実験から、組み替えと操作を混ぜた、製品の記録。1 つの区間を長くして、範囲の端に着くものも混ぜる */
function records(seed: number, sections: number, each: (shared: Pick<Shared<'bwr'>, 'sample' | 'plant'>, before: State, record: HistoryRecord<'bwr'>) => void): void {
  const { random, pick } = chooser(seed);
  for (let left = sections; left > 0;) {
    const sample = pick<BwrSampleId>(SAMPLE_IDS.bwr);
    const wild = random() < 0.4;
    const plant = plantOf(sample, { ...usualOf(sample), void: pick([-150, -100, 10, 100]), doppler: pick([-5, -1.8, 0]), decay: random() < 0.7, auto: !wild && random() < 0.6 });
    const session = createSession<'bwr'>(plant);
    if (wild) session.control(pick([{ rod: 0 }, { valve: 0 }, { valve: 1.1 }]));
    for (let i = 0; i < 40; i += 1) {
      const before = session.current.state;
      if (random() < 0.4) {
        const change = pick([{ rod: Math.round(random() * 200) / 200 }, { flow: 0.6 + Math.round(random() * 42) / 100 }, { valve: null }, { valve: Math.round(random() * 110) / 100 }, { valve: before.valve }, { autoScram: random() < 0.5 }, { scram: true as const }]);
        if (session.control(change).kind !== 'changed') continue;
      } else {
        if (session.step(wild || random() < 0.05 ? 60 : pick([0.1, 0.1, 1, 1]))) break;
        left -= 1;
      }
      each({ sample, plant }, before, session.current);
    }
  }
}

describe('書いて、読む（SHR-01・SHR-04）', () => {
  it.each([1, 2, 3])('種 %d: 組み替えと操作を混ぜた、すべての記録と直前の記録が、ビットまで同じに戻り、2,000 文字に収まる', (seed) => {
    const { pick } = chooser(seed + 100);
    const seen = { rebuilt: 0, cold: 0, scram: 0, start: 0, manual: 0, relief: 0 };
    records(seed, 300, ({ sample, plant }, before, { state }) => {
      const shared: Shared<'bwr'> = { sample, plant, opening: { state, before }, look: { figure: pick(FIGURES), wave: pick(wavesOf(plant)), span: pick(SPANS), tab: pick(TABS) }, length: pick(SECTION_LENGTHS) };
      const text = encodeShare(shared);
      if (text === null || text.length > MAX_LENGTH || !/^[\w.:,=&-]+$/.test(text)) throw new Error(`書けない: ${text}`);
      expect([partOf(text, 'now'), partOf(text, 'last')]).toEqual([listed(state), listed(before)]);
      const { plant: found, opening, ...rest } = read(text);
      expect(opening).toStrictEqual({ state, before });
      expect(rest).toEqual({ sample, look: shared.look, length: shared.length });
      expect(settingsOf(found)).toEqual(settingsOf(plant));
      expect(encodeShare(read(text))).toBe(text);
      if (text.includes('&set=')) seen.rebuilt += 1;
      if (state.decay.length === 0) seen.cold += 1;
      if (state.scram) seen.scram += 1;
      if (before.tick === 0) seen.start += 1;
      if (state.controls.valve !== null) seen.manual += 1;
      if (state.pressure > plant.vessel.reliefOpen) seen.relief += 1;
    });
    expect(Math.min(...Object.values(seen)), JSON.stringify(seen)).toBeGreaterThan(2);
  });

  it.each(SAMPLE_IDS.bwr)('%s: できごとのある記録も、ほかの記録も、URL を開くと、直前の記録・できごと・熱の収支まで同じで、1 件戻れる', (sample) => {
    expect(checkReopen(sample, 2)).toContain('scram');
  });

  it('スクラムしてから 3.2 秒までの、すべての刻みの状態を、書いて読み戻せる（3A-02）', () => {
    const plant = plantOf('bwr-steady-1');
    let checked = 0;
    for (const [rod, late] of [[0, 0.21], [0.0001, 0.999], [0.15, 0], [0.4999, 0.5], [1, 0.75]] as const) {
      let state: State = { ...initialState<'bwr'>(plant), tick: 1, rod, scram: { reason: 'power', tick: 1 - late }, controls: { rod: 1, flow: 0.8, valve: null, autoScram: true } };
      while (state.tick < 642) {
        ({ state } = { state: tick(plant, state).state as State });
        const text = encodeShare({ sample: 'bwr-steady-1', plant, opening: { state }, look: FIRST_LOOK, length: 1 });
        if (text === null) throw new Error(`${rod}・${late}・${state.tick} 刻みで書けない`);
        if (listed(read(text).opening.state as State) !== listed(state)) throw new Error(`${rod}・${late}・${state.tick} 刻みで違う`);
        checked += 1;
      }
    }
    expect(checked).toBe(5 * 641);
  });

  it('境のすぐ両側へずらした直前の記録は、つながらない。いまの状態だけで開いて、知らせる', () => {
    const player = play('bwr-steady-1');
    player.control({ flow: 0.99 });
    go(player, 1, 1);
    expect(player.record.state.flow).toBe(0.99); // ちょうど着いている
    const text = written('bwr-steady-1', player);
    expect(opened(text).notice).toBeNull();
    for (const flow of ['0.9899999999', '0.9900000001']) {
      const { player: other, notice } = opened(swap(text, 'now', AT.flow, flow));
      expect([other.latest, other.droppedBefore, notice]).toEqual([0, true, { kind: 'dropped' }]);
    }
  });
});

describe('検査（SHR-02・SHR-05・SHR-07）', () => {
  const player = go(play('bwr-steady-1'), 1, 1);
  const usual = written('bwr-steady-1', player);
  const pwr = written('steady-1', go(play('steady-1'), 1, 1));

  it('炉型の違う `set` と `wave` は、読めない。範囲の外は、そう言う', () => {
    const cases = {
      unreadable: ['bwr-steady-1&set=moderator:0', 'bwr-steady-1&set=void:0,moderator:-20', 'steady-1&set=void:-100', 'steady-1&set=void:0', 'xenon-pit-1&set=void:50', 'bwr-steady-1&set=void:-100', 'bwr-steady-1&set=void:0,void:0', 'bwr-steady-1&set=void:', 'bwr-steady-1&set=boron:800', 'bwr-steady-1&wave=slow', 'bwr-steady-1&wave=power', 'bwr-steady-1&wave=void'],
      'out-of-range': ['bwr-steady-1&set=void:100.1', 'bwr-steady-1&set=void:-150.1', 'bwr-steady-1&set=doppler:0.1', 'bwr-steady-1&set=void:1e+300'],
      'unknown-sample': ['bwr-steady-2', 'BWR-steady-1', 'bwr'],
    } as const;
    for (const [expected, texts] of Object.entries(cases)) for (const text of texts) expect([text, problem(`v=1&e=${text}`)]).toEqual([text, expected]);
    for (const text of ['bwr-steady-1&set=void:100', 'bwr-steady-1&set=void:-150,doppler:-5', 'bwr-steady-1&wave=heat', 'bwr-void-1&set=void:-100']) expect([text, problem(`v=1&e=${text}`)]).toEqual([text, null]);
  });

  it('値の数が違えば、読めない。ほかの炉型の状態も、読めない', () => {
    const decayless = written('bwr-steady-1', go(play('bwr-steady-1', { decay: false }), 1));
    for (const text of [`${usual},1`, usual.slice(0, -2), usual.replace('&now=', '&now=0,'), usual.replace('e=bwr-steady-1', 'e=steady-1'), pwr.replace('e=steady-1', 'e=bwr-steady-1'), usual.replace('&now=', '&set=decay:0&now='), decayless.replace('&set=decay:0', '')]) expect([text.slice(0, 40), problem(text)]).toEqual([text.slice(0, 40), 'unreadable']);
  });

  it('操作の弁は、文字が空のときだけ、圧力の調整にまかせる。読めない文字を、まかせたことにしない（3A-07）', () => {
    const at = (value: string, key = 'now'): string | null => problem(swap(usual, key, AT.valveGoal, value));
    for (const key of ['now', 'last']) {
      expect(['', '0', '1.1', '0.95', '0.6832'].map((value) => [value, at(value, key)])).toEqual(['', '0', '1.1', '0.95', '0.6832'].map((value) => [value, null]));
      for (const value of ['abc', 'null', 'NaN', '-0', '0.0', '95%', ' ', 'true', '１']) expect([value, at(value, key)]).toEqual([value, 'unreadable']);
      for (const value of ['1.2', '1.1000000000000003', '-0.1', '95']) expect([value, at(value, key)]).toEqual([value, 'impossible']);
    }
    expect((read(swap(usual, 'now', AT.valveGoal, '0.95')).opening.state as State).controls.valve).toBe(0.95);
    expect((read(usual).opening.state as State).controls.valve).toBeNull();
    // いまの開きは、空にできない
    expect(problem(swap(usual, 'now', AT.valve, ''))).toBe('unreadable');
  });

  it('状態の、どの数も、同じ値の別の書き方と、数でないものを断る', () => {
    const wrong = ['x', 'NaN', 'Infinity', '-0', '+1', '01', '1.0', '1e0', '0x1', 'null'];
    const values = partOf(usual, 'now').split(',');
    values.forEach((_, index) => {
      if (index === AT.reason || index === AT.scramTick) return; // 空もある
      for (const other of index === AT.valveGoal ? wrong : ['', ...wrong]) expect([index, other, problem(swap(usual, 'now', index, other))]).toEqual([index, other, 'unreadable']);
    });
    expect([problem(swap(usual, 'now', AT.reason, 'manual')), problem(swap(usual, 'now', AT.scramTick, '0'))]).toEqual(['unreadable', 'unreadable']);
  });

  it('書き方は正しくても、ありえない状態は断る。スクラムしたのに、棒が抜けている状態も', () => {
    const texts = ([[AT.tick, '0.5'], [AT.tick, '-1'], [AT.neutron, '0'], [AT.fuel, '0'], [AT.void, '-0.1'], [AT.void, '0.95'], [AT.pressure, '5000000'], [AT.boiling, '1'], [AT.flow, '0.5'], [AT.valve, '1.2'], [AT.rod, '1.5'], [AT.rodGoal, '-0.1'], [AT.flowGoal, '1.03']] as const).map(([index, value]) => swap(usual, 'now', index, value));
    const scrammed = (reason: string, rod: string, goal: string, valve: string): string => [[AT.reason, reason], [AT.scramTick, '0'], [AT.rod, rod], [AT.rodGoal, goal], [AT.valveGoal, valve]].reduce((text, [index, value]) => swap(text, 'now', index as number, value as string), usual);
    expect(problem(scrammed('manual', '1', '1', ''))).toBeNull();
    // 2 秒では、棒は 63% より深く入っている。目標は 100%、弁は自動だけ。低流量のスクラムは、沸騰水型には無い
    for (const text of [...texts, scrammed('manual', '0.15', '1', ''), scrammed('manual', '1', '0.15', ''), scrammed('manual', '1', '1', '0.5'), scrammed('low-flow', '1', '1', ''), scrammed('other', '1', '1', '')]) expect([text, problem(text)]).toEqual([text, 'impossible']);
  });

  it('どこで切れても、例外を出さない。状態は、途中で切れたら読まない', () => {
    const wide = play('bwr-flow-1', { doppler: -3 });
    wide.control({ valve: 0.95 });
    const text = written('bwr-flow-1', go(wide, 1), { figure: 'wave', wave: 'heat', span: 600, tab: 'history' }, 600);
    const [state, before] = [read(text).opening.state, read(text).opening.before];
    const found: string[] = [];
    for (let length = 0; length < text.length; length += 1) {
      const cut = text.slice(0, length);
      if (problem(cut) !== null) continue;
      found.push(cut.split('&').at(-1)!.split('=')[0]!);
      const { opening } = read(cut);
      if (cut.includes('&now=')) expect(opening.state).toStrictEqual(state);
      if (cut.includes('&last=')) expect(opening.before).toStrictEqual(before);
    }
    expect(found).toEqual(['e', 'set', 'now', 'last', 'fig', 'wave', 'span', 'tab', 'len']);
  });

  it('開いた後も、同じように進む。範囲の端で止まった記録も開ける', () => {
    const closed = play('bwr-steady-1', { auto: false });
    closed.regulate(false);
    closed.control({ valve: 1.1 });
    closed.nextEvent();
    settle(closed);
    expect(closed.record.events.at(-1)).toMatchObject({ kind: 'range-end', reason: 'depressurized' });
    const { player: other, notice } = opened(written('bwr-steady-1', closed));
    expect([other.record.state, notice]).toEqual([closed.record.state, null]);
    other.step();
    settle(other);
    expect(other.stop).toEqual({ kind: 'at-end', reason: 'depressurized' });
  });
});
