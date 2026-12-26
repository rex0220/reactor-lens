// エンジンの公開 API（docs/architecture.md 3.7）。
//
// 純粋な TypeScript だけを置く。React・DOM・ブラウザーの API・時計・乱数を使わない（要件 ENG-01・ENG-02）。
export type * from './definition/types';
export { FORMAT, parsePlant, type ParseResult, VERSION } from './definition/parse';
export type { Plant } from './definition/compile';
