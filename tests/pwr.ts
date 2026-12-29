// 加圧水型だけを扱うテストで使う型。画面と解説の型は、炉型の名前を省くと、どちらの炉型でもよい値になる（設計書 7.3）
import type * as Explain from '../src/explain';
import type { Around as AnyAround } from '../src/text';
import type * as Model from '../src/ui/model/player';

export type Player = Model.Player<'pwr'>;
export type Digest = Explain.Digest<'pwr'>;
export type Story = Explain.Story<'pwr'>;
export type Headline = Explain.Headline<'pwr'>;
export type Happened = Explain.Happened<'pwr'>;
export type Around = AnyAround<'pwr'>;
