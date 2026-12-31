// 刻みの長さ（TST-21、付録 H.2）。5 ミリ秒と 0.625 ミリ秒を並べて進め、5 ミリ秒ごとに、すべての刻みで比べる。使い方: … check-steps.mjs step|zero|night|dilute 時間
import { applyChange, advanceTick, build, DROP, eventText, goalOf, initialState, nightOps } from './model.mjs';
const [kind, hours] = [process.argv[2], Number(process.argv[3])];
const night = kind === 'night' || kind === 'dilute';
const changes = kind === 'zero' ? [['core.doppler', 0], ['core.moderator', 0]] : [];
const [coarse, fine] = [200, 1600].map((tps) => build({ night, changes, tps }));
const ops = (night ? nightOps({ boron: kind === 'dilute' ? 740 : null }) : DROP).map(([at, change]) => [at * 200, change]);
let [a, b] = [initialState(coarse), initialState(fine)];
const [one, two] = [[], []];
const worst = {};
const see = (key, value, at) => { if (!(worst[key]?.[0] >= value)) worst[key] = [value, at]; };
let [offA, offB] = [0, 0];
while (a.tick < hours * 720000) {
  while (ops[0]?.[0] <= a.tick) { const [, change] = ops.shift(); a = applyChange(a, change); b = applyChange(b, change); }
  const next = advanceTick(coarse, a);
  a = next.state;
  for (const event of next.events) one.push({ ...event, at: event.tick / 200 });
  for (let i = 0; i < 8; i += 1) { const more = advanceTick(fine, b); b = more.state; for (const event of more.events) two.push({ ...event, at: event.tick / 1600 }); }
  const at = a.tick / 200;
  for (const key of ['neutron', 'fuel', 'water', 'steamSide', 'pressure']) see(key, (Math.abs(a[key] - b[key]) / b[key]) * 100, at);
  see('棒（ポイント）', Math.abs(a.rod - b.rod) * 100, at);
  if (at > 600) { offA = Math.max(offA, Math.abs(a.water - goalOf(coarse, a.load))); offB = Math.max(offB, Math.abs(b.water - goalOf(fine, b.load))); }
}
console.log(kind, hours, 'h', Object.entries(worst).map(([k, [v, at]]) => `${k} ${v.toFixed(5)}@${at.toFixed(0)}`).join(' / '), '| 10 分後から先の、目標との差', offA.toFixed(3), offB.toFixed(3));
console.log('  5 ms', one.map(eventText).join(' ')); console.log('  0.625 ms', two.map(eventText).join(' '));
