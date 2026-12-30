import { BORON_RANGE, initialState, type Plant, type PlantEvent, type State } from '../src/engine/pwr-only';
import { applySchedule } from '../src/engine/section';
import { advanceTick } from '../src/engine/tick';

/**
 * 初めから 1 刻みずつ進め、すべての刻みの状態を `watch` に渡す。`seconds` 秒か、範囲の端で終わる。`watch` が `false` を返しても終わる。
 * `advance()` は区間の終わりの状態しか返さないので、途中の最大や刻みの誤差を調べるときに使う。
 * 終わりの状態とできごとが `advance()` と同じことは、samples.test.ts で確かめる。
 */
export function runTicks(plant: Plant, seconds: number, watch: (state: State) => void | boolean = () => {}): { state: State; events: PlantEvent[] } {
  const next = stepper(plant);
  const events: PlantEvent[] = [];
  let state = initialState(plant);
  while (state.tick < seconds * plant.ticksPerSecond) {
    const result = next(state);
    ({ state } = result);
    events.push(...result.events);
    if (watch(state) === false || endOf(events)) break;
  }
  return { state, events };
}

/** 予定の操作を入れながら、1 刻み進める関数を作る。予定の操作と、それによるスクラムも、できごとに入れる（2C-02） */
export const stepper = (plant: Plant) => (from: State): { state: State; events: readonly PlantEvent[] } => {
  const { state, events } = plant.schedule[from.applied]?.tick === from.tick ? applySchedule(plant, from) : { state: from, events: [] };
  const result = advanceTick(plant, state);
  if (typeof result === 'string') throw new Error(`${from.tick} 刻みで計算できない: ${result}`);
  return events.length === 0 ? result : { state: result.state, events: [...events, ...result.events] };
};

/** できごとを「種類 理由 秒」にする。1 刻みは 0.005 秒なので、小数 3 桁まで書く */
export const named = (plant: Plant, events: readonly PlantEvent[]): string[] =>
  events.map((event) => `${event.kind}${'reason' in event ? ` ${event.reason}` : ''} ${(event.tick / plant.ticksPerSecond).toFixed(3)}`);

/** 範囲の端に届いた理由。届いていなければ `undefined` */
export const endOf = (events: readonly PlantEvent[]): string | undefined => {
  const last = events.at(-1);
  return last?.kind === 'range-end' ? last.reason : undefined;
};

/** 有限で、0 より大きいはずの値（ENG-07）、水が沸き始める圧力（PHY-05）、ホウ素の濃度の範囲（PHY-14）。おかしければ `true` */
export const isBroken = ({ neutron, fuel, water, steamSide, flow, pressure, boilingPressure, precursors, decay, slow }: State): boolean =>
  !((slow === null || (isPositive(slow.iodine) && isPositive(slow.xenon) && slow.boron >= BORON_RANGE.min && slow.boron <= BORON_RANGE.max)) && isPositive(neutron) && isPositive(fuel) && isPositive(water) && isPositive(steamSide) && isPositive(flow) && isPositive(boilingPressure) && pressure < Infinity && pressure >= boilingPressure && precursors.every(isPositive) && decay.every(isPositive));
const isPositive = (value: number): boolean => value > 0 && value < Infinity;
