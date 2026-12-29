import { useSyncExternalStore } from 'react';
import { inspect } from '../../engine';
import { celsius, fixed, megawatts, percent, pressure } from '../../text/format';
import { type PlayerHandle, useShown } from '../hooks/use-player';
import { BWR_CORE as CORE, type BwrDrawing, bwrDrawingOf } from '../model/bwr-plant';
import { frameFor, type Shape } from '../model/plant';
import { lettering, Machinery, type MachineryPlaces, Marks, Pipe, type Place, Valve } from './plant-parts';
import type { PlantFigureProps } from './PlantFigure';

/** 蒸気と給水の置き方。圧力容器と再循環の形は、どちらの並びでも同じ */
interface Outside extends MachineryPlaces {
  /** 蒸気の管。逃がし弁の管が分かれる所から、復水器への管が分かれる所まで */
  readonly steam: string;
  readonly toTurbine: string;
  readonly bypass: string;
  readonly bypassValve: readonly [x: number, y: number];
  readonly feed: string;
  readonly labels: { readonly turbine: Place; readonly generator: Place; readonly condenser: Place; readonly bypass: Place };
}
const OUTSIDES: Readonly<Record<Shape, Outside>> = {
  wide: {
    steam: 'M302 18H504',
    toTurbine: 'M504 18H544V92',
    bypass: 'M504 18V232H534',
    bypassValve: [504, 122],
    feed: 'M574 258V300H470V150H258',
    exhaust: 'M580 138V206',
    turbine: 'M544 78L624 56V148L544 126z',
    shaft: 'M624 102h22',
    generator: [670, 102],
    condenser: [536, 206],
    labels: { turbine: [556, 46, 'start'], generator: [670, 146, 'middle'], condenser: [650, 226, 'start'], bypass: [490, 126, 'end'] },
  },
  tall: {
    steam: 'M302 18H496V474',
    toTurbine: 'M496 474H402',
    bypass: 'M496 474V604H404',
    bypassValve: [496, 544],
    feed: 'M298 604H216V402H470V150H258',
    exhaust: 'M350 524V578',
    turbine: 'M402 460L320 438V530L402 508z',
    shaft: 'M320 484h-32',
    generator: [264, 484],
    condenser: [298, 578],
    labels: { turbine: [362, 428, 'middle'], generator: [264, 524, 'middle'], condenser: [350, 650, 'middle'], bypass: [484, 548, 'end'] },
  },
};
/** 圧力容器の上から、逃がし弁の管が分かれる所まで */
const STEAM_LINE = 'M190 34V18H302';
const RELIEF = 'M302 18V54';
const LOOP = 'M258 222H316V318H258';
/** 水面の高さ。水位は計算していないので、動かさない */
const SURFACE = 118;
const RODS = [-32, -16, 0, 16, 32] as const;

/** タービンの弁。中の板が、開きの分だけ下がって、すき間が空く */
const Gate = ({ x, y, gap }: { readonly x: number; readonly y: number; readonly gap: number }) => (
  <g data-part="valve" transform={`translate(${x} ${y})`}>
    <rect x="-7" y="-11" width="14" height="22" rx="2" fill="var(--color-vessel)" stroke="var(--color-ink)" />
    <rect data-part="gate" x="-5" y={-9 + 18 * gap} width="10" height={18 * (1 - gap)} fill="var(--color-changed)" />
  </g>
);

/** 部品。描画のたびに、これだけを描き直す */
function Parts({ handle, outside }: { readonly handle: PlayerHandle<'bwr'>; readonly outside: Outside }) {
  const { player, drift, watch } = handle;
  const { state } = useShown(handle);
  const offsets = useSyncExternalStore(watch, () => drift.offsets);
  const drawing: BwrDrawing = bwrDrawingOf(player.plant, state);
  const { flows, water } = drawing;
  const { left, top, width, height } = CORE;
  // 弁を通る蒸気と、圧力容器から出る蒸気。給水は、出ていく蒸気と同じ量（PHY-25）
  const [valve, valveOffset] = [flows.turbine + flows.bypass, offsets.turbine + offsets.bypass];
  const [all, allOffset] = [valve + flows.relief, valveOffset + offsets.relief];
  return (
    <>
      <Pipe d={STEAM_LINE} color={water} width={8} />
      <Pipe d={RELIEF} color={water} width={5} />
      <Pipe d={outside.bypass} color={water} width={5} />
      <Pipe d={outside.steam} color={water} width={8} />
      <Pipe d={outside.toTurbine} color={water} width={8} />
      <Pipe d={outside.feed} color="var(--color-feed)" width={6} />
      <Pipe d={LOOP} color={water} />
      <Marks d={STEAM_LINE} flow={all} offset={allOffset} />
      <Marks d={RELIEF} flow={flows.relief} offset={offsets.relief} />
      <Marks d={outside.steam} flow={valve} offset={valveOffset} />
      <Marks d={outside.toTurbine} flow={flows.turbine} offset={offsets.turbine} />
      <Marks d={outside.bypass} flow={flows.bypass} offset={offsets.bypass} />
      <Marks d={outside.feed} flow={all} offset={allOffset} />
      <Marks d={LOOP} flow={flows.recirculation} offset={offsets.recirculation} />

      <rect x="122" y="34" width="136" height="304" rx="52" fill="var(--color-vessel)" stroke="var(--color-metal)" strokeWidth="5" />
      <path d={`M125 ${SURFACE}H255V286a49 49 0 0 1 -49 49H174a49 49 0 0 1 -49 -49z`} fill={water} opacity="0.38" />
      <path data-part="surface" d={`M125 ${SURFACE}H255`} stroke="var(--color-ink)" strokeWidth="1.5" strokeDasharray="5 4" opacity="0.7" />
      <rect data-part="core" x={left} y={top} width={width} height={height} rx="4" fill={drawing.fuel} opacity={0.3 + 0.7 * drawing.glow} />
      <g data-part="bubbles" fill="var(--color-steam)">
        {drawing.bubbles.map(({ x, y, r }, i) => (r === 0 ? null : <circle key={i} cx={x} cy={y} r={r} />))}
      </g>
      {RODS.map((x) => (
        <rect key={x} data-part="rod" x={left + width / 2 + x - 3} y={top + height * (1 - drawing.rod)} width="6" height={height} rx="2" fill="var(--color-rods)" stroke="var(--color-vessel)" strokeWidth="0.8" />
      ))}
      <circle cx="316" cy="270" r="19" fill="var(--color-vessel)" stroke="var(--color-ok)" strokeWidth="3" />
      <path d="M306 262h20l-10 17z" fill="var(--color-ok)" />
      <Valve part="relief" x={302} y={42} isOpen={drawing.relief > 0} turn={90} />
      <Gate x={432} y={18} gap={drawing.gap} />
      <Valve part="bypass" x={outside.bypassValve[0]} y={outside.bypassValve[1]} isOpen={flows.bypass > 0} turn={90} />
      <Machinery places={outside} steam={water} isOn={flows.turbine > 0} />
    </>
  );
}

/** 沸騰水型の系統図（UI-18、docs/architecture.md 7.8）。 */
export function BwrPlantFigure({ handle, size, isSmall, text }: PlantFigureProps<'bwr'>) {
  const {
    plant,
    shown: { state },
  } = handle.player;
  const { plant: t, bwr, figures, events } = text;
  const { flows, relief, valve, isFixed, rod } = bwrDrawingOf(plant, state);
  const reading = inspect(plant, state);
  const { shape, text: letter, isShort, isBare, viewBox } = frameFor(size, isSmall, size.rootText);
  const isTall = shape === 'tall';
  const outside = OUTSIDES[shape];
  const { labels } = outside;
  const { word, pair } = lettering({ letter, isShort, isBare });

  const rods = percent(rod, 0);
  const bubbles = percent(reading.void, 1);
  const flow = percent(state.flow, 0);
  const opening = bwr.plant.opening(percent(valve, 1));
  /** 開いているのに「0%」と書かない（3E-02） */
  const reliefShare = (tiny: string): string => (relief < 0.01 ? tiny : percent(relief, 0));
  const reliefText = relief > 0 ? bwr.plant.opening(reliefShare(bwr.plant.underOne)) : t.shut;
  const waste = `${megawatts(reading.turbine - reading.electric + reading.bypass)} MWt`;
  const [wasteX, wasteY, wasteAnchor] = labels.condenser;
  // 右の端では、1 行に入らない
  const condenser = isTall
    ? pair('condenser', labels.condenser, t.condenser, `${t.waste} ${waste}`)
    : [word('condenser', labels.condenser, t.condenser), pair('waste', [wasteX, wasteY + letter * 1.12, wasteAnchor], t.waste, waste)];
  /** 炉心の左に並べる 3 つの、`i` 番目の高さ。炉心の中央にそろえる */
  const beside = (i: number): Place => [112, CORE.top + CORE.height / 2 + letter * (isShort ? 1.6 * (i - 1) - 0.3 : 2.6 * (i - 1) - 0.4), 'end'];
  const valveAt = (line: number): Place => [436, 29 + letter * (0.95 + 1.12 * line), 'middle'];
  const spoken = [figures.names.plant, `${t.rods} ${t.inserted(rods)}`, `${bwr.plant.void} ${bubbles}`, `${bwr.plant.pump} ${t.flow} ${flow}`, `${bwr.plant.valve} ${isFixed ? `${opening} ${bwr.plant.fixed}` : opening}`, `${t.relief} ${reliefText}`];
  return (
    <svg viewBox={viewBox} fontSize={letter} fill="var(--color-muted)" role="img" aria-label={spoken.join(events.joint)} className="block size-full">
      <Parts handle={handle} outside={outside} />
      {pair('pressure', [190, 66, 'middle'], bwr.plant.pressure, isShort ? fixed(state.pressure / 1e6, 3) : pressure(state.pressure, 3))}
      {pair('void', beside(0), bwr.plant.void, bubbles)}
      {pair('fuel', beside(1), t.fuel, celsius(reading.fuel, 0))}
      {pair('fission', beside(2), t.fission, percent(state.neutron, isShort ? 0 : 1))}
      {pair('rods', [112, 330, 'end'], t.rods, isShort ? rods : t.inserted(rods))}
      {isShort ? word('relief', [316, 54 + letter, 'middle'], relief > 0 ? reliefShare('<1%') : '', true) : pair('relief', [316, 54 + letter, 'middle'], t.relief, reliefText)}
      {isShort ? word('valve', valveAt(0), percent(valve, 0), true) : [word('valve', valveAt(0), bwr.plant.valve), word('valve-value', valveAt(1), opening, true), word('valve-fixed', valveAt(2), isFixed ? bwr.plant.fixed : '', true)]}
      {pair('flow', [344, 262, 'start'], bwr.plant.pump, isShort ? flow : `${t.flow} ${flow}`)}
      {word('turbine', labels.turbine, isShort ? percent(flows.turbine, 0) : `${t.turbine} ${percent(flows.turbine, 0)}`, isShort)}
      {pair('generator', labels.generator, t.generator, `${megawatts(reading.electric)} MWe`)}
      {isShort ? null : condenser}
      {isShort ? null : word('bypass', labels.bypass, `${bwr.plant.bypass} ${flows.bypass > 0 ? percent(flows.bypass, 1) : t.shut}`)}
    </svg>
  );
}
