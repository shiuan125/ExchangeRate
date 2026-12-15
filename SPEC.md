# 匯率查詢站 — 開發規格文件

> 給 Claude Code 的實作規格。請完整讀完再開始動工。

---

## 0. 專案目標

建立一個查詢美金（USD）與日圓（JPY）匯率的網站，功能包含：

1. **即時匯率** — 顯示國泰／永豐當前報價的現金買入/賣出、即期買入/賣出（USD、JPY、GBP，英鎊僅即期）
2. **歷史匯率走勢圖** — 折線圖，可切換「即期」與「現金」兩種模式與不同幣別／區間
3. **每日自動歸檔** — 每日排程抓取當日最後報價寫入資料庫
4. **永豐 7 天美金換匯優利定存試算** — 獨立頁 `#sinopac-promo` 雙向試算換匯本金、360 天計息與實質等效匯率（詳細規格見 `docs/sinopac-7d-promo-spec.md`）

**線上部署目標**：Vercel

---

## 1. 技術選型

| 層級 | 技術 | 說明 |
|---|---|---|
| 前端框架 | React 18 + Vite 7 | 純 SPA，無 SSR 需求；開發／建置需 Node `^20.19.0 \|\| >=22.12.0` |
| 瀏覽器支援 | Chrome 87+ / Edge 88+ / Firefox 78+ / Safari 14+（iOS 14+） | `vite.config.js` 的 `build.target` 明確指定，維持 Vite 5 的基準，不跟隨 Vite 7 預設（Chrome 107 / Safari 16） |
| 路由 | 不需要 | 單頁應用 |
| 圖表 | Recharts | 折線圖 |
| 資料庫 | Google Cloud Firestore | NoSQL，免費額度充足 |
| 即時匯率排程 | Google Apps Script | 定時觸發，直接寫入 Firestore |
| 每日歸檔排程 | `scripts/sync-rates.js`（手動 / GitHub Actions `workflow_dispatch`） | 寫入 Firestore |
| 行事曆同步排程 | `scripts/sync-calendar.js`（GitHub Actions cron，每天台北 00:10） | 抓 TaiwanCalendar 寫入 Firestore `calendar/{year}` |
| 部署 | Vercel | 前端靜態檔 |
| 樣式 | 純 CSS（CSS Modules 或單一 global.css） | 不引入 UI 框架 |

**不要使用**：Next.js、Tailwind、任何 UI component library、Redux 或其他狀態管理套件。專案規模小，React 內建的 `useState` / `useEffect` 足夠。

---

## 2. 資料來源

### 2.1 上游 API

一支 Google Apps Script Web App，回傳匯率 JSON。

**網址**：由使用者提供，存於環境變數 `RATE_API_URL`（**不加 `VITE_` 前綴**，這是後端專用）。

### 2.2 回傳格式

```json
{
  "boardTime": "2026/07/23 14:34:22",
  "jpycashbuyRate": "0.1919",
  "jpycashsellRate": "0.2019",
  "usdcashbuyRate": "31.9400",
  "usdcashsellRate": "32.5400",
  "jpydigitsbuyRate": "0.1969",
  "jpydigitssellRate": "0.1989",
  "usddigitsbuyRate": "32.2500",
  "usddigitssellRate": "32.2900"
}
```

### 2.3 欄位對照

| API 欄位 | 意義 |
|---|---|
| `boardTime` | 報價時間，**台北時間**，格式 `YYYY/MM/DD HH:mm:ss` |
| `usdcashbuyRate` / `usdcashsellRate` | 美金**現金**買入 / 賣出 |
| `usddigitsbuyRate` / `usddigitssellRate` | 美金**即期**買入 / 賣出 |
| `jpycashbuyRate` / `jpycashsellRate` | 日圓**現金**買入 / 賣出 |
| `jpydigitsbuyRate` / `jpydigitssellRate` | 日圓**即期**買入 / 賣出 |

**注意**：
- `digits` = 即期（spot），`cash` = 現金
- 所有數值都是**字串**，需要 `parseFloat` 轉換
- 「買入」是銀行向你買外幣的價格（你賣外幣拿到的價）
- 「賣出」是銀行賣外幣給你的價格（你買外幣要付的價）
- 賣出價恆大於買入價

### 2.4 已知限制

- **更新時段結束後 API 仍會回傳最後一筆報價**，`boardTime` 不會更新。必須靠 `boardTime` 判斷資料新舊，不能假設「有回應 = 資料是新的」。
- `boardTime` 沒有時區標記，實際為台北時間（UTC+8）。
- 上游是 Google Apps Script，有每日配額限制，且重新部署會導致網址失效。所有呼叫都必須有錯誤處理。
- 國定假日／補班日判斷依賴外部的 [ruyut/TaiwanCalendar](https://github.com/ruyut/TaiwanCalendar)（見 6.2、6.10 節）。只有 `scripts/sync-calendar.js` 這支每日排程會直接打外部 API（jsDelivr 失敗 fallback `raw.githubusercontent.com`）；前端與 `sync-rates.js` 一律只讀 Firestore 的 `calendar/{year}`，讀不到（排程還沒跑過、資料過期、或 repo 停止維護）就直接 fallback 回「週一至週五」規則，此時遇到國定假日仍可能誤判為營業日。

---

## 3. 資料結構設計

### 3.1 Firestore Collection

```
rates/
  USD_2026  (文檔)
  JPY_2026  (文檔)
  USD_2025  (文檔)
  ...
```

**設計理由**：按「幣別_年份」切分文檔。單一文檔上限 1MB，一年約 250 個交易日，每日一個小物件，遠低於上限。前端預設只讀當年度，需要更長區間再多讀幾個文檔。這樣一次頁面載入只有 2 次 Firestore 讀取。

### 3.2 文檔內容

```javascript
// rates/USD_2026
{
  "2026-07-23": {
    boardTime: "2026/07/23 14:34:22",
    cashBuy: 31.94,
    cashSell: 32.54,
    spotBuy: 32.25,
    spotSell: 32.29
  },
  "2026-07-22": { ... }
}
```

### 3.2.1 即時匯率文件

```javascript
// cathaybk/realtime：國泰，GAS 每分鐘覆寫（欄位沿用國泰網頁命名，值為字串）
{ boardTime, usddigitsbuyRate, usddigitssellRate, usdcashbuyRate, ..., gbpdigitssellRate, updatedAt }

// sinopac/realtime：永豐，GAS 每分鐘覆寫（來源 mma.sinopac.com ws_exchange.ashx REMIT=即期、CASH=現鈔）
{
  boardTime: "2026/11/16 15:30:37",
  usd: { spotBuy, spotSell, cashBuy, cashSell },
  jpy: { spotBuy, spotSell, cashBuy, cashSell },
  gbp: { spotBuy, spotSell },   // 英鎊沒有現鈔
  updatedAt: Timestamp
}
```

### 3.2.2 永豐歷史 `sinopac_rates/{CUR}_{YEAR}`

格式與 `rates/` 相同（日期為 key）。前端依銀行選 collection（`src/utils/bank.js` 的 `historyCollection`）。

- **回補**：GAS `backfillSinopacHistory()` 一次性手動執行，從永豐 `GCSDsp/ETS_ListHistory.aspx`（`NoteFlag=N&BaseFlag=00`，最多 365 天）抓近 3 個月**即期**，以台灣行事曆濾掉非交易日（該 API 會把週末／假日補成前一日價格），四捨五入至小數 4 位。回補列**只有 `spotBuy/spotSell`**，沒有 `boardTime`。
- **現鈔沒有回補**：同一支 API 的現鈔（`NoteFlag=Y`）一律回「系統忙線中」。現鈔歷史從上線日起由每日歸檔累積。
- **每日歸檔**：GAS `marketClose`（16:00）把 `syncSinopacExchangeRate()` 結果同時寫入 `sinopac/realtime` 與 `sinopac_rates`（含現鈔）。
- **資料不足的處理**：走勢圖只畫該模式買賣價都有值的日子（`src/utils/chartData.js`），不足 2 筆顯示「資料累積中」；徽章的涵蓋天數以**該欄位**最早有值的日期判斷（`computeRateBadge`），避免只有 1 天現鈔就標「近月最低」。

**設計理由**：日期字串當 key，四個價格全存（就算前端目前只顯示部分，之後要加功能不用回頭補資料）。原始 `boardTime` 字串一併保留，方便日後除錯與驗證資料來源。

### 3.3 Firestore 安全規則

```javascript
// firestore.rules
rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {
    match /{document=**} {
      allow read: if true;
      allow write: if false;
    }
  }
}
```

所有 collection（`rates`、`calendar`、`cathaybk`、`sinopac`）一律公開可讀、前端不可寫。`calendar/{year}` 存台灣行事曆（見 6.10 節），跟 `rates` 一樣前端只讀，寫入一律透過 Admin SDK。

前端只讀，寫入一律透過 Admin SDK（Google Apps Script / `scripts/sync-rates.js`）繞過規則。

---

## 4. 系統架構

三條獨立的資料路徑，**不要混在一起**：

```
【即時路徑】更新時段內，每分鐘一次
Google Apps Script (time-driven trigger) --> Apps Script API --> Firestore 即時匯率文件（覆寫最新一筆）
                                                                        ↓
瀏覽器 --輪詢 getDoc--> Firestore 即時匯率文件
（國泰：cathaybk/realtime；永豐：同一支 GAS 的 realtimeTask 一併抓永豐 API，覆寫 sinopac/realtime，兩家各自 try/catch 互不影響）

【歷史路徑】每日一次
Google Apps Script（或手動執行 scripts/sync-rates.js） --> Apps Script API --> Firestore rates/{currency}_{year}（merge 寫入當日一筆）
                                                                                        ↓
瀏覽器 --getDocs (一次性)--> Firestore --> 繪製折線圖

【行事曆路徑】每天一次，台北 00:10
scripts/sync-calendar.js（GitHub Actions cron） --> TaiwanCalendar --> Firestore calendar/{year}（覆寫整年資料）
                                                                                ↓
瀏覽器／sync-rates.js --getDoc--> Firestore calendar/{year}（判斷今天是不是交易日）

備援：.github/workflows/sync.yml、sync-calendar.yml 都保留 workflow_dispatch，可手動觸發。
```

**關鍵設計決策**：即時路徑只覆寫單一文件，**不累積每分鐘的歷史紀錄**。若每次輪詢都寫入新文件會產生大量雜訊資料，歷史圖表變得難以處理，也會浪費寫入配額。歷史資料只保留每日最後一筆（`rates/{currency}_{year}`）。

---

## 5. 專案結構

```
/
├── docs/
│   └── sinopac-7d-promo-spec.md # 永豐 7 天美金換匯優利定存試算規格書
├── scripts/
│   ├── sync-rates.js            # 每日歸檔寫入腳本（GAS 排程 / 手動執行）
│   ├── sync-calendar.js         # 台灣行事曆同步腳本（GitHub Actions cron）
│   └── gen-icons.cjs            # PWA 圖示產生腳本
├── src/
│   ├── main.jsx
│   ├── App.jsx
│   ├── firebase.js              # Firebase 初始化
│   ├── components/
│   │   ├── LiveRatePanel.jsx    # 即時匯率面板
│   │   ├── RateCard.jsx         # 單一幣別卡片
│   │   ├── HistoryChart.jsx     # 歷史折線圖
│   │   ├── MarketStatus.jsx     # 資料更新狀態指示
│   │   ├── HeaderControls.jsx   # 右上角控制膠囊（優利試算入口｜大字｜亮／深）
│   │   ├── ElderModeToggle.jsx  # 長輩大字模式切換鈕
│   │   ├── ThemeToggle.jsx      # 亮／深色主題切換鈕
│   │   ├── BankSwitch.jsx       # 國泰／永豐浮動切換列
│   │   ├── PromoPage.jsx        # 永豐 7 天換匯優利試算獨立頁（#sinopac-promo）
│   │   ├── SinopacPromoCalc.jsx # 換匯優利定存試算器元件
│   │   └── Footer.jsx           # 頁尾版本資訊
│   ├── hooks/
│   │   ├── useLiveRate.js       # 輪詢即時匯率（跨銀行狀態隔離）
│   │   ├── useHistory.js        # 讀取單一年份歷史資料
│   │   ├── useRateHistory.js    # 跨兩年歷史資料（依銀行選 collection）
│   │   ├── useBank.js           # 目前銀行（URL hash：#sinopac = 永豐）
│   │   ├── usePage.js           # 目前頁面（URL hash：#sinopac-promo = 優利試算）
│   │   ├── useTheme.js          # 亮／深色主題狀態與持久化
│   │   ├── useElderMode.js      # 大字模式狀態與持久化
│   │   ├── useChartColors.js    # Recharts 主題色同步讀取
│   │   ├── useFlip.js           # 匯率變動翻牌動畫觸發
│   │   └── useOnlineStatus.js   # 瀏覽器連線狀態監聽
│   ├── utils/
│   │   ├── boardTime.js         # boardTime 解析
│   │   ├── market.js            # 更新時段判斷
│   │   ├── taiwanCalendar.js    # 台灣行事曆（國定假日／補班日）快取與抓取
│   │   ├── date.js              # 台北時區日期工具
│   │   ├── cache.js             # 非同步讀取快取與併發共用（含 cache.test.js）
│   │   ├── bank.js              # 銀行 ⇄ URL hash、歷史 collection（含 bank.test.js）
│   │   ├── route.js             # 頁面路由 hash 解析（含 route.test.js）
│   │   ├── format.js            # 幣別／銀行小數位數與四捨五入格式化（含 format.test.js）
│   │   ├── rateBadge.js         # 近 N 天最低／最高徽章計算（含 rateBadge.test.js）
│   │   ├── chartData.js         # 走勢圖資料過濾（含 chartData.test.js）
│   │   ├── sinopacRate.js       # sinopac/realtime 資料格式轉換（含 sinopacRate.test.js）
│   │   └── sinopacPromo.js      # 永豐 7 天優利定存 BigInt 精確試算（含 sinopacPromo.test.js）
│   └── styles/
│       └── global.css
├── .github/workflows/
│   ├── sync.yml                 # 每日歸檔（workflow_dispatch）
│   └── sync-calendar.yml        # 行事曆同步（cron，每天台北 00:10）
├── public/
├── .env.example
├── .gitignore
├── .oxlintrc.json
├── DESIGN.md
├── SPEC.md
├── firestore.rules
├── index.html
├── package.json
├── vercel.json
└── vite.config.js
```

---

## 6. 實作細節

### 6.1 `src/utils/boardTime.js`

**必須手動解析 `boardTime`**。`new Date("2026/07/23 14:34:22")` 在 Safari 會回傳 `Invalid Date`，只有 Chrome 容錯。

```javascript
/**
 * 解析報價時間字串（台北時間）
 * @param {string} s - "2026/07/23 14:34:22"
 * @returns {{ dateKey: string, ts: Date } | null}
 */
export function parseBoardTime(s) {
  if (typeof s !== 'string') return null;
  const m = s.match(/^(\d{4})\/(\d{2})\/(\d{2})\s+(\d{2}):(\d{2}):(\d{2})$/);
  if (!m) return null;
  const [, y, mo, d, h, mi, se] = m.map(Number);
  return {
    dateKey: `${m[1]}-${m[2]}-${m[3]}`,        // "2026-07-23"
    ts: new Date(Date.UTC(y, mo - 1, d, h - 8, mi, se)), // 台北 → UTC
  };
}

/** 距今幾分鐘 */
export function minutesSince(ts) {
  return (Date.now() - ts.getTime()) / 60000;
}
```

### 6.2 `src/utils/market.js` 與 `src/utils/taiwanCalendar.js`

報價更新時間：**09:00–16:00（台北時間）**。此為預設值，若實際來源的更新區間不同，請調整 `market.js` 中的常數。

交易日判斷**優先用台灣行事曆**（[ruyut/TaiwanCalendar](https://github.com/ruyut/TaiwanCalendar)，含國定假日、補班日），抓不到資料時 fallback 用「週一至週五」為營業日基準：

```javascript
/** 取得當前台北時間的 { day, minutes } */
function taipeiNow() {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Taipei',
    weekday: 'short', hour: '2-digit', minute: '2-digit', hour12: false,
  }).formatToParts(new Date());
  const get = (t) => parts.find(p => p.type === t)?.value;
  const dayMap = { Sun:0, Mon:1, Tue:2, Wed:3, Thu:4, Fri:5, Sat:6 };
  return {
    day: dayMap[get('weekday')],
    minutes: Number(get('hour')) * 60 + Number(get('minute')),
  };
}

export function isMarketOpen() {
  refreshHolidayCalendarIfNeeded(); // 背景非同步更新今天的行事曆快取，不阻塞這次判斷
  const { day, minutes } = taipeiNow();
  const holiday = readTodayHolidayFlagSync();
  const isBusinessDay = holiday === null ? (day >= 1 && day <= 5) : !holiday;
  return isBusinessDay && minutes >= 540 && minutes <= 960;
}
```

`taiwanCalendar.js` 的設計重點：
- **資料來源是 Firestore，不是直接打外部 API**：`getDoc(doc(db, 'calendar', year))` 讀 `scripts/sync-calendar.js` 排程寫入的 `calendar/{year}`（見 6.10 節）。原始 TaiwanCalendar 資料只有那支排程會抓，前端／`sync-rates.js` 都只讀 Firestore，避免每個使用者各自打一次外部 API。
- 兩層快取，各自解決不同問題：
  - **記憶體快取**（module 層級變數）：只在模組載入時讀一次 `localStorage`，之後 `isMarketOpen()` 被呼叫再多次（每分鐘輪詢、每次畫面重繪）都只碰這個變數，不會重複 `JSON.parse` 一整年資料。
  - **`localStorage`**：跨「重新整理／關掉分頁再打開」還記得今天抓過了，不用每次重新整理都再讀一次 Firestore。
- `readTodayHolidayFlagSync()`：純同步、只讀記憶體快取，不發任何請求；快取不是今天的資料就回傳 `null`。
- `refreshHolidayCalendarIfNeeded()`：fire-and-forget，記憶體快取不是今天的資料才會真的讀一次 Firestore 並寫回記憶體 + `localStorage`；「今天讀過了沒」只看記憶體是否新鮮，不依賴 `localStorage` 寫入是否成功（就算 `localStorage` 被停用，同一個 session 內也只會真正打一次 Firestore）。失敗的話至少間隔 5 分鐘才重試，避免每次輪詢（1 分鐘一次）都打。
- **已知限制**：使用者當天第一次進入網站時，`isMarketOpen()` 那次判斷可能還沒讀到當天的行事曆（快取是同步讀取、抓取是背景非同步），會先用「週一至週五」fallback；等背景讀取完成後，下一次輪詢（最慢 1 分鐘後）才會套用正確的假日／補班日判斷。

### 6.3 `src/hooks/useLiveRate.js`

即時匯率**不再透過 Vercel Function 打上游 API**，改為直接讀 Google Apps Script 排程寫入的 Firestore 文件：

```javascript
import { useState, useEffect, useRef } from 'react';
import { doc, getDoc } from 'firebase/firestore';
import { db } from '../firebase';
import { isMarketOpen } from '../utils/market';

// fetchFromFirestore()：收盤後改讀 rates/{currency}_{year} 最新一筆，實作見 src/hooks/useLiveRate.js
async function fetchFromRealtime() {
  const snap = await getDoc(doc(db, /* 即時匯率的 collection/doc，實作見 src/hooks/useLiveRate.js */));
  if (!snap.exists()) throw new Error('Firestore 尚無即時資料');
  const d = snap.data();
  return {
    boardTime: d.boardTime,
    usd: { cash: { buy: +d.usdcashbuyRate, sell: +d.usdcashsellRate }, spot: { buy: +d.usddigitsbuyRate, sell: +d.usddigitssellRate } },
    jpy: { cash: { buy: +d.jpycashbuyRate, sell: +d.jpycashsellRate }, spot: { buy: +d.jpydigitsbuyRate, sell: +d.jpydigitssellRate } },
    fetchedAt: new Date().toISOString(),
  };
}

export function useLiveRate() {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(true);
  const timer = useRef(null);

  useEffect(() => {
    let alive = true;

    const fetchRate = async () => {
      try {
        const j = isMarketOpen() ? await fetchFromRealtime() : await fetchFromFirestore();
        if (alive) { setData(j); setError(null); }
      } catch (e) {
        if (alive) setError(e.message);
      } finally {
        if (alive) setLoading(false);
      }
    };

    const schedule = () => {
      clearInterval(timer.current);
      // 更新時段內每分鐘輪詢 Firestore；時段外不需要輪詢
      if (!isMarketOpen()) return;
      timer.current = setInterval(() => {
        if (document.visibilityState === 'visible') fetchRate();
      }, 60_000);
    };

    fetchRate();
    schedule();

    // 分頁重新可見時立刻補抓一次
    const onVisible = () => {
      if (document.visibilityState === 'visible') { fetchRate(); schedule(); }
    };
    document.addEventListener('visibilitychange', onVisible);

    return () => {
      alive = false;
      clearInterval(timer.current);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, []);

  return { data, error, loading };
}
```

**必須做到**：
- `useEffect` 的 cleanup 一定要 `clearInterval`，否則元件重新掛載會疊加多個計時器。
- 用 `document.visibilityState` 在分頁切到背景時暫停輪詢，避免使用者開著分頁去吃飯還在無謂消耗配額。
- `alive` flag 防止元件卸載後才回來的請求造成 setState warning。

### 6.5 `src/firebase.js`

```javascript
import { initializeApp } from 'firebase/app';
import { getFirestore } from 'firebase/firestore';

const app = initializeApp({
  apiKey:            import.meta.env.VITE_FIREBASE_API_KEY,
  authDomain:        import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId:         import.meta.env.VITE_FIREBASE_PROJECT_ID,
  storageBucket:     import.meta.env.VITE_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
  appId:             import.meta.env.VITE_FIREBASE_APP_ID,
});

export const db = getFirestore(app);
```

### 6.6 `src/hooks/useHistory.js`

**必須用 `getDoc` 一次性讀取，不要用 `onSnapshot`。** 歷史資料一天只變一次，即時監聽只會浪費讀取配額。

```javascript
import { useState, useEffect } from 'react';
import { doc, getDoc } from 'firebase/firestore';
import { db } from '../firebase';

export function useHistory(currency, year = new Date().getFullYear()) {
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let alive = true;
    (async () => {
      setLoading(true);
      try {
        const snap = await getDoc(doc(db, 'rates', `${currency}_${year}`));
        if (!alive) return;
        const raw = snap.exists() ? snap.data() : {};
        const list = Object.entries(raw)
          .map(([date, v]) => ({ date, ...v }))
          .sort((a, b) => a.date.localeCompare(b.date));
        setRows(list);
      } catch (e) {
        console.error(e);
        if (alive) setRows([]);
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => { alive = false; };
  }, [currency, year]);

  return { rows, loading };
}
```

### 6.7 `scripts/sync-rates.js` — 排程寫入腳本

用 **firebase-admin**（不是前端 SDK），憑證從環境變數讀 Service Account JSON。

```javascript
import admin from 'firebase-admin';

const RATE_API_URL = process.env.RATE_API_URL;
const SA = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT);

admin.initializeApp({ credential: admin.credential.cert(SA) });
const db = admin.firestore();

function parseBoardTime(s) {
  const m = String(s).match(/^(\d{4})\/(\d{2})\/(\d{2})\s+(\d{2}):(\d{2}):(\d{2})$/);
  if (!m) return null;
  return { dateKey: `${m[1]}-${m[2]}-${m[3]}`, year: m[1] };
}

// 台北時間的星期幾（行事曆抓不到資料時的 fallback 基準）
function taipeiWeekday() {
  const w = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Taipei', weekday: 'short',
  }).format(new Date());
  return { Sun:0, Mon:1, Tue:2, Wed:3, Thu:4, Fri:5, Sat:6 }[w];
}

// 台北時間的日期字串 YYYY-MM-DD
function taipeiDateKey(date = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Taipei' }).format(date);
}

// 今天是不是交易日：優先讀 Firestore 的行事曆（scripts/sync-calendar.js 排程寫入的
// calendar/{year}，見 6.10 節），讀不到資料才 fallback 用週休二日判斷
async function isTodayTradingDay() {
  const todayKey = taipeiDateKey();
  const snap = await db.collection('calendar').doc(todayKey.slice(0, 4)).get();
  const isHoliday = snap.exists ? snap.data()?.data?.[todayKey] : undefined;
  if (typeof isHoliday === 'boolean') return !isHoliday;

  const day = taipeiWeekday();
  return day !== 0 && day !== 6;
}

async function main() {
  // 防呆一：非營業日不寫入
  if (!(await isTodayTradingDay())) {
    console.log('非營業日，跳過');
    return;
  }

  const res = await fetch(RATE_API_URL);
  if (!res.ok) throw new Error(`upstream ${res.status}`);
  const d = await res.json();

  const bt = parseBoardTime(d.boardTime);
  if (!bt) throw new Error(`boardTime 格式錯誤: ${d.boardTime}`);

  const payload = {
    USD: {
      boardTime: d.boardTime,
      cashBuy:  +d.usdcashbuyRate,   cashSell:  +d.usdcashsellRate,
      spotBuy:  +d.usddigitsbuyRate, spotSell:  +d.usddigitssellRate,
    },
    JPY: {
      boardTime: d.boardTime,
      cashBuy:  +d.jpycashbuyRate,   cashSell:  +d.jpycashsellRate,
      spotBuy:  +d.jpydigitsbuyRate, spotSell:  +d.jpydigitssellRate,
    },
  };

  // 防呆二：數值合理性檢查
  for (const [cur, v] of Object.entries(payload)) {
    for (const k of ['cashBuy','cashSell','spotBuy','spotSell']) {
      if (!Number.isFinite(v[k]) || v[k] <= 0) {
        throw new Error(`${cur}.${k} 數值異常: ${v[k]}`);
      }
    }
    if (v.cashSell <= v.cashBuy || v.spotSell <= v.spotBuy) {
      throw new Error(`${cur} 買賣價邏輯異常`);
    }
  }

  for (const [cur, v] of Object.entries(payload)) {
    const ref = db.collection('rates').doc(`${cur}_${bt.year}`);

    // 防呆三：boardTime 相同表示資料未更新，跳過寫入
    const snap = await ref.get();
    const existing = snap.exists ? snap.data()?.[bt.dateKey] : null;
    if (existing?.boardTime === d.boardTime) {
      console.log(`${cur} ${bt.dateKey} boardTime 未變動，跳過`);
      continue;
    }

    await ref.set({ [bt.dateKey]: v }, { merge: true });
    console.log(`${cur} ${bt.dateKey} 已寫入`, v);
  }
}

main().catch(e => { console.error(e); process.exit(1); });
```

**三道防呆的用意**：
1. 週末不寫（API 會回傳週五的值，直接寫會污染資料）
2. 數值範圍與買賣價邏輯檢查（上游改格式或回傳異常值時，寧可 fail 也不要寫髒資料）
3. `boardTime` 去重（重複執行不會重複寫入，這也讓手動觸發變得安全）

### 6.8 `.github/workflows/sync.yml`

```yaml
name: Sync Exchange Rates

on:
  schedule:
    # 台北時間 15:40（更新時段結束後 10 分鐘）= UTC 07:40，週一至週五
    - cron: '40 7 * * 1-5'
  workflow_dispatch:

jobs:
  sync:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: '20'
      - run: npm ci
      - run: node scripts/sync-rates.js
        env:
          RATE_API_URL: ${{ secrets.RATE_API_URL }}
          FIREBASE_SERVICE_ACCOUNT: ${{ secrets.FIREBASE_SERVICE_ACCOUNT }}
```

**注意**：GitHub Actions 的 cron 在尖峰時段常延遲 5–15 分鐘。因為抓的是當日最後一筆定值，延遲不影響正確性。

### 6.9 前端元件需求

**`MarketStatus.jsx`**
- 更新時段內：綠點 + 「更新中」+ 「報價時間 14:34:22」
- 時段外：灰點 + 「已停止更新」+ 「最後報價 14:34」
- 若 `boardTime` 距今超過 15 分鐘且處於更新時段 → 橘點 + 「資料延遲」

**`RateCard.jsx`**
- 一張卡片一個幣別，同時顯示現金與即期兩組買入/賣出
- 標示清楚「買入 = 銀行跟你買」「賣出 = 銀行賣給你」，避免使用者誤解
- 日圓數值小數位需 4 位（0.1969），美金 2–4 位

**`HistoryChart.jsx`**
- Recharts `LineChart`
- **切換鈕**：即期 / 現金（這是必要功能，使用者明確要求）
- 每種模式下畫兩條線：買入、賣出
- 幣別切換：USD / JPY
- X 軸日期，Y 軸自動縮放（**不要從 0 開始**，匯率波動小，從 0 開始會看不出變化，需設 `domain={['dataMin - padding', 'dataMax + padding']}`）
- 資料點少於 2 筆時顯示「資料累積中」而非空白圖表

### 6.10 `scripts/sync-calendar.js` 與 `.github/workflows/sync-calendar.yml` — 行事曆同步排程

**目的**：全站一天只打一次 [ruyut/TaiwanCalendar](https://github.com/ruyut/TaiwanCalendar) 外部 API，而不是每個使用者的瀏覽器各自打一次。這支排程把當年度的國定假日／補班日資料抓下來，寫進 Firestore `calendar/{year}`，前端與 `sync-rates.js` 都只讀這份 Firestore 資料（見 6.2、6.7 節）。

```javascript
import admin from 'firebase-admin';

const SA = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT);
admin.initializeApp({ credential: admin.credential.cert(SA) });
const db = admin.firestore();

function taipeiDateKey(date = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Taipei' }).format(date);
}

// 台北時間的 ISO 字串（+08:00，台灣無日光節約時間，固定 UTC+8）
function taipeiISOString(date = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Taipei',
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(date).reduce((acc, p) => ({ ...acc, [p.type]: p.value }), {});
  return `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}:${parts.second}+08:00`;
}

// isHoliday === true 表示當天休假；false 表示上班日（含補班的週六）
async function fetchYearCalendar(year) {
  const urls = [
    `https://cdn.jsdelivr.net/gh/ruyut/TaiwanCalendar/data/${year}.json`,
    `https://raw.githubusercontent.com/ruyut/TaiwanCalendar/master/data/${year}.json`,
  ];
  for (const url of urls) {
    try {
      const res = await fetch(url);
      if (!res.ok) continue;
      const list = await res.json();
      const data = {};
      for (const item of list) {
        // isHoliday 不是布林值就跳過這筆，避免 undefined 寫入 Firestore 導致整份寫入失敗
        if (typeof item.isHoliday !== 'boolean') continue;
        data[`${item.date.slice(0,4)}-${item.date.slice(4,6)}-${item.date.slice(6,8)}`] = item.isHoliday;
      }
      return data;
    } catch { /* 換下一個來源 */ }
  }
  return null;
}

async function main() {
  const todayKey = taipeiDateKey();
  const year = todayKey.slice(0, 4);
  const data = await fetchYearCalendar(year);

  // 防呆：資料筆數異常或缺漏今天的資料就拒絕覆寫，避免用近乎空的資料蓋掉 Firestore 裡既有的正確行事曆
  const count = data ? Object.keys(data).length : 0;
  if (!data || count < 300 || typeof data[todayKey] !== 'boolean') {
    throw new Error(`TaiwanCalendar ${year} 資料異常：共 ${count} 筆`);
  }

  await db.collection('calendar').doc(year).set({ data, updatedAt: taipeiISOString() });
}

main().catch((e) => { console.error(e); process.exit(1); });
```

排程時間：**每天台北時間 00:10（UTC 16:10 前一天）**，在 09:00 開盤前留足夠緩衝時間完成同步：

```yaml
# .github/workflows/sync-calendar.yml
on:
  workflow_dispatch:
  schedule:
    - cron: '10 16 * * *'
```

**已知限制**：抓取失敗、資料筆數異常、或缺漏今天的資料（jsDelivr、raw.githubusercontent 都失敗，或上游資料格式異常）都會讓這次 Action 執行失敗（拋錯、exit code 非 0），但**不會覆寫 Firestore 裡既有的資料**——前端與 `sync-rates.js` 還是讀得到前一天同步的版本，只是當天若剛好是新的國定假日調整（例如颱風臨時補班公告），會晚一天才反映。

---

## 7. 環境變數

### 7.1 `.env`（本機開發，加入 `.gitignore`）

```bash
# 前端用（會被打包進 bundle，公開無妨）
VITE_FIREBASE_API_KEY=
VITE_FIREBASE_AUTH_DOMAIN=
VITE_FIREBASE_PROJECT_ID=
VITE_FIREBASE_STORAGE_BUCKET=
VITE_FIREBASE_MESSAGING_SENDER_ID=
VITE_FIREBASE_APP_ID=

# 後端用（絕不可加 VITE_ 前綴）
RATE_API_URL=
```

### 7.2 兩組憑證的性質差異

| 憑證 | 用途 | 存放位置 | 可否公開 |
|---|---|---|---|
| `VITE_FIREBASE_*` | 前端讀 Firestore | `.env` + Vercel 環境變數 | 可（靠 Rules 把關） |
| `RATE_API_URL` | Function / 腳本呼叫上游 | Vercel 環境變數 + GitHub Secrets | 否 |
| `FIREBASE_SERVICE_ACCOUNT` | Actions 寫入 Firestore | GitHub Secrets | **絕對不可** |

**`VITE_` 前綴機制**：Vite 只會把 `VITE_` 開頭的變數注入前端 bundle，其他一律忽略。這是刻意的安全設計——強制開發者明確標示「這個值會公開」。所以後端專用的變數千萬不要加前綴。

Firebase 的 `apiKey` 名字容易誤導，它不是密碼，只是專案識別字串，Google 官方允許放在前端。真正的安全防線是 `firestore.rules`。

### 7.3 Vercel 環境變數設定

Vercel 專案 → Settings → Environment Variables，加入所有 `VITE_FIREBASE_*` 與 `RATE_API_URL`。本機的 `.env` 不會自動上傳。

### 7.4 GitHub Secrets 設定

Repository → Settings → Secrets and variables → Actions：
- `RATE_API_URL`
- `FIREBASE_SERVICE_ACCOUNT` — 整份 Service Account JSON 貼進去（Firebase Console → 專案設定 → 服務帳戶 → 產生新的私密金鑰）

---

## 8. 開發流程

### 階段一：骨架
1. `npm create vite@latest . -- --template react`
2. 安裝依賴：`npm i firebase recharts` / `npm i -D firebase-admin`
3. 建立目錄結構、`.env.example`、`.gitignore`
4. 確認 `npm run dev` 可跑

### 階段二：即時匯率
5. 設定 Google Apps Script 排程，寫入 Firestore 即時匯率文件
6. 寫 `utils/boardTime.js`、`utils/market.js`
7. 寫 `useLiveRate` hook
8. 寫 `MarketStatus`、`RateCard`、`LiveRatePanel`
9. 驗收：頁面顯示四組數字與報價時間，60 秒自動更新

### 階段三：資料庫與排程
10. 建立 Firebase 專案、開啟 Firestore、部署 `firestore.rules`
11. 寫 `scripts/sync-rates.js`
12. 本機測試：`RATE_API_URL=... FIREBASE_SERVICE_ACCOUNT='...' node scripts/sync-rates.js`
13. 確認 Firestore Console 出現正確文檔
14. 寫 `.github/workflows/sync.yml`，設定 Secrets，用 `workflow_dispatch` 手動觸發驗證

### 階段四：歷史圖表
15. 寫 `firebase.js`、`useHistory` hook
16. 寫 `HistoryChart`，含即期/現金切換與幣別切換
17. 驗收：圖表正確渲染，切換即時反應

### 階段五：部署
18. push 到 GitHub，Vercel 匯入專案
19. 設定 Vercel 環境變數
20. 部署後驗證前端能正確讀到 Firestore 的即時匯率文件
21. 觀察數日，確認排程穩定寫入

---

## 9. 驗收清單

**功能**
- [ ] 更新時段內每 60 秒自動更新，時段外不輪詢
- [ ] 分頁切到背景時停止輪詢
- [ ] 四組匯率（USD/JPY × 現金/即期 × 買入/賣出）全部正確顯示
- [ ] 顯示 `boardTime`，且更新時段內資料停滯超過 15 分鐘會提示
- [ ] 歷史圖表可切換即期/現金、USD/JPY
- [ ] Y 軸不從 0 開始
- [ ] 排程每個交易日成功寫入一筆

**穩健性**
- [ ] 上游 API 失敗時前端顯示錯誤訊息，不是白畫面
- [ ] `sync-rates.js` 遇到異常數值會 fail，不寫髒資料
- [ ] 重複執行 `sync-rates.js` 不會產生重複或錯誤資料
- [ ] `boardTime` 解析在 Safari 正常運作

**安全**
- [ ] `RATE_API_URL` 不出現在前端 bundle（`npm run build` 後 grep 確認）
- [ ] Service Account 金鑰只存在 GitHub Secrets
- [ ] `firestore.rules` 已部署且寫入被拒絕
- [ ] `.env` 在 `.gitignore` 內

---

## 10. 已知風險

| 風險 | 影響 | 因應 |
|---|---|---|
| Apps Script 重新部署導致網址失效 | 全站無資料 | 環境變數集中管理，換網址不需改碼 |
| Apps Script 每日配額耗盡 | 即時功能失效 | Edge 快取 60 秒大幅降低呼叫量 |
| 國定假日誤判為更新時段 | 顯示「更新中」但資料不動 | 優先用台灣行事曆判斷交易日（見 6.2 節），抓不到才 fallback 週一至週五；靠 `boardTime` 停滯提示補足殘餘情況 |
| TaiwanCalendar 資料來源不可用或未更新 | 假日／補班日判斷退回週末規則，可能誤判 | `sync-calendar.js` 內 jsDelivr 失敗時 fallback `raw.githubusercontent.com`；前端／`sync-rates.js` 讀不到 Firestore `calendar/{year}` 則直接 fallback 週一至週五 |
| `sync-calendar.js` 排程失敗或延遲 | 當天讀到的是前一天（或更早）的行事曆，遇到臨時公告的補班/假日會誤判 | 失敗不覆寫 Firestore 既有資料，隔天排程正常執行即自動修正 |
| GitHub Actions cron 延遲 | 寫入時間不固定 | 抓當日最後定值，延遲無影響 |
| 上游回傳格式變更 | 資料錯誤 | `sync-rates.js` 的數值驗證會擋下 |

---

## 11. 明確不要做的事

- 不要在即時路徑寫入 Firestore
- 不要用 `onSnapshot` 讀歷史資料
- 不要把 `RATE_API_URL` 加上 `VITE_` 前綴
- 不要用 `new Date(boardTime)` 直接解析
- 不要引入 UI 框架或狀態管理套件
- 不要在前端直接呼叫上游 Apps Script（會暴露網址、也有 CORS 問題）
