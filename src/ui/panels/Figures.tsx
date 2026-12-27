import { FIGURES, type Figure, type Look } from '../../share/look';
import type { Text } from '../../text';
import { clock } from '../../text/format';
import type { PlayerHandle } from '../hooks/use-player';
import { type Size, useSize } from '../hooks/use-size';
import type { Player } from '../model/player';
import { Segments } from './Button';
import { Panel } from './Panel';
import { PlantFigure } from './PlantFigure';

/** 大きさがまだ分からないときの、仮の大きさ（ピクセル） */
const ASSUMED: Size = { width: 480, height: 360, rootText: 16 };

interface FiguresProps {
  readonly handle: PlayerHandle;
  readonly look: Look;
  readonly text: Text;
}

/** 図 1 つ */
function Drawing({ figure, handle, isSmall, text }: { readonly figure: Figure; readonly handle: PlayerHandle; readonly isSmall: boolean; readonly text: Text }) {
  const [measured, measure] = useSize();
  const size = measured ?? ASSUMED;
  const draw = () => {
    if (size.width === 0 || size.height === 0) return null; // 狭い窓では、小さい図を出さない
    if (figure === 'plant') return <PlantFigure handle={handle} size={size} isSmall={isSmall} text={text} />;
    return <p className="text-[0.8125rem] text-faint">{text.pending}</p>;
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

/** 大きい図の欄。いまの時刻と、どの図を大きく見るかを選ぶ欄を、上に置く（UI-01・5.6）。 */
export function FigurePanel({ handle, look: { figure }, onLook, text }: FiguresProps & { readonly onLook: (changes: Partial<Look>) => void }) {
  const { figures: t } = text;
  return (
    <Panel
      title={t.names[figure]}
      area="figure"
      tools={
        <>
          <span className="mr-auto font-mono text-[0.9375rem] font-semibold whitespace-nowrap text-here tabular-nums">{shownTime(handle.player, text)}</span>
          <Segments label={t.title} current={figure} choices={FIGURES.map((key) => ({ key, label: t.names[key] }))} onChoose={(key) => onLook({ figure: key })} />
        </>
      }
    >
      <div className="flex h-full flex-col">
        <Drawing key={figure} figure={figure} handle={handle} isSmall={false} text={text} />
        {figure === 'plant' ? <p className="figure-note text-xs text-muted">{text.plant.note}</p> : null}
      </div>
    </Panel>
  );
}

/** 小さい図の欄。大きく見ていない 2 つを出す */
export function MiniFigures({ handle, look, text }: FiguresProps) {
  const { names } = text.figures;
  return (
    <div className="minis">
      {FIGURES.filter((figure) => figure !== look.figure).map((figure) => (
        <Panel key={figure} title={names[figure]}>
          <div className="flex h-full flex-col">
            <Drawing figure={figure} handle={handle} isSmall text={text} />
          </div>
        </Panel>
      ))}
    </div>
  );
}
