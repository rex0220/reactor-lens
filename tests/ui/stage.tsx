import { act, render, screen } from '@testing-library/react';
import { type ReactNode, useState } from 'react';
import type { PlantOf, ReactorType, SectionLength, SessionOptions } from '../../src/engine';
import type { SampleId, TypeOf } from '../../src/samples';
import { plantOf } from '../../src/share/experiment';
import { FIRST_LOOK, firstLookOf, type Look } from '../../src/share/look';
import { TEXTS } from '../../src/text';
import type { ExperimentHandle } from '../../src/ui/hooks/use-experiment';
import { type PlayerHandle, usePlayer } from '../../src/ui/hooks/use-player';
import { createPlayer, type Player } from '../../src/ui/model/player';
import { ControlPanel } from '../../src/ui/panels/ControlPanel';
import { FigurePanel, MiniFigures } from '../../src/ui/panels/Figures';
import { ValuesPanel } from '../../src/ui/panels/ValuesPanel';
import { region, settle } from './page';
import { setCalm } from './setup';

// 図と値の欄のテストで使う道具。操作・図・値の欄だけを並べ、再生を外から動かす。

export const text = TEXTS.ja;
/** 組み替えと共有 URL は、ここでは使わない（rebuild.test.tsx と share.test.tsx で試す） */
const UNUSED = (): void => undefined;
const EXPERIMENT: ExperimentHandle = { sample: 'steady-1', drafts: {}, comparison: 'operation', look: FIRST_LOOK, notice: null, write: UNUSED, compare: UNUSED, see: UNUSED, choose: UNUSED, rebuild: UNUSED, closeNotice: UNUSED, copy: UNUSED };
/** 部品を並べ、再生を外から動かせるようにする */
export function mount<T extends ReactorType>(plant: PlantOf<T>, options: Pick<SessionOptions, 'limit'> = {}, first: Partial<Look> = {}) {
  let handle!: PlayerHandle;
  function Stage(): ReactNode {
    const [player] = useState(() => createPlayer<T>(plant, options));
    handle = usePlayer(player as unknown as Player);
    const [look, setLook] = useState<Look>({ ...firstLookOf(plant), ...first });
    const see = (changes: Partial<Look>): void => setLook((now) => ({ ...now, ...changes }));
    return (
      <>
        <ControlPanel {...handle} text={text} />
        <FigurePanel handle={handle} look={look} onLook={see} text={text} />
        <MiniFigures handle={handle} look={look} text={text} />
        <ValuesPanel handle={handle} experiment={EXPERIMENT} tab={look.tab} onTab={(tab) => see({ tab })} text={text} />
      </>
    );
  }
  setCalm(true); // 途中を見せずに、すぐ着かせる
  render(<Stage />);
  /** 動かしているのは、いつも、渡した原子炉 */
  const run = (change: (player: Player<T>) => void): void => {
    act(() => handle.act(change as unknown as (player: Player) => void));
    settle();
  };
  return {
    get player(): Player<T> {
      return handle.player as unknown as Player<T>;
    },
    run,
    step: (...lengths: readonly SectionLength[]): void => {
      for (const length of lengths) run((p) => (p.setLength(length), p.step()));
    },
    next: (): void => run((p) => p.nextEvent()),
  };
}
export const plantFor = <S extends SampleId>(id: S): PlantOf<TypeOf<S>> => plantOf(id);
export const figure = (name: RegExp): SVGSVGElement => screen.getByRole('img', { name }) as unknown as SVGSVGElement;
export const bars = (): SVGSVGElement => figure(/^反応度の内訳/);
export const wave = (): SVGSVGElement => figure(/^波形/);
export const textsIn = (parent: Element): string[] => [...parent.querySelectorAll('text')].map(({ textContent }) => textContent);
export const number = (element: Element | null, name: string): number => Number(element?.getAttribute(name) ?? NaN);
/** `d` の、すべての点 */
export const pointsOf = (path: Element | null): number[][] => [...(path?.getAttribute('d') ?? '').matchAll(/[ML](-?[\d.]+) (-?[\d.]+)/g)].map(([, x, y]) => [Number(x), Number(y)]);
/** 縦の線の横の位置 */
export const across = (path: Element | null): number => pointsOf(path)[0]?.[0] ?? NaN;
/** 画面の書き方の数を、数に戻す */
export const read = (written: string): number => Number(written.replace(/[,+±]/g, '').replace('−', '-').replace(/[^\d.-].*$/, ''));
/** 1 段の、縦の目盛りの字と場所から、画面の場所を値に戻す */
export function readerOf(lane: Element): (y: number) => number {
  const marks = [...lane.querySelectorAll('g > text')].map((label) => [number(label, 'y'), read(label.textContent)] as const);
  const [[lowY, low], [highY, high]] = [marks[0]!, marks.at(-1)!];
  // 字の場所は、線より少し下。段の中では同じだけずれる
  const shift = lowY - pointsOf(lane.firstElementChild!.querySelector('path'))[0]![1]!;
  return (y) => low + ((high - low) * (y + shift - lowY)) / (highY - lowY);
}
/** 値の欄の、名前と値 */
export const values = (): Readonly<Record<string, string>> => Object.fromEntries([...region('詳しい値').querySelectorAll('dt')].map((name) => [name.textContent, name.nextElementSibling!.textContent]));
