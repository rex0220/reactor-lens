// 使い捨ての試作。設計（docs/architecture.md 3 章）を確かめるための計算で、製品のコードではない。
// 単位: 秒、MW、MJ/K、℃、MPa、m³。反応度は比。
export const TPS = 200; // 1 秒の刻みの数

export const LAMBDA = [0.0124, 0.0305, 0.111, 0.301, 1.14, 3.01]; // Keepin、235U 熱中性子（LA-11534-T 表 E-I）
export const SHARE = [0.033, 0.219, 0.196, 0.395, 0.115, 0.042];
// 崩壊熱の群 [時定数 秒, 出力に対する割合]。check-decay.mjs で求めた
export const DECAY = [[2,0.00996],[15,0.0128],[100,0.0164],[600,0.00945],[3000,0.00665],[15000,0.00535],[80000,0.00275],[600000,0.00202],[100000000,0.00233]];
// スクラムしてからの時間と、入った反応度の割合（NEA 表 5.3.2）
const DROP_T = [0, 0.2, 0.3, 0.4, 0.6, 0.8, 1.0, 1.2, 1.4, 1.6, 1.8, 2.0, 2.2, 2.3];
const DROP_F = [0, 0.0058, 0.0099, 0.0183, 0.0529, 0.1233, 0.2141, 0.3309, 0.5075, 0.7296, 0.913, 0.9926, 0.9999, 1];
export const dropped = (t) => {
  if (t <= 0) return 0;
  if (t >= 2.3) return 1;
  let i = 1;
  while (DROP_T[i] < t) i++;
  return DROP_F[i - 1] + ((DROP_F[i] - DROP_F[i - 1]) * (t - DROP_T[i - 1])) / (DROP_T[i] - DROP_T[i - 1]);
};
export const curve = (x) => x - Math.sin(2 * Math.PI * x) / (2 * Math.PI); // 制御棒の効き目（挿入率 0〜1）
export const saturation = (p) => 344.79 + 5.18 * (p - 15.5) - 0.135 * (p - 15.5) ** 2; // 沸点

export const STANDARD = {
  power: 3000, tin: 290, tout: 326, ts: 275, tf: 650, p: 15.5,
  gen: 2e-5, beta: 0.0065, source: 1e-6, doppler: -2.5e-5, moderator: -2e-4, decay: 1,
  cf: 36, cm: 1250, cs: 900, film: 0.05, sgFilm: 0.25,
  worth: 0.04, stroke: 190, scramWorth: 0.04526, rod0: 0.2,
  expansion: 0.936, coast: 10, buoyancy: 0.011,
  steamVolume: 21.4, waterVolume: 24.6, stiff: 19.1, flash: 0.197, spray: 0.2, heater: 0.0152, relief: 0.49, reliefOpen: 16.2, reliefClose: 16.06,
  dumpFrom: 292, dumpSlope: 375, dumpMax: 3600, loadRate: 0.2, tripRate: 2, valveMax: 1.1,
  tripPower: 1.18, tripHigh: 16.55, tripLow: 12.96, tripFlow: 0.9, fuelLimit: 1500, safety: 17.34, volumeLimit: 1, promptEnd: true, zero: 0, // promptEnd は、反応度が遅発中性子の割合に届いたら終わるか（P14）。 zero は、温度を K で持つときの 273.15
  controls: { rod: 0.2, pump: true, speed: 1, load: 1, auto: true },
  schedule: [], start: 1, noLoad: 291.7,
};

export function compile(def, tps = TPS) {
  const e = { ...def, h: 1 / tps, tps, tm: (def.tin + def.tout) / 2, rise: def.tout - def.tin };
  e.groups = DECAY.map(([tau, f]) => ({ f: f * def.decay, keep: Math.exp(-e.h / tau), tau }));
  e.fd = e.groups.reduce((a, g) => a + g.f, 0);
  e.rf = (def.tf - e.tm) / def.power; e.rs = (e.tm - def.ts) / def.power;
  { const s = initial(e); e.tf0 = s.tf; e.tm0 = s.tm; }
  // 陰解法の係数（刻み g と g/2）
  e.k = [e.h, e.h / 2].map((g) => {
    const a = LAMBDA.map((l) => 1 / (1 + l * g));
    return { g, a, lg: LAMBDA.map((l) => l * g), s: SHARE.reduce((t, b, i) => t + b * def.beta * LAMBDA[i] * g * a[i], 0) };
  });
  return e;
}
export const initial = (e) => { const f = e.start, tm = e.noLoad + (e.tm - e.noLoad) * f, q = e.power * f; let w = 1; for (let i = 0; i < 50; i++) w = Math.sqrt(1 - e.buoyancy + (e.buoyancy * f) / w); const x = w ** -0.8; return {
  tick: 0, n: f, c: LAMBDA.map(() => f), d: DECAY.map(() => f), tf: tm + e.rf * q * (1 - e.film + e.film * x), tm, ts: tm - e.rs * q * (1 - e.sgFilm + e.sgFilm * x), w, p: e.p, pl: e.p,
  rod: e.rod0, load: f, drop: -1, reason: null, valve: false, planned: 0, controls: { ...e.controls, load: f },
}; };

function kinetics(e, k, n, c, rho, out) {
  let src = 0;
  for (let i = 0; i < 6; i++) src += SHARE[i] * e.beta * c[i] * k.a[i];
  const den = 1 - (k.g / e.gen) * (rho - e.beta + k.s);
  if (!(den > 0)) return NaN;
  const m = (n + (k.g / e.gen) * src + k.g * e.source) / den;
  for (let i = 0; i < 6; i++) out[i] = (c[i] + k.lg[i] * m) * k.a[i];
  return m;
}
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const toward = (x, t, d) => (x < t ? Math.min(t, x + d) : Math.max(t, x - d));

// 3 つの内訳
export function reactivity(e, rod, drop, tf, tm) {
  const bank = e.worth * (curve(e.rod0) - curve(rod));
  return { rods: drop < 0 ? bank : bank + dropped(drop) * (-e.scramWorth - bank), doppler: e.doppler * (tf - e.tf0), moderator: e.moderator * (tm - e.tm0) };
}
const total = (e, rod, drop, tf, tm) => { const r = reactivity(e, rod, drop, tf, tm); return r.rods + r.doppler + r.moderator - (e.source * e.gen) / e.start; };
export const outlet = (e, s) => s.tm + heatToWater(e, s.tf, s.tm, s.w) * e.rise / e.power / s.w / 2;
export const margin = (e, s) => saturation(s.p) + e.zero - outlet(e, s);
const heatToWater = (e, tf, tm, w) => (tf - tm) / (e.rf * (1 - e.film + e.film / w ** 0.8));
const heatToSteam = (e, tm, ts, w) => (tm - ts) / (e.rs * (1 - e.sgFilm + e.sgFilm / w ** 0.8));
const dump = (e, ts) => clamp((ts - e.dumpFrom) * e.dumpSlope, 0, e.dumpMax);
const turbine = (e, load, ts) => Math.min(load, e.valveMax * Math.exp(0.0149 * (ts - e.ts))) * e.power; // 蒸気の圧力が下がると、弁が全開でも足りない

const C1 = new Float64Array(6), C2 = new Float64Array(6), C3 = new Float64Array(6);
// 1 刻み。s を書き換える（試作だけ）。できごとの一覧を返す
export function tick(e, s, sum) {
  const { h, k } = e, u = s.controls, ev = [];
  const shut = s.drop >= 0;
  const rodV = h / e.stroke;
  const rodH = shut ? s.rod : toward(s.rod, u.rod, rodV / 2), rodE = shut ? s.rod : toward(s.rod, u.rod, rodV);
  const loadT = shut ? 0 : u.load, lr = (shut ? e.tripRate : e.loadRate) * h;
  const loadH = toward(s.load, loadT, lr / 2), loadE = toward(s.load, loadT, lr);
  const dropH = shut ? s.drop + h / 2 : -1, dropE = shut ? s.drop + h : -1;
  let heat0 = (1 - e.fd) * s.n;
  for (let i = 0; i < e.groups.length; i++) heat0 += e.groups[i].f * s.d[i];
  heat0 *= e.power;
  // 半分だけ先の値（オイラー法）
  const qf0 = heatToWater(e, s.tf, s.tm, s.w), qs0 = heatToSteam(e, s.tm, s.ts, s.w);
  const out0 = turbine(e, s.load, s.ts) + dump(e, s.ts);
  const vf = (heat0 - qf0) / e.cf, vm = (qf0 - qs0) / e.cm, vs = (qs0 - out0) / e.cs;
  const head = (u.pump ? u.speed * u.speed * (1 - e.buoyancy) : 0);
  const vw = (head - s.w * s.w + (e.buoyancy * qf0) / e.power / s.w) / e.coast;
  const tfH = s.tf + vf * h / 2, tmH = s.tm + vm * h / 2, tsH = s.ts + vs * h / 2, wH = s.w + vw * h / 2;
  // 中性子: 陰的オイラー法を、1 回と、半分ずつ 2 回で解き、外挿する
  const rhoE = total(e, rodE, dropE, s.tf + vf * h, s.tm + vm * h), rhoH = total(e, rodH, dropH, tfH, tmH);
  const n1 = kinetics(e, k[0], s.n, s.c, rhoE, C1), nh = kinetics(e, k[1], s.n, s.c, rhoH, C2), n2 = kinetics(e, k[1], nh, C2, rhoE, C3);
  const n = 2 * n2 - n1;
  if (!(n > 0) || !Number.isFinite(n)) return null;
  const mean = (s.n + 4 * nh + n) / 6;
  for (let i = 0; i < 6; i++) s.c[i] = 2 * C3[i] - C1[i];
  let decay = 0;
  for (let i = 0; i < e.groups.length; i++) { const g = e.groups[i], b = mean + (s.d[i] - mean) * g.keep; decay += g.f * (s.d[i] + b) / 2; s.d[i] = b; }
  const fission = e.power * (1 - e.fd) * mean, after = e.power * decay;
  // 熱: 中点の値で 1 刻み進める
  const qf = heatToWater(e, tfH, tmH, wH), qs = heatToSteam(e, tmH, tsH, wH), qt = turbine(e, loadH, tsH), qd = dump(e, tsH);
  const tm = s.tm + ((qf - qs) * h) / e.cm;
  // 加圧器
  const surge = e.expansion * (tm - s.tm);
  const cs = (e.steamVolume - e.expansion * (tm - e.tm)) / e.stiff, cw = e.flash * (e.waterVolume + e.expansion * (tm - e.tm));
  const pc = s.p + (surge - (s.valve ? e.relief * h : 0)) / cs / 2;
  const spray = u.pump ? e.spray * clamp((pc - 15.5) / 0.53, 0, 1) : 0, heater = e.heater * clamp((15.5 - pc) / 0.16, 0, 1) * h;
  let p = s.p, pl = s.pl;
  const dv = surge - (spray + (s.valve ? e.relief : 0)) * h;
  if (dv >= 0) p += dv / cs;
  else if (-dv / cs <= p - pl) p += dv / cs; // 引き算の残りの正負で分けない（丸めで、水が沸いたことになってしまう）
  else { p = pl - (-dv - (p - pl) * cs) / (cs + cw); pl = p; }
  if (heater > 0) { if (heater / cw <= p - pl) pl += heater / cw; else { p += (heater - (p - pl) * cw) / (cs + cw); pl = p; } }
  const before = { n: s.n, p: s.p, w: s.w, rod: s.rod };
  s.tf += ((fission + after - qf) * h) / e.cf; s.tm = tm; s.ts += ((qs - qt - qd) * h) / e.cs;
  s.w += h * (head - wH * wH + (e.buoyancy * qf) / e.power / wH) / e.coast;
  if (rodE === u.rod && s.rod !== u.rod) ev.push('rods-arrived');
  s.n = n; s.p = p; s.pl = pl; s.rod = rodE; s.load = loadE; s.drop = dropE; s.tick += 1;
  if (sum) { sum.fission += fission * h; sum.decay += after * h; sum.turbine += qt * h; sum.dump += qd * h; }
  if (!s.valve && p > e.reliefOpen) { // 越えた瞬間から刻みの終わりまでに出たぶんを引く
    s.p = p -= (e.relief * h * (p - e.reliefOpen)) / (p - before.p) / cs; s.valve = true; ev.push('relief-open');
  } else if (s.valve && p < e.reliefClose) { s.p = p += (e.relief * h * (e.reliefClose - p)) / (before.p - p) / cs; s.valve = false; ev.push('relief-close'); }
  if (u.auto && s.drop < 0) {
    // 条件を越えた瞬間を、刻みの中で直線とみなして求める
    const cross = (a, b, lim) => (a >= lim ? 0 : (lim - a) / (b - a));
    const list = [];
    if (before.n > e.tripPower || n > e.tripPower) list.push([cross(before.n, n, e.tripPower), 'power']);
    if (before.p > e.tripHigh || p > e.tripHigh) list.push([cross(before.p, p, e.tripHigh), 'high-pressure']);
    if (before.p < e.tripLow || p < e.tripLow) list.push([cross(-before.p, -p, -e.tripLow), 'low-pressure']);
    if (before.w < e.tripFlow || s.w < e.tripFlow) list.push([cross(-before.w, -s.w, -e.tripFlow), 'low-flow']);
    if (list.length) { list.sort((a, b) => a[0] - b[0]); s.drop = (1 - list[0][0]) * h; s.reason = list[0][1]; ev.push('scram');
      // 棒は、スクラムした時刻の位置で止める。その後に着くはずだった到着は、起きない
      s.rod = toward(before.rod, u.rod, rodV * list[0][0]); if (s.rod !== u.rod) { const i = ev.indexOf('rods-arrived'); if (i >= 0) ev.splice(i, 1); } }
  }
  if (e.promptEnd) { const r = reactivity(e, s.rod, s.drop, s.tf, s.tm); if (r.rods + r.doppler + r.moderator >= e.beta) ev.push('limit:prompt'); }
  if (margin(e, s) <= 0) ev.push('limit:boiling');
  if (s.tf >= e.fuelLimit) ev.push('limit:fuel');
  const vs2 = e.steamVolume - e.expansion * (s.tm - e.tm);
  if (s.p >= e.safety) ev.push('limit:pressure'); if (vs2 <= e.volumeLimit) ev.push('limit:full'); if (vs2 >= e.steamVolume + e.waterVolume - e.volumeLimit) ev.push('limit:empty');
  return ev;
}
export const heat = (e, s) => { let d = 0; for (let i = 0; i < e.groups.length; i++) d += e.groups[i].f * s.d[i]; return (1 - e.fd) * s.n + d; };
// 時刻が来た予定の操作を入れる
export const apply = (e, s) => { while (s.planned < e.schedule.length && Math.round(e.schedule[s.planned].at * e.tps) <= s.tick) Object.assign(s.controls, e.schedule[s.planned++].set); };
// 予定の操作を入れながら、秒まで進める。範囲の端で終わる
export function run(e, seconds, watch, s = initial(e)) {
  const end = Math.round(seconds * e.tps), log = [];
  while (s.tick < end) {
    apply(e, s);
    const ev = tick(e, s);
    if (ev === null) { log.push(['失敗', s.tick / e.tps]); break; }
    for (const x of ev) log.push([x === 'scram' ? `scram:${s.reason}` : x, s.tick / e.tps]);
    if (watch) watch(s);
    if (ev.some((x) => x.startsWith('limit'))) break;
  }
  return { s, log };
}
