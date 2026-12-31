// 自動の調整の 2 つの実験の、刻みの粗さの誤差（TST-21。設計書 9.12）。製品の刻みのすべてで、8 倍細かい刻みと比べる
import { type AutoCaseName, autoCaseJson, goalFor } from './auto-outcomes';
import { type Report, Tally } from './report';
import { differences, type Gaps } from './steps';

const HOUR = 3600;
/** 場合ごとの、終わりの時刻（s） */
export const AUTO_STEPS = {
  自動で温度を合わせる: HOUR,
  '自動で温度を合わせる、係数がどちらも 0': HOUR,
  '夜に下げて、朝に戻す': 24 * HOUR,
  '夜に下げて、朝に戻す、3 時間後に 740 ppm': 24 * HOUR,
} as const satisfies Record<AutoCaseName, number>;

/** 差の最大。`rod` はポイント。`water` は 1 次系の水だけの、温度（K）の割合（%）。`off` は、10 分後から先の、水と目標の差の大きさ（K）で、細かい刻みとの大きいほう */
export function compareAuto(name: AutoCaseName, { from = 0, until = AUTO_STEPS[name] as number } = {}) {
  let [rod, water, off, ticks] = [0, 0, 0, 0];
  const seen = differences(autoCaseJson(name, null), until, {
    from,
    watch: (state, exact) => {
      ticks += 1;
      rod = Math.max(rod, Math.abs(state.rod - exact.rod) * 100);
      water = Math.max(water, Math.abs(state.water / exact.water - 1) * 100);
      if (state.tick > 600 * 200) off = Math.max(off, Math.abs(state.water - goalFor(state.load)), Math.abs(exact.water - goalFor(exact.load)));
    },
  });
  if (ticks !== (until - from) * 200) throw new Error(`比べた刻みの数 ${ticks}`);
  return { ...seen, rod, water, off, late: Math.max(0, ...seen.times.map((time, i) => Math.abs(time - (seen.exactTimes[i] ?? Number.NaN)))) };
}

/** 要件の上限と比べる（TST-21、P103） */
export function checkAutoSteps(names: Iterable<AutoCaseName>): Report {
  const tally = new Tally();
  for (const name of names) {
    const { most, rod, water, off, late, kinds, exactKinds } = compareAuto(name);
    const isNight = name.startsWith('夜');
    /** 値の名前、差、上限。上限が無いものは、幅だけを書く */
    const rows: readonly (readonly [what: string, value: number, limit: number])[] = [
      ...(['neutron', 'power', 'temperature', 'flow', 'pressure', 'slow'] as const satisfies readonly (keyof Gaps)[]).map((key) => [`${key} の差 %`, most[key], name === '自動で温度を合わせる' ? 0.1 : Infinity] as const),
      ['棒の差 ポイント', rod, isNight ? 1 : name === '自動で温度を合わせる' ? 0.1 : Infinity],
      ['水の温度の差 %', water, isNight ? 0.1 : Infinity],
      ['できごとの時刻の差 秒', late, isNight ? 1 : Infinity],
      ['10 分後からの、水と目標の差 K', off, name.endsWith('係数がどちらも 0') ? 1.5 : Infinity],
    ];
    tally.checked += 1;
    tally.count(`${name}: ${kinds.join('・')}`);
    // スクラムすれば、できごとが増える
    if (kinds.join() !== exactKinds.join() || kinds.includes('scram')) tally.failures.push(`${name}: できごと ${kinds.join('・')} / ${exactKinds.join('・')}`);
    for (const [what, value, limit] of rows) {
      tally.width(`${name} ${what}`, value);
      if (!(value <= limit)) tally.failures.push(`${name}: ${what} ${value}`);
    }
  }
  return tally;
}
