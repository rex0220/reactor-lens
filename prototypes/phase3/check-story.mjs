// 解説の話題の順（設計書 7.9、付録 F.11）。いろいろな操作を、いろいろな長さの区間に切って、話題を選び、落ちる話題と、合わない文を数える
import { thermalPower } from '../../src/engine/kinetics.ts';
import { EXPERIMENTS, advance, heats, partsOf, plantOf, scram, set, startOf, voidAt } from './model.mjs';
const at10 = (...changes) => [[10, (s) => changes.reduce((x, f) => f(x), s)]];
const off = (c) => set({ autoScram: false, ...c });
const CASES = { ...EXPERIMENTS, '係数 -100': { change: {}, acts: at10(set({ rod: 0.145 })) }, '係数 +10': { change: { void: 10 }, acts: at10(set({ rod: 0.145 })) }, '係数 0・流量': { change: { void: 0 }, acts: at10(set({ flow: 0.6 })) }, '係数 0・0・流量': { change: { void: 0, doppler: 0 }, acts: at10(set({ flow: 0.6 })) },
  '流量 80%': { change: {}, acts: at10(set({ flow: 0.8 })) }, '流量を戻す': { change: {}, acts: [[10, set({ flow: 0.6 })], [400, set({ flow: 1 })]] }, '棒 20%': { change: {}, acts: at10(set({ rod: 0.2 })) }, '棒を全部抜く': { change: {}, acts: at10(set({ rod: 0 })) }, '-150・-5・流量': { change: { void: -150, doppler: -5 }, acts: at10(set({ flow: 0.6 })) },
  '弁 98%': { change: {}, acts: at10(set({ valve: 0.98 })) }, '弁 105%': { change: {}, acts: at10(set({ valve: 1.05 })) }, '弁を絞って、調整へ戻す': { change: {}, acts: [[10, set({ valve: 0.95 })], [28, set({ valve: null })]] }, '弁を閉める・スクラムなし': { change: {}, acts: at10(off({ valve: 0 })) }, '手動スクラム': { change: {}, acts: at10(scram) }, '+100・スクラムなし': { change: { void: 100 }, acts: at10(off({ rod: 0.145 })) }, '流量と棒': { change: {}, acts: at10(set({ flow: 0.9, rod: 0.13 })) }, '始め 50%・流量': { change: { start: 0.5 }, acts: at10(set({ flow: 0.7 })) } };
const LENGTHS = [0.1, 1, 10, 60, 600]; const END = 1800, TPS = 200;
const w = (x, n) => Number(x.toFixed(n)) || 0; const KEYS = ['heat', 'flow', 'pressure'];
const count = {}, bad = {}, shown = {}; const add = (o, k, who) => { (o[k] ??= []).push(who); };
for (const [id, { change, acts }] of Object.entries(CASES)) {
  const plant = plantOf(change); const { v, dt } = plant; const keep = Math.exp(-dt / v.lag), half = Math.exp(-dt / v.lag / 2);
  const trace = []; const queue = acts.map(([t, f]) => [t * TPS, f]); let s = startOf(plant), quiet = -1e9; const seen = (x) => ({ q: heats(plant, x).core / plant.Q, w: x.flow, p: x.pressure }); const goal = (q, f, p) => voidAt(v, q / f, p);
  const look = (x, extra) => { const h = heats(plant, x), p = partsOf(plant, x); return { tick: x.tick, heat: thermalPower(plant.kinetics, x.neutron, x.decay) * 100, p, void: x.void * 100, press: x.pressure / 1e6, manual: x.scram === null && x.controls.valve !== null, scrammed: x.scram !== null, arrived: x.scram !== null || (x.flow === x.controls.flow && x.rod === x.controls.rod && (x.controls.valve === null || x.valve === x.controls.valve)), gain: h.core - h.valve - h.relief, relief: x.pressure > v.reliefFrom * 1e6, ...extra }; };
  const isQuiet = (x) => { const h = heats(plant, x), made = plant.Q * thermalPower(plant.kinetics, x.neutron, x.decay), pass = plant.conduct * (x.pressure - x.boilingPressure); return Math.abs(partsOf(plant, x).total) < 1e-6 && [made - h.core, h.core - h.valve - h.relief - pass, pass].every((y) => Math.abs(y) < 0.5e6); };
  const zero = { add: { heat: 0, flow: 0, pressure: 0 }, push: 0, op: false, over: false, calm: true }; let since = -1e9; trace.push(look(s, zero));
  while (s.tick < END * TPS) { let op = false; while (queue[0]?.[0] <= s.tick) { s = queue.shift()[1](s); op = true; since = s.tick; }
    const past = seen(s); const r = advance(plant, s); if (typeof r === 'string') break; s = r.state; const now = seen(s); const a = goal(past.q, past.w, past.p), b = goal(now.q, past.w, past.p), c = goal(now.q, now.w, past.p), d = goal(now.q, now.w, now.p); if (!isQuiet(s) || !look(s).arrived) since = s.tick;
    trace.push(look(s, { add: { heat: b - a, flow: c - b, pressure: d - c }, push: -(v.collapse / 1e6) * s.void * (now.p - past.p), op, over: Boolean(r.end), calm: s.tick - since >= 10 * TPS, late: s.void - goal(now.q, now.w, now.p) })); if (r.end) break; }
  trace[0].late = 0;
  for (const len of LENGTHS) { let from = 0; const size = Math.round(len * TPS); let began = 0;
    while (from < trace.length - 1) { const A = trace[from]; let to = Math.min((Math.floor(A.tick / size) + 1) * size, trace.length - 1);
      for (let i = from + 1; i <= to; i += 1) if (trace[i].scrammed !== trace[i - 1].scrammed || trace[i].relief !== trace[i - 1].relief || trace[i].over || trace[i + 1]?.op) { to = i; break; }
      const B = trace[to]; const part = trace.slice(from + 1, to + 1); const who = `${id} ${len} ${(A.tick / TPS).toFixed(1)}→${(B.tick / TPS).toFixed(2)}`;
      const op = part.some((x) => x.op), scrammed = !A.scrammed && B.scrammed, relief = part.some((x, i) => x.relief !== (part[i - 1] ?? A).relief);
      const urgent = [B.over && '進めない', scrammed && 'スクラム', relief && '逃がし弁', op && (id !== '手動スクラム') && '操作'].filter(Boolean);
      const ups = part.map((x) => w(x.heat, 1)); const [a, b] = [w(A.heat, 1), w(B.heat, 1)]; const hi = Math.max(a, ...ups), lo = Math.min(a, ...ups); const isPeak = hi > Math.max(a, b) || lo < Math.min(a, b);
      const isVoid = w(A.void, 2) !== w(B.void, 2); const isPress = (A.manual || B.manual || op) && w(A.press, 3) !== w(B.press, 3) && !(op && !part[0].manual && !A.manual); const V = isVoid || isPress ? ['圧力と泡'] : [];
      const diff = Object.fromEntries(['rods', 'doppler', 'void', 'total'].map((k) => [k, (B.p[k] - A.p[k]) * 1e5])); const way = Math.sign(w(B.p.total * 1e5, 1) - w(A.p.total * 1e5, 1)); // 合計は、書いた桁に丸めてから比べる（5.9、src/explain/leg.ts の moverOf）
      const [mover = null] = way === 0 ? [] : ['rods', 'doppler', 'void'].filter((k) => Math.sign(w(diff[k], 1)) === way).sort((x, y) => Math.abs(diff[y]) - Math.abs(diff[x]));
      // 圧力が泡を動かし、泡が出力を動かしたとき。いちばん動かしたものによらず、圧力と泡を先にする（3RB-01）
      const isLed = isPress && isVoid && (B.press - A.press) * (B.void - A.void) < 0 && diff.void * (b - a) > 0;
      const left = Math.max(3 - urgent.length, 0); let topics;
      if (B.scrammed) topics = [...V, '崩壊熱と熱出力', '蒸気の行き先'];
      else if (!isPeak && a === b && B.calm) topics = ['落ち着いている', ...V, '始めとの違い'];
      else { const P = isPeak && left - V.length >= 2 ? ['熱出力（前）', '熱出力（後）'] : ['熱出力']; topics = urgent.length >= 2 || mover === 'void' || isLed ? [...V, ...P, '熱のたまる所'] : [...P, ...V, '熱のたまる所']; }
      const all = [...urgent, ...topics]; const told = all.slice(0, 3); add(count, urgent.length, who);
      if (V.length && !told.includes('圧力と泡')) add(bad, `圧力と泡が落ちる（先のもの ${urgent.length}${B.calm ? '・落ち着いている' : ''}）`, who);
      if (!B.scrammed && a !== b && !told.some((x) => x.startsWith('熱出力'))) add(bad, `熱出力が落ちる（先のもの ${urgent.length}）`, who);
      const place = [told.indexOf('圧力と泡'), told.findIndex((x) => x.startsWith('熱出力'))]; if (!B.scrammed && place[0] >= 0 && place[1] >= 0) add(bad, `（参考）${place[0] < place[1] ? '圧力と泡' : '熱出力'}が先`, who);
      if (part[0].manual && B.manual && B.press > A.press && isPress && isVoid && B.void < A.void && b > a && v.void < 0 && !B.scrammed) { add(bad, `（参考）弁で出力が上がった区間${mover === 'void' ? '' : '（いちばん動かしたのは泡ではない）'}`, who); if (place[0] < 0 || (place[1] >= 0 && place[1] < place[0])) add(bad, 'UI-22 の順（圧力、泡、反応度、出力）にならない', who); }
      if (told.includes('圧力と泡')) { shown[len] = (shown[len] ?? 0) + 1;
        const g = { heat: 0, flow: 0, pressure: 0 }, wait = { ...g }; for (const x of part) for (const k of KEYS) { g[k] += x.add[k]; wait[k] = wait[k] * keep + (x.add[k] - (k === 'pressure' ? x.push : 0)) * half; }
        const parts = { ...Object.fromEntries(KEYS.map((k) => [k, (g[k] - wait[k]) * 100])), late: A.late * (Math.exp((-part.length * dt) / v.lag) - 1) * 100 }; const change_ = B.void - A.void;
        if (isVoid) { const [top] = Object.entries(parts).filter(([, x]) => x * change_ > 0).sort(([, x], [, y]) => Math.abs(y) - Math.abs(x)); if (!top || w(top[1], 2) === 0) add(bad, `（参考）わけが、書いた桁で 0 なので書かない・${len} 秒`, who); else if (top[0] === 'late') add(bad, `（参考）いちばん大きいわけが、前からの遅れ・${len} 秒`, who); else add(bad, `（参考）わけを書く・${len} 秒`, who); if (w(diff.void, 1) === 0) add(bad, v.void === 0 ? '（参考）係数が 0 なので、反応度に効かないと書く' : '（参考）反応度が書いた桁で動かないので、書かない', who);
          if (v.void !== 0 && w(diff.void, 1) !== 0 && Math.sign(diff.void) !== Math.sign(change_ * v.void)) add(bad, '泡と反応度の向きが、係数の符号と合わない', who); if (Math.abs(Object.values(parts).reduce((m, x) => m + x, 0) - change_) > 0.005) add(bad, '内訳の合計が、泡の変化と 0.005 ポイントより違う', who); }
        if (isPress) { const net = part.reduce((m, x) => m + x.gain, 0); if (net * (B.press - A.press) < 0) add(bad, '（参考）蒸気の出入りの差と、圧力の向きが逆なので、圧力のわけを書かない', who); } }
      from = to; began += 1; } }
}
console.log('場合', Object.keys(CASES).length, '区間', Object.values(count).reduce((m, x) => m + x.length, 0), '先のものの数ごと', JSON.stringify(Object.fromEntries(Object.entries(count).map(([k, x]) => [k, x.length]))), '「圧力と泡」を書いた区間', JSON.stringify(shown));
for (const [k, x] of Object.entries(bad)) console.log(`${k}: ${x.length} 件`, x.slice(0, 6).join('、'));
