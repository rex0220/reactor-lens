// 共有 URL の長さ（設計書 5.12、SHR-05）。使い方: node --import ./hooks.mjs check-url.mjs
import { advance, initialState, withControls } from '../../src/engine/index.ts';
import { SAMPLE_IDS } from '../../src/samples/index.ts';
import { plantOf } from './trace.mjs';

const text = (s) =>
  [
    s.tick, s.neutron, ...s.precursors, ...s.decay, s.fuel, s.water, s.steamSide, s.flow, s.pressure, s.boilingPressure, Number(s.reliefOpen), s.rod, s.load,
    s.scram?.reason ?? '', s.scram?.tick ?? '', s.controls.rod, Number(s.controls.pump), s.controls.pumpSpeed, s.controls.load, Number(s.controls.autoScram),
  ].join();
const url = (id, set, now, last) => `https://rex0220.github.io/reactor-lens/#v=1&e=${id}${set}&now=${text(now)}&last=${text(last)}&fig=reactivity&wave=heat&span=86400&tab=compare&len=600`;

let seed = 7;
const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
let [longest, count, sum] = ['', 0, 0];
for (const id of SAMPLE_IDS) {
  for (let run = 0; run < 40; run += 1) {
    const set = run % 2 ? '&set=doppler:-1.2345678,moderator:-12.345678,decay:0,auto:0' : '';
    const plant = plantOf(id, (j) => set && (Object.assign(j.core, { doppler: -1.2345678, moderator: -12.345678, decayHeat: run % 4 === 1 }), (j.start.autoScram = false)));
    let state = initialState(plant);
    for (let i = 0; i < 60; i += 1) {
      const last = state;
      if (random() < 0.2) {
        const change = [{ rod: Math.round(random() * 200) / 200 }, { load: Math.round(random() * 110) / 100 }, { pump: random() < 0.5 }, { pumpSpeed: Math.round(50 + random() * 60) / 100 }][Math.floor(random() * 4)];
        const result = withControls(state, change);
        if (result.kind === 'changed') state = result.state;
      } else {
        const result = advance(plant, state, [0.1, 1, 60][Math.floor(random() * 3)]);
        if (result.kind !== 'advanced') break;
        state = result.state;
      }
      const made = url(id, set, state, last);
      count += 1;
      sum += made.length;
      if (made.length > longest.length) longest = made;
    }
  }
}
console.log(`${count} 件: 平均 ${(sum / count).toFixed(0)} 文字、最大 ${longest.length} 文字`);
// どの数もいちばん長い書き方（22 文字）だったとき
const wide = 1.2345678901234567e-10;
const extreme = { ...initialState(plantOf('steady-1')), tick: 999999999, neutron: wide, precursors: Array(6).fill(wide), decay: Array(9).fill(wide), fuel: 1234.5678901234567, water: 581.1234567890123, steamSide: 548.1234567890123, flow: 0.12345678901234567, pressure: 15500000.123456789, boilingPressure: 15500000.123456789, rod: 0.12345678901234567, load: 0.12345678901234567, scram: { reason: 'high-pressure', tick: 123456789.12345678 } };
console.log(`いちばん長い書き方: ${url('load-drop-1', '&set=doppler:-1.23456789012,moderator:-12.3456789012,decay:0,auto:0', extreme, extreme).length} 文字`);
