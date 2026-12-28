// 沸騰水型の、標準の値の定義（設計書 7.3）。使い捨て
export const bwrJson = (core = {}, start = {}) => ({
  format: 'reactor-lens-plant', version: 1, name: '比べる', type: 'bwr',
  core: { power: 3000, fuelTemperature: 700, fuelHeatCapacity: 57, delayedFraction: 650, generationTime: 45, doppler: -1.8, void: -100, exitQuality: 12.9, slip: 1.33, voidDelay: 0.7, voidCollapse: 1.3, decayHeat: true, fuelLimit: 1500, ...core },
  rods: { worth: 10000, strokeTime: 190 },
  vessel: { pressure: 7.03, water: 210, steam: 280, mixing: 1, reliefFlow: 68, reliefOpen: 7.72, reliefFull: 7.86 },
  recirculation: { rate: 1 },
  turbine: { band: 0.207, valveDelay: 0.3, valveRate: 0.25, valveMax: 110, bypass: 25, electric: 1000 },
  trips: { power: 118, highPressure: 7.29 },
  start: { power: 100, rod: 15, autoScram: true, ...start }, schedule: [],
});
