// 解説の書き方（設計書 9.9、付録 H.8）を、区間の長さを変えて、すべての刻みと比べる: わけの文と添える値、終わり方、反応度
// 使い方: … check-said.mjs step|zero|night|dilute|off（off は step の途中で切り、入れ直す）、または check-said.mjs random 種の初め 種の終わり（でたらめな操作）
import { advanceTick, applyChange, build, currentReactivity, DROP, goalOf, heatFlows, HOUR, initialState, nightOps, randomOf, signalOf, wayOf } from './model.mjs';
const [kind, first = 1, last = first] = process.argv.slice(2);
const LENGTHS = [1, 10, 60, 600, 3600];
const written = (value) => Number(value.toFixed(1)) + 0;
const [tally, examples] = [{}, {}];
let nearest = Infinity; // 食い違いの文に添える 2 つの値の、いちばん近い所（ポイント）
function count(length, key, note) {
  (tally[key] ??= {})[length] = (tally[key][length] ?? 0) + 1;
  if (note && (examples[key] ??= []).length < 3) examples[key].push(`${length} 秒 ${note}`);
}
/** 区間の要約。1 刻みぶんから作り、つなげていく。`best` は、わけと向きごとの、いちばん効いた刻み */
const empty = () => ({ sum: { error: { 1: 0, '-1': 0 }, lead: { 1: 0, '-1': 0 } }, best: { error: {}, lead: {} }, isTouched: false, stopped: null, lack: 0 });
function digestOf(plant, past, now) {
  const one = empty();
  const step = now.rod - past.rod;
  const isAuto = past.controls.rod === null && !past.scram;
  if (isAuto && step !== 0) {
    const { error, lead } = signalOf(plant, past);
    const way = Math.sign(step);
    const why = error * way >= lead * way ? 'error' : 'lead';
    one.sum[why][way] = Math.abs(step);
    one.best[why][way] = { size: Math.abs(why === 'error' ? error : lead), at: past.tick, error, mismatch: past.neutron - past.load, usual: past.rodControl.usual };
    [one.isTouched, one.stopped] = [true, now.rod === 0 || now.rod === 1 ? 'end' : null];
  } else if (isAuto && past.rodControl.way !== 0 && now.rodControl.way === 0) [one.isTouched, one.stopped] = [true, past.rod === 0 || past.rod === 1 ? 'end' : 'below'];
  one.lack = Math.max(0, now.load - heatFlows(plant, now, now.load).turbine / plant.rated.power);
  return one;
}
function join(a, b) {
  const both = empty();
  for (const why of ['error', 'lead']) for (const way of [1, -1]) {
    both.sum[why][way] = a.sum[why][way] + b.sum[why][way];
    const [x, y] = [a.best[why][way], b.best[why][way]];
    both.best[why][way] = !x || (y && y.size > x.size) ? y : x;
  }
  return { ...both, isTouched: a.isTouched || b.isTouched, stopped: b.isTouched ? b.stopped : a.stopped, lack: Math.max(a.lack, b.lack) };
}
function judge(plant, length, from, now, { sum, best, stopped, lack }, isHanded) {
  const { ticksPerSecond } = plant;
  const name = `${(from.tick / ticksPerSecond).toFixed(0)}〜${(now.tick / ticksPerSecond).toFixed(0)}:`;
  count(length, '区間');
  if (lack >= 0.0005) count(length, '足りない');
  const [into, out] = [1, -1].map((way) => sum.error[way] + sum.lead[way]);
  const { total } = signalOf(plant, now);
  const isAuto = now.controls.rod === null && !now.scram;
  const next = isAuto ? wayOf(plant, total, now.rodControl.way) : 0;
  const isStuck = next !== 0 && now.rod === (next > 0 ? 1 : 0);
  if (into + out === 0) return count(length, isStuck ? '動かない: 端のまま' : next !== 0 ? '動かない: これから' : '動かない: ほか');
  count(length, '動いた');
  // わけ。多かった向きの、量の多いほう。少ないほうが 3 分の 1 以上なら、両方
  const way = into >= out ? 1 : -1;
  const [byError, byLead] = [sum.error[way], sum.lead[way]];
  if (byError >= byLead || byError * 3 >= byLead) {
    count(length, 'わけ: 温度');
    if (Math.sign(written(best.error[way].error)) !== way) count(length, '誤り: 温度の文と、添えた差', `${name} ${best.error[way].error}`);
    if ([from, now].every((state) => Math.sign(written(state.water - goalOf(plant, state.load))) !== way)) count(length, '参考: 前と後の差だと、向きが合わない');
  }
  if (byLead > byError || byLead * 3 >= byError) {
    const { mismatch, usual, at } = best.lead[way];
    count(length, 'わけ: 食い違い', `${name} ${(at / ticksPerSecond).toFixed(2)} 秒に 差 ${written(mismatch * 100)} ならした ${written(usual * 100)}`);
    nearest = Math.min(nearest, Math.abs(mismatch - usual) * 100);
    if (Math.sign(written(mismatch * 100) - written(usual * 100)) !== way) count(length, '誤り: 食い違いの文と、添えた 2 つの値', `${name} ${mismatch} ${usual}`);
    if (Math.sign(written((now.neutron - now.load) * 100) - written((from.neutron - from.load) * 100)) !== way) count(length, '参考: 0.78 の文（差が動いた向き）だと、合わない');
  }
  // 終わり方（9.9 の表を、上から順に）
  const isOff = isAuto && next === 0 && stopped === null && now.rodControl.way === 0; // 動いている途中で切り、入れ直した後は動いていない
  const end = now.scram ? 'スクラム' : !isAuto ? '手動' : isStuck ? '端で止まり、まだ動かそうとしている' : next !== 0 ? 'いまも動かしている' : stopped === 'end' ? '端で止まり、もう動かそうとしていない' : isOff ? '切って止まり、入れ直した後は動いていない' : '下回って止まった';
  count(length, `終わり: ${end}`);
  if (isOff && !isHanded) count(length, '誤り: 操作が無いのに、切ったことになる', name);
  if (end === '下回って止まった' && Math.abs(total) >= plant.rodControl.stop) count(length, '参考: いまの合計は 0.56 ℃ 以上（止まった所の話と分ける）');
  if (now.scram) return;
  // 位置と、反応度
  if (!isHanded && written(from.rod * 100) === written(now.rod * 100)) count(length, into > 0 && out > 0 ? '同じ位置に戻った' : 'わずかに動いた');
  const [a, b] = [currentReactivity(plant, from), currentReactivity(plant, now)];
  const change = (key) => (b[key] - a[key]) * 1e5;
  const others = Object.keys(b).filter((key) => key !== 'rods').sort((x, y) => Math.abs(change(y)) - Math.abs(change(x)));
  const all = ['rods', ...others].map(change);
  const whole = all.reduce((total, value) => total + value, 0);
  if (written(all[0]) === 0) return count(length, '反応度: 書かない（棒の分が 0）');
  if (others.every((key) => written(change(key)) === 0)) return count(length, '反応度: 棒の分だけ');
  count(length, Math.abs(whole) * 10 < Math.max(...all.map(Math.abs)) ? '反応度: 打ち消し合った' : '反応度: 差し引き');
  const shown = [...all.slice(0, 3), all.slice(3).reduce((total, value) => total + value, 0)];
  const gap = written(Math.abs(shown.reduce((total, value) => total + written(value), 0) - written(whole)));
  if (gap > 0) count(length, `参考: 並べた数の和が、合計と ${gap} 違う`);
  if ((others[0] === 'xenon' || others[0] === 'boron') && Math.sign(all[1]) !== Math.sign(all[0])) count(length, `反応度: ${all[0] > 0 ? '抜いた' : '入れた'}分と、キセノンかホウ素が、打ち消し合う向き`);
}
function play(plant, start, ops, seconds) {
  const { ticksPerSecond } = plant;
  const [queue, open] = [[...ops], {}];
  let state = start;
  while (state.tick < seconds * ticksPerSecond) {
    while (queue.length > 0 && Math.round(queue[0][0] * ticksPerSecond) <= state.tick) {
      const [, change] = queue.shift();
      if ('rod' in change || change.scram) for (const one of Object.values(open)) one.isHanded = true;
      state = applyChange(state, change.rod === 'here' ? { rod: state.rod } : change);
    }
    const next = advanceTick(plant, state);
    if (typeof next === 'string') return;
    const past = state;
    state = next.state;
    const one = digestOf(plant, past, state);
    for (const length of LENGTHS) {
      const now = (open[length] ??= { from: past, digest: empty(), isHanded: false });
      now.digest = join(now.digest, one);
      if (state.tick % (length * ticksPerSecond) !== 0) continue;
      judge(plant, length, now.from, state, now.digest, now.isHanded);
      delete open[length];
    }
    if (next.events.some((event) => event.kind === 'range-end')) return;
  }
}
if (kind === 'random') for (let seed = Number(first); seed <= Number(last); seed += 1) {
  const R = randomOf(seed * 104729);
  const pick = (list) => list[Math.floor(R() * list.length)];
  const [night, zero] = [R() < 0.5, R() < 0.25];
  const plant = build({ night, tps: night ? 10 : 200, auto: false, changes: [['core.doppler', zero ? 0 : -R() * 5], ['core.moderator', zero ? 0 : -R() * 40]] });
  const ops = [];
  let time = 1;
  for (let i = 0; i < 12; i += 1) {
    ops.push([time, pick([() => ({ rod: null }), () => ({ rod: null }), () => ({ rod: 'here' }), () => ({ rod: R() }), () => ({ load: 0.15 + R() * 0.85 }), () => ({ load: pick([0.15, 0.5, 1]) }), () => (night ? { boron: pick([1, 700, 740, 800, 2000]) } : { load: 0.5 }), () => (R() < 0.1 ? { scram: true } : { rod: null })])()]);
    time += pick(night ? [7, 100, 3600, 14400] : [3, 11, 60, 300, 900]);
  }
  play(plant, initialState(plant, R() < 0.8), ops, time + 600);
} else {
  const night = kind === 'night' || kind === 'dilute';
  const plant = build({ night, tps: night ? 10 : 200, changes: kind === 'zero' ? [['core.doppler', 0], ['core.moderator', 0]] : [] });
  play(plant, initialState(plant), night ? nightOps({ boron: kind === 'dilute' ? 740 : null }) : [...DROP, ...(kind === 'off' ? [[52.8, { rod: 'here' }], [52.9, { rod: null }]] : [])], night ? 24 * HOUR : HOUR);
}
console.log(`${process.argv.slice(2).join(' ')}（1 秒 / 10 秒 / 1 分 / 10 分 / 1 時間 の区間の件数。添えた 2 つの値の、いちばん近い所 ${nearest.toFixed(3)} ポイント）`);
for (const [key, one] of Object.entries(tally)) console.log(`  ${key}: ${LENGTHS.map((length) => one[length] ?? 0).join(' / ')}${examples[key] ? `  ${examples[key].join('、')}` : ''}`);
