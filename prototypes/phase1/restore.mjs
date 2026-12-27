// 使い捨ての試作。外から来た状態の検査と、直前の記録とのつながり（設計書 5.3 の 3・4）
import { advance, inspect, withControls } from '../../src/engine/index.ts';
import { rangeEnd } from '../../src/engine/state.ts';
import { advanceTick } from '../../src/engine/tick.ts';

const LAST_TICK = 1e12;
const positive = (x) => Number.isFinite(x) && x > 0;
const within = (x, low, high) => Number.isFinite(x) && x >= low && x <= high;
const finite = (readings) => Object.values(readings).every((x) => typeof x !== 'number' || Number.isFinite(x));

/** 1 刻み。流量か圧力が 0 以下になったら、その刻みを「計算できない」とする（5.3 の 3 の案） */
export function tickOf(plant, state) {
  const result = advanceTick(plant, state);
  if (typeof result === 'string') return result;
  return result.state.flow > 0 && result.state.pressure > 0 ? result : 'not-finite';
}

/** 検査を通らなければ、その理由。通れば null */
export function refuse(plant, s) {
  if (!Number.isSafeInteger(s.tick) || s.tick < 0 || s.tick > LAST_TICK) return '時刻';
  if (s.decay.length !== plant.kinetics.decayGroups.length || s.precursors.length !== 6) return '群の数';
  if (![s.neutron, ...s.precursors, ...s.decay].every((x) => positive(x) && x <= 10)) return '出力';
  if (![s.fuel, s.water, s.steamSide].every((x) => within(x, 273.15, 3000))) return '温度';
  if (!positive(s.flow) || s.flow > 2) return '流量';
  if (!within(s.pressure, 1e6, 20e6) || !positive(s.boilingPressure) || s.boilingPressure > s.pressure) return '圧力';
  if (s.reliefOpen ? s.pressure < plant.pressurizer.reliefClose : s.pressure > plant.pressurizer.reliefOpen) return '弁';
  if (!within(s.rod, 0, 1) || !within(s.load, 0, 1.1)) return '棒と負荷';
  if (s.scram && !(Number.isFinite(s.scram.tick) && s.scram.tick >= 0 && s.scram.tick <= s.tick)) return 'スクラム';
  if (s.applied !== plant.schedule.filter(({ tick }) => tick < s.tick).length) return '済んだ予定の数';
  if (!finite(inspect(plant, s))) return '読み出し';
  if (!rangeEnd(plant, s) && typeof tickOf(plant, s) === 'string') return '次の 1 刻み';
  return null;
}

const TICKS = [0.1, 1, 60, 600];
const near = (a, b, relative, absolute = 0) => Math.abs(a - b) <= Math.max(absolute, relative * Math.max(Math.abs(a), Math.abs(b)));
export const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
/** `before` から計算し直した状態 `a` と、渡された状態 `b` が、合うとみなすか */
export function close(plant, before, a, b) {
  const relative = 1e-9;
  return (
    // 範囲の端に届いたかは、小さな差でも変わる（1RA-01）。前からのスクラムは、計算し直さずに引き継ぐ値（1RA-02）
    rangeEnd(plant, a) === rangeEnd(plant, b) && (!before.scram || same(a.scram, b.scram)) &&
    a.tick === b.tick && a.reliefOpen === b.reliefOpen && a.applied === b.applied && same(a.controls, b.controls) &&
    a.scram?.reason === b.scram?.reason && (!a.scram || near(a.scram.tick, b.scram.tick, 0, 1e-3)) &&
    ['fuel', 'water', 'steamSide'].every((k) => near(a[k], b[k], 0, 1e-8)) &&
    ['neutron', 'pressure', 'boilingPressure'].every((k) => near(a[k], b[k], relative)) &&
    ['flow', 'rod', 'load'].every((k) => near(a[k], b[k], 0, 1e-9)) &&
    a.precursors.every((x, i) => near(x, b.precursors[i], relative)) && a.decay.every((x, i) => near(x, b.decay[i], relative))
  );
}

/** 直前の記録から、製品の操作か 1 区間で着くか。着かなければ null */
export function connect(plant, before, state) {
  if (state.tick === before.tick) {
    const change = state.scram && !before.scram ? { scram: true } : Object.fromEntries(Object.entries(state.controls).filter(([k, v]) => v !== before.controls[k]));
    if (Object.keys(change).length === 0) return null;
    const made = withControls(before, change);
    return made.kind === 'changed' && same(made.state, state) ? { kind: 'control', change: made.change } : null;
  }
  // 目盛りが state の時刻以上になる、いちばん短い長さ。途中で終わる区間は、どの長さでも同じ所で終わる（ENG-04）
  const length = TICKS.find((l) => (Math.floor(before.tick / (l * 200)) + 1) * l * 200 >= state.tick);
  if (state.tick < before.tick || length === undefined) return null;
  const made = advance(plant, before, length);
  return made.kind === 'advanced' && close(plant, before, made.state, state) ? { kind: 'section', length, events: made.events, energy: made.energy } : null;
}
