// 解説の選び方を確かめる（設計書 5.9、付録 D.1）。使い方: node --import ./hooks.mjs check-story.mjs 決めた場合 [長さ（秒）] | でたらめ [乱数の種] | 例
import { initialState, inspect, withControls } from '../../src/engine/index.ts';
import { rangeEnd } from '../../src/engine/state.ts';
import { advanceTick } from '../../src/engine/tick.ts';
import { digest, join, leg, pickStory, sentences, stores, written } from './story.mjs';
import { plantOf, section } from './trace.mjs';

const [mode = '決めた場合', option] = process.argv.slice(2);
const zero = (j) => Object.assign(j.core, { doppler: 0, moderator: 0 });
const CASES = [['定格運転', 'steady-1'], ['抜く', 'rod-out-1'], ['負荷 90%', 'load-drop-1'], ['ポンプ停止', 'pump-stop-1'], ['抜く・係数 0', 'rod-out-1', zero], ['負荷 10%', 'load-drop-1', (j) => (j.schedule[0].set.load = 10)], ['棒を入れる', 'rod-out-1', (j) => (j.schedule[0].set.rod = 30)], ['負荷 50% に', 'load-drop-1', (j) => (j.schedule[0].set.load = 50)]];
const count = { 区間: 0, 落ち着いている: 0, 止まった後: 0, 理由: {} };
const wrong = {};
const note = (what, where) => { (wrong[what] ??= []).push(where); };
const worst = { power: 0, water: 0 };

/** 1 区間を進め、選んだ話題を、すべての刻みの値と、別に比べる。`calm` は、前の記録からの引き継ぎ */
function tell(plant, from, length, calm, where) {
  const due = plant.schedule[from.applied];
  const seen = digest(plant, due && due.tick <= from.tick ? null : calm);
  const all = [];
  const result = section(plant, from, length, (s, edge) => {
    const r = inspect(plant, s);
    all.push([s.tick, r.power / 3e7, r.reactivity.total * 1e5]);
    seen.tick(s);
    if (edge || s.tick % 20 === 0) seen.mark(s);
  });
  if (!result) return null;
  const { state } = result;
  const story = pickStory(plant, state, seen.value);
  const text = sentences(story);
  const here = `${where} ${all[0][0] / 200} → ${state.tick / 200}: ${text}`;
  count.区間 += 1;
  if (/NaN|undefined|: MW|:  /.test(text)) note('空の文', here);
  if (story.stopped) {
    count.止まった後 += 1;
    if (/（0\.0%）|行き先: *MW/.test(text)) note('空の文', here);
    return { state, seen: seen.value, text, story };
  }
  const highest = Math.max(...all.map(([, p]) => p));
  const lowest = Math.min(...all.map(([, p]) => p));
  if (story.turn && written(story.turn.at.power) !== written(story.turn.kind === 'peak' ? highest : lowest)) note('最大と最小', here);
  if (!story.turn && (written(highest) > Math.max(written(all[0][1]), written(all.at(-1)[1])) || written(lowest) < Math.min(written(all[0][1]), written(all.at(-1)[1])))) note('山を書かない', here);
  for (const l of story.legs) {
    count.理由[l.reason] = (count.理由[l.reason] ?? 0) + 1;
    const inside = all.filter(([t]) => t >= l.from.tick && t <= l.to.tick);
    const [a, b] = [inside[0], inside.at(-1)];
    if (Math.sign(written(b[1]) - written(a[1])) !== l.move) note('上がり下がり', here);
    if (l.reason === 'sign' && inside.some(([, , rho]) => written(rho) * l.move < 0)) note('符号', here);
    if (l.reason !== 'facts' && inside.some(([, p]) => written(p) > Math.max(written(a[1]), written(b[1])) || written(p) < Math.min(written(a[1]), written(b[1])))) note('もう 1 つの山', here);
    if (l.main && Math.sign(l.main[1]) !== Math.sign(written(b[2]) - written(a[2]))) note('内訳の向き', here);
  }
  if (story.balanced) {
    count.落ち着いている += 1;
    // 操作をしなければ、その後の 60 秒で動かないか
    const next = plant.schedule[state.applied];
    if ((!next || next.tick >= state.tick + 12_000) && (length >= 1 || state.tick % 200 === 0)) {
      let later = state;
      for (let i = 1; i <= 12_000; i += 1) {
        later = advanceTick(plant, later).state;
        if (i % 2000 !== 0) continue;
        const [power, water] = [Math.abs(inspect(plant, later).power - inspect(plant, state).power) / 3e7, Math.abs(later.water - state.water)];
        [worst.power, worst.water] = [Math.max(worst.power, power), Math.max(worst.water, water)];
        if (power >= 0.05 || water >= 0.05) note('落ち着いているが早い', `${here} ${power.toFixed(3)} ${water.toFixed(3)}`);
      }
    }
  }
  return { state, seen: seen.value, text, story };
}

if (mode === '決めた場合') {
  for (const length of option ? [Number(option)] : [0.1, 1, 60, 600]) for (const [name, id, change] of CASES) {
    const plant = plantOf(id, change);
    let [state, calm] = [initialState(plant), -Infinity];
    while (state.tick < (length < 1 ? 120 : length < 60 ? 400 : 3600) * 200 && !rangeEnd(plant, state)) {
      const told = tell(plant, state, length, calm, name);
      [state, calm] = [told.state, told.seen.calm];
    }
  }
} else if (mode === 'でたらめ') {
  let seed = Number(option ?? 1) * 7919;
  const R = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  const pick = (list) => list[Math.floor(R() * list.length)];
  const until = Date.now() + 45_000;
  let joined = 0;
  while (Date.now() < until) {
    const plant = plantOf('steady-1', (j) => { if (R() < 0.2) j.core.doppler = 0; if (R() < 0.2) j.core.moderator = 0; if (R() < 0.2) j.core.decayHeat = false; if (R() < 0.5) j.start.autoScram = false; });
    const small = R() < 0.5;
    let [state, calm, before, log] = [initialState(plant), -Infinity, null, []];
    for (let i = 0; i < 40 && !rangeEnd(plant, state); i += 1) {
      if (R() < (i < 15 ? 0.45 : 0.05)) {
        const change = small ? pick([{ rod: 0.2 + Math.round((R() - 0.5) * 8) / 200 }, { load: 1 - Math.round(R() * 8) / 100 }, { pumpSpeed: Math.round(93 + R() * 17) / 100 }]) : pick([{ rod: Math.round(R() * 80) / 200 }, { load: Math.round(30 + R() * 80) / 100 }, { pumpSpeed: Math.round(50 + R() * 60) / 100 }, { pump: R() < 0.6 }]);
        const made = state.scram && change.rod !== undefined ? { kind: 'refused' } : withControls(state, change);
        if (made.kind === 'changed') { ({ state } = made); calm = null; log.push(`${state.tick / 200} ${JSON.stringify(change)}`); }
      }
      const told = tell(plant, state, R() < 0.04 ? 600 : pick([0.1, 1, 1, 1, 60]), calm, log.slice(-6).join(' '));
      if (!told) break;
      // 2 つの記録の要約をつなげたものが、1 度に見た要約と同じか
      if (before) {
        const one = join(before.seen, told.seen);
        const [whole, high] = [leg(one.first, one.last, one.all), Math.max(before.seen.top.at.power, told.seen.top.at.power)];
        joined += 1;
        if (one.top.at.power !== high || one.top.before.high > high || one.top.after.high > high || whole.p !== before.seen.first.power || whole.q !== told.seen.last.power) note('要約のつなぎ', log.join(' '));
      }
      before = told;
      [state, calm] = [told.state, told.seen.calm];
    }
  }
  count.つないだ要約 = joined;
} else {
  // 再レビュー（付録 B.6）の再現例。[名前, 定義の変更, 操作の列（秒と値）, 見る区間の初めと長さ]
  const EXAMPLES = [
    ['1RB-01 途中で符号が逆になる', 'steady-1', null, [[0, { pumpSpeed: 0.97 }], [10, { pumpSpeed: 0.98 }], [20, { pumpSpeed: 1.04 }], [21, { load: 0.92 }]], [[21, 60]]],
    ['1RB-03 小さな棒の操作', 'steady-1', null, [[0, { rod: 0.195 }]], [[67.3, 0.1], [120, 1], [180, 1]]],
    ['1RB-04 崩壊熱なし', 'steady-1', (j) => (j.core.decayHeat = false), [[0, { scram: true }], [0, { pump: false }]], [[60, 1], [540, 60], [3540, 60], [85_800, 600]]],
    ['1RB-05 目盛りの間の山', 'steady-1', null, [[0, { pumpSpeed: 1.09 }], [60, { pumpSpeed: 0.93 }], [61, { rod: 0.195 }], [62, { rod: 0.18 }], [63, { load: 0.73 }], [64, { load: 1.09 }]], [[64, 1]]],
    ['1RB-07 書いた数字が同じ', 'rod-out-1', null, [], [[15.2, 0.1]]],
    ['1RB-07 書いた数字が同じ', 'load-drop-1', null, [], [[11.8, 0.1]]],
    ['1B-02・1B-04・1B-05 の例', 'rod-out-1', null, [], [[10, 60], [32.3, 0.1], [60, 60]]],
    ['1B-04 の例', 'load-drop-1', null, [], [[10, 0.1]]],
    ['1B-05 の例', 'pump-stop-1', null, [], [[11.13, 1], [19, 1], [3540, 60]]],
  ];
  for (const [name, id, change, operations, looks] of EXAMPLES) {
    const plant = plantOf(id, change ?? undefined);
    let [state, calm] = [initialState(plant), -Infinity];
    const queue = [...operations];
    for (const [start, length] of looks) {
      while (state.tick / 200 < start - 1e-9 || (queue[0] && queue[0][0] <= state.tick / 200)) {
        while (queue[0] && queue[0][0] <= state.tick / 200 + 1e-9) { ({ state } = withControls(state, queue.shift()[1])); calm = null; }
        if (state.tick / 200 >= start - 1e-9) break;
        const goal = Math.min(start, queue[0]?.[0] ?? start) * 200 - state.tick;
        const size = [600, 60, 1, 0.1].find((l) => state.tick % (l * 200) === 0 && l * 200 <= goal + 1e-6) ?? 0.1;
        const told = tell(plant, state, size, calm, name);
        [state, calm] = [told.state, told.seen.calm];
      }
      const told = tell(plant, state, length, calm, name);
      console.log(`${name}: ${state.tick / 200} → ${told.state.tick / 200}: ${told.text}`);
      [state, calm] = [told.state, told.seen.calm];
    }
  }
}
console.log(`${mode} ${option ?? ''}: ${JSON.stringify(count)}、落ち着いた後の 60 秒の動きの最大 ${worst.power.toFixed(4)}% ${worst.water.toFixed(4)} K、誤り ${JSON.stringify(Object.fromEntries(Object.entries(wrong).map(([k, v]) => [k, [v.length, v.slice(0, 2)]])))}`);
