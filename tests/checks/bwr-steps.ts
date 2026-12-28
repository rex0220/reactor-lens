// 沸騰水型の、刻みの粗さの誤差（ENG-05・TST-11）。製品の刻みのすべてで、細かい刻みと比べる
import { initialState } from '../../src/engine';
import type { State } from '../../src/engine/bwr/state';
import { thermalPower } from '../../src/engine/kinetics';
import { applySchedule } from '../../src/engine/section';
import { bwrOf, kindsOf, retimed, tick } from '../bwr/helpers';
import type { Json } from '../helpers';

/** 差の最大（%）。温度は K */
export type BwrGaps = Record<'neutron' | 'power' | 'fuel' | 'void' | 'pressure' | 'flow', number>;

/** 始めから `seconds` 秒まで比べる。どちらかが範囲の端に着いたら、そこで終わる。`finer` は、細かいほうの刻みの数の比 */
export function bwrDifferences(json: Json, seconds: number, finer: number) {
  const plant = bwrOf(json);
  const plants = [plant, retimed(plant, plant.ticksPerSecond * finer)] as const;
  const states: [State, State] = [initialState(plants[0]), initialState(plants[1])];
  const events: [string[], string[]] = [[], []];
  const times: [number[], number[]] = [[], []];
  const hasEnded = (which: 0 | 1): boolean => events[which].at(-1)?.startsWith('range-end') === true;
  const advance = (which: 0 | 1): void => {
    const due = applySchedule(plants[which], states[which]);
    const next = tick(plants[which], due.state);
    states[which] = next.state;
    const all = [...due.events, ...next.events];
    events[which].push(...kindsOf(all));
    times[which].push(...all.map((event) => event.tick / plants[which].ticksPerSecond));
  };
  const most: BwrGaps = { neutron: 0, power: 0, fuel: 0, void: 0, pressure: 0, flow: 0 };
  const compare = (key: keyof BwrGaps, value: number, right: number): void => void (most[key] = Math.max(most[key], Math.abs(value / right - 1) * 100));
  const powerOf = (state: State): number => thermalPower(plant.kinetics, state.neutron, state.decay);
  while (states[0].tick < seconds * plant.ticksPerSecond && !hasEnded(0) && !hasEnded(1)) {
    advance(0);
    for (let i = 0; i < finer && !hasEnded(1); i += 1) advance(1);
    // 細かいほうが先に端に着いたら、時刻がそろわないので比べない
    if (states[1].tick !== states[0].tick * finer) break;
    const [state, exact] = states;
    compare('neutron', state.neutron, exact.neutron);
    compare('power', powerOf(state), powerOf(exact));
    compare('pressure', state.pressure, exact.pressure);
    compare('pressure', state.boilingPressure, exact.boilingPressure);
    for (const key of ['fuel', 'void', 'flow'] as const) compare(key, state[key], exact[key]);
  }
  // 片方だけが端に着いたら、もう片方も、1 刻みのうちに着くはず
  if (hasEnded(0) !== hasEnded(1)) for (let i = 0; i < (hasEnded(0) ? finer : 1) && !(hasEnded(0) && hasEnded(1)); i += 1) advance(hasEnded(0) ? 1 : 0);
  return { most, events: events[0], exactEvents: events[1], times: times[0], exactTimes: times[1], ticks: states[0].tick };
}
