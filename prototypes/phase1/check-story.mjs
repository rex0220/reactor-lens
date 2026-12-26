// 解説の選び方を、実験のすべての区間で確かめる（設計書 5.9、付録 D.1）。使い方: node --import ./hooks.mjs check-story.mjs [長さ（秒）]
import { initialState, inspect } from '../../src/engine/index.ts';
import { rangeEnd } from '../../src/engine/state.ts';
import { advanceTick } from '../../src/engine/tick.ts';
import { digest, pcm, pickStory, sentences } from './story.mjs';
import { plantOf, section } from './trace.mjs';

const CASES = [['定格運転', 'steady-1'], ['抜く', 'rod-out-1'], ['負荷 90%', 'load-drop-1'], ['ポンプ停止', 'pump-stop-1'], ['抜く・係数 0', 'rod-out-1', (j) => Object.assign(j.core, { doppler: 0, moderator: 0 })], ['負荷 10%', 'load-drop-1', (j) => (j.schedule[0].set.load = 10)], ['棒を入れる', 'rod-out-1', (j) => (j.schedule[0].set.rod = 30)], ['負荷 50% に', 'load-drop-1', (j) => (j.schedule[0].set.load = 50)]];
const SHOW = new Set((process.argv[3] ?? '').split(','));
const lengths = process.argv[2] ? [Number(process.argv[2])] : [0.1, 1, 60, 600];
const reasons = {};
let [sections, calm, early, mainWrong, trendWrong, silent] = [0, 0, 0, 0, 0, 0];
for (const length of lengths) for (const [name, id, change] of CASES) {
  const plant = plantOf(id, change);
  let state = initialState(plant);
  while (state.tick < (length < 1 ? 120 : length < 60 ? 400 : 3600) * 200 && !rangeEnd(plant, state)) {
    const from = state;
    const seen = digest(plant);
    const samples = [];
    ({ state } = section(plant, from, length, (s, end) => { if (end || s.tick % 20 === 0) { seen.watch(s); samples.push(s); } }));
    const story = pickStory(plant, samples[0], state, seen);
    sections += 1;
    if (!story.stopped) for (const l of story.legs) {
      reasons[l.reason] = (reasons[l.reason] ?? 0) + 1;
      if (l.reason === 'facts') silent += 1;
      if (l.main && Math.sign(l.main[1]) !== Math.sign(l.change)) mainWrong += 1;
      // 「反応度が正なので上がった」と書いた間に、反応度が逆の符号になったことが無いか
      const inside = samples.filter(({ tick }) => tick >= l.from.tick && tick <= l.to.tick).map((s) => pcm(inspect(plant, s).reactivity.total));
      const against = Math.min(...inside.map((x) => x * l.move));
      if (l.reason === 'sign' && against <= -0.05) { trendWrong += 1; if (trendWrong < 6) console.log('   向きが合わない', name, length, l.from.tick / 200, l.to.tick / 200, l.reason, against.toFixed(2), sentences(story)); }
    }
    if (story.balanced) {
      calm += 1;
      // 本当に落ち着いているか。予定の操作が無ければ、60 秒先まで進めて、熱出力と水の温度を比べる
      let next = state;
      const due = plant.schedule[state.applied];
      if (!due || due.tick > state.tick + 12_000) {
        for (let i = 0; i < 12_000; i += 1) next = advanceTick(plant, next).state;
        if (Math.abs(inspect(plant, next).power - inspect(plant, state).power) > 3e6 || Math.abs(next.water - state.water) > 0.2) { early += 1; if (early < 6) console.log('   早すぎる', name, length, state.tick / 200, next.water - state.water); }
      }
    }
    if (SHOW.has(`${name}:${state.tick / 200}`)) console.log(`   ${name} ${samples[0].tick / 200} → ${state.tick / 200}: ${sentences(story)}`);
  }
}
console.log(`${lengths.join('・')} 秒ずつ、${sections} 区間: 理由の内訳 ${JSON.stringify(reasons)}、値だけを書く ${silent}、向きが合わない ${trendWrong}、いちばん効いた内訳の向きが逆 ${mainWrong}、落ち着いている ${calm}（早すぎる ${early}）`);
