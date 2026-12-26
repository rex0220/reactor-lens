import { DELAYED_GROUPS } from '../src/engine/constants';

/**
 * 釣り合った状態（中性子も 6 群も 1）に、一定の反応度を急に与えたときの、厳密な答え。
 *
 * 式は 7 つの未知数の線形の微分方程式なので、答えは 7 つの指数関数の和になる。それぞれの速さ `ω` は、
 * 逆時間方程式 `ρ = ω（Λ + Σ β_i / (ω + λ_i)）` の根で、`−λ_i` で区切った 7 つの区間に 1 つずつある。
 * 温度の効果と、中性子の源は入れない。
 */
export function stepResponse(reactivity: number, delayedFraction: number, generationTime: number) {
  const groups = DELAYED_GROUPS.map(({ share, decay }) => ({ fraction: share * delayedFraction, decay }));
  const sum = (term: (group: { fraction: number; decay: number }) => number): number => groups.reduce((total, group) => total + term(group), 0);
  const excess = (speed: number): number => speed * (generationTime + sum(({ fraction, decay }) => fraction / (speed + decay))) - reactivity;
  const edges = [1e5, ...groups.map(({ decay }) => -decay), -1e5];
  const modes = edges.slice(1).map((low, i) => {
    let [a, b] = [low, edges[i] as number];
    for (let k = 0; k < 200; k += 1) {
      const middle = (a + b) / 2;
      if (excess(middle) > 0) b = middle;
      else a = middle;
    }
    const speed = (a + b) / 2;
    return { speed, size: reactivity / speed / (generationTime + sum(({ fraction, decay }) => (fraction * decay) / (speed + decay) ** 2)) };
  });
  return {
    /** いちばん遅く残る速さ（1/s）。落ち着いた後の、増え方か減り方 */
    lasting: Math.max(...modes.map(({ speed }) => speed)),
    neutron: (seconds: number): number => modes.reduce((total, { speed, size }) => total + size * Math.exp(speed * seconds), 0),
    /** 始めからの、中性子の量の積分（s） */
    produced: (seconds: number): number => modes.reduce((total, { speed, size }) => total + (size * Math.expm1(speed * seconds)) / speed, 0),
    precursors: (seconds: number): number[] => groups.map(({ decay }) => modes.reduce((total, { speed, size }) => total + ((size * decay) / (speed + decay)) * Math.exp(speed * seconds), 0)),
  };
}
