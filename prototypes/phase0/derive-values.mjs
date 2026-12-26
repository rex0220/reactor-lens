// 使い捨ての試作。出典のある値から、標準の定義の値を求める（docs/architecture.md 付録 A.1）。
// 出典: NEA = NEA/NSC/DOC(99)8（実在の PWR、2,772 MWt）。水の物性は IAPWS-IF97（python の iapws で求めた値を写した）
const P = 3000, scale = P / 2772; // 熱出力の比で換算する
const out = (name, v, unit, note = '') => console.log(`${name.padEnd(26)} ${typeof v === 'number' ? v.toPrecision(5) : v} ${unit}  ${note}`);

// 1 次系の水（加圧器を除く。NEA 表 3.1.1.1・3.1.2.3・3.1.2.5・3.1.3.2）
const volume = (113.6 + 26.6 + 26.9 + 4 * 1.59 + 2 * 57.12) * scale;
const rho308 = 709.3, cp308 = 5.679; // 308 ℃・15.5 MPa
const mass = volume * rho308;
out('1 次系の水の体積', volume, 'm³'); out('質量', mass / 1000, 't');
out('1 次系の熱容量', (mass * cp308) / 1000, 'MJ/K');
out('膨張', mass * (1 / 704.8 - 1 / 726.5) / 10, 'm³/K', '300〜310 ℃ の平均');
out('炉心の流量', (P * 1000) / (1490.7 - 1284.2), 'kg/s', '290→326 ℃');

// 加圧器（NEA 表 3.1.2.5）
out('加圧器の水・蒸気', `${(22.7 * scale).toFixed(1)}・${(19.8 * scale).toFixed(1)}`, 'm³');
const hfg = 966.4, rhog = 101.9, rhof = 594.4, dhf = (1629.9 - 1529.8) / (15.5 - 12.96);
out('蒸気の縮みにくさ ρc²', 19.14, 'MPa'); out('dhf/dP', dhf, 'kJ/kg/MPa');
out('1 m³ の水が沸く体積', (rhof * dhf / hfg) * (1 / rhog - 1 / rhof), 'm³/MPa');
out('ヒーター 1.8 MW で増える正味の体積', 1.8 * (1000 / hfg) * (1 / rhog - 1 / rhof), 'm³/s'); // 蒸気になって減る水の体積を引く
const psi = (x) => ((x + 14.696) * 0.00689476).toFixed(2);
out('圧力の設定', [1865, 2210, 2235, 2260, 2310, 2335, 2385].map((x) => `${x}→${psi(x)}`).join(' '), 'psig→MPa');
out('安全弁 2,500 psig', psi(2500), 'MPa');

// 燃料（NEA 表 2.2.1、2.2・3.1.1 の式）
const pins = 177 * 208, length = 3.5712, q = 2772e6 / (pins * length);
const kU = (T) => 1.05 + 2150 / (T - 73.15), cU = (T) => 162.3 + 0.3038 * T - 2.391e-4 * T * T + 6.404e-8 * T ** 3;
const ro = 10.928e-3 / 2, ri = ro - 0.673e-3, rp = 9.391e-3 / 2;
const film = q / (2 * Math.PI * ro * 35000); // 水への熱の伝わりやすさ 35 kW/m²K は仮の値
const clad = (q * Math.log(ro / ri)) / (2 * Math.PI * 17), gap = q / (2 * Math.PI * ((rp + ri) / 2) * 11356);
let Ts = 308 + film + clad + gap, Tavg = Ts + 200;
for (let i = 0; i < 100; i++) Tavg = Ts + q / (8 * Math.PI * kU(Tavg + 273.15));
out('線出力', q / 1000, 'kW/m'); out('温度差: 水・被覆管・すき間', [film, clad, gap].map((x) => x.toFixed(1)).join('・'), '℃');
out('燃料の平均の温度', Tavg, '℃'); out('水の膜の割合', film / (Tavg - 308), '');
const mU = Math.PI * rp * rp * pins * length * 10412 * (1 - 0.01956) * scale, mZ = Math.PI * (ro * ro - ri * ri) * pins * length * 6600 * scale;
const K = Tavg + 273.15; out('UO2・被覆管の質量', `${(mU / 1000).toFixed(1)}・${(mZ / 1000).toFixed(1)}`, 't');
out('燃料の熱容量', (mU * cU(K) + mZ * (252.54 + 0.11474 * 620)) / 1e6, 'MJ/K');
out('平均 1500 ℃ のときの中心', 2 * 1500 - 420, '℃', '熱の伝わりやすさが一定なら');
// 自然循環: 浮力 ÷ 1 次系の圧力の損失（NEA 表 3.1.2.1 の 738 kPa）。高さの差 10 m は仮の値
out('浮力の割合', ((746.2 - 663.6) * 9.81 * 10) / 738e3, '');
// 主蒸気安全弁（NEA 表 5.4.2）: 1 台の蒸気発生器ぶんの能力 ÷ 定格の蒸気
out('安全弁の能力', (194900 + 824265 + 2 * 792610 + 2 * 799990) / (1679 * 3600), '', '7.27〜7.41 MPa で開く');
