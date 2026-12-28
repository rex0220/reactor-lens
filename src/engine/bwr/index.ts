// 沸騰水型の計算の、まとまり（設計書 7.3）
import type { BwrChange, BwrPlant } from '../definition/bwr-compile';
import { thermalPower } from '../kinetics';
import type { Ledger, Reactor } from '../reactor';
import { inspect } from './readings';
import { isControl, restorer } from './restore';
import { applyChange, deadAfterScram, initialState, rangeEnd, type ReactivityParts, reactivityParts, type State, totalReactivity } from './state';
import { advanceTick, type Heats } from './tick';
import { steamFlows } from './vessel';

/** 1 区間のエネルギーの収支（J。PHY-25） */
export interface Energy extends Heats {
  /** 燃料・蒸気・水にたまった熱の増減 */
  readonly fuel: number;
  readonly steam: number;
  readonly water: number;
  /** 出た熱（核分裂と崩壊熱）から、出ていった熱（タービン・復水器への弁・逃がし弁）と、たまった熱を引いた残り */
  readonly residual: number;
}

function openLedger({ vessel }: BwrPlant): Ledger<'bwr'> {
  let [fission, decay, turbine, bypass, relief] = [0, 0, 0, 0, 0];
  return {
    add(heats) {
      fission += heats.fission;
      decay += heats.decay;
      turbine += heats.turbine;
      bypass += heats.bypass;
      relief += heats.relief;
    },
    close(from, to) {
      const fuel = vessel.fuelCapacity * (to.fuel - from.fuel);
      const steam = vessel.steamCapacity * (to.pressure - from.pressure);
      const water = vessel.waterCapacity * (to.boilingPressure - from.boilingPressure);
      const residual = fission + decay - turbine - bypass - relief - fuel - steam - water;
      return { fission, decay, turbine, bypass, relief, fuel, steam, water, residual };
    },
  };
}

/** 1 刻みごとに見る値（設計書 7.9）。使い捨ての値で、書き換えても計算には戻らない */
export interface Glance {
  readonly tick: number;
  /** 熱出力（W） */
  readonly power: number;
  /** 核分裂の出力。定格を 1 とする */
  readonly neutron: number;
  readonly reactivity: ReactivityParts & { readonly total: number };
  /** 反応度の内訳のわけになる値。燃料の温度（K）、棒の位置、泡の割合 */
  readonly fuel: number;
  readonly rod: number;
  readonly void: number;
  /** 泡の割合のわけになる値（AD-46）。水に伝わる熱と流量は定格を 1 とし、圧力は Pa */
  readonly heat: number;
  readonly flow: number;
  readonly pressure: number;
}

function glanceAt(plant: BwrPlant, state: State): Glance {
  const { tick, neutron, decay, fuel, rod, flow, pressure } = state;
  const { power } = plant.rated;
  const parts = reactivityParts(plant, rod, state);
  return {
    tick,
    power: power * thermalPower(plant.kinetics, neutron, decay),
    neutron,
    reactivity: { ...parts, total: totalReactivity(parts) },
    fuel,
    rod,
    void: state.void,
    heat: steamFlows(plant, state).fuelToWater / power,
    flow,
    pressure,
  };
}

export const BWR: Reactor<'bwr'> = {
  initialState,
  applyChange,
  skippedIn: deadAfterScram,
  rangeEnd,
  advanceTick,
  inspect,
  glanceAt,
  openLedger,
  accepts: { ...isControl, scram: (value) => value === true } satisfies { readonly [K in keyof BwrChange]-?: (value: unknown) => boolean },
  misuseOf: () => null,
  isRefused: (change) => deadAfterScram(change).some((name) => name !== 'scram'),
  restorer,
};
