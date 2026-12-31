import { FIGURES, type Figure, type Look, SPANS, wavesOf } from '../../share/look';
import type { Text } from '../../text';
import { clock } from '../../text/format';
import type { PlayerHandle } from '../hooks/use-player';
import { type Size, useSize } from '../hooks/use-size';
import type { Player } from '../model/player';
import { Segments } from './Button';
import { Key } from './chart';
import { Panel } from './Panel';
import { PlantFigure } from './PlantFigure';
import { ReactivityFigure } from './ReactivityFigure';
import { blankReason, isDashed, LINE_COLORS, linesOf, namesOf, WaveFigure } from './WaveFigure';

/** 大きさがまだ分からないときの、仮の大きさ（ピクセル） */
const ASSUMED: Size = { width: 480, height: 360, rootText: 16 };

interface FiguresProps {
  readonly handle: PlayerHandle;
  readonly look: Look;
  readonly text: Text;
}

/** 図 1 つ */
function Drawing({ figure, handle, look: { wave, span }, isSmall, text }: FiguresProps & { readonly figure: Figure; readonly isSmall: boolean }) {
  const [measured, measure] = useSize();
  const size = measured ?? ASSUMED;
  const draw = () => {
    if (size.width === 0 || size.height === 0) return null; // 狭い窓では、小さい図を出さない
    const common = { handle, size, isSmall, text };
    if (figure === 'plant') return <PlantFigure {...common} />;
    if (figure === 'reactivity') return <ReactivityFigure {...common} span={span} />;
    return <WaveFigure {...common} wave={wave} span={span} />;
  };
  return (
    <div ref={measure} className="relative min-h-0 flex-1">
      <div className="absolute inset-0">{draw()}</div>
    </div>
  );
}

/** 見せている時刻。動いている間は、桁を変えない */
function shownTime({ motion, shown, speed, length, plant }: Player, text: Text): string {
  const seconds = shown.state.tick / plant.ticksPerSecond;
  if (motion === 'still' || motion === 'work') return clock(seconds, text.time);
  return clock(seconds, text.time, (motion === 'run' ? speed <= 10 : length <= 1) ? 1 : 0);
}

/** 図の下の説明。線や印の名前と、図だけでは分からないこと */
function FigureNote({ handle, look: { figure, wave, span }, text }: FiguresProps) {
  const { plant: p, reactivity: r, wave: w, bwr } = text;
  const { plant } = handle.player;
  const isBwr = plant.type === 'bwr';
  if (figure === 'plant') return isBwr ? bwr.plant.note : p.note;
  if (figure === 'reactivity')
    return (
      <>
        {plant.startup === null ? r.note : text.startup.reactivityNote}{' '}
        <Key color="here" isLine={false}>
          {r.before}
        </Key>{' '}
        {isBwr ? bwr.reactivity.noSlow : plant.slow === null ? r.noSlow : r.rodsOut}
      </>
    );
  // 崩壊熱を無しにすると、熱出力と核分裂の出力の線は重なる（1B-01）
  const note = wave === 'level' ? w.level : wave !== 'power' ? w.scaled : plant.kinetics.decayGroups.length > 0 ? w.decay : '';
  const reason = blankReason(handle, span, text, (seconds) => clock(seconds, text.time));
  const { quantities } = namesOf(plant.type, text);
  return (
    <>
      {linesOf(plant.type, wave).map((key) => (
        <Key key={key} color={LINE_COLORS[key]} isDashed={isDashed(key)}>
          {quantities[key]}
        </Key>
      ))}
      {/* 狭い窓では、図の高さを優先する */}
      <span className="max-md:hidden">{note}</span>
      {reason === null ? null : <span className="text-changed"> {reason}</span>}
    </>
  );
}

/** 大きい図の欄。いまの時刻と、どの図を大きく見るかを選ぶ欄を、上に置く（UI-01・5.6）。 */
export function FigurePanel({ handle, look, onLook, text }: FiguresProps & { readonly onLook: (changes: Partial<Look>) => void }) {
  const { figures: t, wave: w } = text;
  const { figure, wave, span } = look;
  const { plant } = handle.player;
  const { waves } = namesOf(plant.type, text);
  return (
    <Panel
      title={t.names[figure]}
      area="figure"
      tools={
        <>
          {/* 「15 時間 43 分 55.08 秒」は、文字を大きくした狭い窓の 1 行に入らない。1 行に入る間は、折り返さない */}
          <span className="mr-auto font-mono text-[0.9375rem] font-semibold text-here tabular-nums">{shownTime(handle.player, text)}</span>
          <Segments label={t.title} current={figure} choices={FIGURES.map((key) => ({ key, label: t.names[key] }))} onChoose={(key) => onLook({ figure: key })} />
          {figure === 'wave' ? (
            <>
              <Segments label={w.title} current={wave} choices={wavesOf(plant).map((key) => ({ key, label: waves[key] }))} onChoose={(key) => onLook({ wave: key })} />
              <Segments label={w.span} current={span} choices={SPANS.map((key) => ({ key, label: w.spans[key] }))} onChoose={(key) => onLook({ span: key })} />
            </>
          ) : null}
        </>
      }
    >
      <div className="flex h-full flex-col">
        <Drawing key={figure} figure={figure} handle={handle} look={look} isSmall={false} text={text} />
        <p className="figure-note text-xs text-muted">
          {/* 炉型の名前。上の欄に入らない、狭い窓だけに出す。読み上げは、実験を選ぶ欄にある。時刻の横に置くと、時刻が長くなったときに 1 行ふえて、図が縮む（付録 C.23） */}
          <span aria-hidden="true" className="mr-1.5 font-semibold whitespace-nowrap md:hidden">
            {text.types[plant.type].name}
          </span>
          <FigureNote handle={handle} look={look} text={text} />
        </p>
      </div>
    </Panel>
  );
}

/** 小さい図の欄。大きく見ていない 2 つを出す */
export function MiniFigures({ handle, look, text }: FiguresProps) {
  const { figures, reactivity, wave } = text;
  const titles: Readonly<Record<Figure, string>> = { plant: figures.names.plant, reactivity: reactivity.heading, wave: wave.heading(namesOf(handle.player.plant.type, text).waves[look.wave], wave.spans[look.span]) };
  return (
    <div className="minis">
      {FIGURES.filter((figure) => figure !== look.figure).map((figure) => (
        <Panel key={figure} title={titles[figure]}>
          <div className="flex h-full flex-col">
            <Drawing figure={figure} handle={handle} look={look} isSmall text={text} />
          </div>
        </Panel>
      ))}
    </div>
  );
}
