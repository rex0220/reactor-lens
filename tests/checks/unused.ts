// 仮の値の 4,096 通りのうち、一度も使われなかった値だけが違う組を、計算し直さずに済ませる（設計書 6.12、付録 C.16）。
// 使われたかどうかは、値と実験の組から決めつけずに、動かすたびに、すべての刻みで見る
import type { Plant, State } from '../../src/engine/pwr-only';
import { PRESSURE_CONTROL } from '../../src/engine/constants';
import { COMBINATIONS, TWELVE } from '../helpers';
import { every } from './report';

const bitOf = (path: string): number => {
  const bit = TWELVE.findIndex(([each]) => each === path);
  if (bit < 0) throw new Error(`12 個の値に無い: ${path}`);
  return 1 << bit;
};
const [RELIEF, SPRAY, DUMP] = ['pressurizer.reliefFlow', 'pressurizer.spray', 'secondary.dumpSlope'].map(bitOf) as [number, number, number];
/** 使われないことがある 3 つの値の桁 */
export const IDLE = RELIEF | SPRAY | DUMP;

/** 始めの状態から、すべての刻みの状態を順に渡すと、一度も使われなかった値の桁が分かる */
export function watchUse({ secondary, start }: Plant): { readonly see: (state: State) => void; readonly unused: () => number } {
  let unused = IDLE;
  let last = start.steamSide;
  return {
    see: ({ reliefOpen, pressure, steamSide, controls }) => {
      // 弁の流量は、開いた刻みと、開いている間だけに効く。開いた刻みの終わりには、必ず開いている
      if (reliefOpen) unused &= ~RELIEF;
      // スプレーは、ポンプが動いていて、刻みの中ほどの圧力が目標を超えたときだけに効く。超えれば、刻みの終わりも目標より高い。弁も開いていれば、終わりは下がりうるので、使われたとみなす
      if (reliefOpen || (controls.pump && pressure > PRESSURE_CONTROL.target)) unused &= ~SPRAY;
      // 2 次側の弁は、刻みの中ほどの温度でも決まるので、1 刻みに動いた幅の 2 倍の余裕を見る
      if (Math.max(last, steamSide) + 2 * Math.abs(steamSide - last) >= secondary.dumpFrom) unused &= ~DUMP;
      last = steamSide;
    },
    unused: () => unused,
  };
}

/**
 * `indexes` のすべての組を調べる。`run` は 1 つの組を計算し、一度も使われなかった値の桁と、結果を書く関数を返す。
 * その桁だけが違う組は、同じ動きになるので、計算せずに、同じ結果を書く。計算した数を返す。
 */
export function cover(indexes: Iterable<number>, run: (index: number) => { readonly unused: number; readonly write: (index: number) => void }): number {
  const left = new Set(indexes);
  let runs = 0;
  for (const index of left) {
    const { unused, write } = run(index);
    runs += 1;
    for (const other of left) {
      if (((index ^ other) & ~unused) !== 0) continue;
      left.delete(other);
      write(other);
    }
  }
  return runs;
}

/** 4,096 通りを `parts` 組に分けた、`part` 番目。3 つの値だけが違う 8 通りは、同じ組に入れる */
export function together(part: number, parts: number): number[] {
  const all = every(1, COMBINATIONS);
  const chosen = new Set(all.filter((index) => (index & IDLE) === 0).filter((_, i) => i % parts === part));
  return all.filter((index) => chosen.has(index & ~IDLE));
}
