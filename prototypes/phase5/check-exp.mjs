// `Math.exp` の最後の桁が 4 つ違うブラウザーで開いても、直前の記録とつながるか（SHR-04、付録 H.5）。check-again.mjs と違い、指数関数だけを、いつも同じ向きにずらす
// 使い方: … check-exp.mjs step|zero|night|night-zero 1 区間の秒数 時間 ずらす桁（正か負） [bad]（bad なら、自動スクラムを切り、負荷を 30 分ごとに大きく変える）
import { advanceTick, applyChange, build, DROP, initialState, nightOps, randomOf } from './model.mjs';
const [kind, length, hours, digits] = [process.argv[2], ...process.argv.slice(3, 6).map(Number)];
const bad = process.argv[6] === 'bad';
const exact = Math.exp;
let factor = 1;
Math.exp = (value) => exact(value) * factor;
const night = kind.startsWith('night');
const make = (now) => { factor = now; return build({ night, auto: !bad, changes: kind.endsWith('zero') ? [['core.doppler', 0], ['core.moderator', 0]] : [] }); };
const shifted = 1 + digits * 2 ** -52;
const [plant, other] = [make(1), make(shifted)];
const R = randomOf(length + digits * 77);
const ops = bad ? Array.from({ length: hours * 2 }, (_, i) => [10 + i * 1800, { load: 0.5 + R() * 0.5 }]) : night ? nightOps() : DROP;
const worst = {};
const LIMITS = { fuel: 1e-8, water: 1e-8, steamSide: 1e-8, rod: 1e-9, usual: 1e-9, load: 1e-9, neutron: 1e-9, pressure: 1e-9 };
const broken = {};
let [state, count, ways, apart] = [initialState(plant), 0, 0, 0];
while (state.tick < hours * 720000) {
  for (const [at, change] of ops) if (at * 200 === state.tick) state = applyChange(state, change);
  const next = ops.map(([at]) => at * 200).find((at) => at > state.tick) ?? Infinity;
  const end = Math.min(next, state.tick + length * 200);
  const go = (unit, how) => { factor = how; let now = state; while (now.tick < end) now = advanceTick(unit, now).state; return now; };
  const [a, b] = [go(plant, 1), go(other, shifted)];
  count += 1;
  if (a.rodControl.way !== b.rodControl.way) ways += 1;
  let isApart = false;
  for (const [key, limit] of Object.entries(LIMITS)) {
    const [x, y] = key === 'usual' ? [a.rodControl.usual, b.rodControl.usual] : [a[key], b[key]];
    const gap = key === 'neutron' || key === 'pressure' ? Math.abs(x / y - 1) : Math.abs(x - y);
    worst[key] = Math.max(worst[key] ?? 0, gap);
    if (gap > limit) { broken[key] = (broken[key] ?? 0) + 1; isApart = true; }
  }
  if (isApart) apart += 1;
  state = a;
}
console.log(`${kind}${bad ? ' bad' : ''} 区間 ${length} 秒 ${digits} 桁: ${count} 件、向きの違い ${ways}、離れた ${apart} ${JSON.stringify(broken)}  ${Object.entries(worst).map(([k, v]) => `${k} ${v.toExponential(1)}`).join(' / ')}`);
