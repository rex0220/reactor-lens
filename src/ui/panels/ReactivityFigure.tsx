import { useMemo } from 'react';
import { inspect, type Plant, type Readings } from '../../engine';
import type { Span } from '../../share/look';
import type { Text } from '../../text';
import { barPcm, fixed, signed } from '../../text/format';
import { type PlayerHandle, useShown } from '../hooks/use-player';
import type { Size } from '../hooks/use-size';
import { reachOf, widthFor } from '../model/plot';
import { Chart, fontFor, middle, widthOf } from './chart';

/** 上から並べる順。合計は、線で分ける。`rodsOut` は、棒を全部抜いたときの反応度で、合計には入らない（6.8） */
const PARTS = ['rods', 'doppler', 'moderator', 'total'] as const;
const SLOW_PARTS = ['rods', 'doppler', 'moderator', 'xenon', 'boron', 'total', 'rodsOut'] as const;
/** 沸騰水型。泡は、減速材と同じ場所に、同じ色で並べる（7.8） */
const BWR_PARTS = ['rods', 'doppler', 'void', 'total'] as const;
type Part = (typeof SLOW_PARTS)[number] | (typeof BWR_PARTS)[number];
/** その原子炉の図に出す行 */
const partsOf = ({ type, slow }: Plant): readonly Part[] => (type === 'bwr' ? BWR_PARTS : slow === null ? PARTS : SLOW_PARTS);
/** その行の反応度。その原子炉に無い行を読まないこと */
const valueOf = (readings: Readings, part: Part): number => ({ ...readings.reactivity, rodsOut: readings.type === 'pwr' ? readings.rodsOut : 0 } as Readonly<Record<Part, number>>)[part];
const COLORS: Readonly<Record<Part, string>> = { rods: 'rods', doppler: 'doppler', moderator: 'moderator', void: 'moderator', xenon: 'xenon', boron: 'boron', total: 'ink', rodsOut: 'ink' };
/** 枠だけの棒の、枠の太さ。その 2 倍より短い棒は、枠では描けないので、塗る（2E-01） */
const FRAME = 1.25;
/** 即発臨界の線を引く、目盛りの幅（pcm）の下限 */
const PROMPT_WIDTH = 1000;
/** 1 ピクセルの棒も出さない大きさ（pcm）。書いた桁で ±0.0 になる */
const NOTHING = 0.05;
/** 大きい図の幅に入れる、文字の大きさの数の下限 */
const LETTERS = 14;

/** 棒の置き方。`x` は、pcm から場所（ピクセル） */
interface Layout {
  readonly top: number;
  readonly row: number;
  readonly thickness: number;
  readonly x: (value: number) => number;
}

interface FigureProps {
  readonly handle: PlayerHandle;
  /** 波形の横軸の長さ（秒）。棒の目盛りの幅は、この範囲の最大で決める */
  readonly span: Span;
  readonly size: Size;
  readonly isSmall: boolean;
  readonly text: Text;
}

/** 目盛りと棒。描画のたびに描き直す */
function Bars({ handle, span, isSmall, font, text, small, layoutFor }: Omit<FigureProps, 'size'> & { readonly font: number; readonly small: number; readonly layoutFor: (width: number) => Layout }) {
  const { player } = handle;
  const { state, position } = useShown(handle);
  const { plant, oldest } = player;
  const now = inspect(plant, state);
  const parts = partsOf(plant);
  // 目盛りの幅は、記録が替わるまで変わらない
  const width = useMemo(() => widthFor(reachOf(player, position, span * player.plant.ticksPerSecond) * 1e5), [player, position, span, oldest]);
  const { top, row, thickness, x } = layoutFor(width);
  const before = !isSmall && position > oldest ? inspect(plant, player.recordAt(position - 1).state) : null;
  const bottom = top + row * parts.length;
  // 目盛りの数が隣と重なる幅なら、間を抜く。それでも重なるなら、中央に「±10」とだけ書く
  const need = widthOf(signed(width, 0), small) + 6;
  const every = x(width / 2) - x(0) >= need ? 1 : x(width) - x(0) >= need ? 2 : 4;
  const prompt = plant.kinetics.delayedFraction * 1e5;
  return (
    <>
      {[-width, -width / 2, 0, width / 2, width].map((value, i) => (
        <g key={i}>
          <path d={`M${x(value)} ${top}V${bottom}`} className={value === 0 ? 'stroke-faint' : 'stroke-raised'} />
          {isSmall || (i - 2) % every !== 0 ? null : (
            <text x={x(value)} y={bottom + font * 1.25} textAnchor="middle" fontSize={small}>
              {value !== 0 ? signed(value, 0) : every === 4 ? `±${fixed(width, 0)}` : '0'}
            </text>
          )}
        </g>
      ))}
      {parts.map((part, i) => {
        const value = valueOf(now, part) * 1e5;
        const y = top + row * (i + 0.5) - thickness / 2;
        // 1 ピクセルより短い棒は、0 の線の側をそろえて、1 ピクセルに伸ばす
        const wide = Math.abs(value) < NOTHING ? 0 : Math.max(Math.abs(x(value) - x(0)), 1);
        const left = value < 0 ? x(0) - wide : x(0);
        const color = `var(--color-${COLORS[part]})`;
        const bar =
          part === 'rodsOut' && wide >= FRAME * 2 ? (
            // 枠は線の両側に半分ずつ太るので、そのぶん内側に描く
            <rect data-part={part} x={left + FRAME / 2} y={y + FRAME / 2} width={Math.max(wide - FRAME, 0)} height={thickness - FRAME} rx={Math.min(2, thickness / 4)} fill="none" stroke={color} strokeWidth={FRAME} />
          ) : (
            <rect data-part={part} x={left} y={y} width={wide} height={thickness} rx={Math.min(2, thickness / 4)} fill={color} />
          );
        return (
          <g key={part}>
            {bar}
            {before === null ? null : <path data-part={`${part}-before`} d={`M${x(valueOf(before, part) * 1e5)} ${y - 3}v${thickness + 6}`} className="stroke-here" strokeWidth={2} />}
          </g>
        );
      })}
      {isSmall || width < PROMPT_WIDTH ? null : (
        <g data-part="prompt">
          <path d={`M${x(prompt)} ${top - 4}V${bottom}`} className="stroke-error" strokeWidth={1.5} strokeDasharray="6 4" />
          <text x={x(prompt)} y={top - 8} textAnchor="middle" fontSize={small} className="fill-ink">
            {text.reactivity.prompt(fixed(prompt, 0))}
          </text>
        </g>
      )}
    </>
  );
}

/** 反応度の内訳（UI-04・GEN-02）。始めの釣り合いからの変化を、0 を中心にした横の棒で示す。数字は、計測と同じときに書き直す（5.5）。 */
export function ReactivityFigure({ handle, span, size, isSmall, text }: FigureProps) {
  const { heading } = text.reactivity;
  const names: Readonly<Record<Part, string>> = { ...text.reactivity.parts, void: text.bwr.reactivity.void };
  const { plant, shown } = handle.player;
  const now = inspect(plant, shown.state);
  const parts = partsOf(plant);
  const written = (part: Part): string => barPcm(valueOf(now, part));
  // 名前と数で 10 文字あまり。文字を大きくした狭い窓でも、棒の場所を残す。小さい図は、広い窓にしか出ないので、縮めない
  const font = isSmall ? fontFor(size, 12) : Math.min(fontFor(size, 13), size.width / LETTERS);
  const [top, below] = isSmall ? [2, 2] : [font * 1.9, font * 2];
  const row = (size.height - top - below) / parts.length;
  // 名前と数字の欄を引いた残りに、棒を描く。どの値でも、欄の幅は変えない
  const left = Math.max(...parts.map((part) => widthOf(names[part], font))) + 14;
  const right = widthOf('−4,526.0', font) + 12;
  const layoutFor = (width: number): Layout => ({ top, row, thickness: Math.min(fontFor(size, 24), row * 0.62), x: (value) => left + ((size.width - left - right) * (value / width + 1)) / 2 });
  return (
    <Chart size={size} font={font} label={`${heading}: ${parts.map((part) => `${names[part]} ${written(part)}`).join(text.events.joint)}`}>
      {/* 合計を、足し算の内訳と、「全部抜くと」から分ける */}
      {parts.map((_, i) => (parts[i] === 'total' || parts[i - 1] === 'total' ? <path key={i} data-part="rule" d={`M4 ${top + row * i}H${size.width - 4}`} className="stroke-line" /> : null))}
      <Bars handle={handle} span={span} isSmall={isSmall} font={font} small={Math.min(fontFor(size, 12), font)} text={text} layoutFor={layoutFor} />
      {parts.map((part, i) => {
        const y = top + row * (i + 0.5) + middle(font);
        return (
          <g key={part}>
            <text x={left - 8} y={y} textAnchor="end" className={part === 'total' ? 'fill-ink font-bold' : ''}>
              {names[part]}
            </text>
            <text x={size.width - 4} y={y} textAnchor="end" className="fill-ink font-mono font-semibold tabular-nums">
              {written(part)}
            </text>
          </g>
        );
      })}
    </Chart>
  );
}
