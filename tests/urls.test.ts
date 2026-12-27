import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { TEXTS, tellStory } from '../src/text';
import { openText, textOf } from '../src/ui/model/opened';
import { createTeller } from '../src/ui/model/teller';

// 公開した共有 URL を、どの CPU でも、後の版でも開く（TST-04、SHR-01・SHR-04。docs/architecture.md 5.15）。
// 一覧は scripts/write-urls.mjs が作る。公開した後は書き直さない。ここが通らなくなったら、公開した URL も開けなくなっている。

/** 1 行: `#` の後ろの文字、直前の記録からの進み方、その間のできごと */
interface Line {
  readonly text: string;
  readonly cause: string;
  /** `種類` か `種類 理由` */
  readonly events: readonly { readonly name: string; readonly tick: number }[];
}
interface List {
  readonly cpu: string;
  readonly head: string;
  readonly lines: readonly Line[];
}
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
  return { cpu, head, lines: lines.map(lineOf) };
}
const [arm64, x64] = [listOf('v1.0.0', 'arm64'), listOf('v1.0.0', 'x64')];
/** 入っていなければならない、できごと。「燃料の温度」と「加圧器が水で満ちる」の端には、画面の操作では届きにくいので、入れていない */
const EVENTS = [
  'rod-arrived',
  'scheduled',
  'relief-open',
  'relief-close',
  ...['manual', 'power', 'high-pressure', 'low-pressure', 'low-flow'].map((reason) => `scram ${reason}`),
  ...['boiling', 'pressure', 'empty', 'prompt'].map((reason) => `range-end ${reason}`),
];
/** 状態の値。`now`、`last` の順 */
const statesIn = (text: string): readonly string[] => [...text.matchAll(/&(?:now|last)=([^&]*)/g)].map(([, values]) => values!);

describe('公開した共有 URL（SHR-01・SHR-04、TST-04）', () => {
  it.each([arm64, x64])('$cpu で作ったものを、すべて開ける。直前の記録・できごと・収支・解説も使える', ({ cpu, head, lines }) => {
    expect(head).toMatch(new RegExp(`^# ${cpu}（`));
    expect(lines.length).toBeGreaterThan(140);
    for (const { text, cause, events } of lines) {
      const opened = openText(text);
      if (typeof opened === 'string') throw new Error(`${opened}: ${text}`);
      const { player, notice } = opened;
      const { record } = player;
      const names = record.events.map((event) => ('reason' in event ? `${event.kind} ${event.reason}` : event.kind));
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
      // 戻った先の状態は、書いてあった `last` のとおり。定義の初めの状態なら、URL では省かれる
      const [, last = ''] = statesIn(text);
      const [back] = statesIn(textOf(opened)!);
      const { tick } = player.record.state;
      expect([text, back ?? last, Number(last.split(',')[0]), back === undefined && tick > 0]).toEqual([text, last, tick, false]);
    }
  });

  it('できごと、スクラムのわけ、操作、範囲の端、4 つの実験、組み替えが、ひととおり入っている', () => {
    for (const { lines } of [arm64, x64]) {
      expect(new Set(lines.flatMap(({ events }) => events.map(({ name }) => name)))).toEqual(new Set(EVENTS));
      expect(new Set(lines.map(({ cause }) => cause))).toEqual(new Set(['initial', 'section', 'control']));
      for (const part of ['e=steady-1', 'e=rod-out-1', 'e=load-drop-1', 'e=pump-stop-1', 'doppler:', 'moderator:', 'decay:0', 'auto:0']) expect([part, lines.some(({ text }) => text.includes(part))]).toEqual([part, true]);
    }
  });

  it('2 つの一覧は、本当に別の CPU で作ったもの。行の数とできごとは同じで、文字が違う行があり、値の差はごく小さい（ENG-02）', () => {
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
});
