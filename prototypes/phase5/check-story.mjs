// 自動の調整の解説（設計書 9.9）の下書き。製品のエンジンで動かし、すべての刻みの値の列から、話題を選んで文にし、値と食い違わないかを調べる
// 使い方: node --import ./prototypes/phase1/hooks.mjs prototypes/phase5/check-story.mjs 場合 区間の秒数 [quiet] [run=つなぐ記録の数] [from=秒] [to=秒]
import { initialState, inspect, parsePlant, startSection } from '../../src/engine/index.ts';
import { applyChange } from '../../src/engine/state.ts';
import { SAMPLES } from '../../src/samples/index.ts';
import { clock, signed } from '../../src/text/format.ts';

const flat = { doppler: 0, moderator: 0 };
const H = 3600;
const CASES = {
  step: ['auto-step-1', {}, [], 1 * H],
  zero: ['auto-step-1', flat, [], 1 * H],
  small: ['auto-step-1', {}, [[10.5, { load: 0.99 }]], 600],
  cut: ['auto-step-1', {}, [[15, { rod: 'here' }], [60, { rod: null }], [120, { rod: 0.3 }], [180, { rod: null }]], 900],
  recut: ['auto-step-1', {}, [[52.8, { rod: 'here' }], [52.9, { rod: null }]], 300],
  late: ['auto-step-1', {}, [[5, { rod: 'here' }], [1800, { rod: null }]], 3000],
  back: ['auto-step-1', {}, [[1800, { load: 1 }]], 3600],
  over: ['auto-step-1', flat, [[20, { load: 0.7 }], [21, { load: 0.99 }]], 120],
  scram: ['auto-step-1', {}, [[14, { scram: true }]], 120],
  trip: ['auto-step-1', {}, [[14, { pump: false }]], 120],
  weak: ['auto-step-1', { moderator: 0 }, [], 1800],
  night: ['auto-night-1', {}, [], 24 * H],
  dilute: ['auto-night-1', {}, [[3 * H, { boron: 740 }]], 24 * H],
  thin: ['auto-night-1', {}, [[5, { load: 1 }], [10.5, { load: 1, boron: 1 }]], 10 * H],
  hand: ['auto-night-1', {}, [[5, { rod: 'here' }]], 24 * H],
};
const [name, length, ...flags] = [process.argv[2], Number(process.argv[3]), ...process.argv.slice(4)];
const flag = (key, usual) => Number(flags.find((each) => each.startsWith(`${key}=`))?.split('=')[1] ?? usual);
const [quiet, joined, showFrom, showTo] = [flags.includes('quiet'), flag('run', 1), flag('from', 0), flag('to', Infinity)];
const [id, core, ops, seconds] = CASES[name];
const { plant } = parsePlant({ ...SAMPLES[id], core: { ...SAMPLES[id].core, ...core } });
const { ticksPerSecond: tps, rodControl: rule } = plant;

const near = (value, n = 1) => Number(value.toFixed(n)) || 0;
const pcm = (rho) => near(rho * 1e5);
const P = (rho) => signed(rho * 1e5, 1);
const at = (tick) => clock(tick / tps, { hour: '時間', minute: '分', second: '秒' });
const [pos, deg, gap] = [(rod) => `${near(rod * 100).toFixed(1)}%`, (kelvins) => `${near(kelvins - 273.15).toFixed(1)} ℃`, (kelvins, n = 2) => `${signed(kelvins, n)} ℃`];
const wayName = (way) => (way > 0 ? '入れ' : '抜い');

const [tally, faults, examples] = [{}, {}, {}];
const count = (key, told) => {
  tally[key] = (tally[key] ?? 0) + 1;
  if (told && (examples[key] ??= []).length < 2) examples[key].push(told);
};
const fault = (key, note) => (faults[key] ??= []).push(note);

/** 区間の、自動の調整の動き。値の列を、初めから見る */
function movesIn(parts) {
  const sum = { 1: { error: 0, lead: 0 }, '-1': { error: 0, lead: 0 } };
  const best = { 1: {}, '-1': {} };
  let [turns, last, stopped, lack, low, high, moving] = [0, 0, null, { size: 0, tick: null }, Infinity, -Infinity, false];
  for (const glances of parts) glances.forEach((now, i) => {
    [low, high] = [Math.min(low, now.rod), Math.max(high, now.rod)];
    if (now.rodControl.lack > lack.size) lack = { size: now.rodControl.lack, tick: now.tick };
    if (i === 0) return;
    const past = glances[i - 1];
    const { isAuto, error, lead, mismatch, usual, way: drive, stuck } = past.rodControl;
    if (!isAuto) return;
    const step = now.rod - past.rod;
    if (step !== 0) {
      const way = Math.sign(step);
      if (way !== drive) fault('棒が、向きと逆に動いた', at(now.tick));
      const why = error * way >= lead * way ? 'error' : 'lead';
      sum[way][why] += Math.abs(step);
      const size = Math.abs(why === 'error' ? error : lead);
      if (!(best[way][why]?.size >= size)) best[way][why] = { size, tick: past.tick, error, mismatch, usual };
      if (last !== 0 && last !== way) turns += 1;
      last = way;
    }
    if (step === 0 && stuck === null) return void (moving = false);
    moving = true;
    const { way, stuck: end } = now.rodControl;
    stopped = now.rod === 0 || now.rod === 1 ? 'end' : now.rodControl.isAuto && way === 0 && end === null ? 'below' : null;
  });
  return { sum, best, turns, stopped, lack, low, high, isGoing: moving && stopped === null };
}
const total = (sum) => sum.error + sum.lead;

function whyText(way, sum, best) {
  const { error: warm, lead } = sum;
  const texts = {
    error: () => { const { error, tick } = best.error; if (Math.sign(near(error)) !== way) fault('温度のわけと、差の向き', `${at(tick)} ${error}`); return [`水が目標より ${Math.abs(near(error)).toFixed(1)} ℃ ${way > 0 ? '熱' : '冷た'}`, tick]; },
    lead: () => { const { mismatch, usual, tick } = best.lead; const [a, b] = [near(mismatch * 100), near(usual * 100)]; if (Math.sign(a - b) !== way) fault('食い違いのわけと、差の向き', `${at(tick)} ${a} ${b}`); return [`核分裂の出力と負荷の差（${signed(a, 1)} ポイント）が、少し前までをならした差（${signed(b, 1)} ポイント）より、出力の${way > 0 ? '多い' : '少ない'}ほうにあ`, tick]; },
  };
  const order = warm >= lead ? ['error', 'lead'] : ['lead', 'error'];
  const isBoth = Math.min(warm, lead) * 3 >= Math.max(warm, lead);
  const [main, other] = order.map((key, i) => (i === 0 || isBoth ? texts[key]() : null));
  const past = (key) => (key === 'error' ? 'かった' : 'った');
  count(isBoth ? 'わけ: 両方' : `わけ: ${order[0]}`);
  if (!isBoth) return `${wayName(way)}たのは、おもに、${main[0]}${past(order[0])}ためです（${at(main[1])}）。`;
  return `${wayName(way)}たのは、${main[0]}${past(order[0])}こと（${at(main[1])}）と、${other[0]}${past(order[1])}こと（${at(other[1])}）のためです。`;
}
function stillText({ error, lead, total: whole, way, stuck }, hasDigest) {
  const parts = near(lead, 2) === 0 ? `温度と目標の差は ${gap(error)}` : `温度と目標の差 ${gap(error)} と、食い違いの分 ${gap(lead)} の合計は ${gap(whole)}`;
  if (stuck !== null) fault('端にいるのに、動かないわけ', '');
  if (way !== 0) {
    if (hasDigest && Math.abs(whole) < rule.start) fault('届いていないのに、これから動かす', `${whole}`);
    count('動かないわけ: これから');
    return `${parts} で、動かし始める ${rule.start.toFixed(2)} ℃ に届いたので、これから${wayName(way) === '入れ' ? '入れ' : '抜き'}ます。`;
  }
  if (Math.abs(whole) >= rule.start) fault('届いているのに、動かない', `${whole}`);
  const isNear = near(Math.abs(whole), 2) >= rule.start;
  count(`動かないわけ: ${isNear ? 'すぐ手前' : near(lead, 2) === 0 ? '差だけ' : '差と食い違い'}`);
  return `${parts} で、動かし始める ${rule.start.toFixed(2)} ℃ ${isNear ? 'の、すぐ手前です' : 'に届いていません'}。`;
}
function reactivityText(a, b, isHanded) {
  const change = (part) => b.reactivity[part] - a.reactivity[part];
  const names = { rods: '制御棒', doppler: 'ドップラー', moderator: '減速材', xenon: 'キセノン', boron: 'ホウ素' };
  const rods = change('rods');
  if (pcm(rods) === 0) return count('反応度: 書かない'), '';
  const others = ['doppler', 'moderator', 'xenon', 'boron'].filter((part) => pcm(change(part)) !== 0).sort((x, y) => Math.abs(change(y)) - Math.abs(change(x)));
  const hand = isHanded ? '（手で動かした分も含みます）' : '';
  if (others.length === 0) return count('反応度: 棒だけ'), `反応度も、制御棒の分${hand}だけ、${P(rods)} pcm 動きました。`;
  const [shown, rest] = [others.slice(0, 2), others.slice(2).reduce((all, part) => all + change(part), 0)];
  const whole = b.reactivity.total - a.reactivity.total;
  const list = ['rods', ...shown].map((part) => `${names[part]}${part === 'rods' ? hand : ''} ${P(change(part))}`).join('、') + (pcm(rest) === 0 ? '' : `、ほかに ${P(rest)}`);
  const written = [rods, ...shown.map(change), rest].reduce((all, value) => all + pcm(value), 0);
  if (Math.abs(near(written - pcm(whole))) > 0.2) fault('並べた数の和', `${list} / ${P(whole)}`);
  const isCancelled = Math.abs(whole) * 10 < Math.max(...['rods', ...others].map((part) => Math.abs(change(part))));
  const isAgainst = ['xenon', 'boron'].includes(others[0]) && change(others[0]) * rods < 0;
  count(`反応度: ${isCancelled ? '打ち消し合った' : isAgainst ? '差し引き、逆向き' : '差し引き'}`);
  if (isCancelled) return `反応度は、${list} pcm が打ち消し合い、合わせて ${P(whole)} pcm でした。`;
  return `反応度は、${list} pcm で、差し引き ${P(whole)} pcm 動きました。${isAgainst ? `${names[others[0]]}と制御棒の分は、打ち消し合う向きです。` : ''}`;
}
function rodsText(parts, moves, happened, state) {
  const { sum, best, turns, stopped, low, high, isGoing } = moves;
  const [a, b] = [parts[0][0], parts.at(-1).at(-1)];
  const [into, out] = [total(sum[1]), total(sum[-1])];
  const isScrammed = state.scram !== null;
  const isHanded = happened.some(({ change }) => change?.rod !== undefined || change?.scram) || isScrammed;
  const [p, q] = [pos(a.rod), pos(b.rod)];
  const way = into >= out ? 1 : -1;
  const texts = [];
  const points = (value) => (near(value * 100) === 0 ? 'わずかに' : `${near(value * 100).toFixed(1)} ポイント`);
  if (isHanded) {
    count('位置: 量で');
    texts.push(`自動の調整は、制御棒を${turns === 0 ? `、${points(into + out)}${wayName(way)}ました` : `、${points(into)}入れ、${points(out)}抜きました（向きを ${turns} 回変えました）`}。`);
  } else if (turns === 0) {
    count(p === q ? '位置: わずかに' : '位置: 前と後');
    texts.push(p === q ? `自動の調整が、制御棒を、わずかに${wayName(way)}ました（${q}）。` : `自動の調整が、制御棒を ${p} から ${q} まで${wayName(way)}ました。`);
  } else {
    const far = turns === 1 ? (into > 0 && a.rod < high && high > b.rod && pos(high) !== p && pos(high) !== q ? high : pos(low) !== p && pos(low) !== q && low < Math.min(a.rod, b.rod) ? low : null) : null;
    if (far !== null) {
      count('位置: 折り返し');
      const first = far === high ? 1 : -1;
      texts.push(`自動の調整が、制御棒を ${p} から ${pos(far)} まで${wayName(first)}た後、${q} まで${wayName(-first)}ました。`);
    } else {
      count(p === q ? '位置: 同じ所に戻った' : '位置: 何度も');
      const range = pos(low) !== [p, q].sort()[0] || pos(high) !== [p, q].sort()[1] ? `この間、${pos(low)} から ${pos(high)} の間を動いています。` : '';
      texts.push(p === q ? `自動の調整は、向きを ${turns} 回変えて、制御棒を、同じ位置（${q}）に戻しました。${range}` : `自動の調整が、制御棒を ${p} から ${q} に動かしました。途中で、向きを ${turns} 回変えています。${range}`);
    }
  }
  texts.push(whyText(way, sum[way], best[way]));
  const goals = [a.rodControl.goal, b.rodControl.goal];
  if (sum[way].error * 3 >= sum[way].lead && deg(goals[0]) !== deg(goals[1])) texts.push(`負荷に合わせて、目標は ${deg(goals[0])} から ${deg(goals[1])} に${goals[1] > goals[0] ? '上' : '下'}がりました。`);
  const limits = happened.filter(({ kind }) => kind === 'rod-limit');
  const last = limits.at(-1);
  const edge = (end) => (end === 'out' ? '抜きき' : '入れき');
  const { isAuto, stuck, way: next, total: whole } = b.rodControl;
  const kind = isScrammed ? 'スクラム' : !isAuto ? '手動' : stuck !== null ? '端で止まっている' : next !== 0 ? (isGoing ? 'いまも' : 'また動かす') : stopped === 'end' ? '端で止まった' : stopped === null ? '入れ直した後は動かない' : '下回った';
  count(`終わり: ${kind}`, `${at(a.tick)} → ${at(b.tick)}`);
  if (last && kind !== '端で止まっている' && kind !== '端で止まった') texts.push(`${at(last.tick)}に、制御棒を${edge(last.end)}りました。`);
  if (kind === '手動') texts.push('その後、自動の調整を切りました。');
  if (kind === '端で止まっている' && !last) fault('端で止まっているのに、着いた時刻が無い', at(b.tick));
  if (kind === '端で止まっている' && last) texts.push(`${at(last.tick)}に${edge(last.end)}り、そこで止まりました。`);
  if (kind === 'いまも') texts.push(`いまも${wayName(next)}ています。`);
  if (kind === 'また動かす') texts.push(`いったん止まり、いまは、また${next > 0 ? '入れ' : '抜き'}始めるところです。`);
  if (kind === '端で止まった') texts.push(`${last ? `${at(last.tick)}に` : ''}${edge(b.rod === 0 ? 'out' : 'in')}った所で止まりました。`);
  if (kind === '入れ直した後は動かない') texts.push('切った所で止まり、入れ直した後は、まだ動かしていません。');
  if (kind === '下回った') texts.push(`温度と目標の差と、食い違いの分の合計が ${rule.stop.toFixed(2)} ℃ を下回った所で止まりました。いまは ${gap(whole)} で、動かし始める ${rule.start.toFixed(2)} ℃ ${near(Math.abs(whole), 2) >= rule.start ? 'の、すぐ手前です' : 'に届いていません'}。`);
  if (!isScrammed) texts.push(reactivityText(a, b, isHanded));
  return texts.join('');
}
function stuckText({ rodControl: { stuck, error, lack }, reactivity }, { water }, most) {
  const texts = [];
  if (stuck !== null) {
    count('もう動かせない');
    const { moderator, xenon, boron } = reactivity;
    texts.push(`制御棒は${stuck === 'out' ? '抜ききっていて、これ以上は、反応度を足せません' : '入れきっていて、これ以上は、反応度を引けません'}。水は、目標より ${Math.abs(near(error)).toFixed(1)} ℃ ${error > 0 ? '高' : '低'}い ${deg(water)} です。`);
    if (Math.sign(near(error)) !== (stuck === 'out' ? -1 : 1)) count('もう動かせない: 差の向きが、逆か 0', at(b_tick));
    if (pcm(moderator) !== 0) texts.push(`水が、始めより${moderator > 0 ? '冷えた' : '温まった'}分だけで、反応度は ${P(moderator)} pcm 動いています。`);
    const slow = [['キセノン', xenon], ['ホウ素', boron]].filter(([, value]) => pcm(value) !== 0);
    if (slow.length > 0) texts.push(`${slow.map(([part, value]) => `${part}は ${P(value)} pcm`).join('、')}です。`);
  }
  if (near(most.size * 100) > 0) {
    count('足りない');
    const now = near(lack * 100);
    texts.push(`蒸気の圧力が下がり、タービンの弁を全開にしても、使える熱が、負荷に届き${now > 0 ? 'ません' : 'ませんでした'}。足りないのは、最大で定格の ${near(most.size * 100).toFixed(1)}%（${at(most.tick)}）${now > 0 ? `、いまは ${now.toFixed(1)}%` : ''}です。${now > 0 ? '' : 'いまは、足りています。'}`);
  }
  return texts.join('');
}
let b_tick = 0;

/** 1 つの解説。`parts` は、区間ごとの、すべての刻みの値 */
function tell(before, parts, happened, state) {
  const [a, b] = [parts[0][0], parts.at(-1).at(-1)];
  b_tick = b.tick;
  const all = parts.flat();
  const moves = movesIn(parts);
  const { isAuto, stuck, way } = b.rodControl;
  const isMoved = total(moves.sum[1]) + total(moves.sum[-1]) > 0;
  const walked = parts.reduce((sum, glances) => sum + glances.slice(1).reduce((all, now, i) => all + (glances[i].rodControl.isAuto ? Math.abs(now.rod - glances[i].rod) : 0), 0), 0);
  if (Math.abs(walked - total(moves.sum[1]) - total(moves.sum[-1])) > 1e-9) fault('量の和', at(b.tick));
  const topics = [];
  const changes = happened.filter(({ change }) => change);
  if (changes.length > 0) topics.push(`操作: ${changes.map(({ change }) => JSON.stringify(change)).join()}`);
  if (state.scram !== null) {
    if (happened.some(({ kind }) => kind === 'scram')) topics.push('スクラム');
    if (isMoved) topics.push(rodsText(parts, moves, happened, state));
    topics.push('（止まった後）');
  } else {
    if (isMoved) topics.push(rodsText(parts, moves, happened, state));
    const held = stuckText(b, state, moves.lack);
    const isLate = held !== '' && stuck === null && topics.length >= 3;
    if (held !== '') topics.push(held);
    const powers = all.map(({ power }) => near((power / plant.rated.power) * 100));
    const [from, to, most, least] = [powers[0], powers.at(-1), powers.reduce((x, y) => Math.max(x, y)), powers.reduce((x, y) => Math.min(x, y))];
    const isBent = most > Math.max(from, to) || least < Math.min(from, to);
    topics.push(`（熱出力 ${from} → ${to}${isBent ? '、途中に山か谷' : ''}）`, ...(isBent ? ['（その後）'] : []));
    if (!isMoved && isAuto && stuck === null) topics.push(stillText(b.rodControl, true));
    if (isLate) count('足りないが、3 つに入らない');
  }
  const goal = state.controls.load;
  if (state.scram === null && state.load !== goal) {
    count('負荷が動いている途中');
    topics.push(`〔負荷は ${near(goal * 100)}% へ${goal > state.load ? '上' : '下'}がる途中で、いま ${near(state.load * 100).toFixed(1)}%。着くまで ${at((Math.abs(goal - state.load) / plant.secondary.loadRate) * tps)}〕`);
  }
  count('区間');
  if (isMoved) count('動いた');
  if (topics.some((each) => /undefined|NaN|null/.test(each))) fault('値の抜けた文', topics.join('\n'));
  const lost = topics.slice(3).filter((each) => /^自動の調整/.test(each));
  if (lost.length > 0) fault('棒の動きが、3 つに入らない', at(b.tick));
  if (!quiet && b.tick > showFrom * tps && b.tick <= showTo * tps) console.log(`■ ${at(before.tick)} → ${at(b.tick)}\n${topics.map((each) => `  ・${each}`).join('\n')}`);
}

const queue = ops.map(([time, change]) => [Math.round(time * tps), change]);
let state = initialState(plant);
let kept = { before: state, parts: [], happened: [], records: 0 };
const flush = () => {
  if (kept.parts.length > 0) tell(kept.before, kept.parts, kept.happened, state);
  kept = { before: state, parts: [], happened: [], records: 0 };
};
while (state.tick < seconds * tps) {
  if (joined === 1 || kept.records >= joined) flush();
  while (queue.length > 0 && queue[0][0] <= state.tick) {
    const change = queue.shift()[1];
    const made = change.rod === 'here' ? { rod: state.rod } : change;
    state = applyChange(state, made);
    if (joined > 1) kept.happened.push({ kind: 'control', change: made });
    else kept = { ...kept, before: state };
  }
  const glances = [];
  const until = queue[0]?.[0] ?? Infinity;
  const run = startSection(plant, state, length, { onTick: (glance) => void glances.push(glance), onState: (seen) => void (state = seen) });
  let result = null;
  while (result === null) result = run.next(until - (glances.at(-1)?.tick ?? state.tick) < length * tps ? Math.max(1, until - (glances.at(-1)?.tick ?? state.tick)) : undefined) ?? ((glances.at(-1).tick >= until) ? 'cut' : null);
  if (result !== 'cut' && result.kind !== 'advanced') { console.log(result); break; }
  if (result !== 'cut') state = result.state;
  if (glances.length > 1 && state.tick === glances.at(-1).tick) kept.parts.push(glances);
  else if (glances.length > 1) { console.log('刻みが合わない', state.tick, glances.at(-1).tick); break; }
  if (result !== 'cut') kept.happened.push(...result.events.map((event) => (event.kind === 'scheduled' ? event : { ...event, change: undefined })));
  kept.records += 1;
  if (inspect(plant, state).end !== null) break;
}
flush();
console.log(`${process.argv.slice(2).join(' ')}: ${JSON.stringify(tally)}`);
for (const [key, notes] of Object.entries(faults)) console.log(`  誤り ${key}: ${notes.length} 件 ${notes.slice(0, 3).join(' / ')}`);
if (quiet) for (const [key, told] of Object.entries(examples)) console.log(`  ${key}: ${told.join('、')}`);
