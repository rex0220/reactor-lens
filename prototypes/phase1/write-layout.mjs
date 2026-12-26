// 並びの見本（layout.html）に使う値を、製品のエンジンで計算して書き出す。使い方: node --import ./hooks.mjs write-layout.mjs
import { writeFileSync } from 'node:fs';
import { advance, inspect, initialState } from '../../src/engine/index.ts';
import { scramShare, rodShare } from '../../src/engine/constants.ts';
import { plantOf, section, thinner, values } from './trace.mjs';

const insertionOf = (share) => {
  let [low, high] = [0, 1];
  for (let i = 0; i < 40; i += 1) (rodShare((low + high) / 2) < share ? (low = (low + high) / 2) : (high = (low + high) / 2));
  return (low + high) / 2;
};
/** 場面。`lengths` は [区間の長さ, その長さで進む時刻] の列 */
const SCENES = {
  steady: ['steady-1', [[1, 60]], 60],
  rod: ['rod-out-1', [[1, 17]], 60],
  rodEnd: ['rod-out-1', [[1, 60], [60, 600]], 600],
  load: ['load-drop-1', [[1, 130]], 600],
  scram: ['pump-stop-1', [[1, 11.13]], 60],
  hour: ['pump-stop-1', [[1, 60], [60, 3600]], 3600],
};
const out = {};
for (const [name, [id, lengths, span]] of Object.entries(SCENES)) {
  const plant = plantOf(id);
  let state = initialState(plant);
  let [before, records, events, points, energy] = [state, 0, [], [], null];
  for (const [length, until] of lengths) {
    while (state.tick < until * 200 - 1) {
      const line = thinner();
      const result = section(plant, state, length, (s, isEdge) => {
        if (isEdge || s.tick % 20 === 0) line.add([s.tick / 200, ...values(plant, s)]);
      });
      points.push(...line.end());
      [before, state, events] = [state, result.state, result.events];
      energy = advance(plant, before, length).energy;
      records += 1;
      if (until === 11.13 && state.scram) break;
    }
  }
  const dropped = state.scram ? insertionOf(scramShare((state.tick - state.scram.tick) / 200)) : 0;
  out[name] = {
    id, span, records, seconds: state.tick / 200, before: { seconds: before.tick / 200, ...inspect(plant, before) }, ...inspect(plant, state),
    rod: state.rod + (1 - state.rod) * dropped, shutdown: dropped, reliefOpen: state.reliefOpen, controls: state.controls, scram: state.scram && { ...state.scram, seconds: state.scram.tick / 200 }, events, energy,
    points: points.filter(([t]) => t >= state.tick / 200 - span).map((p) => p.map((v) => Number(v.toFixed(3)))),
  };
  const s = out[name];
  console.log(name, s.seconds, 's', (s.power / 3e7).toFixed(2) + '%', (s.reactivity.total * 1e5).toFixed(1), 'pcm', JSON.stringify(Object.fromEntries(Object.entries(s.reactivity).map(([k, v]) => [k, +(v * 1e5).toFixed(1)]))), (s.fuel - 273.15).toFixed(1), (s.water - 273.15).toFixed(1), (s.pressure / 1e6).toFixed(2), '点', s.points.length);
}
writeFileSync(new URL('./layout-data.js', import.meta.url), `// write-layout.mjs が書いたもの\nconst DATA = ${JSON.stringify(out)};\n`);
