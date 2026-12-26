// 使い捨ての試作。1 区間を、途中の値を見ながら進める（設計書 5.3・5.8 の案）。結果は製品の advance() と同じになる
import { inspect, parsePlant } from '../../src/engine/index.ts';
import { applyChange, rangeEnd } from '../../src/engine/state.ts';
import { advanceTick } from '../../src/engine/tick.ts';
import { SAMPLES } from '../../src/samples/index.ts';

export function plantOf(id, change = () => {}) {
  const json = structuredClone(SAMPLES[id]);
  change(json);
  const result = parsePlant(json);
  if (!result.ok) throw new Error(JSON.stringify(result.diagnostics));
  return result.plant;
}

const MAJOR = new Set(['scram', 'relief-open', 'range-end']);
/** 1 区間。`watch` は、区間の初め・すべての刻み・終わりの状態を受け取る */
export function section(plant, from, seconds, watch) {
  if (rangeEnd(plant, from)) return null;
  const events = [];
  let state = from;
  const due = plant.schedule[state.applied];
  if (due && due.tick <= state.tick) {
    state = { ...applyChange(state, due.change), applied: state.applied + 1 };
    events.push({ kind: 'scheduled', tick: state.tick });
  }
  const size = Math.round(seconds * plant.ticksPerSecond);
  const mark = (Math.floor(state.tick / size) + 1) * size;
  const goal = Math.min(mark, plant.schedule[state.applied]?.tick ?? mark);
  watch(state, true);
  while (state.tick < goal) {
    const result = advanceTick(plant, state);
    if (typeof result === 'string') throw new Error(result);
    state = result.state;
    events.push(...result.events);
    const stop = result.events.some(({ kind }) => MAJOR.has(kind));
    watch(state, stop || state.tick === goal);
    if (stop) break;
  }
  return { state, events };
}

/** 波形に出す値。単位は、画面と同じ */
export function values(plant, state) {
  const r = inspect(plant, state);
  return [r.power / 3e7, r.neutron * 100, r.electric / 1e7, r.reactivity.total * 1e5, r.fuel - 273.15, r.water - 273.15, r.pressure / 1e6];
}
/** 直線で結んだときに許すずれ。熱出力 %、核分裂 %、発電 %、pcm、℃、℃、MPa */
export const TOLERANCE = [0.05, 0.05, 0.05, 0.1, 0.2, 0.02, 0.002];

/** 直線で結んでも `TOLERANCE` しかずれない点だけを残す。点は 1 つずつ渡す */
export function thinner(tolerance = TOLERANCE) {
  const kept = [];
  let [anchor, last, low, high] = [null, null, [], []];
  const open = (point) => {
    kept.push(point);
    anchor = point;
    low = tolerance.map(() => -Infinity);
    high = tolerance.map(() => Infinity);
  };
  return {
    kept,
    add(point) {
      if (!anchor) return open(point);
      const fits = () => {
        const span = point[0] - anchor[0];
        return tolerance.every((t, i) => {
          const slope = (point[i + 1] - anchor[i + 1]) / span;
          return slope >= low[i] && slope <= high[i];
        });
      };
      if (point[0] > anchor[0] && !fits()) open(last);
      const span = point[0] - anchor[0];
      if (span > 0) {
        tolerance.forEach((t, i) => {
          low[i] = Math.max(low[i], (point[i + 1] - t - anchor[i + 1]) / span);
          high[i] = Math.min(high[i], (point[i + 1] + t - anchor[i + 1]) / span);
        });
      }
      last = point;
    },
    end() {
      if (last && last !== kept.at(-1)) kept.push(last);
      return kept;
    },
  };
}
