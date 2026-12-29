import type { Plant, PlantOf, ReactorType, State, StateOf } from '../../engine';
import { type BwrFlows, bwrFlowsOf } from './bwr-plant';
import { type Flows, flowsOf, PITCH } from './plant';

// 流れの印のずれ（docs/architecture.md 5.7）。図が時間を追って動いている間だけ進む。

/** 定格の流れの印が、1 秒に進む長さ（図の目盛り）。見やすさのために決めた値 */
const MARK_SPEED = 90;

/** 炉型ごとの、流れの組 */
interface FlowKinds {
  readonly pwr: Flows;
  readonly bwr: BwrFlows;
}
const flowsIn = (plant: Plant, state: State): Flows | BwrFlows => (plant.type === 'bwr' ? bwrFlowsOf(plant, state as StateOf<'bwr'>) : flowsOf(plant, state as StateOf<'pwr'>));

export interface Drift<T extends ReactorType = ReactorType> {
  /** 流れごとの、印のずれ（図の目盛り）。`PITCH` 未満 */
  readonly offsets: FlowKinds[T];
  advance(seconds: number): void;
}
export function createDrift<T extends ReactorType>(player: { readonly plant: PlantOf<T>; readonly shown: { readonly state: StateOf<T> }; readonly isMoving: boolean }): Drift<T> {
  const flows = (): readonly (readonly [string, number])[] => Object.entries(flowsIn(player.plant, player.shown.state));
  let offsets: Readonly<Record<string, number>> = Object.fromEntries(flows().map(([key]) => [key, 0]));
  return {
    get offsets() {
      return offsets as unknown as FlowKinds[T];
    },
    advance(seconds) {
      if (player.isMoving) offsets = Object.fromEntries(flows().map(([key, flow]) => [key, ((offsets[key] as number) + flow * MARK_SPEED * seconds) % PITCH]));
    },
  };
}
