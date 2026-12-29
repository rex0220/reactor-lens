import type { ReactNode } from 'react';
import { dashFor, PITCH } from '../model/plant';

// 2 つの炉型の系統図で、同じ形の部品と、文字の置き方（docs/architecture.md 5.7・7.8）。

export type Anchor = 'start' | 'middle' | 'end';
export type Place = readonly [x: number, y: number, anchor: Anchor];

export const Pipe = ({ d, color, width = 11 }: { readonly d: string; readonly color: string; readonly width?: number }) => <path d={d} fill="none" stroke={color} strokeWidth={width} strokeLinejoin="round" />;
/** 流れの印。長さと速さが、流れの大きさに比例する */
export function Marks({ d, flow, offset }: { readonly d: string; readonly flow: number; readonly offset: number }) {
  const dash = dashFor(flow);
  return dash === 0 ? null : <path d={d} data-part="marks" fill="none" stroke="var(--color-ink)" strokeWidth={2.6} strokeDasharray={`${dash} ${PITCH - dash}`} strokeDashoffset={-offset} opacity={0.85} />;
}
/** 弁。閉じていれば、間に棒を立てる。開いていれば、間を空ける。色だけに頼らない（1D-03） */
const VALVES = { open: 'M-9 -7v14l6 -4.7v-4.6zM9 -7v14l-6 -4.7v-4.6z', shut: 'M-9 -7v14l18 -14v14zM0 -9v18' } as const;
export const Valve = ({ x, y, isOpen, turn = 0, part }: { readonly x: number; readonly y: number; readonly isOpen: boolean; readonly turn?: number; readonly part: string }) => (
  <path data-part={part} data-open={isOpen} d={VALVES[isOpen ? 'open' : 'shut']} transform={`translate(${x} ${y}) rotate(${turn})`} fill={isOpen ? 'var(--color-changed)' : 'var(--color-metal)'} stroke="var(--color-ink)" />
);

/** タービン・発電機・復水器の置き方 */
export interface MachineryPlaces {
  readonly exhaust: string;
  readonly turbine: string;
  readonly shaft: string;
  readonly generator: readonly [x: number, y: number];
  readonly condenser: readonly [x: number, y: number];
}
/** タービン・発電機・復水器。`isOn` は、発電しているか */
export function Machinery({ places, steam, isOn }: { readonly places: MachineryPlaces; readonly steam: string; readonly isOn: boolean }) {
  const [generatorX, generatorY] = places.generator;
  const [condenserX, condenserY] = places.condenser;
  return (
    <>
      <path d={places.exhaust} stroke={steam} strokeWidth="12" />
      <path d={places.turbine} fill="var(--color-vessel)" stroke="var(--color-metal)" strokeWidth="4" />
      <path d={places.shaft} stroke="var(--color-metal)" strokeWidth="6" />
      <circle cx={generatorX} cy={generatorY} r="24" fill="var(--color-vessel)" stroke={isOn ? 'var(--color-electric)' : 'var(--color-metal)'} strokeWidth="3" />
      <rect x={condenserX} y={condenserY} width="104" height="52" rx="6" fill="var(--color-vessel)" stroke="var(--color-metal)" strokeWidth="4" />
      <path d={`M${condenserX + 12} ${condenserY + 26}c8 -12 16 12 24 0s16 12 24 0s16 12 24 0`} fill="none" stroke="var(--color-feed)" strokeWidth="4" />
    </>
  );
}

/** 文字の置き方。`letter` は文字の大きさ、`isShort` なら名前を省き、`isBare` なら何も書かない */
export function lettering({ letter, isShort, isBare }: { readonly letter: number; readonly isShort: boolean; readonly isBare: boolean }) {
  const word = (key: string, [x, y, anchor]: Place, written: string, isStrong = false): ReactNode =>
    isBare || written === '' ? null : (
      <text key={key} x={x} y={y} textAnchor={anchor} {...(isStrong ? { fontWeight: 700, fill: 'var(--color-ink)' } : {})}>
        {written}
      </text>
    );
  /** 名前と値を 2 行で書く。名前を省くときは、値を真ん中に寄せる */
  const pair = (key: string, [x, y, anchor]: Place, name: string, value: string): ReactNode =>
    isShort ? word(key, [x, y + letter * 0.6, anchor], value, true) : [word(key, [x, y, anchor], name), word(`${key}-value`, [x, y + letter * 1.12, anchor], value, true)];
  return { word, pair };
}
