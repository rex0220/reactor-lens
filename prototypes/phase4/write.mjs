// 小さい値の書き方（設計書 8.8）の下書き。先に 1 回だけ丸め、丸めた数から、行を選んで字を作る。どれも [書いた文字, 書いた数] を返す
const UP = { '-': '⁻', 0: '⁰', 1: '¹', 2: '²', 3: '³', 4: '⁴', 5: '⁵', 6: '⁶', 7: '⁷', 8: '⁸', 9: '⁹' };
const plain = (value, digits) => { // 有効数字 digits 桁の、ふつうの書き方
  const near = Number(value.toPrecision(digits));
  return near.toFixed(Math.max(0, digits - 1 - Math.floor(Math.log10(near))));
};
/** 割合（比を受け取る）。書いた文字と、書いた数 */
export function share(ratio) {
  const percent = ratio * 100;
  if (percent === 0) return ['0%', 0];
  const near = Number(percent.toPrecision(2));
  if (near >= 1) return [`${percent.toFixed(1)}%`, Number(percent.toFixed(1))];
  if (near >= 1e-4) return [`${plain(near, 2)}%`, near];
  const [digits, power] = near.toExponential(1).split('e');
  return [`${digits}×10${[...String(Number(power))].map((c) => UP[c]).join('')}%`, near];
}
/** 熱出力（W を受け取る） */
export function heat(watts) {
  if (watts === 0) return ['0 W', 0];
  const near = Number(watts.toPrecision(3));
  if (near >= 1e8) return [`${Math.round(watts / 1e6).toLocaleString('en-US')} MWt`, Math.round(watts / 1e6) * 1e6]; // いまの書き方
  if (near >= 1e6) return [`${plain(near / 1e6, 3)} MWt`, near];
  if (near >= 1e3) return [`${plain(near / 1e3, 3)} kW`, near];
  return [`${plain(near, 3)} W`, near];
}
/** 倍率。日本語と英語 */
export function times(value, isEnglish = false) {
  const near = Number(value.toPrecision(3));
  const units = isEnglish ? [[1e9, ' billion'], [1e6, ' million']] : [[1e8, ' 億'], [1e4, ' 万']];
  const [size, unit] = units.find(([least]) => near >= least) ?? [1, ''];
  const digits = near / size >= 100 ? Number((near / size).toPrecision(3)).toLocaleString('en-US') : plain(near / size, 3);
  return [isEnglish ? `${digits}${unit} times` : `${digits}${unit || ' '}倍`, near];
}
/** 10 倍になるまでの時間（秒を受け取る。1 日まで） */
export function duration(seconds) {
  if (seconds < 1) return ['1 秒未満', 0.5];
  const whole = Math.round(seconds);
  if (whole < 60) return [`${whole} 秒`, whole];
  if (whole < 3600) return [`${Math.floor(whole / 60)} 分 ${whole % 60} 秒`, whole];
  return [`${(whole / 3600).toFixed(1)} 時間`, Number((whole / 3600).toFixed(1)) * 3600];
}
