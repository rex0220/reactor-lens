# Reactor Lens — Claude Code 実装仕様書（MVP / Phase 1〜3）

## 1. プロジェクト概要・実装方針

- **プロジェクト名:** Reactor Lens（リアクター・レンズ）
- **コンセプト:** 原子力発電プラント（加圧水型：PWR / 沸騰水型：BWR）の核物理・熱水力学・制御メカニズムを1画面でリアルタイムに観察・実験できる、ブラウザ完結型インタラクティブ・シミュレーター。
- **UI/UX 設計方針:**
  - `Engine Lens` と統一されたダークテーマ・1画面完結レイアウト（スクロール不要な高密度・高視認性UI）。
  - 純粋関数ベースの物理ステップ更新とイミュータブルな状態スナップショット履歴による、コマ送り・巻き戻し・異常発生直前ジャンプ・URL状態共有の実現。
  - 日英バイリンガル対応（`JA` / `EN` 切替）および解説モーダル（`?`）の実装。

---

## 2. 推奨技術スタック・ディレクトリ構成

- **フレームワーク:** React + TypeScript + Vite
- **描画:** SVG（プラント系統断面図・リアルタイム波形・フィードバック内訳バー）
- **スタイリング:** CSS Modules または Tailwind CSS（ダークテーマ基調）
- **状態管理:** React `useReducer` / カスタムフック（物理エンジンは UI 非依存の純粋 TypeScript モジュールとして分離）

```text
src/
├── physics/
│   ├── types.ts          # 状態変数・パラメータ・制御入力・イベントログの型定義
│   ├── constants.ts      # 1000MWe級 PWR 標準定数・プリセット定義
│   ├── solver.ts         # 1群遅発中性子点炉動特性＋3ノード熱水力 1ステップ更新（半陰的後退オイラー法）
│   └── narrator.ts       # 現在の物理状態から日英のリアルタイム状況解説文を生成
├── components/
│   ├── TopControlBar.tsx # 実験プリセット、再生/コマ送り、時間倍率、直前ジャンプ、操作スライダー
│   ├── PlantDiagram.tsx  # 左側：プラント系統断面図 SVG（炉心・制御棒・加圧器・SG・タービン・復水器）
│   ├── TrendCharts.tsx   # 右上：リアルタイムトレンド波形＆反応度フィードバック内訳バー
│   ├── MetricsPanel.tsx  # 右下：主要6メーター＆詳細タブ（値 / 組み替え / 前と後 / 履歴）
│   └── HelpModal.tsx     # 物理モデル・操作方法のヘルプモーダル
├── utils/
│   └── urlState.ts       # パラメータ・状態の URL クエリエンコード/デコード
└── App.tsx
```

---

## 3. 画面構成・UI 仕様（1画面完結レイアウト）

### 3.1 上部：コントロール＆実験バー
- **プリセット選択:** `定格運転（PWR）` / `自己制御性の確認` / `負荷遮断（タービン停止）` / `冷却材ポンプ喪失` / `キセノン毒作用` / `正のボイド係数（不安定）`
- **ユーティリティ:** `[URL をコピー]` / `[JA]` `[EN]` / `[?]`
- **時間操作:** `[⏸ Pause]` / `[◀ Step Back]` / `[Step ▶]` / `[Reset]`
- **速度（時間倍率）:** `[1x]` / `[10x]` / `[100x]` / `[1000x]`（※キセノン毒作用実験用）
- **直前へジャンプ:** `[スクラム]` / `[圧力上限]` / `[燃料温度警報]` の発生直前スナップショットへ瞬時に巻き戻し
- **履歴スライダー:** 保存済みスナップショット配列の任意時点へシーク（`現在フレーム / 総フレーム` 表示）
- **操作スライダー＆トグル:**
  - `制御棒挿入率`: `0%`（全引抜）〜 `100%`（全挿入）、定格 `50.0%`
  - `1次冷却材流量`: `0%` 〜 `120%`、定格 `100%`（ポンプ停止時も自然循環 `6%` を下限維持）
  - `タービン負荷要求`: `0 MWt` 〜 `3300 MWt`、定格 `3000 MWt`
  - `[x] 自動スクラム有効`

### 3.2 左側：プラント系統断面図（SVG メインビジュアル）
- **標準との差分表示バー（断面図上部）:** 標準パラメータから変更された項目を一覧表示（変更なし時は `標準と違う値 : なし`）。
- **動的アニメーション要素:**
  - **圧力容器・炉心:** 燃料集合体の発熱色（温度 $T_f$ に応じた黒体放射風グラデーション）、制御棒の上下位置（`rodInsertion` 連動）、中性子束 $n$ に応じた炉心発光パルス。
  - **加圧器（PWR）:** 1次系圧力 $P_1$ に応じた水位・蒸気泡の膨張収縮、逃がし弁作動時の蒸気吹き出しアニメーション。
  - **1次冷却ループ（ホットレグ / コールドレグ）:** 流量 `flow` に比例した流速マーカーアニメーション、高温側（赤〜橙）と低温側（青〜シアン）の温度色分け。
  - **蒸気発生器（SG）・2次系:** 2次側水位・沸騰表現、タービン翼の回転速度（`electricMWe` 連動）、復水器での冷却水循環。

### 3.3 右側上段：リアルタイム解説＆波形・フィードバック表示
- **状況解説ナレーション:** 現在の状態（臨界・超臨界・未臨界・スクラム後崩壊熱冷却など）と支配的なフィードバック要因をリアルタイムに文章表示。
- **トレンド波形（タブ切替式）:**
  - モードA：`熱出力 (MWt)`・`発電出力 (MWe)`・`反応度 (pcm)` の時系列推移
  - モードB：`燃料中心温度 (℃)`・`冷却材温度 (℃)`・`1次系圧力 (MPa)` の時系列推移
- **反応度フィードバック内訳バー:** `制御棒` / `ドップラー効果` / `減速材温度（ボイド）効果` / `キセノン効果` の各寄与度（pcm）をゼロ基準の左右棒グラフで表示。

### 3.4 右側下段：数値パネル＆分析タブ
- **主要メーター（6項目グリッド）:**
  1. `熱出力` (`MWt` および定格比 `%`)
  2. `発電出力` (`MWe`)
  3. `反応度` (`pcm` および `$` 換算)
  4. `燃料温度` (`℃`)
  5. `1次系圧力` (`MPa`)
  6. `冷却余裕度` (`%` — 燃料溶融・DNB限界に対する余裕)
- **詳細タブ（4種）:**
  1. **`値`（エネルギー収支）:** 核分裂発熱 → 崩壊熱 → 1次系伝熱 $Q_{fm}$ → SG伝熱 $Q_{ms}$ → タービン仕事 → 復水器排熱の各出力（MW）と正味熱効率（%）。
  2. **`組み替え`:** 炉型切替（`PWR` / `BWR`）、ドップラー係数 $\alpha_f$・減速材係数 $\alpha_m$ の調整、非常用炉心冷却系（ECCS）の有無。
  3. **`前と後`:** パラメータ変更前（スナップショット基準点）と現在の平衡状態比較テーブル。
  4. **`履歴`:** 自動スクラム作動・逃がし弁開放・警報発生のイベントログ一覧（クリックで該当時刻へジャンプ）。

---

## 4. Phase 1（MVP）物理モデル数式仕様

### 4.1 状態変数と定格平衡初期値（1000MWe級 PWR 基準）

| 変数名 | 記号 | 単位 | 定格初期値 | 物理的意味 |
| :--- | :--- | :--- | :--- | :--- |
| 正規化中性子束 | $n$ | `[-]` | `1.0` | 即発核分裂出力比（定格 $P_0 = 3000\,\text{MWt}$ 基準） |
| 遅発中性子先行核濃度 | $C$ | `[-]` | $\frac{\beta}{\Lambda \lambda} \approx 260.0$ | 遅発中性子源の正規化濃度 |
| 崩壊熱蓄積状態 | $D$ | `[-]` | `1.0` | 核分裂生成物（FP）による余熱ポテンシャル |
| 燃料平均温度 | $T_f$ | `℃` | `900.0` | ペレット平均温度（ドップラー効果の基準） |
| 1次冷却材平均温度 | $T_m$ | `℃` | `308.0` | 炉心入口 $290^\circ\text{C}$・出口 $326^\circ\text{C}$ の平均 |
| 蒸気発生器2次側温度 | $T_s$ | `℃` | `275.0` | 飽和蒸気温度 |
| 1次冷却材流量比 | $w$ | `[-]` | `1.0` | 定格 `1.0`、ポンプ停止時も自然循環 `0.06` 維持 |

### 4.2 定数パラメータ表（定格平衡整合済み）

| 定数名 | 記号 | 設定値 | 単位 | 備考 |
| :--- | :--- | :--- | :--- | :--- |
| 定格熱出力 | $P_0$ | `3000.0` | `MWt` | 電気出力 `1000 MWe`（熱効率 `33.33%`）基準 |
| 即発中性子生成時間 | $\Lambda$ | `2.0e-5` | `s` | $20\,\mu\text{s}$（数値剛性の主因 $\rightarrow$ 半陰的後退オイラー法で解決） |
| 遅発中性子割合 | $\beta$ | `0.0065` | `[-]` | `650 pcm`（$1\$ = 0.0065$） |
| 1群遅発中性子崩壊定数 | $\lambda$ | `0.08` | `1/s` | 平均寿命 $1/\lambda = 12.5\,\text{s}$ |
| 崩壊熱割合（定格時） | $f_d$ | `0.065` | `[-]` | 核分裂発熱 `93.5%` ＋ 崩壊熱 `6.5%` ＝ `100%` |
| 崩壊熱代表時定数 | $\tau_d$ | `60.0` | `s` | MVP用1群代表値 |
| 燃料熱容量 | $M_f$ | `25.0` | `MW·s/K` | 燃料時定数 $\tau_f = M_f / H_{fm0} \approx 5.27\,\text{s}$ |
| 1次冷却材熱容量 | $M_m$ | `160.0` | `MW·s/K` | 1次冷却材ループ全体の熱容量 |
| 2次系（SG）熱容量 | $M_s$ | `220.0` | `MW·s/K` | 蒸気発生器2次側水・蒸気相の熱容量 |
| 燃料-冷却材熱伝達係数（定格） | $H_{fm0}$ | `4.74177` | `MW/K` | $3000 / (900 - 308)$ で厳密平衡 |
| 1次-2次（SG）熱伝達係数（定格） | $H_{ms0}$ | `90.90909` | `MW/K` | $3000 / (308 - 275)$ で厳密平衡 |
| 燃料温度係数（ドップラー） | $\alpha_f$ | `-2.5e-5` | `1/K` | `-2.5 pcm/K` |
| 減速材（冷却材）温度係数 | $\alpha_m$ | `-2.0e-4` | `1/K` | `-20.0 pcm/K` |
| 制御棒全反応度価値 | $\rho_{\text{rod,max}}$ | `0.08` | `[-]` | `8000 pcm`（挿入率 `50%` で $\rho_{\text{rod}} = 0$） |

### 4.3 微分方程式と離散化アルゴリズム

1. **反応度バランス:**
   $$\rho(t) = \rho_{\text{rod,max}}(0.5 - u_{\text{rod}}) + \alpha_f (T_f - T_{f0}) + \alpha_m (T_m - T_{m0}) + \rho_{\text{ext}}$$
2. **1群遅発中性子点炉動特性:**
   $$\frac{dn}{dt} = \frac{\rho(t) - \beta}{\Lambda} n + \lambda C + S_0, \qquad \frac{dC}{dt} = \frac{\beta}{\Lambda} n - \lambda C$$
3. **崩壊熱および炉心総熱出力:**
   $$\frac{dD}{dt} = \frac{n - D}{\tau_d}, \qquad P_{\text{th}}(t) = P_0 \Big[ (1 - f_d)\,n + f_d\,D \Big]$$
4. **3ノード熱水力収支:**
   $$Q_{fm} = H_{fm0}\,w^{0.8}(T_f - T_m), \qquad Q_{ms} = H_{ms0}\,w^{0.8}(T_m - T_s)$$
   $$M_f \frac{dT_f}{dt} = P_{\text{th}} - Q_{fm}, \qquad M_m \frac{dT_m}{dt} = Q_{fm} - Q_{ms}, \qquad M_s \frac{dT_s}{dt} = Q_{ms} - P_{\text{load}}$$
5. **半陰的後退オイラー法（無条件安定積分）:**
   サブステップ $h \le 0.02\,\text{s}$ ごとに以下で解析的に更新：
   $$\gamma = \frac{\lambda h}{1 + \lambda h}, \qquad \text{denom} = 1 - \frac{h}{\Lambda}\Big(\rho - \beta(1 - \gamma)\Big)$$
   $$n_{k+1} = \frac{n_k + h \left(\frac{\lambda C_k}{1 + \lambda h} + S_0\right)}{\max(\text{denom},\, 10^{-4})}, \qquad C_{k+1} = \frac{C_k + h \frac{\beta}{\Lambda} n_{k+1}}{1 + \lambda h}$$

---

## 5. TypeScript コア実装コード（`src/physics/solver.ts`）

```ts
export interface ReactorParams {
  P0: number;          // 3000 MWt
  Lambda: number;      // 2.0e-5 s
  beta: number;        // 0.0065
  lambda: number;      // 0.08 1/s
  fd: number;          // 0.065 (崩壊熱比率)
  tauD: number;        // 60.0 s
  Mf: number;          // 25.0 MW*s/K
  Mm: number;          // 160.0 MW*s/K
  Ms: number;          // 220.0 MW*s/K
  Hfm0: number;        // 3000 / (900 - 308)
  Hms0: number;        // 3000 / (308 - 275)
  alphaF: number;      // -2.5e-5 1/K (ドップラー係数)
  alphaM: number;      // -2.0e-4 1/K (減速材温度係数)
  rodWorthMax: number; // 0.08 (8000 pcm)
  Tf0: number;         // 900.0 ℃
  Tm0: number;         // 308.0 ℃
  Ts0: number;         // 275.0 ℃
  P1_0: number;        // 15.5 MPa
}

export interface ControlInputs {
  rodInsertion: number;    // 0.0 (全引抜) ~ 1.0 (全挿入), 定格=0.5
  pumpFlowTarget: number;  // 0.0 ~ 1.2, 定格=1.0
  turbineLoadMWt: number;  // 0 ~ 3300 MWt, 定格=3000
  autoScram: boolean;      // 自動スクラム有効フラグ
  extReactivity?: number;  // 外乱反応度 [-] (デフォルト 0)
}

export interface ReactorState {
  time: number;            // 経過時間 [s]
  n: number;               // 正規化中性子束 [-]
  C: number;               // 先行核濃度 [-]
  D: number;               // 崩壊熱状態 [-]
  Tf: number;              // 燃料平均温度 [℃]
  Tm: number;              // 1次冷却材平均温度 [℃]
  Ts: number;              // 2次系蒸気温度 [℃]
  flow: number;            // 実際の1次冷却材流量比 [-]
  scrammed: boolean;       // スクラム作動済みフラグ
  scramReason: string | null;

  derived: {
    rhoTotal: number;      // 全反応度 [-]
    rhoRod: number;        // 制御棒反応度 [-]
    rhoDoppler: number;    // 燃料温度フィードバック [-]
    rhoModerator: number;  // 冷却材温度フィードバック [-]
    thermalMWt: number;    // 炉心総熱出力 [MWt]
    electricMWe: number;   // 発電端出力 [MWe]
    Qfm: number;           // 燃料->1次系 伝熱量 [MWt]
    Qms: number;           // 1次系->2次系 伝熱量 [MWt]
    P1: number;            // 1次系圧力 [MPa]
    P2: number;            // 2次系蒸気圧力 [MPa]
    reliefValveOpen: boolean;
  };
}

export const DEFAULT_PWR_PARAMS: ReactorParams = {
  P0: 3000.0,
  Lambda: 2.0e-5,
  beta: 0.0065,
  lambda: 0.08,
  fd: 0.065,
  tauD: 60.0,
  Mf: 25.0,
  Mm: 160.0,
  Ms: 220.0,
  Hfm0: 3000.0 / (900.0 - 308.0),
  Hms0: 3000.0 / (308.0 - 275.0),
  alphaF: -2.5e-5,
  alphaM: -2.0e-4,
  rodWorthMax: 0.08,
  Tf0: 900.0,
  Tm0: 308.0,
  Ts0: 275.0,
  P1_0: 15.5,
};

export function createInitialState(p: ReactorParams = DEFAULT_PWR_PARAMS): ReactorState {
  const C0 = p.beta / (p.Lambda * p.lambda);
  const base: ReactorState = {
    time: 0,
    n: 1.0,
    C: C0,
    D: 1.0,
    Tf: p.Tf0,
    Tm: p.Tm0,
    Ts: p.Ts0,
    flow: 1.0,
    scrammed: false,
    scramReason: null,
    derived: {} as ReactorState['derived'],
  };
  return computeDerived(
    base,
    {
      rodInsertion: 0.5,
      pumpFlowTarget: 1.0,
      turbineLoadMWt: p.P0,
      autoScram: true,
    },
    p
  );
}

export function computeDerived(
  s: ReactorState,
  inputs: ControlInputs,
  p: ReactorParams
): ReactorState {
  const effectiveRod = s.scrammed ? 1.0 : inputs.rodInsertion;
  const rhoRod = p.rodWorthMax * (0.5 - effectiveRod);
  const rhoDoppler = p.alphaF * (s.Tf - p.Tf0);
  const rhoModerator = p.alphaM * (s.Tm - p.Tm0);
  const rhoTotal = rhoRod + rhoDoppler + rhoModerator + (inputs.extReactivity ?? 0);

  const thermalMWt = p.P0 * ((1 - p.fd) * s.n + p.fd * s.D);

  const flowFactor = Math.pow(Math.max(s.flow, 0.06), 0.8);
  const Qfm = p.Hfm0 * flowFactor * (s.Tf - s.Tm);
  const Qms = p.Hms0 * flowFactor * (s.Tm - s.Ts);

  const rawP1 = p.P1_0 + 0.18 * (s.Tm - p.Tm0);
  const reliefValveOpen = rawP1 >= 16.2;
  const P1 = reliefValveOpen ? 16.2 + (rawP1 - 16.2) * 0.15 : rawP1;

  const P2 = 5.95 * Math.exp(0.0145 * (s.Ts - p.Ts0));

  const actualSteamLoad = Math.max(0, Math.min(inputs.turbineLoadMWt, Qms * 1.15));
  const electricMWe = 0.3333 * actualSteamLoad;

  return {
    ...s,
    derived: {
      rhoTotal,
      rhoRod,
      rhoDoppler,
      rhoModerator,
      thermalMWt,
      electricMWe,
      Qfm,
      Qms,
      P1,
      P2,
      reliefValveOpen,
    },
  };
}

export function stepReactor(
  prev: ReactorState,
  inputs: ControlInputs,
  dt: number,
  p: ReactorParams = DEFAULT_PWR_PARAMS
): ReactorState {
  const MAX_SUB_DT = 0.02;
  const steps = Math.max(1, Math.ceil(dt / MAX_SUB_DT));
  const h = dt / steps;

  let { time, n, C, D, Tf, Tm, Ts, flow, scrammed, scramReason } = prev;

  for (let i = 0; i < steps; i++) {
    const targetFlow = Math.max(0.06, inputs.pumpFlowTarget);
    flow += (h / 3.0) * (targetFlow - flow);

    const effectiveRod = scrammed ? 1.0 : inputs.rodInsertion;
    const rhoRod = p.rodWorthMax * (0.5 - effectiveRod);
    const rho =
      rhoRod +
      p.alphaF * (Tf - p.Tf0) +
      p.alphaM * (Tm - p.Tm0) +
      (inputs.extReactivity ?? 0);

    const gamma = (p.lambda * h) / (1 + p.lambda * h);
    const denom = 1 - (h / p.Lambda) * (rho - p.beta * (1 - gamma));
    const S0 = 1e-6;

    const nNext = Math.max(
      1e-7,
      (n + h * ((p.lambda * C) / (1 + p.lambda * h) + S0)) / Math.max(denom, 1e-4)
    );
    const CNext = (C + h * (p.beta / p.Lambda) * nNext) / (1 + p.lambda * h);
    const DNext = D + (h / p.tauD) * (nNext - D);

    const thermalMWt = p.P0 * ((1 - p.fd) * nNext + p.fd * DNext);
    const flowFactor = Math.pow(flow, 0.8);
    const Qfm = p.Hfm0 * flowFactor * (Tf - Tm);
    const Qms = p.Hms0 * flowFactor * (Tm - Ts);

    const actualLoad = Math.max(0, Math.min(inputs.turbineLoadMWt, Qms * 1.15));
    const secondaryRelief = Ts > 292 ? (Ts - 292) * 120 : 0;

    const TfNext = Tf + (h / p.Mf) * (thermalMWt - Qfm);
    const TmNext = Tm + (h / p.Mm) * (Qfm - Qms);
    const TsNext = Ts + (h / p.Ms) * (Qms - actualLoad - secondaryRelief);

    const P1 = p.P1_0 + 0.18 * (TmNext - p.Tm0);
    if (inputs.autoScram && !scrammed) {
      if (nNext > 1.18) {
        scrammed = true;
        scramReason = '中性子束高（出力 118% 超過）';
      } else if (P1 > 16.4) {
        scrammed = true;
        scramReason = '1次系圧力高（16.4 MPa 超過）';
      } else if (TfNext > 1250) {
        scrammed = true;
        scramReason = '燃料温度高（1250 ℃ 超過）';
      } else if (flow < 0.75 && nNext > 0.5) {
        scrammed = true;
        scramReason = '1次冷却材流量低（ポンプトリップ）';
      }
    }

    n = nNext;
    C = CNext;
    D = DNext;
    Tf = TfNext;
    Tm = TmNext;
    Ts = TsNext;
    time += h;
  }

  return computeDerived(
    { time, n, C, D, Tf, Tm, Ts, flow, scrammed, scramReason, derived: {} as ReactorState['derived'] },
    inputs,
    p
  );
}
```

---

## 6. 開発ロードマップと受け入れ基準（Acceptance Criteria）

### Phase 1（MVP：PWR 基本物理エンジン＋1画面可視化）
- [ ] `createInitialState()` 状態で `stepReactor` を 600 秒間実行しても、全変数が定格初期値から変動しないこと（厳密定常平衡）。
- [ ] 制御棒を `50%` → `48%` に引き抜いた際、ドップラー負フィードバックにより出力が約 `115%` で自動収束すること。
- [ ] タービン負荷急減（`3000` → `300 MWt`）で `16.2 MPa` 逃がし弁作動 $\to$ `16.4 MPa` 自動スクラムが作動すること。
- [ ] ポンプ停止（流量 `0%`）時に流量低スクラムが作動し、崩壊熱 $D$ による余熱と自然循環（`6%` 流量）による冷却推移が観察できること。
- [ ] 履歴スライダーによる任意フレームへの巻き戻しと、直前ジャンプ（`スクラム` / `圧力上限`）が機能すること。

### Phase 2（実験プリセット・比較タブ・URL共有）
- [ ] プリセット切替ドロップダウン（定格・自己制御性・負荷遮断・ポンプ喪失・正のボイド係数）の実装。
- [ ] `前と後` タブでの平衡状態差分比較テーブル、`値` タブでのエネルギー収支表の実装。
- [ ] URL クエリによるパラメータ・状態共有、および `JA` / `EN` 言語切替の実装。

### Phase 3（BWR 切替・キセノン毒作用）
- [ ] `組み替え` タブでの BWR モード（炉心内直接沸騰・ボイド率反応度フィードバック）の追加。
- [ ] $^{135}\text{I}$ / $^{135}\text{Xe}$ 動特性方程式の追加と、`1000x` 倍速でのキセノンオーバーライド実験の実装。
