// 長いテストの組の結果を、試験ごとにまとめて書く
import type { Reporter } from 'vitest/node';
import { Tally } from '../checks/report';

const round = (value: number): string => String(Number(value.toPrecision(5)));

export default class Summary implements Reporter {
  onTestRunEnd: NonNullable<Reporter['onTestRunEnd']> = (modules) => {
    const checks = new Map<string, { total: number; tally: Tally }>();
    let seconds = 0;
    for (const test of modules.flatMap((module) => [...module.children.allTests()])) {
      seconds += (test.diagnostic()?.duration ?? 0) / 1000;
      const { report } = test.meta();
      if (!report) continue;
      const { check, total, result } = report;
      const { tally } = checks.get(check) ?? { tally: new Tally() };
      checks.set(check, { total, tally: tally.add(result) });
    }
    for (const [check, { total, tally }] of checks) {
      const { checked, failures, counts, widths } = tally;
      // 組の分け方を間違えて、調べていないものがあれば、失敗にする
      if (checked !== total) process.exitCode = 1;
      console.log(`\n${check}: ${checked} / ${total} 件${checked === total ? '' : '（数が合わない）'}、満たさなかったこと ${failures.length} 件`);
      for (const failure of failures.slice(0, 5)) console.log(`  × ${failure}`);
      if (Object.keys(counts).length > 0) console.log(`  ${Object.entries(counts).map(([kind, amount]) => `${kind} ${amount}`).join('、')}`);
      for (const [name, [low, high]] of Object.entries(widths)) console.log(`  ${name}: ${round(low)} 〜 ${round(high)}`);
    }
    console.log(`\n組の時間の合計: ${Math.round(seconds)} 秒`);
  };
}
