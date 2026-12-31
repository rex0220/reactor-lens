// 原子炉の定義 JSON の形（設計書 3.2）。熱は MW と MJ/K、温度は ℃、圧力は MPa、反応度は pcm、割合は % で書く。

export interface CoreDefinition {
  /** 定格の熱出力（MWt） */
  readonly power: number;
  /** 定格での、燃料の平均の温度（℃） */
  readonly fuelTemperature: number;
  readonly fuelHeatCapacity: number;
  /** 燃料から水への熱の伝わりにくさのうち、流量で変わる分の割合 */
  readonly filmShare: number;
  /** 遅発中性子の割合（pcm） */
  readonly delayedFraction: number;
  /** 中性子が次の世代を生むまでの時間（マイクロ秒） */
  readonly generationTime: number;
  /** フィードバックの係数（pcm/K） */
  readonly doppler: number;
  readonly moderator: number;
  /** 崩壊熱を出すか */
  readonly decayHeat: boolean;
  /** 計算の範囲の端にする、燃料の平均の温度（℃） */
  readonly fuelLimit: number;
}

export interface RodsDefinition {
  /** 動かす棒の全体の効き目と、スクラムで入る反応度（pcm）。スクラムの分は、反応度の 0 から数えて、全部の棒が入ったときの値 */
  readonly worth: number;
  readonly scramWorth: number;
  /** 動かす棒が、端から端まで動く時間（秒） */
  readonly strokeTime: number;
}

export interface PrimaryDefinition {
  /** 定格での、炉心の入口と出口の水の温度（℃） */
  readonly inlet: number;
  readonly outlet: number;
  readonly heatCapacity: number;
  /** 水が 1 K 温まると増える体積（m³） */
  readonly expansion: number;
  /** ポンプを止めてから、流量が半分になるまでの時間（秒） */
  readonly coastdown: number;
  /** 定格の温度差で浮く力の、ポンプの力に対する割合 */
  readonly buoyancy: number;
}

export interface PressurizerDefinition {
  readonly pressure: number;
  /** 定格での、水と蒸気の体積（m³） */
  readonly water: number;
  readonly steam: number;
  /** いちばん多いときの、スプレーで減る正味の体積、ヒーターで増える正味の体積、逃がし弁から出る蒸気の体積（m³/秒） */
  readonly spray: number;
  readonly heater: number;
  readonly reliefFlow: number;
  readonly reliefOpen: number;
  readonly reliefClose: number;
}

export interface SecondaryDefinition {
  /** 定格での、蒸気発生器の 2 次側の温度（℃） */
  readonly temperature: number;
  readonly heatCapacity: number;
  /** 水から 2 次側への熱の伝わりにくさのうち、流量で変わる分の割合 */
  readonly tubeShare: number;
  /** 負荷を変える速さ（% / 秒） */
  readonly loadRate?: number;
  /** 負荷を変える速さ（% / 分）。自動の調整の定義だけ。`loadRate` と、どちらか片方だけを書く（DEF-17） */
  readonly loadRamp?: number;
  /** 2 次系の弁が開き始める温度（℃）、1 K ごとに逃がす熱（MW/K）、上限（MW） */
  readonly dumpFrom: number;
  readonly dumpSlope: number;
  readonly dumpMax: number;
  /** 定格での発電（MWe） */
  readonly electric: number;
}

/** ヨウ素とキセノン（PHY-12・PHY-13）。`boron` と、両方書くか、どちらも書かない（AD-30） */
export interface XenonDefinition {
  /** 定格で釣り合ったときの効き目（pcm） */
  readonly worth: number;
  /** 半減期（時間） */
  readonly iodineHalfLife: number;
  readonly xenonHalfLife: number;
  /** 核分裂 1 回あたりにできる割合（%） */
  readonly iodineYield: number;
  readonly xenonYield: number;
  /** 定格で中性子を吸って減る速さの、自然に減る速さに対する比 */
  readonly burnup: number;
}

/** 1 次系の水のホウ素（PHY-14） */
export interface BoronDefinition {
  /** 効き目（pcm/ppm） */
  readonly worth: number;
  /** 始めの濃度（ppm）。始めの目標も同じ */
  readonly start: number;
  /** 薄めるときと濃くするときに、1 時間に入れ替わる水の割合（%） */
  readonly dilution: number;
  readonly boration: number;
  /** 濃くするときに入れる水の濃度（ppm） */
  readonly supply: number;
}

/** 自動スクラムの条件。`power` は核分裂の出力（AD-20） */
export interface TripsDefinition {
  readonly power: number;
  /** 起動のときの、出力の条件（PHY-29）。起動の定義だけに書く */
  readonly startupPower?: number;
  readonly highPressure: number;
  readonly lowPressure: number;
  readonly flow: number;
}

/** 制御棒の自動の調整の決まり（DEF-17、AD-57）。温度は ℃、食い違いと負荷は %、速さは 1 分に動く歩数 */
export interface RodControlDefinition {
  /** 動き出す差と、止まる差 */
  readonly start: number;
  readonly stop: number;
  /** いちばん遅い速さの上の端と、いちばん速くなる差。間は、まっすぐ結ぶ */
  readonly slowTo: number;
  readonly fastFrom: number;
  readonly slowest: number;
  readonly fastest: number;
  /** 食い違いの、変わった分を温度に直す強さ（1% あたり ℃）。境（`knee`）までと、超えた分 */
  readonly gain: number;
  readonly gainOver: number;
  readonly knee: number;
  /** 負荷による倍率の、下の端 */
  readonly floor: number;
  /** 食い違いを追いかける時定数（秒） */
  readonly lag: number;
}

export interface StartDefinition {
  /** 初めの出力（%）。初めの負荷も同じ */
  readonly power: number;
  /** 制御棒の挿入率（%）。0 が全部抜いた位置 */
  readonly rod: number;
  /** 自動の調整を、入れて始めるか（P107）。自動の調整の定義だけに書く */
  readonly rodAuto?: boolean;
  readonly autoScram: boolean;
}

/** 高温で止まっている状態からの始め方（DEF-15）。初めの出力の代わりに、始めの温度で臨界になる位置を書く */
export interface StartupDefinition {
  /** 始めの温度で臨界になる、制御棒の挿入率（%） */
  readonly critical: number;
  /** 初めの挿入率（%） */
  readonly rod: number;
  readonly autoScram: boolean;
}

/** 操作の変更（STP-07）。書いた項目だけを変える。`scram` は、ほかの項目と一緒には書けない。 */
export interface ControlChange {
  /** 制御棒の目標の挿入率（%）。`null` なら、自動の調整にまかせる（AD-56） */
  readonly rod?: number | null;
  readonly pump?: boolean;
  /** ポンプの回転の速さ（%） */
  readonly pumpSpeed?: number;
  /** 負荷の要求（%） */
  readonly load?: number;
  readonly autoScram?: boolean;
  /** ホウ素の目標の濃度（ppm）。ホウ素を計算する実験だけで使える（STP-12） */
  readonly boron?: number;
  /** 手動のスクラム */
  readonly scram?: true;
}

/** 予定の操作（DEF-06）。`at` は始めてからの秒数で、0.1 秒の倍数。 */
export interface ScheduledDefinition {
  readonly at: number;
  readonly set: ControlChange;
}

export interface PlantDefinition {
  readonly name: string;
  readonly core: CoreDefinition;
  readonly rods: RodsDefinition;
  readonly primary: PrimaryDefinition;
  readonly pressurizer: PressurizerDefinition;
  readonly secondary: SecondaryDefinition;
  readonly trips: TripsDefinition;
  /** 無ければ、キセノンとホウ素を計算しない（DEF-09） */
  readonly xenon?: XenonDefinition;
  readonly boron?: BoronDefinition;
  /** 無ければ、制御棒の自動の調整を計算しない（DEF-17） */
  readonly rodControl?: RodControlDefinition;
  readonly start: StartDefinition | StartupDefinition;
  readonly schedule: readonly ScheduledDefinition[];
}

/** 検査で見つかったこと。`error` は書き誤り、`unsupported` は、正しいがまだ動かせないもの（DEF-08）。 */
export interface Diagnostic {
  readonly kind: 'error' | 'unsupported';
  /** JSON の経路。全体のことなら空 */
  readonly where: string;
  readonly message: string;
}
