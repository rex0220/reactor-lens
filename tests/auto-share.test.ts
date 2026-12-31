// 制御棒の自動の調整の実験の、共有 URL（SHR-01〜05・09。設計書 9.10）
import { describe, expect, it } from 'vitest';
import { SECTION_LENGTHS } from '../src/engine';
import type { Plant, State } from '../src/engine/pwr-only';
import { SAMPLE_IDS, SAMPLES } from '../src/samples';
import { encodeShare, MAX_LENGTH, type Shared } from '../src/share';
import { settingsOf } from '../src/share/experiment';
import { carryLook, FIGURES, FIRST_LOOK, firstLookOf, type Look, SPANS, TABS, wavesOf } from '../src/share/look';
import { AUTO_SAMPLE_IDS, type AutoSampleId, randomNumbers, shifted } from './helpers';
import type { Player } from './pwr';
import { autoRecords } from './records';
import { checkReopen, go, isSame, opened, partOf, play, problem, read, settle, swap, valuesOf, written } from './share-tools';

const [STEP, NIGHT] = AUTO_SAMPLE_IDS;
/** 状態の並びの、番号。キセノンを計算すると、`usual` から後が 4 つずれる */
const AT = { tick: 0, rod: 24, load: 25, reason: 26, scramTick: 27, goal: 28, demand: 31, usual: 32, way: 33 } as const;
const SLOW_AT = { ...AT, usual: 36, way: 37 } as const;
const next = (player: Player, times = 1): Player => {
  for (let i = 0; i < times; i += 1) {
    player.nextEvent();
    settle(player);
  }
  return player;
};
const FIRST: Readonly<Record<AutoSampleId, Look>> = {
  [STEP]: { figure: 'plant', wave: 'rods', span: 600, tab: 'values' },
  [NIGHT]: { figure: 'plant', wave: 'rods', span: 86_400, tab: 'values' },
};
/** 負荷を下げて、棒を入れている途中（13 秒） */
const inserting = (): Player => go(play(STEP), 60, 1, 1, 1);
/** 朝に戻して、棒が抜ききった所の URL。8 時間ぶんの計算を、1 回で済ませる */
const PULLED = written(NIGHT, next(play(NIGHT), 3));
const pulled = (): Player => {
  const { player } = opened(PULLED);
  player.setAnimated(false);
  return player as unknown as Player;
};

describe('自動の調整の URL の往復（SHR-01・SHR-02・SHR-05・SHR-09）', () => {
  it.each([1, 2])('種 %d: 組み替えと操作を混ぜた、すべての記録と直前の記録が、ビットまで同じに戻り、2,000 文字に収まる', (seed) => {
    const random = randomNumbers(seed + 300);
    const pick = <T>(items: readonly T[]): T => items[Math.floor(random() * items.length)] as T;
    const seen = { rebuilt: 0, switched: 0, cold: 0, scram: 0, auto: 0, manual: 0, moving: 0, limit: 0, slow: 0 };
    let longest = 0;
    autoRecords(seed, 300, (plant, before, { state, events }, sample) => {
      const look = { figure: pick(FIGURES), wave: pick(wavesOf(plant)), span: pick(SPANS), tab: pick(TABS) };
      const shared: Shared = { sample, plant, opening: { state, before }, look, length: pick(SECTION_LENGTHS) };
      const text = encodeShare(shared);
      if (text === null || text.length > MAX_LENGTH || !/^[\w.:,=&-]+$/.test(text)) throw new Error(`書けない: ${text}`);
      const { plant: found, opening, ...rest } = read(text);
      if (!isSame(opening.state, state) || !isSame(opening.before!, before)) throw new Error(`違う状態: ${text}`);
      expect(opening).toStrictEqual({ state, before });
      if (encodeShare(read(text)) !== text) throw new Error(`書き直すと違う: ${text}`);
      expect(rest).toEqual({ sample, look, length: shared.length });
      expect(settingsOf(found)).toEqual(settingsOf(plant));
      if (text.includes('&set=')) seen.rebuilt += 1;
      if (/&set=[^&]*rodAuto:0/.test(text)) seen.switched += 1;
      if (state.decay.length === 0) seen.cold += 1;
      if (state.scram) seen.scram += 1;
      else seen[state.controls.rod === null ? 'auto' : 'manual'] += 1;
      if (state.rodControl!.way !== 0) seen.moving += 1;
      if (events.some(({ kind }) => kind === 'rod-limit')) seen.limit += 1;
      if (sample === NIGHT) seen.slow += 1;
      longest = Math.max(longest, text.length);
    });
    expect(Object.entries(seen).filter(([, count]) => count < 2), JSON.stringify(seen)).toEqual([]);
    expect(longest).toBeGreaterThan(1000);
  });

  it.each(AUTO_SAMPLE_IDS)('%s: できごとのある記録も、ほかの記録も、URL を開くと、直前の記録・できごと・熱の収支まで同じで、1 件戻れる（SHR-04）', (sample) => {
    expect(checkReopen(sample, 1)).toContain('scram');
  });

  it('抜ききった記録と、その前後も、同じに開く（SHR-04・STP-20）', () => {
    const player = go(pulled(), 0.1, 60);
    const found: string[] = [];
    expect(player.latest).toBe(3);
    for (let position = 1; position <= player.latest; position += 1) {
      player.seek(position);
      const { player: other, notice } = opened(written(NIGHT, player));
      expect([notice, other.record.events, other.record.energy, other.record.cause]).toEqual([null, player.record.events, player.record.energy, player.record.cause]);
      expect(other.record.state).toStrictEqual(player.record.state);
      found.push(...player.record.events.map(({ kind }) => kind));
    }
    expect(found).toEqual(['scheduled', 'rod-limit']); // 朝に戻してから抜ききるまでが、1 つの区間
  });

  it('開いた後に進めた結果も、同じ。動いている途中、止まる所のすぐ手前、抜ききった瞬間、手動、スクラムの後（SHR-04）', () => {
    /** 棒が止まる 0.1 秒の、直前の記録 */
    const stopping = inserting();
    while (stopping.record.state.rodControl!.way !== 0) go(stopping, 0.1);
    stopping.stepBack();
    const manual = inserting();
    manual.automate(false);
    const moving = inserting();
    moving.automate(false);
    moving.control({ rod: 0.3 });
    const scrammed = inserting();
    scrammed.control({ scram: true });
    const again = inserting();
    again.automate(false);
    again.control({ rod: 0.4 });
    go(again, 1);
    again.automate(true); // 着いていない目標の途中で入れた
    const cases = { inserting: inserting(), stopping, pulled: pulled(), manual, moving, scrammed, again } as const;
    expect([cases.inserting, stopping, again].map(({ record }) => record.state.rodControl!.way)).toEqual([1, 1, 0]);
    for (const [name, player] of Object.entries(cases)) {
      const { player: other, notice } = opened(written(name === 'pulled' ? NIGHT : STEP, player));
      expect([name, notice]).toEqual([name, null]);
      for (const length of [0.1, 1, 1, 60] as const) {
        expect([name, go(other, length).record.state]).toEqual([name, go(player, length).record.state]);
        expect([name, other.record.events, other.record.energy]).toEqual([name, player.record.events, player.record.energy]);
      }
    }
    // 止まる所のすぐ手前から進めた 1 件では、本当に止まっている
    stopping.stepBack();
    expect(cases.stopping.recordAt(stopping.latest).state.rodControl!.way).toBe(0);
  });

  it('棒が動いている途中で手でスクラムし、時間を進めずに URL にして読み、1 つ戻せる（STP-19、5A-04）', () => {
    const player = inserting();
    const { state } = player.record;
    player.control({ scram: true });
    expect([state.rodControl!.way, player.record.state.rodControl!.way, player.record.state.tick]).toEqual([1, 0, state.tick]);
    const { player: other, notice } = opened(written(STEP, player));
    expect([notice, other.record.state]).toEqual([null, player.record.state]);
    other.stepBack();
    expect(other.record.state).toStrictEqual(state);
  });

  it('`Math.exp` の最後の桁が違うブラウザーで開いても、係数がどちらも 0 の 1 時間の区間が、つながる（SHR-04、P110）', () => {
    const text = written(STEP, go(play(STEP, { doppler: 0, moderator: 0 }), 60, 3600));
    const before = valuesOf(read(text).opening.before!);
    for (const by of [-4, 4]) {
      shifted(by, () => {
        const { player, notice } = opened(text);
        expect([by, notice, player.latest]).toEqual([by, null, 1]);
        player.stepBack();
        expect(valuesOf(player.record.state)).toEqual(before);
      });
    }
  });

  it('境のすぐ両側へずらした記録は、つながらない。いまの状態だけで開いて、知らせる', () => {
    const night = PULLED;
    expect([partOf(night, 'now').split(',')[SLOW_AT.rod], opened(night).notice]).toEqual(['0', null]);
    const step = written(STEP, inserting());
    expect([partOf(step, 'now').split(',')[AT.way], opened(step).notice]).toEqual(['1', null]);
    // 抜ききった瞬間を、5×10⁻¹⁰ だけ手前へ。動かす向きを、止まっているか、逆に
    for (const text of [swap(night, 'now', SLOW_AT.rod, '5e-10'), swap(step, 'now', AT.way, '0'), swap(step, 'now', AT.way, '-1')]) {
      const { player, notice } = opened(text);
      expect([player.latest, player.droppedBefore, notice]).toEqual([0, true, { kind: 'dropped' }]);
      expect(valuesOf(player.record.state)).toEqual(valuesOf(read(text).opening.state));
    }
  });
});

describe('自動の調整の URL の書き方（SHR-01・SHR-03・SHR-09）', () => {
  it('初めの状態と、初めの見え方は書かない。書いてあれば断る。ほかの実験の初めの見え方は、書く', () => {
    for (const sample of AUTO_SAMPLE_IDS) {
      const player = play(sample);
      expect([firstLookOf(player.plant), written(sample, player)]).toEqual([FIRST[sample], `v=1&e=${sample}`]);
      expect(opened(`v=1&e=${sample}`).look).toEqual(FIRST[sample]);
      expect(written(sample, player, FIRST_LOOK)).toBe(`v=1&e=${sample}&wave=power&span=60`);
      expect(opened(`v=1&e=${sample}&wave=power&span=60`).look).toEqual(FIRST_LOOK);
      for (const item of ['wave=rods', `span=${FIRST[sample].span}`, 'wave=level', 'wave=Rods', 'fig=plant', 'tab=values', 'len=1']) expect([item, problem(`v=1&e=${sample}&${item}`)]).toEqual([item, 'unreadable']);
    }
    expect([STEP, NIGHT].map((sample) => wavesOf(play(sample).plant))).toEqual([['rods', 'power', 'heat'], ['rods', 'power', 'heat', 'slow']]);
    expect([STEP, NIGHT].map((sample) => problem(`v=1&e=${sample}&wave=slow`))).toEqual(['unreadable', null]);
  });

  it('`wave=rods` と `rodAuto` は、ほかの実験に書くと断る', () => {
    const others = [...SAMPLE_IDS.pwr, ...SAMPLE_IDS.bwr].filter((id) => id !== STEP && id !== NIGHT);
    expect(others).toHaveLength(13);
    for (const sample of others) for (const item of ['wave=rods', 'set=rodAuto:0', 'set=rodAuto:1', 'set=decay:0,rodAuto:0']) expect([sample, item, problem(`v=1&e=${sample}&${item}`)]).toEqual([sample, item, 'unreadable']);
  });

  it('組み替えの `rodAuto` は、いちばん後に書く。標準の値と、0 と 1 のほかは断る', () => {
    for (const sample of AUTO_SAMPLE_IDS) {
      const text = `v=1&e=${sample}&set=doppler:0,moderator:-10,decay:0,auto:0,rodAuto:0`;
      expect(written(sample, play(sample, { doppler: 0, moderator: -10, decay: false, auto: false, rodAuto: false }))).toBe(text);
      expect(settingsOf(read(text).plant)).toEqual({ doppler: 0, moderator: -10, decay: false, auto: false, rodAuto: false });
      expect(opened(`v=1&e=${sample}&set=rodAuto:0`).player.record.state.controls.rod).toBe(0.2);
      for (const set of ['rodAuto:1', 'rodAuto:', 'rodAuto:2', 'rodAuto:false', 'rodAuto:0,rodAuto:0', 'rodauto:0']) expect([set, problem(`v=1&e=${sample}&set=${set}`)]).toEqual([set, 'unreadable']);
    }
  });

  it('状態は 35 個、キセノンを計算すれば 39 個。自動スクラムの前に、ならした食い違いと向きを足し、まかせている棒の目標は空にする', () => {
    const [step, night] = [inserting(), go(next(play(NIGHT)), 60)];
    for (const [sample, player, count, at] of [[STEP, step, 35, AT], [NIGHT, night, 39, SLOW_AT]] as const) {
      const now = partOf(written(sample, player), 'now').split(',');
      expect(now).toEqual(valuesOf(player.record.state).map((value) => (typeof value === 'boolean' ? (value ? '1' : '0') : String(value))));
      const { usual, way } = player.record.state.rodControl!;
      expect([now.length, now[at.goal], now[at.usual], now[at.way], now.at(-1)]).toEqual([count, '', String(usual), String(way), '1']);
      expect(usual).not.toBe(0);
    }
    expect(step.record.state.rodControl!.way).toBe(1);
    expect(partOf(written(STEP, go(play(STEP, { decay: false }), 1)), 'now').split(',')).toHaveLength(26);
    step.automate(false);
    expect(partOf(written(STEP, step), 'now').split(',')[AT.goal]).toBe(String(step.record.state.rod));
  });
});

describe('自動の調整の URL の検査（SHR-02・SHR-09）', () => {
  const text = written(STEP, inserting());
  const at = (index: number, value: string, from = text): string | null => problem(swap(from, 'now', index, value));

  it('値の数が違えば読めない。実験の名前だけを替えても、開かない', () => {
    const usual = written('load-drop-1', go(play('load-drop-1'), 1));
    const night = written(NIGHT, go(play(NIGHT), 1));
    for (const other of [`${text},1`, text.replace('&now=', '&now=0,'), text.replace(STEP, 'load-drop-1'), text.replace(STEP, NIGHT), night.replace(NIGHT, STEP), night.replace(NIGHT, 'xenon-day-1'), usual.replace('load-drop-1', STEP)]) expect([other.slice(0, 40), problem(other)]).toEqual([other.slice(0, 40), 'unreadable']);
    expect(problem(text.replace(STEP, 'auto-step-2'))).toBe('unknown-sample');
  });

  it('制御棒の目標は、文字が空のときだけ、自動の調整にまかせる。読めない文字を、まかせたことにしない（3A-07）', () => {
    expect((read(text).opening.state as State).controls.rod).toBeNull();
    const still = swap(text, 'now', AT.way, '0');
    for (const value of ['', '0', '1', '0.215']) expect([value, at(AT.goal, value, still)]).toEqual([value, null]);
    for (const value of ['abc', 'null', 'NaN', '-0', '0.0', '20%', ' ', 'true', '１']) expect([value, at(AT.goal, value)]).toEqual([value, 'unreadable']);
    for (const value of ['1.01', '-0.1', '20']) expect([value, at(AT.goal, value, still)]).toEqual([value, 'impossible']);
    // いままでの原子炉では、空にできない。いまの位置は、どちらでも空にできない
    const usual = written('steady-1', go(play('steady-1'), 1));
    expect([at(AT.goal, '', usual), at(AT.rod, '', usual), at(AT.rod, '')]).toEqual(['unreadable', 'unreadable', 'unreadable']);
  });

  it('ならした食い違いは −10〜+10、向きは −1・0・1。手動とスクラムの後は、向きは 0 だけ', () => {
    for (const [value, expected] of [['10', null], ['-10', null], ['10.1', 'impossible'], ['-10.1', 'impossible'], ['', 'unreadable'], ['x', 'unreadable']] as const) expect([value, at(AT.usual, value)]).toEqual([value, expected]);
    for (const [value, expected] of [['1', null], ['0', null], ['-1', null], ['0.5', 'impossible'], ['2', 'impossible'], ['', 'unreadable'], ['true', 'unreadable']] as const) expect([value, at(AT.way, value)]).toEqual([value, expected]);
    const manual = swap(text, 'now', AT.goal, '0.3');
    const scrammed = swap(swap(text, 'now', AT.reason, 'manual'), 'now', AT.scramTick, partOf(text, 'now').split(',')[AT.tick]!);
    for (const from of [manual, scrammed]) expect(['-1', '0', '1'].map((value) => at(AT.way, value, from))).toEqual(['impossible', null, 'impossible']);
  });

  it('負荷は 15〜100%。いまの負荷は、スクラムの後だけ、15% より低くてよい', () => {
    for (const [value, expected] of [['0.15', null], ['1', null], ['0.149', 'impossible'], ['1.01', 'impossible'], ['0', 'impossible']] as const) expect([value, at(AT.demand, value), at(AT.load, value)]).toEqual([value, expected, expected]);
  });
});

describe('見え方の引き継ぎ（UI-29・9.8 の 4 つの種類）', () => {
  const plants = { startup: 'startup-critical-1', step: STEP, night: NIGHT, usual: 'steady-1', slow: 'xenon-day-1', bwr: 'bwr-steady-1' } as const;
  const plantOfKind = (kind: keyof typeof plants): Plant => play(plants[kind]).plant as unknown as Plant;
  const START = { startup: ['level', 3600], step: ['rods', 600], night: ['rods', 86_400], usual: ['power', 60], slow: ['power', 60], bwr: ['power', 60] } as const;

  it('種類が違えば、組と横軸を、行き先の初めの値にする。同じ種類なら、そのまま。図と欄は、いつも保つ', () => {
    const look: Look = { figure: 'wave', wave: 'heat', span: 172_800, tab: 'compare' };
    const isUsual = (kind: string): boolean => ['usual', 'slow', 'bwr'].includes(kind);
    const kinds = Object.keys(plants) as (keyof typeof plants)[];
    for (const from of kinds) for (const to of kinds) {
      const [wave, span] = START[to];
      const isKept = from === to || (isUsual(from) && isUsual(to));
      expect([from, to, carryLook(look, plantOfKind(from), plantOfKind(to))]).toEqual([from, to, isKept ? look : { ...look, wave, span }]);
    }
    // 予定の操作と名前のほかは同じでも、キセノンを計算するかどうかで、種類が分かれる
    expect(SAMPLES[NIGHT]).toHaveProperty('xenon');
    expect(SAMPLES[STEP]).not.toHaveProperty('xenon');
  });
});
