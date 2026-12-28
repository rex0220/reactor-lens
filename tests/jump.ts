// 何時間も先から始めるテストで使う道具
import { createSession, type Plant, restoreState, type State } from '../src/engine/pwr-only';
import { compilePlant } from '../src/engine/definition/compile';

/** 0.1 秒の刻みにした、同じ原子炉 */
export const quickly = ({ definition }: Plant): Plant => compilePlant(definition, 10);

/** 粗い刻みで `seconds` 秒まで進めた状態を、製品の刻みの状態に直す。何時間も先から始めるため */
export function jump(plant: Plant, seconds: number): State {
  const session = createSession(quickly(plant));
  while (session.current.state.tick < seconds * 10) if (session.step(60)) throw new Error('進めない');
  const { state } = session.current;
  const found = restoreState(plant, { ...state, tick: state.tick * 20, scram: state.scram && { ...state.scram, tick: state.scram.tick * 20 } });
  if (!found) throw new Error('断った');
  return found;
}
