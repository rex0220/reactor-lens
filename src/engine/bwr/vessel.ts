// 圧力容器の熱と圧力、弁（PHY-19・PHY-20・PHY-25。設計書 7.4、AD-41・AD-43・AD-47）
import { boilingPoint } from '../constants';
import type { BwrPlant } from '../definition/bwr-compile';
import { balancedVoid } from './void';

/** 圧力容器。圧力は Pa */
export interface Vessel {
  /** 燃料。熱容量（J/K）と、水への熱の伝わりにくさ（K/W） */
  readonly fuelCapacity: number;
  readonly fuelResistance: number;
  /** 圧力が 1 Pa 上がるときに、蒸気と、沸いている水に入る熱（J/Pa） */
  readonly steamCapacity: number;
  readonly waterCapacity: number;
  /** 蒸気と水の圧力の差 1 Pa で、蒸気から水へ移る熱（W/Pa） */
  readonly mixing: number;
  /** 逃がし弁。全開のときに出ていく熱（W）、開き始める圧力と全開になる圧力 */
  readonly reliefFlow: number;
  readonly reliefOpen: number;
  readonly reliefFull: number;
}

/** タービンの弁と、圧力の調整。開きは、定格を 1 とする */
export interface Turbine {
  /** 圧力の調整が弁を閉じきる圧力と、そこから開きが 1 になるまでの幅（Pa） */
  readonly closed: number;
  readonly band: number;
  /** 圧力の調整が弁を動かす遅れ（s）、手で動かす速さ（1/s）、開きの上の端 */
  readonly valveDelay: number;
  readonly valveRate: number;
  readonly valveMax: number;
  /** 復水器への弁が通せる熱（W） */
  readonly bypass: number;
}

/** 傾きで動く量 */
export interface Moving {
  /** 燃料の平均の温度（K） */
  readonly fuel: number;
  /** 炉心の平均の泡の割合 */
  readonly void: number;
  /** 蒸気の圧力と、水が沸き始める圧力（Pa） */
  readonly pressure: number;
  readonly boilingPressure: number;
  /** タービンの弁の開き。圧力の調整を切ると、傾きではなく、決まった速さで動く */
  readonly valve: number;
}

/** 熱の流れ（W） */
export interface SteamFlows {
  readonly fuelToWater: number;
  /** タービンの弁と逃がし弁から、蒸気で出ていく熱 */
  readonly valve: number;
  readonly relief: number;
  /** 蒸気が押し縮められて、水へ移る熱。負なら、水が沸いて蒸気へ移る */
  readonly steamToWater: number;
}

export function steamFlows({ vessel, rated }: BwrPlant, { fuel, pressure, boilingPressure, valve }: Moving): SteamFlows {
  const open = Math.min(Math.max((pressure - vessel.reliefOpen) / (vessel.reliefFull - vessel.reliefOpen), 0), 1);
  return {
    fuelToWater: (fuel - boilingPoint(pressure)) / vessel.fuelResistance,
    valve: (rated.power * valve * pressure) / rated.pressure,
    relief: vessel.reliefFlow * open,
    steamToWater: vessel.mixing * (pressure - boilingPressure),
  };
}

/** 圧力の調整が目標にする、弁の開き */
export const valveGoal = ({ turbine }: BwrPlant, pressure: number): number => Math.min(Math.max((pressure - turbine.closed) / turbine.band, 0), turbine.valveMax);
/** 圧力の調整が、弁を動かす速さ（1/s） */
export const valveRate = (plant: BwrPlant, pressure: number, valve: number): number => (valveGoal(plant, pressure) - valve) / plant.turbine.valveDelay;

/** スクラムの後で、弁を通る蒸気が、タービンを通すには少ないか。少ない間は、復水器への弁を通る（AD-47）。`valve` は、弁を通る蒸気の熱（W） */
export const isBypassed = ({ turbine }: BwrPlant, isScrammed: boolean, valve: number): boolean => isScrammed && valve < turbine.bypass;

/** 1 秒あたりの変化。`heat` は、燃料で出る熱（W）、`flow` は再循環の流量 */
export function ratesOf(plant: BwrPlant, at: Moving, flow: number, flows: SteamFlows, heat: number): Moving {
  const { vessel, bubbles, rated } = plant;
  const pressure = (flows.fuelToWater - flows.valve - flows.relief - flows.steamToWater) / vessel.steamCapacity;
  const balanced = balancedVoid(bubbles, flows.fuelToWater / rated.power, flow, at.pressure);
  return {
    fuel: (heat - flows.fuelToWater) / vessel.fuelCapacity,
    void: (balanced - at.void) / bubbles.delay - bubbles.collapse * at.void * pressure, // いまの泡に比例して縮むので、負にならない
    pressure,
    boilingPressure: flows.steamToWater / vessel.waterCapacity,
    valve: valveRate(plant, at.pressure, at.valve),
  };
}

export const moveBy = (from: Moving, rates: Moving, seconds: number): Moving => ({
  fuel: from.fuel + rates.fuel * seconds,
  void: from.void + rates.void * seconds,
  pressure: from.pressure + rates.pressure * seconds,
  boilingPressure: from.boilingPressure + rates.boilingPressure * seconds,
  valve: from.valve + rates.valve * seconds,
});
