// 始めの釣り合い（DEF-04）。12 個の値の 4,096 通りで、何もせずに 10 秒進めても、動かないか
import { initialState } from '../../src/engine/pwr-only';
import { boilingMargin } from '../../src/engine/state';
import { steamVolume, waterVolume } from '../../src/engine/pressurizer';
import { plantOf, put, standard, variant } from '../helpers';
import { runTicks } from '../run';
import { type Report, Tally } from './report';

export function checkStart(indexes: Iterable<number>): Report {
  const tally = new Tally();
  for (const index of indexes) {
    for (const isWide of [false, true]) {
      for (const power of [10, 25, 50, 75, 100]) {
        const json = variant(standard(), index);
        json.schedule = [];
        json.start.power = power;
        if (isWide) {
          // 2 つの係数だけ、20% の増減の代わりに、書ける範囲の両端にする
          put('core.doppler', json.core.doppler === -2 ? 0 : -5)(json);
          put('core.moderator', json.core.moderator === -16 ? 0 : -40)(json);
        }
        const plant = plantOf(json);
        const start = initialState(plant);
        const { state, events } = runTicks(plant, 10);
        const drift = Math.max(...(['neutron', 'fuel', 'water', 'steamSide', 'flow', 'pressure'] as const).map((key) => Math.abs(state[key] / start[key] - 1)));
        tally.checked += 1;
        if (events.length > 0 || !(drift <= 1e-9)) tally.failures.push(`${index}・出力 ${power}%・${isWide ? '範囲の両端' : '±20%'}: ずれ ${drift}、できごと ${events.length} 件`);
        tally.width('ずれ', drift);
        tally.width(power === 100 ? '余裕（100%）K' : '余裕（75% 以下）K', boilingMargin(plant, start));
        if (power < 100) tally.width('2 次側（75% 以下）℃', start.steamSide - 273.15);
        tally.width('加圧器の水 m³', waterVolume(plant, start.water));
        tally.width('加圧器の蒸気 m³', steamVolume(plant, start.water));
      }
    }
  }
  return tally;
}
