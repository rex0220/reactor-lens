// 棒を動かしたわけ（EXP の話題、付録 H.8）。動いた刻みごとに、向きと同じ符号の値のうち大きいほうをわけとして、入れた分と抜いた分を分ける
// 使い方: … check-why.mjs step|zero|night 区間の秒数 [行の数]
import { build, celsius, currentReactivity, DROP, HOUR, nightOps, run, signalOf } from './model.mjs';
const [kind, length, rows = 40] = [process.argv[2], Number(process.argv[3]), Number(process.argv[4] ?? 40)];
const night = kind === 'night';
const plant = build({ night, changes: kind === 'zero' ? [['core.doppler', 0], ['core.moderator', 0]] : [] });
let sum = { inError: 0, inLead: 0, outError: 0, outLead: 0, turns: 0, both: 0 };
let [last, from, shown] = [0, null, 0];
const opsAt = (night ? nightOps() : DROP).map(([at]) => at * 200);
const parts = (state) => currentReactivity(plant, state);
run(plant, night ? nightOps() : DROP, night ? 24 * HOUR : HOUR, (now, past) => {
  from ??= past;
  const move = now.rod - past.rod;
  if (move !== 0) {
    const { error, lead } = signalOf(plant, past);
    const way = Math.sign(move);
    const byLead = lead * way > error * way;
    sum[`${way > 0 ? 'in' : 'out'}${byLead ? 'Lead' : 'Error'}`] += Math.abs(move) * 100;
    if (lead * way > 0 && error * way > 0) sum.both += Math.abs(move) * 100;
    if (last !== 0 && way !== last) sum.turns += 1;
    last = way;
  }
  if (now.tick % (length * 200) === 0 || opsAt.includes(now.tick)) {
    if ((sum.inError || sum.inLead || sum.outError || sum.outLead) && shown < rows) {
      shown += 1;
      const [a, b] = [parts(from), parts(now)];
      const others = Object.keys(b).filter((key) => key !== 'rods').map((key) => [key, (b[key] - a[key]) * 1e5]).filter(([, v]) => Math.abs(v) > 0.05).sort((x, y) => Math.abs(y[1]) - Math.abs(x[1]));
      console.log(`${(from.tick / 200).toFixed(0)}〜${(now.tick / 200).toFixed(0)} 棒 ${(from.rod * 100).toFixed(2)}→${(now.rod * 100).toFixed(2)} 入(温度 ${sum.inError.toFixed(2)} 食い違い ${sum.inLead.toFixed(2)}) 抜(温度 ${sum.outError.toFixed(2)} 食い違い ${sum.outLead.toFixed(2)}) 向き ${sum.turns} 水 ${celsius(from.water).toFixed(2)}→${celsius(now.water).toFixed(2)} | 棒 ${((b.rods - a.rods) * 1e5).toFixed(1)} ${others.map(([k, v]) => `${k} ${v.toFixed(1)}`).join(' ')}`);
    }
    sum = { inError: 0, inLead: 0, outError: 0, outLead: 0, turns: 0, both: 0 };
    from = now;
  }
});
