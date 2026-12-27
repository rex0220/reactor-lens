import { useMemo } from 'react';
import type { Happening } from '../../explain';
import type { Span, Wave } from '../../share/look';
import type { Text } from '../../text';
import { fixed, shortClock } from '../../text/format';
import { type PlayerHandle, useShown } from '../hooks/use-player';
import type { Size } from '../hooks/use-size';
import type { Note } from '../model/landmarks';
import type { Point, Quantity } from '../model/line';
import { currentOf, digitsFor, labelsFor, pastOf, pathOf, rangeOf, ticksOf, timesIn, visibleOf } from '../model/plot';
import { Chart, fontFor, middle, widthOf } from './chart';

/** 画面に出す単位への換算 */
const percent = (share: number): number => share * 100;
const celsius = (kelvins: number): number => kelvins - 273.15;
const CONVERT: Readonly<Record<Quantity, (value: number) => number>> = { power: percent, neutron: percent, electric: percent, reactivity: (rho) => rho * 1e5, fuel: celsius, water: celsius, pressure: (pascals) => pascals / 1e6 };
/** 線の色（theme.css）。燃料の温度はドップラーと、水の温度は減速材と、同じ色 */
export const LINE_COLORS: Readonly<Record<Quantity, string>> = { power: 'thermal', neutron: 'fission', electric: 'electric', reactivity: 'ink', fuel: 'doppler', water: 'moderator', pressure: 'accent' };

/** 同じ単位の値を入れる、横に長い 1 段 */
interface Lane {
  /** 下に敷くものから */
  readonly quantities: readonly Quantity[];
  readonly unit: string;
  /** 縦の範囲の、いちばん狭い幅（画面に出す単位） */
  readonly least: number;
  /** 0 より下へ広げないか */
  readonly isPositive: boolean;
  /** 高さの割合 */
  readonly share: number;
}
const LANES: Readonly<Record<Wave, readonly Lane[]>> = {
  power: [
    { quantities: ['neutron', 'power', 'electric'], unit: '%', least: 10, isPositive: true, share: 1.5 },
    { quantities: ['reactivity'], unit: 'pcm', least: 20, isPositive: false, share: 1 },
  ],
  heat: [
    { quantities: ['fuel'], unit: '℃', least: 20, isPositive: true, share: 1 },
    { quantities: ['water'], unit: '℃', least: 5, isPositive: true, share: 1 },
    { quantities: ['pressure'], unit: 'MPa', least: 0.2, isPositive: true, share: 1 },
  ],
};
/** その組で描く線。凡例は、この順に書く */
export const LINES: Readonly<Record<Wave, readonly Quantity[]>> = { power: ['power', 'neutron', 'electric', 'reactivity'], heat: ['fuel', 'water', 'pressure'] };

type Mark = keyof Text['wave']['marks'];
/** 印を付けるできごと。制御棒が着いたことには付けない */
const MARKS: Readonly<Partial<Record<Happening['kind'], Mark>>> = { control: 'operation', scheduled: 'operation', scram: 'scram', 'relief-open': 'relief', 'relief-close': 'relief', 'range-end': 'end' };
/** 図に出ている範囲の印。いま見せている記録より後のものは、時刻が同じでも出さない */
const marksIn = (notes: readonly Note[], position: number, from: number, now: number): readonly { readonly tick: number; readonly name: Mark }[] =>
  notes.flatMap(({ position: at, what }) => {
    const name = MARKS[what.kind];
    return name !== undefined && at <= position && what.tick >= from && what.tick <= now ? [{ tick: what.tick, name }] : [];
  });

interface WaveFigureProps {
  readonly handle: PlayerHandle;
  readonly wave: Wave;
  readonly span: Span;
  readonly size: Size;
  /** 小さい図か。線だけを描く */
  readonly isSmall: boolean;
  readonly text: Text;
}

/** 波形（UI-06）。上から、同じ単位の値の段。横軸は、すべての段で同じ。描画のたびに描き直す。 */
export function WaveFigure({ handle, wave, span, size, isSmall, text }: WaveFigureProps) {
  const { player } = handle;
  const { state, position } = useShown(handle);
  const { oldest, notes } = player;
  const { ticksPerSecond } = player.plant;
  const ticks = span * ticksPerSecond;
  // いま見せている区間のほかは、記録が替わるまで変わらない
  const past = useMemo(() => pastOf(player, position, ticks), [player, position, ticks, oldest]);
  const [from, to] = rangeOf(state.tick, ticks);
  const points = visibleOf([...past, ...currentOf(player, position, state)], from);

  const t = text.wave;
  const { width, height } = size;
  const font = fontFor(size, 12);
  const lanes = LANES[wave];
  const names = lanes.map(({ quantities, unit }) => t.lane(quantities.length > 1 ? t.rated : t.quantities[quantities[0] as Quantity], unit));
  const [margin, end] = [font * 4.1, width - 12];
  // 目盛りの字が入る高さか、段の名前が入る幅が無ければ、小さい図と同じにする。線の名前は、図の下で分かる
  const isPlain = isSmall || height < font * (3 + 4 * lanes.length) || names.some((name) => widthOf(name, font) > end - margin);
  const [left, right, top, below, gap] = isPlain ? [4, width - 4, 2, 2, 5] : [margin, end, font * 1.25, font * 2, font * 1.45];
  const bottom = height - below;
  const x = (tick: number): number => left + ((right - left) * (tick - from)) / (to - from);
  const room = bottom - top - gap * lanes.length;
  const whole = lanes.reduce((sum, { share }) => sum + share, 0);

  /** 段の上の端 */
  const topOf = (i: number): number => top + gap * (i + 1) + (room * lanes.slice(0, i).reduce((sum, { share }) => sum + share, 0)) / whole;
  const drawLane = ({ quantities, least, isPositive, share }: Lane, i: number) => {
    const tall = (room * share) / whole;
    const high = topOf(i);
    const values = quantities.flatMap((key) => points.map((point) => CONVERT[key](point[key])));
    const [lowest, highest] = [values.reduce((a, b) => Math.min(a, b), Infinity), values.reduce((a, b) => Math.max(a, b), -Infinity)];
    const scale = ticksOf(lowest, highest, Math.min(Math.max(Math.floor(tall / (font * 1.8)), 2), 5), least, isPositive);
    const y = (value: number): number => high + tall * (1 - (value - scale.low) / (scale.high - scale.low));
    const lineOf = (key: Quantity): string => pathOf(points.map((point: Point) => ({ x: x(point.tick), y: y(CONVERT[key](point[key])) })));
    // 字が重なる高さなら、両端だけに書く
    const isTight = tall / (scale.values.length - 1) < font * 1.15;
    return (
      <g key={quantities.join()} data-part="lane">
        {scale.values.map((value, k) => (
          <g key={value}>
            <path d={`M${left} ${y(value)}H${right}`} className={value === 0 ? 'stroke-faint' : 'stroke-raised'} />
            {isPlain || (isTight && k > 0 && k < scale.values.length - 1) ? null : (
              <text x={left - 5} y={y(value) + middle(font)} textAnchor="end">
                {fixed(value, digitsFor(scale.step))}
              </text>
            )}
          </g>
        ))}
        {quantities.map((key) => (
          <path key={key} data-line={key} d={lineOf(key)} fill="none" stroke={`var(--color-${LINE_COLORS[key]})`} strokeWidth={isPlain || key === 'neutron' ? 1.5 : 2} strokeLinejoin="round" />
        ))}
      </g>
    );
  };

  const marks = marksIn(notes, position, from, state.tick).map(({ tick, name }) => ({ x: x(tick), name }));
  const markText = (names: readonly Mark[]): string => {
    const all = names.map((name) => t.marks[name]).join(t.joint);
    return widthOf(all, font) <= right || names.length < 2 ? all : t.others(t.marks[names.includes('scram') ? 'scram' : (names[0] as Mark)]);
  };
  const labels = isPlain ? [] : labelsFor(marks, (names) => widthOf(markText(names), font), 0, right, font * 0.8);
  const seconds = (tick: number): number => tick / ticksPerSecond;
  const widest = widthOf(shortClock(seconds(to)), font);
  const times = isPlain ? [] : timesIn(seconds(from), seconds(to), (span * (widest + Math.max(widest / 2, font))) / (right - left));
  return (
    <Chart size={size} font={font} label={t.heading(t.names[wave], t.spans[span])}>
      {times.map((time) => {
        const at = x(time * ticksPerSecond);
        return (
          <g key={time}>
            <path d={`M${at} ${top + gap}V${bottom}`} className="stroke-raised" />
            <text data-part="time" x={Math.min(at, width - widthOf(shortClock(time), font) / 2 - 1)} y={bottom + font * 1.7} textAnchor="middle">
              {shortClock(time)}
            </text>
          </g>
        );
      })}
      {/* 逃がし弁が続けて開くと、印が帯のように並ぶ。線を隠さないように、下に敷く */}
      {[...new Set(marks.map((mark) => mark.x.toFixed(0)))].map((at) => (
        <path key={at} data-part="mark" d={`M${at} ${top}V${bottom}`} className="stroke-here" strokeDasharray="4 3" />
      ))}
      {lanes.map(drawLane)}
      <path data-part="now" d={`M${x(state.tick)} ${top}V${bottom}`} className="stroke-here" strokeWidth={1.5} />
      {isPlain
        ? null
        : names.map((name, i) => (
            // 縦の線に重なっても読めるように、地の色で縁を取る
            <text key={name} data-part="lane-name" x={left} y={topOf(i) - font * 0.4} className="stroke-panel" strokeWidth={4} strokeLinejoin="round" paintOrder="stroke">
              {name}
            </text>
          ))}
      {labels.map(({ names, left: start }) => (
        <text key={start} data-part="mark-name" x={start} y={font} className="fill-ink">
          {markText(names)}
        </text>
      ))}
    </Chart>
  );
}

/** 波形の左が空いているわけ。空いていなければ null（1B-07） */
export function blankReason({ player: { shown, oldest, recordAt, plant } }: PlayerHandle, span: Span, text: Text, write: (seconds: number) => string): string | null {
  const [from] = rangeOf(shown.state.tick, span * plant.ticksPerSecond);
  const { tick } = recordAt(oldest).state;
  if (tick <= from) return null;
  // 上限で捨てた記録が無ければ、共有 URL で途中から開いた履歴の始まり（5.12）
  const { dropped, opened } = text.wave;
  return (oldest > 0 ? dropped : opened)(write(tick / plant.ticksPerSecond));
}
