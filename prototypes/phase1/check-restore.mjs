// 外から来た状態の検査とつながり（設計書 5.3 の 3・4、付録 D.1）。使い方: node --import ./hooks.mjs check-restore.mjs [乱数の種]
import { createSession, initialState, inspect, withControls } from '../../src/engine/index.ts';
import { rangeEnd } from '../../src/engine/state.ts';
import { connect, refuse, same, tickOf } from './restore.mjs';
import { plantOf } from './trace.mjs';

const start = Number(process.argv[2] ?? 1);
let seed = start * 7919;
const R = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
const pick = (list) => list[Math.floor(R() * list.length)];
const U = (a, b) => a + R() * (b - a);
const log = (a, b) => Math.exp(U(Math.log(a), Math.log(b)));
const IDS = ['steady-1', 'rod-out-1', 'load-drop-1', 'pump-stop-1'];
const plantFor = (id) => plantOf(id, (j) => { if (R() < 0.3) j.core.doppler = 0; if (R() < 0.3) j.core.moderator = 0; if (R() < 0.3) j.core.decayHeat = false; if (R() < 0.3) j.start.autoScram = false; });
const finite = (r) => Object.values(r).every((x) => typeof x !== 'number' || Number.isFinite(x));

// 1. エンジンが作る記録は、すべて検査を通り、直前の記録とつながる。わざと壊した組は、つながらない
let [records, refused, apart, broken, passed] = [0, {}, 0, 0, {}];
let until = Date.now() + 22_000;
while (Date.now() < until) {
  const session = createSession(plantFor(pick(IDS)));
  const { plant } = session;
  for (let i = 0; i < 60; i += 1) {
    const before = session.current.state;
    if (R() < 0.35) {
      const change = pick([{ rod: Math.round(R() * 200) / 200 }, { load: Math.round(R() * 110) / 100 }, { pump: R() < 0.5 }, { pumpSpeed: Math.round(50 + R() * 60) / 100 }, { autoScram: R() < 0.5 }, { scram: true }, { rod: 0.2, load: 1 }]);
      if (session.control(change).kind !== 'changed') continue;
    } else if (session.step(R() < 0.03 ? 600 : pick([0.1, 0.1, 1, 1, 1, 60]))) break;
    const { state, cause, events } = session.current;
    records += 1;
    // 外から読んだつもりで、済んだ予定の数だけを、時刻から求め直す
    const applied = plant.schedule.filter(({ tick }) => tick < state.tick).length;
    const why = refuse(plant, { ...state, applied });
    if (why) refused[why] = (refused[why] ?? 0) + 1;
    const link = connect(plant, before, state);
    if (!link || link.kind !== cause.kind || (link.kind === 'section' && !same(link.events, events))) apart += 1;
    const wrong = {
      'スクラムの時刻を 1 刻みずらす': state.scram && state.scram.tick >= 1 && { ...state, scram: { ...state.scram, tick: state.scram.tick - 1 } },
      '水の温度を 100 万分の 1 ずらす': { ...state, water: state.water * (1 + 1e-6) },
      '同じ状態': before,
      '目盛りでない時刻': cause.kind === 'section' && !rangeEnd(plant, before) && (() => { const r = tickOf(plant, before); return typeof r !== 'string' && r.events.length === 0 && r.state.tick % 20 !== 0 && r.state.tick !== state.tick && !plant.schedule.some((s) => s.tick === r.state.tick || s.tick === before.tick) && r.state; })(),
      '前からのスクラムの時刻を 0.0009 刻みずらす': before.scram && cause.kind === 'section' && { ...state, scram: { ...state.scram, tick: state.scram.tick - 0.0009 } },
      'スクラムの後の棒の目標': state.scram && { ...before, scram: before.scram, controls: { ...before.controls, rod: before.controls.rod === 0.5 ? 0.6 : 0.5 } },
    };
    for (const [name, made] of Object.entries(wrong)) {
      if (!made || (name === 'スクラムの後の棒の目標' && !before.scram)) continue;
      broken += 1;
      if (connect(plant, before, made)) passed[name] = (passed[name] ?? 0) + 1;
    }
  }
}
console.log(`${start}: 製品の記録 ${records} 件。検査で断った ${JSON.stringify(refused)}、つながらない ${apart}。壊した組 ${broken} 件のうち、つながったもの ${JSON.stringify(passed)}`);

// 範囲の端の両側を、許した差より小さい幅でまたぐ組（1RA-01）。端の値ちょうどに着く 1 刻みを作り、着いた側と、手前の側を渡す
{
  const plant = plantOf('steady-1', (j) => { Object.assign(j.core, { doppler: 0, moderator: 0 }); j.start.autoScram = false; });
  const base = initialState(plant);
  const from = (fuel) => ({ ...base, tick: 19, flow: 2, neutron: 5, precursors: base.precursors.map(() => 5), fuel });
  let [low, high] = [1700, 1773];
  for (let i = 0; i < 80; i += 1) { const middle = (low + high) / 2; if (rangeEnd(plant, tickOf(plant, from(middle)).state)) high = middle; else low = middle; }
  const [inside, reached] = [low, high].map((fuel) => [from(fuel), tickOf(plant, from(fuel)).state]);
  const cross = (state, by) => ({ ...state, fuel: state.fuel + by });
  const kinds = [[inside, 0], [reached, 0], [reached, -5e-9], [inside, 5e-9]].map(([[before, state], by]) => `${rangeEnd(plant, state)} → ${rangeEnd(plant, cross(state, by))}: ${connect(plant, before, cross(state, by))?.kind ?? 'つながらない'}`);
  console.log(`${start}: 範囲の端の両側 ${kinds.join('、')}`);
}

// 2. でたらめな状態。検査を通ったものを 60 秒進めて、画面に出せない値になるか
const count = { 断った: 0, 端: 0, '60 秒もつ': 0, '後で計算できない': 0, '数でない値': 0 };
until = Date.now() + 22_000;
while (Date.now() < until) {
  const plant = plantFor('steady-1');
  const base = initialState(plant);
  const tick = 200 * Math.floor(U(3, 1000));
  const pressure = U(11e6, 17.2e6);
  let s = { ...base, tick, neutron: log(1e-10, 10), precursors: base.precursors.map(() => log(1e-10, 10)), decay: base.decay.map(() => log(1e-6, 10)), fuel: U(540, 1400), water: U(540, 615), steamSide: U(500, 590), flow: log(1e-3, 1.2), pressure, boilingPressure: Math.min(pressure, U(8e6, 17e6)), rod: R(), load: U(0, 1.1), scram: R() < 0.4 ? { reason: 'manual', tick: tick - U(0, 600) } : null, controls: { rod: R(), pump: R() < 0.6, pumpSpeed: U(0.5, 1.1), load: U(0, 1.1), autoScram: R() < 0.5 } };
  if (rangeEnd(plant, s) || refuse(plant, s)) { count[rangeEnd(plant, s) ? '端' : '断った'] += 1; continue; }
  let what = '60 秒もつ';
  for (let i = 0; i < 12_000; i += 1) {
    const result = tickOf(plant, s);
    if (typeof result === 'string') { what = '後で計算できない'; break; }
    s = result.state;
    if (!finite(inspect(plant, s))) { count['数でない値'] += 1; break; }
    if (rangeEnd(plant, s)) break;
  }
  count[what] += 1;
}
console.log(`${start}: でたらめな状態 ${JSON.stringify(count)}`);
