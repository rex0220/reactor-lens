import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { inspect } from '../src/engine';
import { SAMPLE_IDS } from '../src/samples';
import { decodeShare, type Shared } from '../src/share';
import { SPANS } from '../src/share/look';
import { TEXTS, tellStory } from '../src/text';
import { openText, textOf } from '../src/ui/model/opened';
import { createTeller } from '../src/ui/model/teller';
import { FAST_SAMPLE_IDS, SLOW_SAMPLE_IDS, USUAL_SAMPLE_IDS } from './helpers';

// 公開した共有 URL を、どの CPU でも、後の版でも開く（TST-04、SHR-01・SHR-04。docs/architecture.md 5.15）。
// 一覧は scripts/write-urls.mjs が作る。公開した後は書き直さない。ここが通らなくなったら、公開した URL も開けなくなっている。

/** 1 行: `#` の後ろの文字、直前の記録からの進み方、その間のできごと */
interface Line {
  readonly text: string;
  readonly cause: string;
  /** `種類` か `種類 理由`。棒を全部抜けば臨界に届くかが変わったときは、`種類 向き` */
  readonly events: readonly { readonly name: string; readonly tick: number }[];
}
interface List {
  readonly version: string;
  readonly cpu: string;
  readonly head: string;
  readonly lines: readonly Line[];
}
type Pair = readonly [arm64: List, x64: List];
function listOf(version: string, cpu: string): List {
  const [head = '', ...lines] = readFileSync(fileURLToPath(new URL(`urls/${version}-${cpu}.txt`, import.meta.url)), 'utf8').trimEnd().split('\n');
  const eventOf = (written: string): Line['events'][number] => {
    const [name = '', tick] = written.split('@');
    return { name, tick: Number(tick) };
  };
  const lineOf = (line: string): Line => {
    const [text = '', cause = '', events = ''] = line.split('\t');
    return { text, cause, events: events === '' ? [] : events.split(',').map(eventOf) };
  };
  return { version, cpu, head, lines: lines.map(lineOf) };
}
/** 版ごとの、2 つの CPU の一覧。`arm64`、`x64` の順 */
const [v100, v110, v120] = (['v1.0.0', 'v1.1.0', 'v1.2.0'] as const).map((version) => [listOf(version, 'arm64'), listOf(version, 'x64')] as const) as [Pair, Pair, Pair];
/** 入っていなければならない、できごと。「燃料の温度」と「加圧器が水で満ちる」の端には、画面の操作では届きにくいので、入れていない */
const EVENTS = [
  'rod-arrived',
  'scheduled',
  'relief-open',
  'relief-close',
  ...['manual', 'power', 'high-pressure', 'low-pressure', 'low-flow'].map((reason) => `scram ${reason}`),
  ...['boiling', 'pressure', 'empty', 'prompt'].map((reason) => `range-end ${reason}`),
];
/** v1.1.0 で足した、できごと */
const SLOW_EVENTS = ['rods-out true', 'rods-out false', 'boron-arrived'];
/** v1.2.0 で足した、沸騰水型のできごと。範囲の端の 4 つが、すべて入る */
const BWR_EVENTS = [
  'rod-arrived',
  'flow-arrived',
  'valve-arrived',
  'scheduled',
  'relief-open',
  'relief-close',
  ...['manual', 'power', 'high-pressure'].map((reason) => `scram ${reason}`),
  ...['prompt', 'fuel', 'pressure', 'depressurized'].map((reason) => `range-end ${reason}`),
];
const isBwr = ({ text }: Line): boolean => text.startsWith('v=1&e=bwr-');
/** 加圧水型の行 */
const pwrLines = ({ lines }: List): readonly Line[] => lines.filter((line) => !isBwr(line));
/** 状態の値。`now`、`last` の順 */
const statesIn = (text: string): readonly string[] => [...text.matchAll(/&(?:now|last)=([^&]*)/g)].map(([, values]) => values!);

describe('公開した共有 URL（SHR-01・SHR-04、TST-04）', () => {
  it.each([...v100, ...v110, ...v120])('$version の、$cpu で作ったものを、すべて開ける。直前の記録・できごと・収支・解説も使える', ({ cpu, head, lines }) => {
    expect(head).toMatch(new RegExp(`^# ${cpu}（`));
    expect(lines.length).toBeGreaterThan(140);
    for (const { text, cause, events } of lines) {
      const opened = openText(text);
      if (typeof opened === 'string') throw new Error(`${opened}: ${text}`);
      const { player, notice } = opened;
      const { record } = player;
      const names = record.events.map((event) => ('reason' in event ? `${event.kind} ${event.reason}` : event.kind === 'rods-out' ? `${event.kind} ${event.isEnough}` : event.kind));
      expect([text, notice, player.latest, record.position, record.cause.kind, names]).toEqual([text, null, cause === 'initial' ? 0 : 1, player.latest, cause, events.map(({ name }) => name)]);
      for (const [i, { tick }] of record.events.entries()) expect(Math.abs(tick - events[i]!.tick), text).toBeLessThan(1e-6);
      expect(textOf(opened)).toBe(text);

      // 区間なら、熱の収支が合う（刻みごとの丸めの分だけ残る）。解説も出る
      const { energy } = record;
      expect([text, energy !== null]).toEqual([text, cause === 'section']);
      if (energy) expect(Math.abs(energy.residual), text).toBeLessThan(Math.max(100, (energy.fission + energy.decay) * 1e-6));
      const { story } = createTeller(player);
      for (const words of Object.values(TEXTS)) expect(JSON.stringify(tellStory(story, words)), text).not.toMatch(/NaN|undefined|Infinity/);

      if (cause === 'initial') continue;
      player.stepBack();
      expect([text, player.record.position, player.latest]).toEqual([text, 0, 1]);
      // 戻った先の状態は、書いてあった `last` のとおり。URL に書き直して比べると、省かれたときに分からない（1F-03）
      const shared = decodeShare(text);
      expect(player.record.state, text).toStrictEqual(shared.ok ? shared.shared.opening.before : null);
    }
  });

  it('できごと、スクラムのわけ、操作、範囲の端、その版の実験、組み替え、見え方が、ひととおり入っている', () => {
    for (const list of [...v100, ...v110, ...v120]) {
      const isFirst = list.version === 'v1.0.0';
      const lines = pwrLines(list);
      expect(new Set(lines.flatMap(({ events }) => events.map(({ name }) => name)))).toEqual(new Set(isFirst ? EVENTS : [...EVENTS, ...SLOW_EVENTS]));
      expect(new Set(lines.map(({ cause }) => cause))).toEqual(new Set(['initial', 'section', 'control']));
      // 初めの見え方は、URL に書かない
      const looks = isFirst ? ['wave=heat', ...SPANS.slice(1, 4).map((span) => `span=${span}`)] : ['wave=heat', 'wave=slow', ...SPANS.slice(1).map((span) => `span=${span}`)];
      for (const part of [...(isFirst ? FAST_SAMPLE_IDS : USUAL_SAMPLE_IDS).map((id) => `e=${id}&`), ...looks, 'doppler:', 'moderator:', 'decay:0', 'auto:0']) expect([part, lines.some(({ text }) => text.includes(part))]).toEqual([part, true]);
      // 足した 3 つの実験の、予定の操作の直前（10 秒）。v1.0.0 の一覧には無い（2F-02）
      if (!isFirst) for (const id of SLOW_SAMPLE_IDS) expect([id, lines.some(({ text }) => text.startsWith(`v=1&e=${id}&`) && text.includes('&now=2000,'))]).toEqual([id, true]);
    }
  });

  it('v1.2.0 の、沸騰水型の行にも、できごと、組み替え、操作、見え方が、ひととおり入っている（SHR-07）', () => {
    for (const list of v120) {
      const lines = list.lines.filter(isBwr);
      expect([lines.length > 100, new Set(lines.flatMap(({ events }) => events.map(({ name }) => name)))]).toEqual([true, new Set(BWR_EVENTS)]);
      expect(new Set(lines.map(({ cause }) => cause))).toEqual(new Set(['initial', 'section', 'control']));
      for (const part of [...SAMPLE_IDS.bwr.map((id) => `e=${id}&`), 'wave=heat', ...SPANS.slice(1).map((span) => `span=${span}`), 'doppler:', 'void:', 'decay:0', 'auto:0']) expect([part, lines.some(({ text }) => text.includes(part))]).toEqual([part, true]);
      // キセノンの波形は選べない
      expect(lines.filter(({ text }) => text.includes('wave=slow'))).toEqual([]);
      const states = lines.map(({ text }) => decodeShare(text)).map((result) => (result.ok && result.shared.opening.state.type === 'bwr' ? result.shared.opening.state : null)!);
      // 係数は、読み戻した原子炉の値で見る。0 と、標準の負の値、正の値（3F-04）
      const coefficients = lines.map(({ text }) => decodeShare(text)).map((result) => (result.ok && result.shared.plant.type === 'bwr' ? result.shared.plant.definition.core.void : Number.NaN));
      expect([...new Set(coefficients)].sort((a, b) => a - b)).toEqual([-150, -100, 0, 10, 40, 100]);
      // スクラムの後、いったん 0 になった発電が、短い間だけ戻る、その前と後（P68、3F-04）
      const isBack = ({ text }: Line): boolean => {
        const result = decodeShare(text);
        if (!result.ok || result.shared.plant.type !== 'bwr') return false;
        const { plant, opening } = result.shared as Shared<'bwr'>;
        const { state, before } = opening;
        return !!before?.scram && inspect<'bwr'>(plant, before).electric === 0 && inspect<'bwr'>(plant, state).electric > 0;
      };
      expect(lines.filter(isBack)).toHaveLength(1);
      // スクラムした棒が入っていく途中、弁を手で決めたところ、圧力の調整にまかせたところ、予定の操作の直前
      expect(states.some(({ scram, rod }) => scram !== null && rod > 0.2 && rod < 0.99)).toBe(true);
      expect(new Set(states.map(({ controls }) => controls.valve === null))).toEqual(new Set([true, false]));
      for (const id of SAMPLE_IDS.bwr.slice(1)) expect([id, lines.some(({ text }) => text.startsWith(`v=1&e=${id}&`) && text.includes('&now=2000,'))]).toEqual([id, true]);
    }
  });

  it.each([v100, v110, v120])('$0.version の 2 つの一覧は、本当に別の CPU で作ったもの。行の数とできごとは同じで、文字が違う行があり、値の差はごく小さい（ENG-02）', (arm64, x64) => {
    const shape = ({ lines }: List): unknown => lines.map(({ text, cause, events }) => [text.replaceAll(/&(?:now|last)=[^&]*/g, (values) => values.replaceAll(/\d[\d.e+-]*/g, '#')), cause, events.map(({ name }) => name)]);
    expect(shape(x64)).toEqual(shape(arm64));
    // 2 つの CPU で違うのは、`exp` などの最後の 1 桁だけなので、ほとんどの行は同じ文字になる
    expect(arm64.lines.filter(({ text }, i) => text !== x64.lines[i]!.text).length).toBeGreaterThan(0);
    const numbers = ({ lines }: List): readonly number[] => lines.flatMap(({ text }) => statesIn(text).flatMap((values) => values.split(',').map(Number)));
    const other = numbers(x64);
    const apart = numbers(arm64).map((value, i) => (Object.is(value, other[i]) ? 0 : Math.abs(value - other[i]!) / Math.max(Math.abs(value), Math.abs(other[i]!))));
    expect([apart.length > 8000, other.length]).toEqual([true, apart.length]);
    expect(Math.max(...apart)).toBeLessThan(1e-9);
  });

  it('v1.1.0 の一覧の前半は、v1.0.0 と同じ動かし方で作ったもの。状態・進み方・できごとが、文字まで同じ（DEF-09、SHR-06）', () => {
    for (const [i, old] of v100.entries()) {
      // 見え方は、選べるものが増えて、選ぶ順が変わるので比べない
      const shape = ({ text, ...rest }: Line): unknown => [text.replaceAll(/&(?:fig|wave|span|tab)=[^&]*/g, ''), rest];
      const now = v110[i]!;
      expect(now.lines.slice(0, old.lines.length).map(shape)).toEqual(old.lines.map(shape));
      expect(now.lines.slice(old.lines.length).filter(({ text }) => FAST_SAMPLE_IDS.some((id) => text.includes(`e=${id}&`)))).toEqual([]);
    }
  });

  it('v1.2.0 の一覧の前半は、v1.1.0 の一覧と、文字まで同じ。後半は、足した沸騰水型だけ（DEF-12、SHR-07）', () => {
    for (const [i, old] of v110.entries()) {
      const { lines } = v120[i]!;
      expect(lines.slice(0, old.lines.length)).toEqual(old.lines);
      expect(lines.slice(old.lines.length).filter((line) => !isBwr(line))).toEqual([]);
    }
  });
});
