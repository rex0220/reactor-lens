// 刻みの粗さの誤差（ENG-05・TST-06）。製品の刻みのすべてで、8 倍細かい刻みと比べる
import { initialState, type Plant, type PlantEvent, type State } from '../../src/engine/pwr-only';
import { compilePlant } from '../../src/engine/definition/compile';
import { thermalPower } from '../../src/engine/kinetics';
import { SAMPLES } from '../../src/samples';
import { type Json, plantOf, type SlowSampleId } from '../helpers';
import { endOf, runTicks, stepper } from '../run';
import { type Report, Tally } from './report';

const FINER = 8;
/** できごとの種類。「届かなくなった」と「届くようになった」（付録 B.11 の 2RA-04）、「抜ききった」と「入れきった」（付録 B.26 の 5C-03）は、別の種類とみなす */
export const kindOf = (event: PlantEvent): string => (event.kind === 'rods-out' ? `rods-out ${event.isEnough ? '+' : '-'}` : event.kind === 'rod-limit' ? `rod-limit ${event.end}` : event.kind);
/** 差の最大（%）。温度は K で、3 つのうちの最大。`slow` は、ヨウ素・キセノン・ホウ素のうちの最大で、計算しない実験では 0 */
export type Gaps = Record<'neutron' | 'power' | 'temperature' | 'flow' | 'pressure' | 'slow', number>;

interface Compared {
  /** この時刻（s）までは `plant` だけで進め、その状態から両方を始める。スクラムする前だけ */
  readonly from?: number;
  /** 1 刻みごとに、両方の状態を渡す */
  readonly watch?: (state: State, exact: State) => void;
}
/** 始めから `seconds` 秒まで比べる。どちらかが範囲の端に着いたら、そこで終わる。端に着いた刻みは比べない */
export function differences(json: Json, seconds: number, { from = 0, watch = () => {} }: Compared = {}) {
  const plant = plantOf(json);
  const finer = compilePlant(plant.definition, plant.ticksPerSecond * FINER);
  const [next, nextFiner] = [stepper(plant), stepper(finer)];
  let [state, exact] = [initialState(plant), initialState(finer)];
  if (from > 0) {
    ({ state } = runTicks(plant, from));
    if (state.scram || state.tick !== from * plant.ticksPerSecond) throw new Error('途中から始められない');
    exact = { ...state, tick: state.tick * FINER };
  }
  const [events, exactEvents]: [PlantEvent[], PlantEvent[]] = [[], []];
  const power = ({ neutron, decay }: State): number => thermalPower(plant.kinetics, neutron, decay);
  const gap = (value: number, right: number): number => Math.abs(value / right - 1) * 100;
  const most: Gaps = { neutron: 0, power: 0, temperature: 0, flow: 0, pressure: 0, slow: 0 };
  const advance = (): void => {
    const result = next(state);
    ({ state } = result);
    events.push(...result.events);
  };
  /** 細かいほうを、`plant` の 1 刻みぶん進める。範囲の端に着いたら、そこで止まる */
  const advanceFiner = (): void => {
    for (let i = 0; i < FINER && !endOf(exactEvents); i += 1) {
      const small = nextFiner(exact);
      ({ state: exact } = small);
      exactEvents.push(...small.events);
    }
  };
  while (state.tick < seconds * plant.ticksPerSecond) {
    advance();
    advanceFiner();
    if (endOf(events) || endOf(exactEvents)) break;
    watch(state, exact);
    most.neutron = Math.max(most.neutron, gap(state.neutron, exact.neutron));
    most.power = Math.max(most.power, gap(power(state), power(exact)));
    most.temperature = Math.max(most.temperature, gap(state.fuel, exact.fuel), gap(state.water, exact.water), gap(state.steamSide, exact.steamSide));
    most.flow = Math.max(most.flow, gap(state.flow, exact.flow));
    most.pressure = Math.max(most.pressure, gap(state.pressure, exact.pressure));
    if (state.slow && exact.slow) most.slow = Math.max(most.slow, gap(state.slow.iodine, exact.slow.iodine), gap(state.slow.xenon, exact.slow.xenon), gap(state.slow.boron, exact.slow.boron));
  }
  // 片方だけが端に着いたら、もう片方も、1 刻みのうちに着くはず
  if (endOf(events) && !endOf(exactEvents)) advanceFiner();
  else if (!endOf(events) && endOf(exactEvents)) advance();
  const secondsOf = (all: readonly PlantEvent[], { ticksPerSecond }: Plant): number[] => all.map(({ tick }) => tick / ticksPerSecond);
  return { most, kinds: events.map(kindOf), exactKinds: exactEvents.map(kindOf), times: secondsOf(events, plant), exactTimes: secondsOf(exactEvents, finer), end: endOf(events), ticks: state.tick, exactTicks: exact.tick };
}

/** 3 つの実験の、終わりの時刻（s）。設計書 6.7 */
export const ENDS: Readonly<Record<SlowSampleId, number>> = { 'xenon-pit-1': 40 * 3600, 'xenon-day-1': 40 * 3600, 'boron-dilute-1': 1800 };
const NAMES: Readonly<Record<keyof Gaps, string>> = { neutron: '核分裂の出力', power: '熱出力', temperature: '温度', flow: '流量', pressure: '圧力', slow: 'ヨウ素・キセノン・ホウ素' };

/** 3 つの実験を、`seconds` 秒か終わりまで比べる（TST-06）。要件の上限は、どれも 0.1% */
export function checkSteps(ids: Iterable<SlowSampleId>, seconds = Infinity): Report {
  const tally = new Tally();
  for (const id of ids) {
    const until = Math.min(seconds, ENDS[id]);
    const { most, kinds, exactKinds, end, ticks } = differences(SAMPLES[id], until);
    tally.checked += 1;
    tally.count(`${id}: ${kinds.join('・') || 'できごと無し'}`);
    if (end !== undefined || ticks !== until * 200) tally.failures.push(`${id}: 最後まで進まない`);
    if (kinds.join() !== exactKinds.join()) tally.failures.push(`${id}: できごとが違う ${kinds.join('・')} / ${exactKinds.join('・')}`);
    for (const key of Object.keys(NAMES) as (keyof Gaps)[]) {
      tally.width(`${id} ${NAMES[key]}の差 %`, most[key]);
      if (!(most[key] <= 0.1)) tally.failures.push(`${id}: ${NAMES[key]}の差 ${most[key]}%`);
    }
  }
  return tally;
}
