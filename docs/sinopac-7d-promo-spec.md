# 永豐 7 天美金換匯優利定存試算 — 實作規格書

> 對應專案：`exchange-rate`（國泰／永豐即時匯率與歷史走勢看板）  
> 視覺規範依據：`DESIGN.md`、`src/styles/global.css`  
> 架構規範依據：`SPEC.md`、`docs/superpowers/specs/2026-11-16-sinopac-page-design.md`

---

## 1. 背景與專案現況分析

### 1.1 功能目標
新增獨立頁面 **`#sinopac-promo`「永豐 7 天美金換匯優利定存試算」**（由右上角控制膠囊的計算機 icon 進入），協助使用者以當前永豐美金即期賣出匯率（支援手動微調）與活動年利率（預設 `7.2%`，支援快速切換如 `7.2%`、`8%` 及自訂輸入），透過「指定台幣金額（模式 A）」或「指定美元金額（模式 B）」雙向試算：
1. 實際投入台幣金額（TWD）與原始換得美金本金（USD）
2. 7 天優利利息（USD，**以一年 360 天計息**）
3. 7 天後領回總美金（USD）
4. 實質等效匯率（回推匯率）及相較於賣出匯率省下的匯差

### 1.2 現有技術棧與開發約束
實作時必須嚴格遵守現有專案規範，**不得引入任何新 npm 依賴**：

| 項目 | 現況與約束 |
|---|---|
| 前端框架 | React 18.3 + Vite 5（純 SPA，無 React Router，以 URL hash `#sinopac` 切換銀行） |
| 資料來源 | Firebase Web SDK v10（Firestore 公開唯讀，一律使用 `getDoc`，禁用 `onSnapshot`） |
| 樣式系統 | 單一純 CSS 檔案 `src/styles/global.css`（Design Tokens 驅動，禁用 Tailwind / CSS Modules / UI 框架） |
| 主題與無障礙 | 支援亮／深色主題（`html[data-theme="light"\|"dark"]`）與長輩大字模式（`html[data-elder="true"]`） |
| 程式碼檢查 | `oxlint`（啟用 `react/rules-of-hooks` 與 `react/only-export-components`：元件 `.jsx` 檔不可混出工具函式） |
| 單元測試 | Node.js 內建測試框架 `node --test`（純邏輯置於 `src/utils/*.js`，不引入 DOM 測試庫） |

### 1.3 現有「永豐美金賣出匯率」程式碼鏈路
1. **銀行切換狀態**：`src/utils/bank.js` 解析 `#sinopac` 為 `'sinopac'`，`src/hooks/useBank.js` 維護 `[bank, setBank]` 並傳給 `src/App.jsx`。
2. **Firestore 讀取與輪詢**：`src/hooks/useLiveRate.js` 的 `fetchFromSinopac()` 讀取 Firestore `sinopac/realtime` 文件（營業時間 09:00–16:00 每 60 秒輪詢，分頁切回前景時補抓）。
3. **資料格式轉換**：`src/utils/sinopacRate.js` 的 `mapSinopacRealtime(d)` 將 `d.usd.spotSell` 轉為數值並驗證正數，輸出路徑為 `data.usd.spot.sell`。
4. **面板與卡片顯示**：`src/components/LiveRatePanel.jsx` 呼叫 `useLiveRate(bank)` 後將 `spot={data.usd.spot}` 傳入 `src/components/RateCard.jsx`；`src/utils/format.js` 的 `rateDigits('USD', 'sinopac')` 指定永豐美金固定顯示 **3 位小數**（例如 `32.565`）。

---

## 2. 需新增／修改的檔案清單

### 2.1 新增檔案

| 檔案路徑 | 職責說明 |
|---|---|
| `src/utils/sinopacPromo.js` | 純函式模組（零 React／Firebase 依賴）：定義常數、輸入字串清理與驗證、基於原生 `BigInt` 的精確十進位四捨五入核心試算函式 `calculateSinopacPromo`、金額／匯率格式化函式。 |
| `src/utils/sinopacPromo.test.js` | `node:test` 單元測試：涵蓋模式 A／B 換算、360 天計息進位、IEEE 754 浮點誤差防範、極小額進位反超、0% 利率與非法輸入邊界測試。 |
| `src/components/SinopacPromoCalc.jsx` | 試算器 UI 元件（Named export `SinopacPromoCalc`）：管理表單輸入狀態、即時牌告匯率自動同步／微調覆寫、雙向模式切換與計算結果渲染。 |
| `src/components/PromoPage.jsx` | 優利試算獨立頁（Named export `PromoPage`）：頁首（標題「優利試算」＋盤況膠囊＋右上控制膠囊）、「← 回永豐匯率」連結、`<SinopacPromoCalc>` 與頁尾。 |
| `src/components/HeaderControls.jsx` | 右上角控制膠囊共用元件：計算機 icon 連結（`href="#sinopac-promo"`）｜大字｜亮／深；在試算頁時 icon 以 `aria-current="page"` 反白。 |
| `src/hooks/usePage.js` | 監聽 `hashchange` 回傳目前頁面 `'rates' \| 'promo'`，換頁時捲回頂端。 |
| `src/utils/route.js` | `PROMO_HASH = '#sinopac-promo'` 與 `pageFromHash(hash)` 純函式。 |
| `src/utils/route.test.js` | 路由解析單元測試（含 `#sinopac-promo` 不會被 `bankFromHash` 誤判為永豐匯率頁）。 |

### 2.2 修改檔案

| 檔案路徑 | 修改內容摘要 |
|---|---|
| `src/hooks/useLiveRate.js` | 將內部 state 綁定所屬 `bank`（對齊 `src/hooks/useRateHistory.js` 的 `{ bank, data, error }` 模式），當 `state.bank !== bank` 時衍生回傳 `data: null, loading: true`，確保提升至 `App.jsx` 後切換銀行／頁面瞬間不會短暫暴露前一家銀行的匯率。 |
| `src/components/LiveRatePanel.jsx` | 新增選配 prop `liveRate`（`{ data, error, loading, fetching }`）；若父層已傳入則直接使用，避免重複觸發 `useLiveRate` 讀取 Firestore。右上控制膠囊改用 `<HeaderControls>`。 |
| `src/App.jsx` | 將 `useLiveRate` 提升至 `App` 頂層；`page === 'promo'` 時固定讀 `'sinopac'` 並只渲染 `<PromoPage>`（不顯示 `<HistoryChart>` 與底部 `<BankSwitch>`），否則維持原匯率看板。 |
| `src/styles/global.css` | 新增 `/* SinopacPromoCalc */` 樣式分區（表單輸入框、快捷膠囊按鈕、等效匯率主視覺區、2×2 結果網格、手機版與大字模式適配），以及 `.promo-link`（計算機 icon）與 `.page-back`（返回連結）。 |

---

## 3. 資料流設計（Data Flow）

### 3.1 單一資料源與元件樹資料流
為嚴格遵守專案「節省 Firestore 讀取配額、不重複輪詢」原則，將 `useLiveRate` 提升至 `App.jsx`，匯率看板與優利試算頁共用同一個 hook（同一時間只會有一份輪詢）：

```mermaid
flowchart TD
    Hash["URL hash"] -->|"usePage()"| Page{"page"}
    Page -->|"'rates'"| BankArg["useLiveRate(bank)"]
    Page -->|"'promo' (#sinopac-promo)"| SinoArg["useLiveRate('sinopac')"]
    FS[("Firestore: sinopac/realtime")] -->|"getDoc (營業中每60s)"| SinoArg
    BankArg -->|"liveRate"| Panel["LiveRatePanel (key=panel-bank)"]
    SinoArg -->|"liveRate"| PromoPage["PromoPage"]
    PromoPage -->|"liveSpotSell = data?.usd?.spot?.sell"| Calc["SinopacPromoCalc"]
    Calc -->|"自動同步 (isRateCustom === false)"| RateState["sellRateInput State"]
    User["使用者手動編輯匯率 / 模式 / 金額 / 利率"] --> Calc
    Calc -->|"useMemo 純函式計算"| Util["calculateSinopacPromo() in sinopacPromo.js"]
    Util --> ResultUI["核心試算結果顯示區"]
```

### 3.2 `useLiveRate.js` 跨銀行狀態隔離調整
原先 `App.jsx` 依賴 `<LiveRatePanel key={`panel-${bank}`} />` 重新掛載來清除舊銀行資料。將 `useLiveRate` 提升至 `App.jsx` 後（從國泰頁點計算機進試算頁時，參數也會由 `'cathay'` 變為 `'sinopac'`），需比照 `useRateHistory.js` 作法，將結果與 `bank` 綁定：

```javascript
// src/hooks/useLiveRate.js 狀態結構調整要點
const [state, setState] = useState({ bank: null, data: null, error: null, loading: true });
const [fetching, setFetching] = useState(false);

// runFetch 成功時：setState({ bank, data: j, error: null, loading: false })
// runFetch 失敗時：setState((prev) => ({
//   bank,
//   data: prev.bank === bank ? prev.data : null,
//   error: e.message,
//   loading: false,
// }))

const isCurrentBank = state.bank === bank;
return {
  data: isCurrentBank ? state.data : null,
  error: isCurrentBank ? state.error : null,
  loading: isCurrentBank ? state.loading : true,
  fetching,
};
```
同時在 `App.jsx` 保留 `<LiveRatePanel key={`panel-${bank}`} bank={bank} liveRate={liveRate} />`，維持匯率卡片翻牌動畫（`useFlip`）在切換銀行時乾淨重置。

### 3.3 即時匯率「自動帶入」與「手動微調」狀態機
試算器的匯率輸入框需同時滿足「跟隨看板自動帶入最新賣出價」與「允許使用者手動微調（不被每分鐘輪詢覆蓋）」兩個需求，透過 `isRateCustom` 布林狀態控制：

| 情境 | `isRateCustom` | `sellRateInput` 行為 | UI 狀態提示與操作 |
|---|---|---|---|
| 初次進入永豐頁，Firestore 載入中 (`liveSpotSell === null`) | `false` | 初始為 `''`，顯示 placeholder `'載入牌告中…'` | 標題右側顯示 `載入即時匯率中…`；使用者可隨時直接手動輸入匯率開始試算。 |
| Firestore 首次回傳 `liveSpotSell`（如 `32.565`） | `false` | 自動寫入 `formatRate(liveSpotSell, 'USD', 'sinopac')`（即 `'32.565'`） | 顯示狀態標籤：`即時牌告 32.565`。 |
| 營業中每 60 秒輪詢更新 `liveSpotSell`（使用者未改過匯率） | `false` | **自動同步更新**為最新牌告字串，試算結果即時重算 | 狀態標籤同步更新為最新牌告價。 |
| 使用者在匯率框輸入微調（如改為 `'32.545'` 或打字中 `'32.'`） | 轉為 `true` | 保留使用者輸入字串；**背景 60 秒輪詢更新時不覆蓋此欄位** | 匯率欄位右側（或標籤列）出現可點擊按鈕：`還原牌告 (32.565)`。 |
| 使用者點擊「還原牌告」按鈕 | 轉回 `false` | 立即設回 `formatRate(liveSpotSell, 'USD', 'sinopac')` | 隱藏「還原牌告」按鈕，恢復跟隨即時牌告自動更新。 |
| Firestore 讀取失敗且無快取 (`liveSpotSell === null, !loading`) | `false` / `true` | placeholder 改為 `'例如 32.500'`，允許手動輸入 | 提示 `無法取得即時匯率，請手動輸入賣出匯率`。 |

> **React 實作注意**：為符合 `react-hooks/exhaustive-deps` 並避免在 `useEffect` 內產生多餘渲染，可在 `SinopacPromoCalc` 中儲存 `customRateInput`（`string | null`，`null` 代表跟隨即時牌告）：
> - `const effectiveRateInput = customRateInput !== null ? customRateInput : (liveSpotSell != null ? formatRate(liveSpotSell, 'USD', 'sinopac') : '');`
> - 使用者編輯匯率框時：`setCustomRateInput(nextValue)`（即自動進入微調模式）。
> - 點擊「還原牌告」時：`setCustomRateInput(null)`（即無縫切回即時牌告，甚至不需要任何 `useEffect` 同步 state！）。

---

## 4. 雙模式切換 State 與元件 Props 設計

### 4.1 設計決策：採用 `.segment` 分頁切換＋雙模式獨立記憶 State
需求允許「分頁切換」或「雙輸入框連動」。本規格選定**「`.segment` 分頁切換（依台幣試算 / 依美金試算）＋雙金額 State 獨立記憶」**，理由如下：
1. **消除修改匯率時的主從歧義**：若畫面同時呈現台幣與美金兩個可編輯輸入框，當使用者去微調第三個欄位「賣出匯率」時，無法直觀得知系統是固定台幣重算美金，還是固定美金重算台幣。分頁切換明確界定當前鎖定的自變數。
2. **避免進位反算漂移（Round-trip Drift）**：模式 A 取美金小數 2 位、模式 B 取台幣整數位，雙向即時互寫會在連續輸入或匯率跳動時改動使用者原本輸入的整數目標（例如模式 A 預設 `100,000` TWD 與模式 B 常見目標 `3,000` USD 可各自完整保留，來回切換不丟失）。
3. **視覺與現有看板一致**：直接複用 `HistoryChart` 的 `.segment` 分段控制器（`aria-pressed`），手機窄螢幕（`375px`）下排版精簡不擁擠。

### 4.2 元件 Props 介面

#### `LiveRatePanel` (`src/components/LiveRatePanel.jsx`)
```javascript
/**
 * @param {object} props
 * @param {'cathay' | 'sinopac'} [props.bank='cathay'] - 目前選中的銀行
 * @param {{
 *   data: object | null,
 *   error: string | null,
 *   loading: boolean,
 *   fetching: boolean
 * }} [props.liveRate] - 由 App 頂層傳入的即時匯率狀態（未傳時內部 fallback 呼叫 useLiveRate）
 */
export function LiveRatePanel({ bank = 'cathay', liveRate })
```

#### `HeaderControls` (`src/components/HeaderControls.jsx`)
```javascript
/**
 * @param {object} props
 * @param {boolean} [props.promoActive=false] - 目前是否在優利試算頁（計算機 icon 反白、aria-current="page"）
 */
export function HeaderControls({ promoActive = false })
```

#### `PromoPage` (`src/components/PromoPage.jsx`)
```javascript
/**
 * @param {object} props
 * @param {{ data, error, loading, fetching }} props.liveRate - App 傳入的 useLiveRate('sinopac') 結果
 */
export function PromoPage({ liveRate })
```

#### `SinopacPromoCalc` (`src/components/SinopacPromoCalc.jsx`)
```javascript
/**
 * @param {object} props
 * @param {number | null} props.liveSpotSell - 永豐美金即期賣出匯率（例如 32.565；載入中或失敗時為 null）
 * @param {string | null} [props.boardTime] - 報價時間字串（例如 "2026/11/16 15:30:37"）
 * @param {boolean} [props.loading=false] - 即時匯率是否初次載入中
 */
export function SinopacPromoCalc({ liveSpotSell, boardTime = null, loading = false })
```

### 4.3 `SinopacPromoCalc` 內部 State 定義

| State 名稱 | 型別 | 初始值 | 說明 |
|---|---|---|---|
| `mode` | `'twd' \| 'usd'` | `'twd'` | `'twd'` = 模式 A（指定台幣金額）；`'usd'` = 模式 B（指定美元金額） |
| `twdInput` | `string` | `'100000'` | 模式 A 的台幣金額輸入字串（預設 `100,000`） |
| `usdInput` | `string` | `'3000'` | 模式 B 的美元金額輸入字串（預設 `3,000`） |
| `customRateInput` | `string \| null` | `null` | `null` 表示自動跟隨 `liveSpotSell`；非 `null` 表示使用者手動微調之匯率字串 |
| `aprInput` | `string` | `'7.2'` | 優利年利率（%）輸入字串（預設 `'7.2'`） |

#### 預設常數與快捷選項（定義於 `src/utils/sinopacPromo.js`）
- `PROMO_DAYS = 7`（定存天數）
- `YEAR_BASIS = 360`（美金計息基礎天數）
- `DEFAULT_TWD = '100000'`、`TWD_PRESETS = ['50000', '100000', '300000', '500000']`（顯示標籤：`5萬`、`10萬`、`30萬`、`50萬`）
- `DEFAULT_USD = '3000'`、`USD_PRESETS = ['1000', '3000', '5000', '10000']`（顯示標籤：`$1,000`、`$3,000`、`$5,000`、`$10,000`）
- `DEFAULT_APR = '7.2'`、`APR_PRESETS = ['11', '7.7', '7.2', '8']`（顯示標籤：`11%`、`7.7%`、`7.2%`、`8%`；判斷按鈕 `aria-pressed` 時以數值相等比較，使手動輸入 `'8.0'` 時 `8%` 按鈕亦亮起）

---

## 5. 精確四捨五入演算法與防呆邊界處理

### 5.1 浮點數陷阱分析（為何不可直接用 IEEE 754 浮點乘除）
在 JavaScript 中直接以 `Number` 運算再四捨五入會出現兩類嚴重誤差：
1. **二進位浮點乘法尾差導致進位少 1 元**：  
   永豐美金牌告為 3 位小數。當賣出匯率為 `32.035`、模式 B 指定 `100` 美金時，真實十進位積為 `100 × 32.035 = 3203.5`，小數第 1 位四捨五入應為 **`3,204` TWD**；但 JS 的 `100 * 32.035` 實際結果為 `3203.4999999999995`，任何事後對 `Number` 做 `Math.round` 的函式都會誤判為 **`3,203` TWD**。
2. **科學記號字串拼接 `NaN` 陷阱**：  
   極小數如 `0.0000001` 轉字串為 `'1e-7'`，若套用 ``Number(`${val}e2`)`` 會產生 `'1e-7e2'` 並回傳 `NaN`。

### 5.2 原生 `BigInt` 零誤差十進位有理數四捨五入（Half-Up）
不引入外部套件，在 `src/utils/sinopacPromo.js` 使用原生 `BigInt` 將十進位字串轉為整數分子與 $10^{\text{scale}}$ 分母，所有除法與四捨五入均在正整數域完成：

```javascript
/**
 * 將清理後的非負十進位數字字串轉為 { int: bigint, scale: number }
 * 例："32.565" -> { int: 32565n, scale: 3 }；"32." -> { int: 32n, scale: 0 }；".5" -> { int: 5n, scale: 1 }
 * （接受小數點開頭，因為各輸入框的格式允許打出 ".5"）
 */
export function parseDecimal(raw) {
  if (typeof raw !== 'string' && typeof raw !== 'number') return null;
  if (typeof raw === 'number' && !Number.isFinite(raw)) return null;
  const cleaned = String(raw).replace(/,/g, '').trim();
  if (!/^(\d+\.?\d*|\.\d+)$/.test(cleaned)) return null;
  const [intPart, fracRaw = ''] = cleaned.split('.');
  return {
    int: BigInt((intPart || '0') + fracRaw),
    scale: fracRaw.length,
  };
}

/**
 * 正整數有理數除法並執行標準「四捨五入（Round Half-Up）」：round(numerator / denominator)
 * 條件：numerator >= 0n, denominator > 0n
 */
export function divRoundHalfUp(numerator, denominator) {
  const quot = numerator / denominator;
  const rem = numerator % denominator;
  return rem * 2n >= denominator ? quot + 1n : quot;
}

/**
 * 將已縮放 10^decimals 倍的非負 BigInt 轉為固定小數位字串與 Number
 * 例：(307078n, 2) -> { text: "3070.78", value: 3070.78 }
 */
export function formatScaledBigInt(scaled, decimals) {
  const str = scaled.toString().padStart(decimals + 1, '0');
  if (decimals === 0) return { text: str, value: Number(str) };
  const text = `${str.slice(0, -decimals)}.${str.slice(-decimals)}`;
  return { text, value: Number(text) };
}
```

### 5.3 核心計算公式與進位規則規格
設輸入經解析後為：金額 `amt`、賣出匯率 `rate`（$\text{rate.int} \times 10^{-\text{rate.scale}}$）、優利年利率 `apr`（$\text{apr.int} \times 10^{-\text{apr.scale}}$）：

1. **換匯本金計算（依模式分流，後續一律以進位後之 `actualTwdInt` 與 `principalUsdCents` 往下算）**：
   - **模式 A（`mode === 'twd'`，指定台幣換美元）**：
     - 實際投入台幣（整數位四捨五入）：
       $$\text{actualTwdInt} = \text{round}\left(\frac{\text{amt.int}}{10^{\text{amt.scale}}}\right)$$
     - 原始換得美金本金（算至小數點後第 2 位，第 3 位四捨五入，以美分 `principalUsdCents` 表示）：
       $$\text{principalUsdCents} = \text{round}\left(\frac{\text{actualTwdInt} \times 10^{\text{rate.scale} + 2}}{\text{rate.int}}\right)$$
     - *數學一致性保證*：只要美金匯率 $R < 100$，最大半美分進位差 $0.005 \times R < 0.5$ TWD，故整數台幣換得之四捨五入美金本金乘回匯率再四捨五入至整數台幣，恆等於原輸入台幣整數，無 1 元落差。
   - **模式 B（`mode === 'usd'`，指定美元算台幣）**：
     - 原始美金本金（算至小數點後第 2 位四捨五入）：
       $$\text{principalUsdCents} = \text{round}\left(\frac{\text{amt.int} \times 100}{10^{\text{amt.scale}}}\right)$$
     - 實際所需投入台幣金額（算至整數位，小數點第 1 位四捨五入）：
       $$\text{actualTwdInt} = \text{round}\left(\frac{\text{principalUsdCents} \times \text{rate.int}}{10^{2 + \text{rate.scale}}}\right)$$

2. **7 天優利利息（USD，以一年 360 天單利計息，算至小數點後第 2 位四捨五入）**：
   - 原始公式：$\text{原始美金本金} \times (\text{年利率}\% \div 100) \times (7 \div 360)$
   - 轉換為美分整數分子分母一次運算（無中間浮點誤差）：
     $$\text{interestUsdCents} = \text{round}\left(\frac{\text{principalUsdCents} \times \text{apr.int} \times 7}{36000 \times 10^{\text{apr.scale}}}\right)$$

3. **7 天後領回總美金（USD，精確至小數點後第 2 位）**：
   $$\text{totalUsdCents} = \text{principalUsdCents} + \text{interestUsdCents}$$

4. **實質等效匯率（回推匯率）與省下匯差**：
   - **小數位數選定為固定 4 位**：永豐美金牌告本身已達小數點後 3 位（如 `32.565`）。若匯差只取 2 位小數，`7.2%`（省 `0.0455` 元）與 `8.0%`（省 `0.0506` 元）四捨五入後皆為 `0.05` 元，會導致使用者切換利率按鈕時看不出匯差變化。固定顯示 **4 位小數**，可精準呈現差異且確保對帳一致。
   - 實質等效匯率（萬分之一元整數 `effectiveRateScaled4`）：
     $$\text{effectiveRateScaled4} = \text{round}\left(\frac{\text{actualTwdInt} \times 100 \times 10000}{\text{totalUsdCents}}\right)$$
   - 賣出匯率對齊萬分之一元整數 `sellRateScaled4`：
     $$\text{sellRateScaled4} = \text{round}\left(\frac{\text{rate.int} \times 10000}{10^{\text{rate.scale}}}\right)$$
   - 相較於賣出匯率省下的匯差（`rateDiffScaled4`）：
     $$\text{rateDiffScaled4} = \text{sellRateScaled4} - \text{effectiveRateScaled4}$$
     - 當 `rateDiffScaled4 > 0n`：代表等效便宜（省下匯差）。
     - 當 `rateDiffScaled4 === 0n`：代表與換匯價持平。
     - 當 `rateDiffScaled4 < 0n`：代表極小額本金因台幣／美分進位損耗大於 7 天微薄利息，導致等效匯率高於換匯價（見 5.5 節防呆文案）。

### 5.4 標準試算驗算範例表（供單元測試基準對照）

| 測試情境 | 輸入參數 | 實際台幣 (`actualTwd`) | 原始美金 (`principalUsd`) | 7天利息 (`interestUsd`) | 領回總美金 (`totalUsd`) | 實質等效匯率 (`effectiveRate`) | 匯差表現 (`rateDiff`) |
|---|---|---|---|---|---|---|---|
| 模式 A 預設 (`7.2%`) | `twd=100000`, `rate=32.565`, `apr=7.2` | `100,000` | `3,070.78` | `4.30` | `3,075.08` | `32.5195` | 便宜 `0.0455` 元 |
| 模式 A 切換 `8%` | `twd=100000`, `rate=32.565`, `apr=8` | `100,000` | `3,070.78` | `4.78` | `3,075.56` | `32.5144` | 便宜 `0.0506` 元 |
| 模式 B 目標 3,000 美金 | `usd=3000`, `rate=32.565`, `apr=7.2` | `97,695` | `3,000.00` | `4.20` | `3,004.20` | `32.5195` | 便宜 `0.0455` 元 |
| 浮點邊界測試 (`100 × 32.035`) | `usd=100`, `rate=32.035`, `apr=7.2` | `3,204` *(非 3203)* | `100.00` | `0.14` | `100.14` | `31.9952` | 便宜 `0.0398` 元 |
| 利息 `.xx5` 進位測試 | `usd=2500`, `rate=32.500`, `apr=9` | `81,250` | `2,500.00` | `4.38` *(4.375進位)* | `2,504.38` | `32.4432` | 便宜 `0.0568` 元 |
| 極小額進位反超測試 | `usd=1`, `rate=32.565`, `apr=7.2` | `33` | `1.00` | `0.00` | `1.00` | `33.0000` | 貴了 `0.4350` 元 |

### 5.5 輸入防呆與邊界情境處理矩陣

1. **輸入字元即時過濾（`sanitizeInput`）**：
   - 移除千分位逗號 `,` 與空白，將全形數字 `０-９` 及全形句點 `．` 正規化為半形 `0-9` 與 `.`（方便手機中文輸入法使用者直接輸入）。
   - **台幣金額框（模式 A）**：僅允許數字 `\d*`，最大長度 10 位（上限 `9,999,999,999` TWD，防止超大數撐破版面）。
   - **美元金額框（模式 B）**：允許數字與至多 1 個小數點、小數點後最多 2 位 `^\d{0,8}(\.\d{0,2})?$`（上限 `99,999,999.99` USD）。
   - **賣出匯率框**：允許數字與至多 1 個小數點、小數點後最多 4 位 `^\d{0,3}(\.\d{0,4})?$`（合理範圍驗證：`1 <= rate <= 200`）。
   - **優利年利率框**：允許數字與至多 1 個小數點、小數點後最多 2 位 `^\d{0,3}(\.\d{0,2})?$`（合理範圍驗證：`0 <= apr <= 100`）。

2. **邊界狀態與錯誤顯示規則**：

| 邊界情境 | 系統處理行為 | UI 呈現方式 |
|---|---|---|
| 使用者正在輸入小數點結尾（如 `'32.'`、`'7.'`） | 輸入框 `value` 原樣保留結尾 `.` 不吃字；計算時視為 `.0` 進行即時預覽。 | 正常顯示即時計算結果，不跳錯誤警告。 |
| 任一欄位清空 `''` 或僅輸入 `'.'` | `calculateSinopacPromo` 回傳 `{ valid: false, reason: 'empty' }`。 | 結果數字區顯示 `'—'`（保持四宮格骨架高度，版面不塌陷跳動），不顯示紅字報錯。 |
| 金額為 `0`、換算出美金本金 `< 0.01` 或換算台幣 `< 1`（如模式 B 輸入 `0.01` 美金 × `32.565` = `0.33` 元，四捨五入為 `0` 元） | 若 `actualTwdInt === 0n` 或 `principalUsdCents === 0n`，回傳 `{ valid: false, reason: 'amount_too_small' }`。 | 結果區顯示 `'—'`，並於金額欄位下方顯示溫和提示：`請輸入有效換匯金額（換算後至少需達 NT$ 1 及 US$ 0.01）`。 |
| 金額為負數或非數字（如 `'-100'`、`'abc'`，正常輸入會先被 `sanitizeInput` 擋下） | 回傳 `{ valid: false, reason: 'invalid_amount' }`。 | 結果區顯示 `'—'`。 |
| 賣出匯率超出合理範圍（`< 1` 或 `> 200`，例如 `0`、`0.5`、`201`） | 回傳 `{ valid: false, reason: 'invalid_rate' }`。 | 匯率框加上 `.is-invalid` 邊框提示：`請輸入合理的匯率數值（1 ~ 200）`。 |
| 年利率超出合理範圍（`< 0` 或 `> 100`） | 回傳 `{ valid: false, reason: 'invalid_apr' }`；注意 **`apr = 0` 視為合法**（可檢視零息純換匯進位影響）。 | 利率框加上 `.is-invalid` 邊框提示：`年利率請輸入 0% ~ 100% 之間`。 |
| 本金較小導致 7 天利息四捨五入為 `0.00` USD，或 `rateDiff < 0` | 視為有效計算（`valid: true`），依正負號切換匯差徽章語意，**絕不可顯示 `便宜 -0.4350 元`**。 | `rateDiff > 0`：綠色徽章 `▼ 較牌告便宜 0.0455 元`（若已微調匯率則顯示 `▼ 較設定匯率便宜 ...`）<br>`rateDiff === 0`：灰色徽章 `與換匯匯率持平`<br>`rateDiff < 0`：琥珀色徽章 `▲ 因小額進位影響，等效貴了 0.4350 元` |
| 換算美金本金 `< 100` USD（低於常見銀行優利定存起存門檻） | **不阻擋試算**，照常輸出計算結果，額外回傳 `belowTypicalMin: true` 供提示。 | 於底部備註上方多顯示一行提示：`提醒：永豐換匯優利定存通常有最低起存門檻（依當期活動公告為準）。` |

---

## 6. UI 區塊配置、視覺規範與響應式設計

### 6.1 頁面位置與路由
試算器為**獨立頁面**，URL hash 為 `#sinopac-promo`，不再嵌入永豐匯率頁（`#sinopac` 只保留匯率卡片與歷史走勢）。

- **入口**：右上角控制膠囊（國泰、永豐、試算頁皆有）最左側新增計算機 icon，順序為 `計算機｜大｜亮／深`，計算機與「大」之間以 `1px var(--rule)` 細線分隔。icon 是 `<a href="#sinopac-promo">`，點擊會新增一筆瀏覽紀錄，瀏覽器「上一頁」可回到原頁。
- **試算頁版面**：頁首標題「優利試算」＋盤況膠囊＋控制膠囊（計算機 icon 反白）→ `← 回永豐匯率`（連到 `#sinopac`）→ `<SinopacPromoCalc>` → 頁尾版號。不顯示歷史走勢與底部銀行切換列。
- **換頁行為**：`usePage` 監聽 `hashchange`，頁面改變時 `window.scrollTo(0, 0)`。`bankFromHash('#sinopac-promo')` 仍回傳 `'cathay'`，所以試算頁一律以 `useLiveRate('sinopac')` 取得匯率，不依賴 `useBank`。

```jsx
// src/App.jsx
function App() {
  const [bank, setBank] = useBank();
  const page = usePage();
  const isPromo = page === 'promo';
  const liveRate = useLiveRate(isPromo ? 'sinopac' : bank);

  if (isPromo) {
    return (
      <div className="page">
        <PromoPage liveRate={liveRate} />
      </div>
    );
  }

  return (
    <div className="page">
      <LiveRatePanel key={`panel-${bank}`} bank={bank} liveRate={liveRate} />
      <HistoryChart bank={bank} />
      <Footer />
      <BankSwitch bank={bank} onChange={setBank} />
    </div>
  );
}
```

### 6.2 區塊配置線框圖（Wireframes）

#### 桌面版（`> 768px`）
```
優利試算  (● 即時 15:30)                       ( ▦ | 大 | ☀ ☾ ) ← 頁首：標題＋盤況膠囊＋控制膠囊
← 回永豐匯率                                                  ← .page-back
永豐 7 天美金換匯優利定存                                     ← <h2 class="section-title">
┌──────────────────────────────────────────────────────────┐
│ ▎USD  換匯定存試算                       即時牌告 32.565  │ ← .card-title (左側 3px --usd) + 右側匯率來源狀態
│                                                          │
│ [      依台幣試算 (TWD)      |      依美金試算 (USD)    ] │ ← .segment (role="group" + aria-pressed)
│                                                          │
│ 投入台幣金額                                    ← .eyebrow│
│ ┌──────────────────────────────────────────────────────┐ │
│ │ 100000                                           TWD │ │ ← input.promo-input.num + 單位標籤
│ └──────────────────────────────────────────────────────┘ │
│ [ 5萬 ]  [ 10萬 ]  [ 30萬 ]  [ 50萬 ]                     │ ← .promo-presets 快捷金額按鈕
│                                                          │
│ 賣出即期匯率                    優利年利率                │ ← .promo-params (2欄 Grid)
│ ┌───────────────────────────┐  ┌───────────────────────┐ │
│ │ 32.565 [還原牌告 (32.565)]│  │ 7.2                 % │ │ ← 手動微調時才顯示 [還原牌告 (32.565)]
│ └───────────────────────────┘  └───────────────────────┘ │
│                               [11%]  [7.7%]  [7.2%]  [8%] │ ← 利率快速選擇按鈕 (aria-pressed)
│                                                          │
│ ──────────────────────────────────────────────────────── │ ← 1px solid var(--rule) 分隔線
│                                                          │
│ 實質等效匯率（回推）                            ← .eyebrow│
│ 32.5195   [ ▼ 較牌告便宜 0.0455 元 ]                      │ ← .promo-hero-rate.num + 匯差語意徽章
│                                                          │
│ ┌───────────────────────────┬──────────────────────────┐ │
│ │ 實際投入台幣               │ 原始換得美金本金          │ │ ← .promo-grid (2×2 欄位嚴謹對齊)
│ │ NT$ 100,000               │ US$ 3,070.78             │ │
│ ├───────────────────────────┼──────────────────────────┤ │
│ │ 7 天優利利息（360 天計息） │ 7 天後領回總美金          │ │
│ │ + US$ 4.30                │ US$ 3,075.08             │ │
│ └───────────────────────────┴──────────────────────────┘ │
│                                                          │
│ 以美金一年 360 天單利計息；試算僅供參考，實際以永豐銀行為準 │ ← .promo-note (--t-xs --ink-light)
└──────────────────────────────────────────────────────────┘
```

#### 手機版（`<= 768px`，支援最小 `375px` 寬度無橫向捲軸）
- 卡片內距由 `--s-5`（`24px`）縮減為 `--s-4`（`16px`）（與既有 `.card` 規則一致）。
- `.segment` 自動撐滿全寬 `width: 100%`，兩顆模式切換鈕各佔 `50%`（`flex: 1`）。桌面版則維持依內容寬度、靠左（`.promo-segment { align-self: flex-start }`）。
- `.promo-params`（賣出即期匯率／優利年利率）由左右雙欄改為**單欄上下堆疊**（`grid-template-columns: 1fr`），讓利率下方的 `[11%] [7.7%] [7.2%] [8%]` 四顆按鈕擁有完整寬度，不發生斷行擠壓。
- 實質等效匯率與匯差徽章設為 `flex-wrap: wrap`，窄螢幕自動換行不溢出。
- 結果區 `.promo-grid` 在一般手機模式下維持精巧 2×2 對齊；若開啟**長輩大字模式**（`[data-elder="true"]`），於 `<= 768px` 下改為 `grid-template-columns: 1fr` 單欄堆疊（比照 `global.css` 第 785 行 `.rate-pair` 規則），防止放大字級截斷數字。

### 6.3 視覺設計紀律（嚴格對齊 `DESIGN.md`）
1. **色彩紀律**：
   - 卡片底色 `var(--board)`、輸入框底色 `var(--paper)`、邊框 `1px solid var(--rule)`、聚焦外框 `var(--ink)`。
   - 只有正向收益／省下匯差使用 `var(--down)`（深綠：亮色 `#157A4A`／深色 `#3FB07E`，呼應買方匯率變便宜的綠色箭頭），利息金額 `+ US$ 4.30` 可用 `var(--down)` 點綴；小額進位反超時用 `var(--stale)`；欄位異常邊框用 `var(--up)`。禁止新增額外彩色裝飾。
   - 試算器內不使用任何 SVG 圖示或插圖，全部以精準排版與文字傳達。唯一例外是頁首控制膠囊的計算機入口 icon（16×16 線條 SVG，`stroke="currentColor"`，風格與亮／深切換 icon 一致）。
2. **數字等寬紀律（`tabular-nums`）**：
   - 所有 `<input>`、快捷按鈕數字、等效匯率、匯差、台幣與美金結果數字，**一律加上 `.num` class**，確保調整數值時小數點與千分位完全不晃動。
   - 千分位與補零格式化（於 `src/utils/sinopacPromo.js` 實作）：
     - 台幣：`NT$ 100,000`（整數千分位）
     - 美金：`US$ 3,070.78`、`+ US$ 4.30`、`US$ 3,075.08`（千分位 + 固定補零 2 位小數）
     - 實質等效匯率：`32.5195`（固定補零 4 位小數）
     - 省下匯差：`0.0455`（固定補零 4 位小數）
3. **手機表單體驗關鍵細節**：
   - **防止 iOS Safari 自動放大畫面**：所有 `<input>` 的 `font-size` 必須設定為 `max(16px, var(--t-md))`（`--t-md` 為 `1.0625rem` = `17px`），避免在小螢幕點擊輸入框時觸發瀏覽器強制 zoom-in。
   - **虛擬鍵盤最佳化**：不使用 `<input type="number">`（避免桌面滾輪誤改值與瀏覽器科學記號差異），統一使用 `<input type="text">`，台幣框設 `inputMode="numeric"`，美元／匯率／利率框設 `inputMode="decimal"`。

### 6.4 無障礙（Accessibility）要求
- 每個 `<input>` 必須透過 `id` 與 `<label htmlFor="...">` 明確關聯。
- 模式切換 `.segment` 與利率快捷按鈕群組需設 `role="group"` 與 `aria-label`，選中狀態使用 `aria-pressed={true|false}`。
- 結果區塊容器加上 `aria-live="polite"` 與 `aria-atomic="true"`，讓螢幕報讀軟體在使用者調整條件後能平順播報最新試算結果。
- 所有按鈕與輸入框具備清晰的 `:focus-visible` 樣式，支援純鍵盤 Tab 操作。

### 6.5 建議新增之 CSS 結構（`src/styles/global.css`）
於 `src/styles/global.css` 新增獨立分區，建議類別命名如下：
- `.promo-header`：`.card-title` 與右上角即時牌告狀態標籤（`.promo-rate-source`）的水平對齊列。
- `.promo-body`：垂直堆疊容器（`display: flex; flex-direction: column; gap: var(--s-4)`）。
- `.promo-field`：單一輸入欄位容器；內含 `.promo-input-wrap`（外框、底色、聚焦與 `.is-invalid` 紅框都畫在 wrap 上；內部以 flex 排列 `<input class="promo-input num">`（`flex: 1`、無邊框）與右側單位 `.promo-unit` 或還原按鈕 `.promo-reset-btn`（`flex-shrink: 0`），按鈕隨字級變寬時輸入框自動縮短，不使用固定像素留白）。
- `.promo-presets`：快捷膠囊按鈕列（`display: flex; flex-wrap: wrap; gap: var(--s-2)`），按鈕 `.promo-chip` 在 `[aria-pressed="true"]` 時改為 `background: var(--ink); color: var(--paper); border-color: var(--ink)`。
- `.promo-params`：`display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: var(--s-4)`（`<= 768px` 改為 `1fr`）。
- `.promo-results`：以 `border-top: 1px solid var(--rule); padding-top: var(--s-5)` 與輸入區分隔。
- `.promo-hero`：展示「實質等效匯率」主數字（`font-size: var(--t-hero)` 或 `clamp(2rem, 6vw, 2.75rem)`，略小於上方即時看板主數字以維持頁面主從層級，或使用 `--t-lg` 加粗）及右側 `.promo-diff-badge`（`--down` 綠底半透明膠囊，對齊既有 `.rate-badge` 的 `color-mix` 寫法）。
- `.promo-grid`：2×2 結果明細網格（`display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: var(--s-4)`），數值使用 `font-size: var(--t-lg)`（大字模式手機版轉為單欄）。
- `.promo-note`：`font-size: var(--t-xs); color: var(--ink-light)` 計息基礎與免責說明。
- `.promo-link`：控制膠囊內的計算機 icon 連結（30×30 圓形，大字模式 40×40），`[aria-current="page"]` 時 `background: var(--ink); color: var(--paper)`；`::after` 畫出與「大」之間的分隔線。
- `.page-back`：試算頁「← 回永豐匯率」連結（`--t-sm`、`--ink-mid`，hover 加底線）。

---

## 7. 測試與驗收規格

### 7.1 單元測試（`src/utils/sinopacPromo.test.js`）
執行 `npm test`（`node --test`）必須涵蓋並通過以下測試案例：
1. **模式 A 基本換算與進位**：`100,000 TWD` 除以 `32.565` → 美金本金 `3070.78`、7 天利息（`7.2%`, `7/360`）`4.30`、總美金 `3075.08`、等效匯率 `32.5195`、匯差 `+0.0455`。
2. **模式 B 基本換算與進位**：`3,000 USD` 乘以 `32.565` → 所需台幣 `97695`、7 天利息 `4.20`、總美金 `3004.20`、等效匯率 `32.5195`、匯差 `+0.0455`。
3. **IEEE 754 浮點誤差防護**：
   - `usd = '100'`, `rate = '32.035'` → `actualTwd` 必須為 `3204`（驗證不會因 `3203.4999999999995` 誤算為 `3203`）。
   - `usd = '2500'`, `rate = '32.500'`, `apr = '9'` → 利息精確值 `4.375` 四捨五入必須為 `4.38`。
4. **360 天計息驗證**：確認分母為 `360` 而非 `365`（例如 `usd = '3600'`, `apr = '10'` → `3600 * 0.10 * 7 / 360 = 7.00` USD）。
5. **利率變動敏感度**：固定 `100,000 TWD` 與 `32.565`，比較 `7.2%` 與 `8%` 的 `effectiveRate`（`32.5195` vs `32.5144`）與 `rateDiff`（`0.0455` vs `0.0506`）。
6. **極端與非法輸入防呆**：
   - 支援含千分位字串 `'100,000'` 與打字中結尾小數點 `'32.'`、`'7.'`。
   - `apr = '0'` 合法，利息為 `0.00`。
   - 極小額 `usd = '1'`, `rate = '32.565'`, `apr = '7.2'` 時，`interestUsd = 0`、`actualTwd = 33`、`rateDiff = -0.435`（負值標記正確）。
   - 空字串、負數、`rate = '0'`、`apr = '150'` 回傳 `{ valid: false }` 且不拋出例外。
7. **路由解析（`src/utils/route.test.js`）**：`#sinopac-promo` 對應 `'promo'`，其他 hash（含 `#sinopac`、大小寫不同）一律為 `'rates'`；`bankFromHash('#sinopac-promo')` 仍為 `'cathay'`。

### 7.2 整合與視覺驗收清單
- [ ] `npm test`、`npm run lint`（`oxlint` 零錯誤零警告）、`npm run build` 皆通過。
- [ ] 國泰頁（`/`）與永豐頁（`/#sinopac`）都不顯示試算區塊，右上控制膠囊皆有計算機 icon；點擊後進入 `/#sinopac-promo`，瀏覽器上一頁可返回原頁，「← 回永豐匯率」連到 `/#sinopac`。
- [ ] 開啟試算頁（包含直接以 `/#sinopac-promo` 開啟）時只發送 **1 次** `sinopac/realtime` Firestore 讀取，試算器自動帶入美金即期賣出價（3 位小數）；試算頁不載入歷史走勢資料。
- [ ] 手動修改試算匯率後，顯示「還原牌告」按鈕，且背景輪詢不會覆蓋使用者輸入值；點擊「還原牌告」可立即恢復同步。
- [ ] UI 明確標註「以 360 天計息」，切換 `7.2%`、`8%` 等快速按鈕時，選中態與計算結果即時更新。
- [ ] 在亮色／深色主題、長輩大字模式、以及手機 `375px` 寬度下，無破版、無橫向捲軸、對比度清晰、點擊輸入框不觸發 iOS 自動放大。
