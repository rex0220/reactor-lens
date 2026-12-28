import { useSyncExternalStore } from 'react';
import { inspect } from '../../engine/pwr-only';
import type { Text } from '../../text';
import { celsius, megawatts, percent, pressure } from '../../text/format';
import { type PlayerHandle, useShown } from '../hooks/use-player';
import type { Size } from '../hooks/use-size';
import { dashFor, drawingOf, frameFor, PITCH, type Shape } from '../model/plant';

type Anchor = 'start' | 'middle' | 'end';
type Place = readonly [x: number, y: number, anchor: Anchor];
/** 2 次系の置き方。1 次系の形は、どちらの並びでも同じ */
interface Secondary {
  /** 蒸気の管。逃げる蒸気の管が分かれるところ `branch` までと、そこからタービンまで */
  readonly steam: string;
  readonly branch: string;
  readonly toTurbine: string;
  readonly dump: string;
  readonly feed: string;
  readonly exhaust: string;
  readonly turbine: string;
  readonly shaft: string;
  readonly generator: readonly [x: number, y: number];
  readonly condenser: readonly [x: number, y: number];
  readonly dumpValve: readonly [x: number, y: number];
  readonly labels: { readonly turbine: Place; readonly generator: Place; readonly condenser: Place; readonly dump: Place; readonly steamGenerator: Place };
}
const SECONDARIES: Readonly<Record<Shape, Secondary>> = {
  wide: {
    steam: 'M420 62V34H504',
    branch: 'M504 34',
    toTurbine: 'H544V92',
    dump: 'M504 34V232H534',
    feed: 'M574 258V300H457',
    exhaust: 'M580 138V206',
    turbine: 'M544 78L624 56V148L544 126z',
    shaft: 'M624 102h22',
    generator: [670, 102],
    condenser: [536, 206],
    dumpValve: [504, 74],
    labels: { turbine: [556, 46, 'start'], generator: [670, 146, 'middle'], condenser: [650, 226, 'start'], dump: [504, 22, 'middle'], steamGenerator: [472, 330, 'start'] },
  },
  tall: {
    steam: 'M420 62V34H496V474',
    branch: 'M496 474',
    toTurbine: 'H402',
    dump: 'M496 474V604H404',
    feed: 'M298 604H216V402H474V300H462',
    exhaust: 'M350 524V578',
    turbine: 'M402 460L320 438V530L402 508z',
    shaft: 'M320 484h-32',
    generator: [264, 484],
    condenser: [298, 578],
    dumpValve: [496, 544],
    labels: { turbine: [362, 428, 'middle'], generator: [264, 524, 'middle'], condenser: [350, 650, 'middle'], dump: [484, 548, 'end'], steamGenerator: [470, 389, 'end'] },
  },
};
const HOT_LEG = 'M205 190H350V312H402V140a18 18 0 0 1 36 0V350H300';
const COLD_LEG = 'M300 350H165V318';
/** 蒸気発生器を通って、冷えていく側。熱い配管の上に重ねる */
const COOLED = 'M438 158V350H300';

/** 炉心の上の端と高さ。棒は、挿入率のぶんだけ下がる */
const CORE = { top: 196, height: 88 } as const;
/** 5 本のうち、両端と中央が動かす棒、間の 2 本が停止用の棒 */
const RODS = [-24, -12, 0, 12, 24] as const;

const Pipe = ({ d, color, width = 11 }: { readonly d: string; readonly color: string; readonly width?: number }) => <path d={d} fill="none" stroke={color} strokeWidth={width} strokeLinejoin="round" />;
/** 流れの印。長さと速さが、流れの大きさに比例する */
function Marks({ d, flow, offset }: { readonly d: string; readonly flow: number; readonly offset: number }) {
  const dash = dashFor(flow);
  return dash === 0 ? null : <path d={d} data-part="marks" fill="none" stroke="var(--color-ink)" strokeWidth={2.6} strokeDasharray={`${dash} ${PITCH - dash}`} strokeDashoffset={-offset} opacity={0.85} />;
}
/** 弁。閉じていれば、間に棒を立てる。開いていれば、間を空ける。色だけに頼らない（1D-03） */
const VALVES = { open: 'M-9 -7v14l6 -4.7v-4.6zM9 -7v14l-6 -4.7v-4.6z', shut: 'M-9 -7v14l18 -14v14zM0 -9v18' } as const;
const Valve = ({ x, y, isOpen, turn = 0, part }: { readonly x: number; readonly y: number; readonly isOpen: boolean; readonly turn?: number; readonly part: string }) => (
  <path data-part={part} data-open={isOpen} d={VALVES[isOpen ? 'open' : 'shut']} transform={`translate(${x} ${y}) rotate(${turn})`} fill={isOpen ? 'var(--color-changed)' : 'var(--color-metal)'} stroke="var(--color-ink)" />
);

interface PartsProps {
  readonly handle: PlayerHandle;
  readonly secondary: Secondary;
}

/** 部品。描画のたびに、これだけを描き直す */
function Parts({ handle, secondary }: PartsProps) {
  const { player, drift, watch } = handle;
  const { state } = useShown(handle);
  const offsets = useSyncExternalStore(watch, () => drift.offsets);
  const drawing = drawingOf(player.plant, state);
  const { flows, isPumpOn } = drawing;
  const [generatorX, generatorY] = secondary.generator;
  const [condenserX, condenserY] = secondary.condenser;
  return (
    <>
      <rect x="122" y="92" width="86" height="236" rx="38" fill="var(--color-vessel)" stroke="var(--color-metal)" strokeWidth="5" />
      <rect data-part="core" x="133" y={CORE.top} width="64" height={CORE.height} rx="4" fill={drawing.fuel} opacity={0.3 + 0.7 * drawing.glow} />
      {RODS.map((x, i) => {
        const isShutdown = i % 2 === 1;
        const top = CORE.top - CORE.height * (1 - (isShutdown ? drawing.shutdown : drawing.rod));
        return (
          <g key={x} data-part={isShutdown ? 'shutdown' : 'rod'}>
            <path d={`M${165 + x} 70V${top}`} stroke="var(--color-metal)" strokeWidth="2" />
            <rect x={162 + x} y={top} width="6" height={CORE.height} rx="2" fill={isShutdown ? 'var(--color-shutdown)' : 'var(--color-rods)'} />
          </g>
        );
      })}
      <path d="M380 316V96a20 34 0 0 1 80 0V316z" fill={drawing.steam} fillOpacity="0.2" stroke="var(--color-metal)" strokeWidth="4" />
      <Pipe d="M262 146V190" color={drawing.hot} width={7} />
      <Pipe d={HOT_LEG} color={drawing.hot} />
      <Pipe d={COOLED} color={drawing.cold} />
      <Pipe d={COLD_LEG} color={drawing.cold} />
      <Pipe d={secondary.dump} color={drawing.steam} width={5} />
      <Pipe d={secondary.steam + secondary.toTurbine} color={drawing.steam} width={8} />
      <Pipe d={secondary.feed} color="var(--color-feed)" width={6} />
      <Marks d={HOT_LEG} flow={flows.primary} offset={offsets.primary} />
      <Marks d={COLD_LEG} flow={flows.primary} offset={offsets.primary} />
      <Marks d={secondary.steam} flow={flows.turbine + flows.dump} offset={offsets.turbine + offsets.dump} />
      <Marks d={secondary.branch + secondary.toTurbine} flow={flows.turbine} offset={offsets.turbine} />
      <Marks d={secondary.feed} flow={flows.turbine + flows.dump} offset={offsets.turbine + offsets.dump} />
      <Marks d={secondary.dump} flow={flows.dump} offset={offsets.dump} />

      <rect x="240" y="44" width="44" height="104" rx="20" fill="var(--color-vessel)" stroke="var(--color-metal)" strokeWidth="4" />
      <path data-part="level" d={`M243 ${142 - 88 * drawing.level}H281V128a16 16 0 0 1 -16 16h-6a16 16 0 0 1 -16 -16z`} fill={drawing.pressurizer} opacity="0.85" />
      <path d="M262 44V26" stroke="var(--color-metal)" strokeWidth="4" />
      <Valve part="relief" x={262} y={22} isOpen={drawing.isReliefOpen} />
      <g data-part="pump" data-on={isPumpOn}>
        <circle cx="282" cy="350" r="19" fill="var(--color-vessel)" stroke={isPumpOn ? 'var(--color-ok)' : 'var(--color-error)'} strokeWidth="3" />
        {isPumpOn ? <path d="M290 340v20l-17 -10z" fill="var(--color-ok)" /> : <path d="M275 343l14 14m0 -14l-14 14" stroke="var(--color-error)" strokeWidth="3" />}
      </g>
      <path d={secondary.exhaust} stroke={drawing.steam} strokeWidth="12" />
      <path d={secondary.turbine} fill="var(--color-vessel)" stroke="var(--color-metal)" strokeWidth="4" />
      <path d={secondary.shaft} stroke="var(--color-metal)" strokeWidth="6" />
      <circle cx={generatorX} cy={generatorY} r="24" fill="var(--color-vessel)" stroke={flows.turbine > 0 ? 'var(--color-electric)' : 'var(--color-metal)'} strokeWidth="3" />
      <rect x={condenserX} y={condenserY} width="104" height="52" rx="6" fill="var(--color-vessel)" stroke="var(--color-metal)" strokeWidth="4" />
      <path d={`M${condenserX + 12} ${condenserY + 26}c8 -12 16 12 24 0s16 12 24 0s16 12 24 0`} fill="none" stroke="var(--color-feed)" strokeWidth="4" />
      <Valve part="dump" x={secondary.dumpValve[0]} y={secondary.dumpValve[1]} isOpen={flows.dump > 0} turn={90} />
    </>
  );
}

interface PlantFigureProps {
  readonly handle: PlayerHandle;
  readonly size: Size;
  /** 小さい図か。文字を出さない */
  readonly isSmall: boolean;
  readonly text: Text;
}

/** 系統図（UI-03、docs/architecture.md 5.7）。数字は、計測と同じ間隔で描き直す。同じ値が、2 か所で違って見えないようにするため。 */
export function PlantFigure({ handle, size, isSmall, text }: PlantFigureProps) {
  const {
    plant,
    shown: { state },
  } = handle.player;
  const { plant: t, figures, controls, events } = text;
  const { flows, isPumpOn, isReliefOpen, rod } = drawingOf(plant, state);
  const reading = inspect(plant, state);
  const { shape, text: letter, isShort, isBare, viewBox } = frameFor(size, isSmall, size.rootText);
  const isTall = shape === 'tall';
  const secondary = SECONDARIES[shape];
  const { labels } = secondary;

  const word = (key: string, [x, y, anchor]: Place, written: string, isStrong = false) =>
    isBare || written === '' ? null : (
      <text key={key} x={x} y={y} textAnchor={anchor} {...(isStrong ? { fontWeight: 700, fill: 'var(--color-ink)' } : {})}>
        {written}
      </text>
    );
  /** 名前と値を 2 行で書く。名前を省くときは、値を真ん中に寄せる */
  const pair = (key: string, [x, y, anchor]: Place, name: string, value: string) =>
    isShort ? word(key, [x, y + letter * 0.6, anchor], value, true) : [word(key, [x, y, anchor], name), word(`${key}-value`, [x, y + letter * 1.12, anchor], value, true)];

  const waste = `${megawatts(reading.turbine - reading.electric + reading.dump)} MWt`;
  const [wasteX, wasteY, wasteAnchor] = labels.condenser;
  // 右の端では、1 行に入らない
  const condenser = isTall
    ? pair('condenser', labels.condenser, t.condenser, `${t.waste} ${waste}`)
    : [word('condenser', labels.condenser, t.condenser), pair('waste', [wasteX, wasteY + letter * 1.12, wasteAnchor], t.waste, waste)];

  const rods = percent(rod, 0);
  const flow = percent(state.flow, state.flow < 0.1 ? 1 : 0);
  const relief = `${t.relief} ${isReliefOpen ? t.open : t.shut}`;
  const pump = `${t.pump} ${isPumpOn ? controls.on : controls.off}`;
  return (
    <svg viewBox={viewBox} fontSize={letter} fill="var(--color-muted)" role="img" aria-label={[figures.names.plant, `${t.rods} ${t.inserted(rods)}`, pump, `${t.flow} ${flow}`, relief].join(events.joint)} className="block size-full">
      <Parts handle={handle} secondary={secondary} />
      {pair('rods', [112, 122, 'end'], t.rods, isShort ? rods : t.inserted(rods))}
      {pair('fuel', [112, 214, 'end'], t.fuel, celsius(reading.fuel, 0))}
      {pair('fission', [112, 214 + letter * (isShort ? 1.6 : 2.6), 'end'], t.fission, percent(state.neutron, 1))}
      {pair('pressurizer', [292, 72, 'start'], t.pressurizer, pressure(state.pressure))}
      {word('relief', [250, Math.max(26, letter), 'end'], isShort ? (isReliefOpen ? t.open : '') : relief)}
      {pair('outlet', [218, 218, 'start'], t.outlet, celsius(reading.outlet, 1))}
      {pair('inlet', [218, 218 + letter * (isShort ? 2.4 : 2.6), 'start'], t.inlet, celsius(reading.inlet, 1))}
      {isTall ? pair('flow', [145, 384, 'middle'], pump, `${t.flow} ${flow}`) : word('flow', [258, 372 + letter, 'middle'], isShort ? `${t.flow} ${flow}` : `${pump}${events.joint}${t.flow} ${flow}`, true)}
      {isTall ? word('steam-generator', labels.steamGenerator, `${isShort ? '' : `${t.steamGenerator} `}${celsius(state.steamSide, 1)}`, true) : pair('steam-generator', labels.steamGenerator, t.steamGenerator, celsius(state.steamSide, 1))}
      {word('turbine', labels.turbine, isShort ? percent(flows.turbine, 0) : `${t.turbine} ${percent(flows.turbine, 0)}`, isShort)}
      {pair('generator', labels.generator, t.generator, `${megawatts(reading.electric)} MWe`)}
      {isShort ? null : condenser}
      {isShort ? null : word('dump', labels.dump, `${t.dump} ${flows.dump > 0 ? percent(flows.dump, 1) : t.shut}`)}
    </svg>
  );
}
