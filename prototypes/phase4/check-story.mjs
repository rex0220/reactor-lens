// 解説の話題の選び方（設計書 8.9、付録 G.13）を、試作の値に当てはめる。文は下書き
// 使い方: … check-story.mjs 場合の名前 区間の秒数 [quiet] [run]（quiet なら、調べた結果だけ。run なら、操作と臨界で切らずに、つないで書く）
import { advanceTick, applyChange, build, goalOf, growth, heatOf, isNearGoal, isSettled, pcm, reached, rho, tenfold } from './model.mjs';
import { duration, heat, share, times } from './write.mjs';

const ZERO = { changes: [['core.doppler', 0], ['core.moderator', 0]] };
const CASES = {
  approach: [[[10, { rod: 0.6 }], [310, { rod: 0.54 }], [610, { rod: 0.5 }]], 910],
  cross: [[[10, { rod: 0.42 }]], 3600],
  loads: [[[10, { rod: 0.42 }], [3600, { load: 0.01 }], [5400, { load: 0.05 }], [7200, { load: 0.1 }]], 9000],
  back: [[[10, { rod: 0.42 }], [125, { rod: 0.43 }]], 1200],
  cold: [[[10, { rod: 0.5 }], [600, { load: 0.01 }], [1000, { load: 0 }], [1600, { rod: 0.505 }], [2400, { rod: 0.52 }]], 3000],
  coldCross: [[[10, { rod: 0.44 }], [900, { load: 0.01 }]], 1500],
  hotBack: [[[10, { rod: 0.41 }], [3600, { rod: 0.6 }]], 7200],
  edge: [[[10, { rod: 0.426 }]], 3600],
  zero: [[[10, { rod: 0.42 }]], 2600, ZERO],
  rodBack: [[[10, { rod: 0.42 }], [200, { rod: 0.41 }], [215, { rod: 0.42 }]], 400, ZERO],
  zeroCold: [[[10, { load: 0.01 }], [200, { load: 0 }]], 600, ZERO],
  pump: [[[10, { rod: 0.42 }], [3600, { pump: false }]], 5400, { auto: false }],
};
const [name, length, ...flags] = [process.argv[2], Number(process.argv[3]), ...process.argv.slice(4)];
const [quiet, isJoined] = ['quiet', 'run'].map((flag) => flags.includes(flag));
const [ops, seconds, options] = CASES[name];
const made = build(options);
const { plant, power: first } = made;
const digits = (value) => Number(value.toFixed(1)) || 0; // 反応度の、書いた数
const P = (value) => digits(value).toFixed(1);
const parts = (state) => {
  const [doppler, moderator] = [plant.reactivity.doppler * (state.fuel - plant.start.fuel), plant.reactivity.moderator * (state.water - plant.start.water)].map(pcm);
  const total = pcm(rho(plant, state));
  return { total, doppler, moderator, warm: doppler + moderator, rods: total - doppler - moderator };
};
const stageOf = (state) => (state.neutron >= 1e-4 ? 'hot' : rho(plant, state) < 0 ? 'below' : 'rising');
/** 10 倍になるまでの時間（秒）か、出さないわけ（8.4） */
function pace(state) {
  if (state.scram) return null;
  const rate = growth(plant, state);
  if (rate === null || !Number.isFinite(rate)) return null;
  if (isSettled(plant, state)) return 'settled';
  if (rate <= 0) return 'falling';
  return tenfold(rate) > 86400 ? 'slow' : tenfold(rate);
}
const PACES = { settled: 'ほぼ落ち着いた', falling: '増えていない', slow: '増え方は、ごくわずか' };
const paceText = (value) => (value === null ? '' : typeof value === 'number' ? `いまの増え方で、10 倍まで ${duration(value)[0]}` : PACES[value]);
const X = (state) => times(state.neutron / first)[0];
const n = (state) => times(state.neutron / first)[1];
const at = (tick) => `${(tick / 200).toFixed(tick % 200 === 0 ? 0 : 1)} 秒`;

/** 中性子の、前と後。途中の山か谷が、書いた数字で両端の外にあれば、それも */
function course({ from, to, high, low }) {
  const [a, b, up, down] = [n(from), n(to), times(high.neutron / first)[1], times(low.neutron / first)[1]];
  const middle = up > Math.max(a, b) ? `いったん ${X(high)}（${at(high.tick)}）まで増えて` : down < Math.min(a, b) ? `いったん ${X(low)}（${at(low.tick)}）まで減って` : null;
  if (middle) return `中性子は、始めの ${X(from)} から、${middle}、${X(to)}になった。`;
  return `中性子は、始めの ${X(from)} から、${b > a ? `${X(to)}に増えた` : b < a ? `${X(to)}に減った` : `${X(to)}のまま`}。`;
}
/** 反応度の動き（8.9 の 3 つ目の表）。動いたかは、書いた桁で決める */
function reactivityText({ from, to, lowReactivity, highReactivity, lowRod, highRod }) {
  const [a, b] = [parts(from), parts(to)];
  const moved = `反応度は ${P(a.total)} → ${P(b.total)} pcm`;
  const isWarm = digits(a.warm) !== digits(b.warm);
  const [out, back] = [lowRod < Math.min(from.rod, to.rod), highRod > Math.max(from.rod, to.rod)];
  const isRod = digits(a.rods) !== digits(b.rods);
  if (isRod && isWarm) return `制御棒の分は ${P(a.rods)} → ${P(b.rods)}、温度の分は ${P(a.warm)} → ${P(b.warm)} pcm。合わせて、${moved}${digits(a.total) === digits(b.total) ? '（打ち消し合って、同じ）' : ''}。`;
  if (isRod) return `棒を${b.rods > a.rods ? '抜いた' : '入れた'}ので、${moved}。${digits(b.warm) === 0 ? '温度の分は、まだ無い。' : `温度の分は ${P(b.warm)} pcm のまま。`}`;
  if ((out || back) && digits(lowReactivity) !== digits(highReactivity)) return `棒を ${((out ? lowRod : highRod) * 100).toFixed(1)}% まで${out ? '抜いて' : '入れて'}、戻した。反応度は、途中で ${P(out ? highReactivity : lowReactivity)} pcm まで${out ? '上がり' : '下がり'}、いまは ${P(b.total)} pcm。`;
  if (isWarm) {
    const [fuel, water] = [to.fuel - plant.start.fuel, to.water - plant.start.water];
    const what = digits(fuel) === 0 && digits(water) === 0 ? `燃料と水がわずかに（0.1 ℃ より小さく）${fuel + water > 0 ? '温まり' : '冷え'}` : `燃料は始めより ${P(fuel)} ℃、水は ${P(water)} ℃ で`;
    return `${what}、${moved}（ドップラー ${P(b.doppler)}、減速材 ${P(b.moderator)}）。`;
  }
  if (digits(lowReactivity) !== digits(highReactivity)) return `反応度は、途中で ${P(lowReactivity)}〜${P(highReactivity)} pcm の間を動いて、いまは ${P(b.total)} pcm。`;
  return digits(b.warm) === 0 ? '熱がまだほとんど出ていないので、反応度は変わらない。' : '反応度は変わらない。';
}
const coolOrWarm = (state) => (heatOf(plant, state).stores[1] < 0 ? '冷えて' : '温まって');
function below(part) {
  const { to } = part;
  const [goal, speed] = [goalOf(plant, to), pace(to)];
  const text = [course(part)];
  if (goal === null) text.push('臨界のすぐ手前。源の分だけ、増え続ける。');
  else if (to.rod !== to.controls.rod) text.push(`棒が動いているので、源と釣り合う量も動いている（いまは ${times(goal / first)[0]}）。`);
  else if (isSettled(plant, to)) text.push(`ほぼ落ち着いた（源と釣り合う ${times(goal / first)[0]}との差は 1% より小さい）。`);
  else if (isNearGoal(plant, to)) text.push(`いまの釣り合う量（${times(goal / first)[0]}）に近い。${plant.reactivity.doppler === 0 && plant.reactivity.moderator === 0 ? `水は${coolOrWarm(to)}いるが、温度の係数がどちらも 0 なので、釣り合う量は変わらない。` : `ただし、水が${coolOrWarm(to)}いて、その量も動いている。`}`);
  else {
    const isUp = speed === 'falling' ? false : speed === null ? null : true;
    const isAhead = goal > to.neutron;
    text.push(isUp === isAhead ? `いまは${isUp ? '増えて' : '減って'}いて、源と釣り合う ${times(goal / first)[0]}へ向かう。` : `いまは${isUp ? '増えて' : '減って'}いる。源と釣り合うのは ${times(goal / first)[0]}。`);
  }
  if (digits(part.lowReactivity) !== digits(part.highReactivity)) text.push(reactivityText(part));
  return text.join('');
}
function rising(part) {
  const { to, climb } = part;
  const text = [course(part), `${paceText(pace(to))}。`];
  if (stageOf(to) === 'hot' && climb) {
    const decades = Math.log10(climb.to.neutron / climb.from.neutron);
    if (decades >= 1) text.splice(1, 1, `熱が出始めるまでの ${duration((climb.to.tick - climb.from.tick) / 200)[0]}で ${times(climb.to.neutron / climb.from.neutron)[0]}になり、平均すると ${duration((climb.to.tick - climb.from.tick) / 200 / decades)[0]}ごとに 10 倍になった。`); // 10 倍より小さければ、いまの増え方のまま
    return text.join('');
  }
  return text.join('') + reactivityText(part);
}
let calm = null; // いまの「落ち着いている」が続いている初め
const isCalm = (state) => calm !== null && state.tick - calm >= 2000;
function hot(part) {
  const { from, to } = part;
  const h = heatOf(plant, to);
  const [p, before] = [share(h.power / plant.rated.power), share(heatOf(plant, from).power / plant.rated.power)];
  const b = parts(to);
  const out = [['タービンが使う熱', h.turbine], ['2 次系の弁が逃がす熱', h.dump]].filter(([, value]) => value > 0 && share(value / plant.rated.power)[1] > 0).map(([what, value]) => `${what} ${share(value / plant.rated.power)[0]}`).join(' と ');
  const warm = b.doppler === 0 && b.moderator === 0 ? '係数が 0 なので、温まっても反応度は動かない。' : `燃料は始めより ${P(to.fuel - plant.start.fuel)} ℃、水は ${P(to.water - plant.start.water)} ℃。制御棒 ${P(b.rods)}、ドップラー ${P(b.doppler)}、減速材 ${P(b.moderator)}、合計 ${P(b.total)} pcm。`;
  if (isCalm(to) && p[1] === before[1]) return [`熱出力は ${p[0]}で落ち着いている。${out}と釣り合っている。${warm}`];
  return [`熱出力は ${before[0]} → ${p[0]}（${p[1] > before[1] ? '上がった' : p[1] < before[1] ? '下がった' : '同じ'}）。`, warm];
}
const checked = { sections: 0, empty: 0, same: 0, settled: 0, calm: 0, lie: 0, moved: 0, mixed: 0 };
const watch = []; // 「落ち着いた」と書いた後の 10 分を見る
function tell(part) {
  const { from, to } = part;
  const stage = stageOf(to);
  const paragraphs = [];
  if (to.scram) paragraphs.push('（スクラムの後の文。いまのまま）');
  else if (stage === 'below') paragraphs.push(below(part));
  else if (stage === 'rising') paragraphs.push(rising(part));
  else {
    if (part.climb) paragraphs.push(rising(part));
    paragraphs.push(...hot(part));
  }
  if (part.reached && !to.scram) {
    const { rod, tick } = part.reached;
    const when = `${at(tick)}に、臨界に届いた（棒 ${(rod * 100).toFixed(1)}%、${X(part.reached)}）。`;
    paragraphs[0] = stage === 'below' ? `${when}その後、反応度が負に戻り、いまは臨界の手前。${paragraphs[0]}` : `${when}ここから先は、釣り合う量が無い。${paragraphs[0]}`;
  }
  if (part.isOperated) paragraphs.splice(1, 0, '（操作の文）');
  paragraphs.splice(3);
  if (paragraphs.some((text) => text.includes('ここから先は')) && stage === 'below') checked.lie += 1;
  const settledText = !to.scram && stage === 'below' && isSettled(plant, to);
  if (settledText) checked.settled += 1;
  if (!to.scram && stage === 'hot' && isCalm(to)) checked.calm += 1;
  if (settledText || (!to.scram && stage === 'hot' && isCalm(to))) watch.push({ tick: to.tick, neutron: to.neutron, ends: ops.find(([time]) => time * 200 >= to.tick)?.[0] ?? Infinity });
  checked.sections += 1;
  if (paragraphs.length === 0 || paragraphs.some((text) => /NaN|undefined|null|。。/.test(text))) checked.empty += 1;
  if (paragraphs.some((text) => text.includes('反応度は変わらない')) && digits(part.lowReactivity) !== digits(part.highReactivity)) checked.lie += 1;
  if (paragraphs.some((text) => /1\.00 倍へ向かう|0\.0 ℃、水は 0\.0 ℃ で/.test(text.replace('-0.0', '0.0')))) checked.same += 1;
  if (stageOf(from) !== stage) checked.mixed += 1;
  if (stage === 'hot' && part.climb && !to.scram && !/10 倍/.test(paragraphs[0])) checked.empty += 1;
  if (!quiet) console.log(`【${at(from.tick)} → ${at(to.tick)}】${stageOf(from)} → ${stage}\n  ${paragraphs.join('\n  ')}`);
}
let state = made.state;
const queue = [...ops];
const begin = (now) => ({ from: now, to: now, high: now, low: now, lowReactivity: pcm(rho(plant, now)), highReactivity: pcm(rho(plant, now)), lowRod: now.rod, highRod: now.rod, reached: null, isOperated: false, climb: null, open: stageOf(now) === 'rising' ? now : null });
let part = begin(state);
while (state.tick < seconds * 200) {
  if (queue.length > 0 && queue[0][0] * 200 <= state.tick) {
    if (state.tick > part.from.tick && !isJoined) tell(part);
    const change = queue.shift()[1];
    state = applyChange(state, change);
    calm = null;
    if (!quiet) console.log(`――― ${at(state.tick)} ${JSON.stringify(change)}`);
    part = isJoined ? { ...part, isOperated: true } : begin(state);
  }
  const next = advanceTick(plant, state);
  if (typeof next === 'string') { console.log(next); break; }
  const isReached = reached(plant, state, next.state);
  const before = state;
  state = next.state;
  const now = pcm(rho(plant, state));
  const stores = heatOf(plant, state).stores;
  calm = Math.abs(now) < 0.1 && stores.every((store) => Math.abs(store) < 0.5e6) ? (calm ?? state.tick) : null;
  for (const seen of watch) if (state.tick <= Math.min(seen.tick + 120000, seen.ends * 200) && Math.abs(state.neutron / seen.neutron - 1) > 0.011) { checked.moved += 1; seen.ends = 0; }
  if (stageOf(state) === 'rising') part.open ??= before.tick >= part.from.tick ? state : before;
  if (part.open) { part.climb = { from: part.open, to: state }; if (stageOf(state) !== 'rising') part.open = null; }
  part = { ...part, to: state, reached: isReached ? state : part.reached, lowRod: Math.min(part.lowRod, state.rod), highRod: Math.max(part.highRod, state.rod), high: state.neutron > part.high.neutron ? state : part.high, low: state.neutron < part.low.neutron ? state : part.low, lowReactivity: Math.min(part.lowReactivity, now), highReactivity: Math.max(part.highReactivity, now) };
  const stop = next.events.find(({ kind }) => kind === 'scram' || kind === 'range-end');
  if ((isReached && !isJoined) || stop || state.tick % (length * 200) === 0 || state.tick === seconds * 200) { tell(part); part = begin(state); }
  if (stop) { console.log(`${stop.kind} ${stop.reason} ${at(state.tick)}`); break; }
}
console.log(`${name} ${length} 秒ずつ${isJoined ? '（つないで）' : ''}: ${JSON.stringify(checked)}`);
