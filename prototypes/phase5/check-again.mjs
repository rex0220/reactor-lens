// 計算し直した値の最後の桁が違っても、直前の記録とつながるか（SHR-04、付録 H.5）。
// 途中の状態から、指数関数の値と毎刻みの出力の最後の桁をでたらめに変えた原子炉で計算し直し、区間の終わりを比べる。
// 使い方: … check-again.mjs step|zero|night 1 区間の秒数 変える大きさ（1 なら 1 桁） [時間 種 manual（棒を手で 20% に置く）]
import { advanceTick, applyChange, build, DROP, initialState, nightOps, randomOf } from './model.mjs';
const [kind, length, size] = [process.argv[2], Number(process.argv[3]), Number(process.argv[4])];
const night = kind === 'night';
const [long, seed = 0, manual] = [process.argv[5], Number(process.argv[6] ?? 0), process.argv[7] === 'manual'];
const R = randomOf(length * 31 + size + seed * 1009);
const plant = build({ night, changes: kind === 'zero' ? [['core.doppler', 0], ['core.moderator', 0]] : [] });
const shake = (value) => value * (1 + (R() * 2 - 1) * size * 2 ** -52);
const other = { ...plant, rodControl: { ...plant.rodControl, keep: shake(plant.rodControl.keep) } };
const ops = night ? nightOps() : DROP;
const worst = { rod: 0, usual: 0, water: 0, neutron: 0 };
let [state, count, ways, apart] = [initialState(plant, !manual), 0, 0, 0];
const hours = long ? Number(long) : night ? 12 : 1;
while (state.tick < hours * 720000) {
  for (const [at, change] of ops) if (at * 200 === state.tick) state = applyChange(state, change);
  const next = ops.map(([at]) => at * 200).find((at) => at > state.tick) ?? Infinity;
  const end = Math.min(next, state.tick + length * 200);
  let [a, b] = [state, state];
  while (a.tick < end) {
    a = advanceTick(plant, a).state;
    b = advanceTick(other, b).state;
    b = { ...b, neutron: shake(b.neutron), water: shake(b.water) };
  }
  count += 1;
  if (a.rodControl.way !== b.rodControl.way) ways += 1;
  const gaps = { rod: Math.abs(a.rod - b.rod), usual: Math.abs(a.rodControl.usual - b.rodControl.usual), water: Math.abs(a.water - b.water), neutron: Math.abs(a.neutron / b.neutron - 1) };
  if (gaps.rod > 1e-9 || gaps.usual > 1e-9 || gaps.water > 1e-8 || gaps.neutron > 1e-9) apart += 1;
  for (const key of Object.keys(worst)) worst[key] = Math.max(worst[key], gaps[key]);
  state = a;
}
console.log(`${kind} 区間 ${length} 秒 桁 ×${size}: ${count} 件、向きの違い ${ways}、許す差より離れた ${apart}、最大の差 ${Object.entries(worst).map(([k, v]) => `${k} ${v.toExponential(1)}`).join(' / ')}`);
