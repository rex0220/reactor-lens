import { useSyncExternalStore } from 'react';
import { inspect, type ReactorType, readRodControl, type RodControlReadings } from '../../engine';
import type { Text } from '../../text';
import { celsius, megawatts, percent, pressure, smallPercent, writerFor } from '../../text/format';
import { type PlayerHandle, useShown } from '../hooks/use-player';
import type { Size } from '../hooks/use-size';
import { drawingOf, frameFor, type Shape } from '../model/plant';
import { BwrPlantFigure } from './BwrPlantFigure';
import { widthOf } from './chart';
import { lettering, Machinery, type MachineryPlaces, Marks, Pipe, type Place, Valve } from './plant-parts';

/** 2 次系の置き方。1 次系の形は、どちらの並びでも同じ */
interface Secondary extends MachineryPlaces {
  /** 蒸気の管。逃げる蒸気の管が分かれるところ `branch` までと、そこからタービンまで */
  readonly steam: string;
  readonly branch: string;
  readonly toTurbine: string;
  readonly dump: string;
  readonly feed: string;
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

interface PartsProps {
  readonly handle: PlayerHandle<'pwr'>;
  readonly secondary: Secondary;
}

/** 部品。描画のたびに、これだけを描き直す */
function Parts({ handle, secondary }: PartsProps) {
  const { player, drift, watch } = handle;
  const { state } = useShown(handle);
  const offsets = useSyncExternalStore(watch, () => drift.offsets);
  const drawing = drawingOf(player.plant, state);
  const { flows, isPumpOn } = drawing;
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
      <Machinery places={secondary} steam={drawing.steam} isOn={flows.turbine > 0} />
      <Valve part="dump" x={secondary.dumpValve[0]} y={secondary.dumpValve[1]} isOpen={flows.dump > 0} turn={90} />
    </>
  );
}

export interface PlantFigureProps<T extends ReactorType = ReactorType> {
  readonly handle: PlayerHandle<T>;
  readonly size: Size;
  /** 小さい図か。文字を出さない */
  readonly isSmall: boolean;
  readonly text: Text;
}

/** 系統図（UI-03・UI-18、docs/architecture.md 5.7・7.8）。数字は、計測と同じ間隔で描き直す。同じ値が、2 か所で違って見えないようにするため。 */
export function PlantFigure({ handle, ...others }: PlantFigureProps) {
  return handle.player.plant.type === 'bwr' ? <BwrPlantFigure {...others} handle={handle as PlayerHandle<'bwr'>} /> : <PwrPlantFigure {...others} handle={handle as PlayerHandle<'pwr'>} />;
}

/** 制御棒を動かしているのは、自動の調整か、手か。自動なら、動かしている向きも返す。計算しない原子炉と、スクラムの後は null */
function rodModeOf(control: RodControlReadings | null, isScrammed: boolean): keyof Text['plant']['rodModes'] | null {
  if (control === null || isScrammed) return null;
  if (!control.isAuto) return 'manual';
  return control.way === 0 ? 'auto' : control.way > 0 ? 'in' : 'out';
}

function PwrPlantFigure({ handle, size, isSmall, text }: PlantFigureProps<'pwr'>) {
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

  const { word, pair } = lettering({ letter, isShort, isBare });

  const write = writerFor(plant);
  const waste = write.thermal(reading.turbine - reading.electric + reading.dump);
  const [wasteX, wasteY, wasteAnchor] = labels.condenser;
  // 右の端では、1 行に入らない
  const condenser = isTall
    ? pair('condenser', labels.condenser, t.condenser, `${t.waste} ${waste}`)
    : [word('condenser', labels.condenser, t.condenser), pair('waste', [wasteX, wasteY + letter * 1.12, wasteAnchor], t.waste, waste)];

  const rods = percent(rod, 0);
  const fissionX = 112;
  /** 起動の小さい出力は、字が長い。名前を省く大きさでは、1 桁の数字で書く。それでも図の左の端を越えるなら、沸騰水型の逃がし弁と同じく「<1%」にする（8.8） */
  const briefly = (share: number): string => {
    const written = `${smallPercent(share * 100, 1).text}%`;
    // 太い字の幅は見積もりなので、1 割の余裕を見る
    return share < 0.01 && widthOf(written, letter) * 1.1 > fissionX - Number(viewBox.split(' ')[0]) ? '<1%' : written;
  };
  const fission = isShort && plant.startup !== null ? briefly(state.neutron) : write.share(state.neutron);
  const flow = percent(state.flow, state.flow < 0.1 ? 1 : 0);
  const relief = `${t.relief} ${isReliefOpen ? t.open : t.shut}`;
  const pump = `${t.pump} ${isPumpOn ? controls.on : controls.off}`;
  /** 自動の調整が、制御棒を動かしているか。スクラムの後は、書かない（9.8） */
  const mode = rodModeOf(readRodControl(plant, state), state.scram !== null);
  const [modeText, modeName] = mode === null ? ['', ''] : (t.rodModes[mode] as [string, string]);
  const spoken = [figures.names.plant, `${t.rods} ${t.inserted(rods)}`, ...(mode === null ? [] : [modeName]), pump, `${t.flow} ${flow}`, relief];
  return (
    <svg viewBox={viewBox} fontSize={letter} fill="var(--color-muted)" role="img" aria-label={spoken.join(events.joint)} className="block size-full">
      <Parts handle={handle} secondary={secondary} />
      {pair('rods', [112, 122, 'end'], t.rods, isShort ? rods : t.inserted(rods))}
      {word('rod-mode', [112, 122 + letter * (isShort ? 1.72 : 2.24), 'end'], modeText, true)}
      {pair('fuel', [112, 214, 'end'], t.fuel, celsius(reading.fuel, 0))}
      {pair('fission', [fissionX, 214 + letter * (isShort ? 1.6 : 2.6), 'end'], t.fission, fission)}
      {pair('pressurizer', [292, 72, 'start'], t.pressurizer, pressure(state.pressure))}
      {word('relief', [250, Math.max(26, letter), 'end'], isShort ? (isReliefOpen ? t.open : '') : relief)}
      {pair('outlet', [218, 218, 'start'], t.outlet, celsius(reading.outlet, 1))}
      {pair('inlet', [218, 218 + letter * (isShort ? 2.4 : 2.6), 'start'], t.inlet, celsius(reading.inlet, 1))}
      {isTall ? pair('flow', [145, 384, 'middle'], pump, `${t.flow} ${flow}`) : word('flow', [258, 372 + letter, 'middle'], isShort ? `${t.flow} ${flow}` : `${pump}${events.joint}${t.flow} ${flow}`, true)}
      {isTall ? word('steam-generator', labels.steamGenerator, `${isShort ? '' : `${t.steamGenerator} `}${celsius(state.steamSide, 1)}`, true) : pair('steam-generator', labels.steamGenerator, t.steamGenerator, celsius(state.steamSide, 1))}
      {word('turbine', labels.turbine, isShort ? percent(flows.turbine, 0) : `${t.turbine} ${percent(flows.turbine, 0)}`, isShort)}
      {pair('generator', labels.generator, t.generator, `${megawatts(reading.electric)} MWe`)}
      {isShort ? null : condenser}
      {isShort ? null : word('dump', labels.dump, `${t.dump} ${flows.dump > 0 ? write.share(flows.dump) : t.shut}`)}
    </svg>
  );
}
