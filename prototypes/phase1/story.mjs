// 使い捨ての試作。解説に書く事実の選び方（設計書 5.9）。文は、選び方を読むための見本
import { inspect } from '../../src/engine/index.ts';
import { thermalPower, totalReactivity } from '../../src/engine/kinetics.ts';
import { currentReactivity } from '../../src/engine/state.ts';
import { pumpHead } from '../../src/engine/thermal.ts';

const RATED = 3e9;
export const pcm = (x) => x * 1e5;
const percent = (watt) => (watt / RATED) * 100;
/** 書いた桁（0.1）での値。10 倍の整数 */
export const written = (x) => Math.round(x * 10);
const PARTS = ['rods', 'doppler', 'moderator'];
/** 熱の行き先に書く大きさ。定格の 0.1%（3 MW） */
const NOTABLE = 0.001 * RATED;
/** 「落ち着いている」の条件（5.9）。反応度（pcm）、熱の出入りの差（W）、続く長さ（刻み） */
export const CALM = { rho: 0.1, heat: 0.5e6, ticks: 2000 };

/** すべての刻みで読む値（5.3 の 2） */
export const glance = (plant, state) => {
  const parts = currentReactivity(plant, state);
  return { tick: state.tick, power: percent(RATED * thermalPower(plant.kinetics, state.neutron, state.decay)), parts, rho: pcm(totalReactivity(parts)) };
};
/** 熱の出入り。正なら、そこに熱がたまっていく */
export const stores = (r) => ({ fuel: r.power - r.fuelToWater, water: r.fuelToWater - r.waterToSteam, steamSide: r.waterToSteam - r.turbine - r.dump });

const none = { rhoLow: Infinity, rhoHigh: -Infinity, low: Infinity, high: -Infinity };
const wider = (a, b) => ({ rhoLow: Math.min(a.rhoLow, b.rhoLow), rhoHigh: Math.max(a.rhoHigh, b.rhoHigh), low: Math.min(a.low, b.low), high: Math.max(a.high, b.high) });
const only = ({ rho, power }) => ({ rhoLow: rho, rhoHigh: rho, low: power, high: power });

/**
 * 区間の要約。`tick` は、すべての刻みで呼ぶ。熱出力の山と谷、そこまでとそこからの、反応度と熱出力の幅を覚える。
 * `mark` は、0.1 秒の目盛りと、区間の初めと終わりで呼ぶ。落ち着いた条件が続き始めた時刻を覚える。
 * `calmSince` は、前の記録の要約から引き継ぐ。操作を入れたところでは、引き継がない。
 */
export function digest(plant, calmSince = null) {
  let [first, last, all, top, bottom, calm] = [null, null, none, null, null, calmSince];
  const see = (turn, now, isNew) => (isNew ? { at: now, before: all, after: only(now) } : { ...turn, after: wider(turn.after, only(now)) });
  return {
    tick(state) {
      const now = glance(plant, state);
      first ??= now;
      last = now;
      all = wider(all, only(now));
      top = see(top, now, !top || now.power > top.at.power);
      bottom = see(bottom, now, !bottom || now.power < bottom.at.power);
    },
    mark(state) {
      const r = inspect(plant, state);
      const quiet = Math.abs(pcm(r.reactivity.total)) < CALM.rho && Object.values(stores(r)).every((x) => Math.abs(x) < CALM.heat);
      calm = quiet ? (calm ?? state.tick) : null;
    },
    get value() { return { first, last, all, top, bottom, calm }; },
  };
}
/** 続いた 2 つの要約を、1 つにまとめる（`Run` の間の解説） */
export function join(a, b) {
  const turn = (x, y, isNew) => (isNew ? { ...y, before: wider(a.all, y.before) } : { ...x, after: wider(x.after, b.all) });
  return { first: a.first, last: b.last, all: wider(a.all, b.all), top: turn(a.top, b.top, b.top.at.power > a.top.at.power), bottom: turn(a.bottom, b.bottom, b.bottom.at.power < a.bottom.at.power), calm: b.calm };
}

/** 2 つの時刻の間で、熱出力がどう動き、それを何で説明できるか。`seen` は、その間の幅 */
export function leg(from, to, seen) {
  const [p, q, before, after] = [from.power, to.power, from.rho, to.rho];
  const move = Math.sign(written(q) - written(p));
  const change = Math.sign(written(after) - written(before));
  // 書いた桁で動いた内訳のうち、合計と同じ向きに、いちばん大きく動いたもの
  const moved = PARTS.map((name) => [name, pcm(to.parts[name] - from.parts[name])]).filter(([, d]) => written(d) !== 0);
  const main = change === 0 ? null : (moved.filter(([, d]) => Math.sign(d) === change).sort((x, y) => Math.abs(y[1]) - Math.abs(x[1]))[0] ?? null);
  // 途中に、もう 1 つの山か谷があるか。反応度が、書いた桁で、逆の符号になったか
  const again = written(seen.high) > Math.max(written(p), written(q)) || written(seen.low) < Math.min(written(p), written(q));
  const against = move > 0 ? written(seen.rhoLow) < 0 : move < 0 && written(seen.rhoHigh) > 0;
  // 理由は、値がそのとおりのときだけ書く。当てはまらなければ、値だけを書く
  const [x, y] = [written(before) * move, written(after) * move];
  let reason = again || move ? 'facts' : 'same';
  if (move && !again) {
    if (x >= 0 && y >= 0 && x + y > 0) reason = against ? 'facts' : 'sign';
    else if (change === move) reason = y < 0 ? 'still' : 'through';
  }
  return { from, to, p, q, move, before, after, change, main, reason };
}

export function pickStory(plant, state, seen) {
  const b = inspect(plant, state);
  const { first, last, all, top, bottom, calm } = seen;
  const ends = [first.power, last.power];
  const over = written(top.at.power) - written(Math.max(...ends));
  const under = written(Math.min(...ends)) - written(bottom.at.power);
  const turn = over > 0 && over >= under ? { kind: 'peak', ...top } : under > 0 ? { kind: 'trough', ...bottom } : null;
  const legs = turn ? [leg(first, turn.at, turn.before), leg(turn.at, last, turn.after)] : [leg(first, last, all)];
  const balanced = legs.length === 1 && legs[0].reason === 'same' && calm !== null && state.tick - calm >= CALM.ticks;
  // 止まった後。流れを動かしているもの（定格のポンプの力を 1 とする）
  const head = pumpHead(plant, state.controls.pump, state.controls.pumpSpeed);
  const [friction, lift] = [state.flow ** 2, (plant.flow.buoyancy * percent(b.fuelToWater)) / 100 / state.flow];
  const flow = state.controls.pump ? 'pump' : written(state.flow * 100) === 0 ? 'faint' : friction - lift > 0.2 * friction ? 'coasting' : 'natural';
  return { b, turn, legs, balanced, stopped: state.scram !== null, flow, forces: { head, friction, lift } };
}

/** 熱の行き先。3 MW 以上のもの。無ければ、いちばん大きいもの 1 つ。それも書いた桁で 0 なら、空 */
export function destinations(b) {
  const { fuel, water, steamSide } = stores(b);
  const all = [['タービン', b.turbine], ['2 次系の弁', b.dump], ['燃料にたまる', fuel], ['水にたまる', water], ['2 次側にたまる', steamSide]].sort((x, y) => Math.abs(y[1]) - Math.abs(x[1]));
  const notable = all.filter(([, x]) => Math.abs(x) >= NOTABLE);
  return notable.length > 0 ? notable : all.slice(0, 1).filter(([, x]) => written(x / 1e6) !== 0);
}

const n = (x, d = 1) => (Math.abs(x) < 0.5 * 10 ** -d ? 0 : x).toFixed(d);
const s = (x, d = 1) => `${x >= 0.5 * 10 ** -d ? '+' : x <= -0.5 * 10 ** -d ? '−' : '±'}${Math.abs(x).toFixed(d)}`;
const NAME = { rods: '制御棒', doppler: 'ドップラー', moderator: '減速材' };
const at = ({ tick }) => `${+(tick / 200).toFixed(2)} 秒`;
export function sentences(story) {
  const { b, turn, legs, balanced, stopped, flow } = story;
  const out = [];
  const say = (l) => {
    const rho = `反応度は ${s(l.before)} から ${s(l.after)} pcm`;
    const range = `熱出力は ${n(l.p)}% から ${n(l.q)}% に`;
    const [verb, sign, against, grew] = l.move > 0 ? ['上がった', '正', '負', '増えた'] : ['下がった', '負', '正', '減った'];
    const why = { sign: `反応度が${sign}（${s(l.before)} → ${s(l.after)} pcm）なので、${range}${verb}`, still: `反応度はまだ${against}だが、${s(l.before)} から ${s(l.after)} pcm に${grew}ので、${range}${verb}`, through: `反応度が ${s(l.before)} から ${s(l.after)} pcm に${grew}ので、${range}${verb}`, same: `熱出力は ${n(l.q)}% のまま。${rho}`, facts: `熱出力は、初め ${n(l.p)}%、終わり ${n(l.q)}%。${rho}` }[l.reason];
    // 出力ではなく、反応度を増やした（減らした）ものとして書く。出力と逆の向きに動くことがあるため
    return why + (l.main ? `。反応度を${l.change > 0 ? '増やした' : '減らした'}のは、主に${NAME[l.main[0]]}（${s(l.main[1])} pcm）` : '');
  };
  if (stopped) {
    const places = destinations(b);
    const large = places.some(([, x]) => Math.abs(x) >= NOTABLE);
    out.push(`崩壊熱 ${n(b.decayPower / 1e6)} MW、熱出力 ${n(b.power / 1e6)} MW`, `流れ: ${{ pump: 'ポンプが回している', coasting: 'ポンプは止まったが、勢いで流れている', natural: '自然循環', faint: 'ごくわずか' }[flow]}（${flow === 'faint' ? '0.1% 未満' : `${n(b.flow * 100)}%`}）`, places.length === 0 ? '熱の動きは、ごくわずか（0.1 MW 未満）' : `行き先: ${places.map(([k, x]) => `${k} ${s(x / 1e6, large ? 0 : 1)}`).join('、')} MW`);
  } else if (balanced) out.push(`落ち着いている（${n(legs[0].q)}%）`);
  else if (legs[0].reason === 'same' && !turn) {
    // 出力は動いていなくても、熱の出入りがずれていれば、まだ落ち着いていない
    const [name, x] = Object.entries(stores(b)).sort((p, q) => Math.abs(q[1]) - Math.abs(p[1]))[0];
    out.push(say(legs[0]), ...(Math.abs(x) >= CALM.heat ? [`まだ落ち着いていない。${{ fuel: '燃料', water: '1 次系の水', steamSide: '2 次側' }[name]}に毎秒 ${s(x / 1e6)} MJ`] : []));
  } else out.push(...(turn ? [`途中（${at(turn.at)}）で${turn.kind === 'peak' ? '最大' : '最小'} ${n(turn.at.power)}%`] : []), ...legs.map(say));
  return out.join(' / ');
}
