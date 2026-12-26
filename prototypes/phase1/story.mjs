// 使い捨ての試作。解説に書く事実の選び方（設計書 5.9）。文は、選び方を読むための見本
import { inspect } from '../../src/engine/index.ts';
import { pumpHead } from '../../src/engine/thermal.ts';

const RATED = 3e9;
export const pcm = (x) => x * 1e5;
const percent = (watt) => (watt / RATED) * 100;
/** 書いた桁（0.1）での値。10 倍の整数 */
const written = (x) => Math.round(x * 10);
const PARTS = ['rods', 'doppler', 'moderator'];
const CALM = 0.001 * RATED;

/** 区間の途中の状態を受け取り、熱出力の最大と最小の状態を覚える */
export function digest(plant) {
  let [high, low] = [null, null];
  return {
    watch(state) {
      const { power } = inspect(plant, state);
      if (!high || power > high.power) high = { power, state };
      if (!low || power < low.power) low = { power, state };
    },
    get high() { return high; },
    get low() { return low; },
  };
}

/** 熱の出入り。正なら、そこに熱がたまっていく */
export const stores = (r) => ({ fuel: r.power - r.fuelToWater, water: r.fuelToWater - r.waterToSteam, steamSide: r.waterToSteam - r.turbine - r.dump });

/** 2 つの時刻の間で、熱出力がどう動き、それを何で説明できるか */
export function leg(plant, from, to) {
  const [a, b] = [inspect(plant, from), inspect(plant, to)];
  const [p, q] = [percent(a.power), percent(b.power)];
  const move = Math.sign(written(q) - written(p));
  const [before, after] = [pcm(a.reactivity.total), pcm(b.reactivity.total)];
  const change = after - before;
  // 書いた桁で動いた内訳のうち、合計と同じ向きに、いちばん大きく動いたもの
  const moved = PARTS.map((name) => [name, pcm(b.reactivity[name] - a.reactivity[name])]).filter(([, d]) => written(d) !== 0);
  const main = written(change) === 0 ? null : (moved.filter(([, d]) => Math.sign(d) === Math.sign(change)).sort((x, y) => Math.abs(y[1]) - Math.abs(x[1]))[0] ?? null);
  // 理由は、値がそのとおりのときだけ書く。当てはまらなければ、値だけを書く
  // 前も後も同じ符号なら、その符号で。符号が変わったか、向きが逆なら、反応度の増減で書く
  const [x, y] = [written(before) * move, written(after) * move];
  let reason = move === 0 ? 'same' : 'facts';
  if (move && x >= 0 && y >= 0 && x + y > 0) reason = 'sign';
  else if (move && written(change) * move > 0) reason = y < 0 ? 'still' : 'through';
  return { from, to, p, q, move, before, after, change, main, moved, reason };
}

export function pickStory(plant, from, to, { high, low }) {
  const [a, b] = [inspect(plant, from), inspect(plant, to)];
  const ends = [percent(a.power), percent(b.power)];
  const over = written(percent(high.power)) - written(Math.max(...ends));
  const under = written(Math.min(...ends)) - written(percent(low.power));
  const turn = over > 0 && over >= under ? { kind: 'peak', ...high } : under > 0 ? { kind: 'trough', ...low } : null;
  const legs = turn ? [leg(plant, from, turn.state), leg(plant, turn.state, to)] : [leg(plant, from, to)];
  const calm = (r) => Object.values(stores(r)).every((x) => Math.abs(x) < CALM);
  const balanced = !turn && legs[0].move === 0 && Math.abs(legs[0].before) < 0.5 && Math.abs(legs[0].after) < 0.5 && calm(a) && calm(b);
  // 止まった後。流れを動かしているもの（定格のポンプの力を 1 とする）
  const head = pumpHead(plant, to.controls.pump, to.controls.pumpSpeed);
  const [friction, lift] = [to.flow ** 2, (plant.flow.buoyancy * percent(b.fuelToWater)) / 100 / to.flow];
  const flow = to.controls.pump ? 'pump' : friction - lift > 0.2 * friction ? 'coasting' : 'natural';
  return { a, b, turn, legs, balanced, stopped: to.scram !== null, flow, forces: { head, friction, lift } };
}

const n = (x, d = 1) => (Math.abs(x) < 0.5 * 10 ** -d ? 0 : x).toFixed(d);
const s = (x, d = 1) => `${x >= 0.5 * 10 ** -d ? '+' : x <= -0.5 * 10 ** -d ? '−' : '±'}${Math.abs(x).toFixed(d)}`;
const NAME = { rods: '制御棒', doppler: 'ドップラー', moderator: '減速材' };
const at = (state) => `${+(state.tick / 200).toFixed(2)} 秒`;
export function sentences(story) {
  const { b, turn, legs, balanced, stopped, flow } = story;
  const out = [];
  const say = (l) => {
    const rho = `反応度は ${s(l.before)} から ${s(l.after)} pcm`;
    const range = `熱出力は ${n(l.p)}% から ${n(l.q)}% に`;
    const [verb, sign, against, grew] = l.move > 0 ? ['上がった', '正', '負', '増えた'] : ['下がった', '負', '正', '減った'];
    const why = { sign: `反応度が${sign}（${s(l.before)} → ${s(l.after)} pcm）なので、${range}${verb}`, still: `反応度はまだ${against}だが、${s(l.before)} から ${s(l.after)} pcm に${grew}ので、${range}${verb}`, through: `反応度が ${s(l.before)} から ${s(l.after)} pcm に${grew}ので、${range}${verb}`, same: `熱出力は ${n(l.q)}% のまま。${rho}`, facts: `${range}${verb}。${rho}` }[l.reason];
    // 出力ではなく、反応度を増やした（減らした）ものとして書く。出力と逆の向きに動くことがあるため
    return why + (l.main ? `。反応度を${l.change > 0 ? '増やした' : '減らした'}のは、主に${NAME[l.main[0]]}（${s(l.main[1])} pcm）` : '');
  };
  if (stopped) {
    const { fuel, water, steamSide } = stores(b);
    const flows = [['タービン', b.turbine], ['2 次系の弁', b.dump], ['燃料にたまる', fuel], ['水にたまる', water], ['2 次側にたまる', steamSide]].filter(([, x]) => Math.abs(x) >= CALM);
    out.push(`崩壊熱 ${n(b.decayPower / 1e6)} MW、熱出力 ${n(b.power / 1e6)} MW`, `流れ: ${{ pump: 'ポンプが回している', coasting: 'ポンプは止まったが、勢いで流れている', natural: '自然循環' }[flow]}（${n(b.flow * 100)}%）`, `行き先: ${flows.map(([k, x]) => `${k} ${s(x / 1e6, 0)}`).join('、')} MW`);
  } else if (balanced) out.push(`落ち着いている（${n(legs[0].q)}%）`);
  else if (!turn && legs[0].move === 0) {
    // 出力は動いていなくても、熱の出入りがずれていれば、まだ落ち着いていない
    const [name, x] = Object.entries(stores(b)).sort((p, q) => Math.abs(q[1]) - Math.abs(p[1]))[0];
    out.push(say(legs[0]), ...(Math.abs(x) >= CALM ? [`まだ落ち着いていない。${{ fuel: '燃料', water: '1 次系の水', steamSide: '2 次側' }[name]}に毎秒 ${s(x / 1e6, 0)} MJ`] : []));
  } else out.push(...(turn ? [`途中（${at(turn.state)}）で${turn.kind === 'peak' ? '最大' : '最小'} ${n(percent(turn.power))}%`] : []), ...legs.map(say));
  return out.join(' / ');
}
