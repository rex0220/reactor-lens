// スクラムの棒の位置が、表から求めた下限を下回らないか（7.6、付録 F.5）。位置は刻みごとの差の足し算なので、丸めで、わずかに下回る
import { advance, plantOf, startOf, travel } from './model.mjs';
let count = 0, below = 0, worst = 0, notFull = 0;
for (const rod of [0, 0.0005, 0.05, 0.145, 0.15, 0.5, 0.9]) for (const part of [0, 0.1234567, 0.5, 0.987]) {
  const plant = plantOf(); let s = startOf(plant); const mark = { reason: 'manual', tick: 6000 - part }; s = { ...s, rod, controls: { ...s.controls, rod }, tick: 6000, scram: mark };
  for (let i = 0; i < 640; i += 1) { s = { ...advance(plant, s).state, scram: mark }; const seconds = (s.tick - mark.tick) / 200, least = travel(seconds); count += 1; if (s.rod < least) { below += 1; worst = Math.max(worst, least - s.rod); } if (seconds >= 3.08 && s.rod !== 1) notFull += 1; }
}
console.log(`刻み ${count}、下限を下回る ${below}、差の最大 ${worst.toExponential(1)}、3.08 秒の後に、ちょうど 1 でない ${notFull}`);
