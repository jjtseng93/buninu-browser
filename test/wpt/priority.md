# WPT 修復優先順序

記錄日期：2026-12-04（Asia/Taipei）。這是本次盤點的固定快照，非即時統計。

資料來源：`../../../wpt-run/native-retry-20261203/progress.json` 與
`results.jsonl`。進度快照時間為 `2026-12-03T17:58:17.672Z`
（台灣時間 2026-12-04 01:58:17）。失敗原因的明細是在背景測試持續執行時另行讀取，可能略晚於進度快照。

## 計數方式

- 數目是 WPT 案例數，包含不同 URL 參數的測試變體，不是頁內斷言數。
- 沿用歷史成功 4,505 個，其餘是本輪結果；不是全部重新執行後的通過率。
- 「相關未通過數」代表受影響範圍，不保證修正後全部通過；不同缺口可能重疊，不可直接相加。
- 預估提升以固定清單 39,877 個案例為分母：新增通過數 ÷ 39,877 × 100，單位為「百分點」，不是相對成長百分比。表中數值是相關案例全部轉為通過的潛在上限，不是已驗證收益或機率預測；未完成案例仍保留在分母內。
- 初始化錯誤修復後可能才會暴露後續斷言失敗。必須重跑對應 WPT 才能填入實際收益。

## 進度快照

| 項目 | 案例數 |
| --- | ---: |
| 本次 testharness 清單總數 | 39,877 |
| 已完成（含沿用歷史成功） | 29,489 |
| 待跑 | 10,388 |
| 通過 | 6,438 |
| 斷言失敗（fail） | 13,506 |
| 初始化／執行錯誤（harness-error） | 6,447 |
| 未完成／逾時（incomplete） | 965 |
| 基礎設施不支援（unsupported-infrastructure） | 2,133 |

通過數已由先前的 5,216 增加至 6,438。以固定清單為分母，目前已確認通過占 16.14%；這不是排除未測案例後的通過率。

## 優先順序：容易實作與快速提升整頁通過率

以下是初步工程評估，不是工期承諾；實作前仍需確認個別失敗原因。

| 順序 | 缺口 | 相關未通過數 | 預估提升上限（百分點） | 實作範圍與判斷 | 追蹤狀態 |
| ---: | --- | --- | --- | --- | --- |
| 1 | HTML iframe 按正確 charset 解碼 | 385 個舊編碼解碼案例 | +0.97（385 個） | 最優先。Bun 已有解碼器，主要需接好載入流程、編碼判定與優先順序；目前 HTML iframe 使用預設 UTF-8 | 已實作；385/385 舊失敗案例通過 |
| 2 | Canvas 2D `reset()` | 64 個案例明確碰到缺少方法；offscreen reset 目錄有 58 個未通過 | +0.16（64 個；不另加 58 個） | 範圍集中；需正確重設繪圖狀態、路徑及畫布，不能只補空方法 | reset 已實作；offscreen 58/58 與一般 element 29/29 通過；layers、絕對長度 filter／shadow、讀回限制及 Path2D 建構／繪製／hit-test、多段虛線命中、roundRect 轉換／重入已補；超大 CTM、SVG 錯誤恢復、CanvasFilter descriptors、相對長度／SVG filter 與其餘 IDL 仍待處理 |
| 3 | CSS Typed OM 基礎值與 StylePropertyMap | 255 個案例報 `CSSKeywordValue`；Typed OM 分類共 395 個未通過 | +0.64（255 個）；整類上限 +0.99（395 個） | 分階段補類別、解析、序列化及 style map；僅定義類別不足以讓整頁通過 | 基礎值、style maps、transform／matrix、calculation 字串化、iterable、computed map 列舉與 image 值已補；跨 Window 值／map 品牌與 CSSNumericArray 唯讀索引已補；完整 computed transform／插值、readonly 例外 realm 與其他 WPT 仍待完成 |
| 4 | 舊編碼表單與 URL 編碼 | 表單 584 個；href／其他 encoder 232 個 | +2.05（816 個：表單 +1.46、其餘 +0.58；分項四捨五入） | 潛在收益大，但需反向編碼及表單 target 導航；工作量高於解碼 | 原定816項已有分批成功證據：814項歷史結果＋本次GBK／GB18030兩頁；legacy multipart與POST同名target已補。跨context target屬另外導航範圍，不以此延後原編碼項目結案 |
| 5 | `CSS.registerProperty`／`@property` | 97 個案例提到 registerProperty；該分類共 109 個未通過 | +0.24（97 個）；整類上限 +0.27（109 個） | 可先補基本註冊與驗證；繼承、計算值及動畫需更多工作 | 註冊/cascade/CSSOM、字型/行高相依循環、lh/rlh、失效更新與數值序列化已補，unit-cycles 27/27 通過；FontFace／document.fonts 核心載入及 ready、註冊數值／色彩動畫、finish、共用 effect timing 與 task/rAF 穩定取樣已補；ESM／未包裝非同步與跨文件時間線、composition／transitions、完整 KeyframeEffect timing／ownership、字型 metrics、descriptor／Worker 待完成 |
| 6 | XPath API | 24 個案例報 `XPathResult` | +0.06（24 個） | 先確認底層 XPath 能力，不能只新增常數 | 核心與頁面 API 已提交；36 頁 WPT 合併驗證 35 頁通過；Proxy／Function constructor callback realm 已補，最後跨 realm 頁 2/5 子項通過，普通 object 建立來源仍待補 |
| 7 | ElementInternals／`attachInternals()` | 30 個相關案例 | +0.08（30 個） | 涉及自訂元素、表單與可及性，不適合當第一批 | 基礎 internals、state／ARIA defaults、FACE 表單提交／validation／lifecycle、scoped custom-element registry 與跨文件 wrapper identity 已補；原清單26/30頁有分批成功證據。完整 AX、驗證 UI、狀態還原及其餘 IDL／reactions 等仍待完成 |

第一批建議依序做 **1 → 2 → 3**，分別重跑對應 WPT，記錄實際新增通過數。

### 編碼支援的已確認事實

已對照 Bun 原始碼，並在原生 Termux 的 Bun 1.4.6 實測：

- `TextDecoder` 可解碼 EUC-JP、Shift_JIS／Windows-31J、ISO-2022-JP、EUC-KR、Big5、GBK、GB18030，以及已測試的日韓編碼別名。
- `TextEncoder` 只產生 UTF-8；傳入舊編碼名稱不會改變輸出。
- `Buffer` 與已實測的 `node:buffer.transcode` 不接受 EUC-JP、EUC-KR、Shift_JIS 作為該轉碼途徑。
- 因此解碼可直接沿用 Bun，反向編碼仍需另行補齊；表單 target 導航則是另一個缺口。

## 較大型缺口：暫不作為快速提升通過率的第一批

| 分類／缺口 | 相關未通過數 | 預估提升上限（百分點） | 判斷 |
| --- | ---: | ---: | --- |
| IndexedDB | 818 | +2.05 | 儲存、交易及 worker 整合，屬架構性工作 |
| Content Security Policy | 805 | +2.02 | 政策執行、繼承、違規事件等多項缺口 |
| SharedWorker | 560 | +1.40 | 案例訊息提到 SharedWorker；需 worker 類型與生命週期整合 |
| Navigation API | 510 | +1.28 | 完整導航狀態與事件流程 |
| Container queries | 210 | +0.53 | 涉及樣式依賴、尺寸判定及失效更新 |

## 測試基礎設施缺口

2,133 個案例被歸類為基礎設施不支援，不能全部視為瀏覽器功能缺失。
主要未支援的自動操作命令：

| 命令 | 影響案例數 | 占固定清單比例（不是預估通過增量） |
| --- | ---: | ---: |
| `action_sequence` | 824 | 2.07% |
| `send_keys` | 498 | 1.25% |
| `click` | 451 | 1.13% |

這些數目可能重疊。補齊 WPT 自動操作橋接後，只能確定案例開始真正受測，未必直接通過。

## 分組加總與整體潛在提升

先按上方原始快照數字做算術加總。以下不是互不重疊的成功預測，不能直接把提升加到目前通過率上。
「擴大範圍」表示連整個 Typed OM／properties-values 分類都修完，並非只補基礎 API。

| 範圍 | 未去重相關案例加總 | 潛在提升算術上限（百分點） |
| --- | ---: | ---: |
| 第一批 1–3（按明確缺口 385 + 64 + 255） | 704 | +1.77 |
| 優先項目 1–7（按明確缺口） | 1,671 | +4.19 |
| 優先項目 1–7（Typed OM 用 395、properties-values 用 109） | 1,823 | +4.57 |
| 五項較大型缺口 | 2,903 | +7.28 |
| 優先 1–7 ＋ 五項大型缺口（明確缺口） | 4,574 | +11.47 |
| 優先 1–7 ＋ 五項大型缺口（擴大範圍） | 4,726 | +11.85 |
| 三項主要自動操作命令 | 1,773 | 影響清單 4.45%，不等同通過增量 |
| 全部基礎設施不支援案例（已是分類總數） | 2,133 | 影響清單 5.35%，不等同通過增量 |

### 按案例 URL 去重後的補充盤點

2026-12-04 02:17（台灣時間）另讀取持續寫入中的 results.jsonl，每個 URL 保留最後一筆。
以路徑識別編碼、IndexedDB、CSP、Navigation API、container queries；以非成功結果的錯誤訊息識別其餘 API 缺口。
這與原表較寬的訊息搜尋及較早快照不同，因此數字略有變化，不能混用兩張表相加。

| 範圍 | 去重相關案例數 | 潛在提升上限（百分點） |
| --- | ---: | ---: |
| 第一批 1–3 | 703 | +1.76 |
| 優先項目 1–7 | 1,669 | +4.19 |
| 五項較大型缺口 | 2,671 | +6.70 |
| 上述全部功能項目聯集 | 4,339 | +10.88 |

即使這 4,339 個全數轉綠，以上方 6,438 的固定基準估算也只是約 **27.03%**（固定清單占比）。
這說明目前列的是優先切入點，並未涵蓋所有失敗原因。基礎設施數目與功能項目有交集，不能再直接加 2,133。

## 其他大宗缺口在哪裡

同一份 02:17 補充盤點共 23,262 個未通過案例，扣除上述 4,339 個聯集後，仍有 **18,923 個**（固定清單的 **47.45%**）未被這份優先清單涵蓋。
這包括 fail、harness-error、incomplete 及 unsupported-infrastructure；不是全都確定缺少功能。
也不包括尚未執行的案例，因此不是最終完整缺口清單。

以下分類已扣除上述聯集，各頂層分類互不重疊；子項只是說明，不能再加到頂層總數。

| 剩餘分類 | 未通過數 | 占固定清單 | 具體待查範圍（子項案例數） |
| --- | ---: | ---: | --- |
| HTML | 6,318 | 15.84% | Canvas offscreen 1,469、element 660；embedded-content 605、scripts 314、導航 303、forms 286、HTML parsing 214、拖放 190、focus 188 |
| CSS | 5,850 | 14.67% | Grid alignment 269、國際化文字 184、舊 selectors 測試 174、grid-lanes 90、scroll-markers 76、shape-outside 70；混合解析、計算值、排版及新功能 |
| Fetch | 675 | 1.69% | basic 76、response 68、request 65、metadata 59、redirect 30、headers 28、CORS 26 |
| Editing | 659 | 1.65% | 編輯命令、選取與輸入互動；也有 testdriver 缺失 |
| DOM | 414 | 1.04% | scrolling 59、Observable 52、passive events 40、moveBefore 26 |
| Mixed content | 359 | 0.90% | 資源安全政策及 worker 載入，需區分伺服器／測試環境問題 |
| Pointer events | 258 | 0.65% | 指標事件與自動操作橋接 |
| AI APIs | 188 | 0.47% | 含 LanguageModel 等實驗性 API |
| MathML | 181 | 0.45% | 樣式、尺寸與排版 |
| Bluetooth | 154 | 0.39% | Web Bluetooth 與虛擬裝置測試環境 |
| Custom elements | 144 | 0.36% | registry、生命週期與 DOM 整合 |
| Media recording | 120 | 0.30% | MediaRecorder 與串流錄製 |
| IntersectionObserver | 109 | 0.27% | 幾何、交集更新與事件時序 |
| 其餘分類合計 | 3,494 | 8.76% | 權限、媒體、檔案系統、效能 API、其他較小分類 |

### 完全未暴露 API 的證據與限制

另一次緊接著的錯誤訊息統計，至少有以下案例報 `… is not defined`：

| API 名稱 | 報該錯誤的案例數 |
| --- | ---: |
| SharedWorker | 589 |
| indexedDB | 305 |
| navigation | 267 |
| CSSKeywordValue | 252 |
| BluetoothUUID | 149 |
| LanguageModel | 103 |
| EventSource | 101 |
| FontFace | 72 |
| ReportingObserver | 51 |
| MediaRecorder | 51 |
| Observable | 49 |
| PaymentRequest | 47 |
| ReadableStream | 33 |
| Notification | 31 |
| cookieStore、DOMMatrix | 各 30 |

這證明「缺少 API」確實占了一批，但 **is not defined 只表示該測試執行環境未暴露它**，不代表主頁、worker 等所有環境都完全未實作。
例如 IndexedDB／ReadableStream 可能需要先查 worker 全域的暴露與橋接；不能直接判定整個引擎不存在。
上述 API 訊息可在同一案例重疊，且包含前面已列的優先項目，不作額外加總。

另一方面，最大的 HTML／CSS 區塊也有大量「已實作但不符合規格」的案例；不能把全部未通過都歸因於未支援的新 API。
Web Bluetooth、AI、付款等功能雖有數量，涉及平台能力或仍屬實驗性規格，不一定值得為通過率優先投入。
下一輪應先細分 Canvas、iframe／嵌入文件、Grid／文字排版、Fetch／worker 暴露的共同根因，再挑能一次解決多個案例的通用修正。

## 後續更新紀錄

每項完成後，更新上方狀態，並在此記錄修正 commit、對應 WPT 範圍、重測前後整頁通過數與剩餘缺口。
不要把頁內斷言通過數當成整頁通過數，也不要把尚未重測的案例標為已修復。

| 日期 | 優先項目 | Commit／測試結果位置 | 重測範圍 | 新增整頁通過數 | 實際提升（百分點） | 剩餘缺口 |
| --- | --- | --- | --- | --- | --- | --- |
| 2026-12-04 | 初始盤點 | 本文件所列快照來源 | 未因本次盤點重跑 | 未測量 | 未測量 | 見上表 |

## 進行中實作紀錄（2026-12-04）

目標涵蓋優先項目 **1–7 全部，以及 IndexedDB**。未完成目標不因局部通過而縮減。
優先使用 Bun 現有 API；舊編碼 encoder 使用官方 WHATWG 資料，不從 Bun binary 擷取表。
IndexedDB 使用 Bun 內建 SQLite；可參考／移植 Chromium BSD 授權的 IndexedDB 實作，逐檔確認授權，不採用 GPL/LGPL。

- 項目 1：新增共用 HTML 編碼選擇（BOM、HTTP charset、meta、繼承／預設），接到頂層及 iframe，保留 document.characterSet。
  同時修復父頁面 load 未等待隱藏 iframe 的一般生命週期問題；本機延遲載入案例驗證 child load 先於 parent load。
  五種舊編碼代表 WPT 均通過：`/tmp/wpt-encoding-after-v2.json`。
  全部 385 個舊失敗解碼案例已通過針對性重測，結果：`/tmp/wpt-encoding-priority-all-result.json`，日誌：`/tmp/wpt-encoding-priority-all.log`。
- 項目 2：reset 共用既有 canvas 重設路徑；另修復越界 getImageData 的透明填補，以及 classic worker/importScripts 被錯誤強制 strict mode。
  offscreen/reset 範圍先 56/58 通過（`/tmp/wpt-reset-after-v2.json`），補上矩陣 isIdentity 後剩餘 2/2 通過（`/tmp/wpt-reset-after-v3.json`）。
  這是分階段結果合併，並非 58 個全部再次重跑；getTransform 的完整 DOMMatrix API 仍屬另外的相容性缺口。
- 本機驗證：canvas／編碼／XML／文件分類 73 項通過；worker sloppy/strict 與既有 decoder 2 項通過；隱藏 iframe 及編碼專項 4 項通過。
- 原完整背景輪次 PID 19872 已正常停止，progress.json 記錄 stopped=true，既有結果保留。避免同一輪次混入正在改動的版本；不要將本輪中斷誤判成已完成。
- 項目 3–7 與 IndexedDB 尚未實作完成，也未標記成功。此階段修改尚未提交。

### Typed OM 第一階段（未完成）

- 新增 per-realm CSSStyleValue、CSSKeywordValue、CSSNumericValue、CSSUnitValue、CSSUnparsedValue、CSSVariableReferenceValue，以及 inline/computed style maps。
- CSS keyword 的序列化與既有 CSS.escape 共用實作；Worker 使用自己的 realm TypeError，不沿用頁面建構子。
- 值與 style map 按需建立；片段 Proxy 只用在明確建立的 CSSUnparsedValue，沒有掛入一般 DOM、CSS declaration 或 layout 熱路徑。
- 本機 Typed OM 功能／索引／fallback／循環防護測試：2/2 通過，`/tmp/typedom-unit4.log`。
- 基本值／factory 官方測試：13/21 整頁通過，2 頁失敗、6 頁 harness-error（尚無 SharedWorker/ServiceWorker）。結果 `/tmp/typedom-basic-results.json`。
- 補上 keyword 跳脫與 unparsed/variable references 後，另一組 10/11 整頁通過：`/tmp/typedom-fragment-results.json`。與上一組有重疊，不相加當新增通過數。
- 剩餘明確缺口：CSSMath 算術與型別、複合值 parse/reify、transform、完整 style-map 語意；既有 declaration 正規化將註解轉空白，導致 unparsed round-trip 序列化一項失敗。尚不宣稱優先項目 3 完成。
- 本輪並行 WPT 不能作效能比較；未宣稱啟動效能已測得不變。未使用 Typed OM 時的 realm 建構成本仍需量測。

### Typed OM 數值運算階段（2026-12-04，仍未完成項目 3）

- 已加入 CSSMathSum/Product/Min/Max/Clamp/Negate/Invert、CSSNumericArray、數值算術、百分比 hint 型別合併、複合單位約消、to/toSum，以及數值 calc/min/max/clamp 解析。
- 算術在相同單位可簡化時直接產生 CSSUnitValue；沒有將新邏輯接入一般 style/layout 計算。
- 官方數值算術／型別測試先 12/13 頁通過（`/tmp/typedom-math-results.json`）；唯讀屬性頁的失敗根因是原生語言錯誤 constructor 與頁面 Error wrapper 身份不符，並非算術失敗。
- 修正僅映射原生錯誤的 constructor 讀取；保留 strict 賦值拋錯、sloppy 忽略，以及顯式自訂 constructor。沒有增加 JS 重寫範圍，也沒有加入會破壞 sloppy 語意的 setter。
- to、toSum、equals 4/4 頁通過（`/tmp/typed-convert-results.json` 的另外一頁是當時尚未修好的唯讀頁）。
- 後續數值 parse、normalization、唯讀頁 3/3 全部通過：`/tmp/typed-parser-results.json`。不將重疊案例重複計算。
- 本機 Typed OM 測試 4/4；既有 primitive/member/Proxy 行為選測 3/3：`/tmp/typed-math-final-unit.log`、`/tmp/typed-member-regression.log`。
- 仍缺完整 transform、property-map 與未解析值 reify/serialization 等，IndexedDB 與其餘優先項目繼續保留在原目標中。

### 效能檢查後的保留狀態

- 385/385 舊編碼解碼案例全部通過，結果中有 385 個不同 file URL；原 runner PID 11880 已結束。完整輸出 `/tmp/wpt-encoding-priority-all-result.json`。
- 在背景 WPT 全部結束後，以同程序交錯 12 組比較共用 member helper，普通物件／陣列合計每組 300 萬次讀取：原版中位數 2.235 ms，加入 constructor 判斷後 2.711 ms。這是微型測試，不能推論整頁慢同樣比例，但確認多了一個原本不需要的熱路徑成本。
- **已撤回** `page-builtins.js` 的錯誤建構子映射，該檔目前與 HEAD 完全相同。測量程式 `/tmp/member-bridge-bench.js`、結果 `/tmp/member-bridge-bench-result.json`。
- 因此前段記錄「唯讀頁通過」是撤回前的實驗結果，不代表目前保留版本：`cssMathValue.tentative.html` 的原生 TypeError constructor 身份問題仍待修。不要以增加每次普通成員讀取成本或改壞 sloppy 賦值語意的方式修它。
- 算術、型別、單位轉換、解析程式仍保留。修復前 12/13 的數值案例與轉換案例可作目前保留狀態的依據；Typed OM 項目依然未完成。

### 舊編碼表單第一階段（項目 4，尚未完成）

- 使用 WHATWG Encoding 官方 indexes，固定 commit `2c3853e461afd718be198772170d024e427aee21`，產生器驗證來源 SHA-256；授權已登記 THIRD_PARTY_NOTICES.md，完整授權附於 lib/encoding-indexes/LICENSE。
- 表格打包為單一 592,164-byte 檔案。Linux renderer 在 seccomp 前只預開一個唯讀 fd，沒有放寬 sandbox；實際表格按需讀取。UTF-8 保留 Bun 原生 TextEncoder/URLSearchParams，不載入舊編碼表。
- 加入單位元組、Big5、EUC-KR、EUC-JP、Shift_JIS、ISO-2022-JP、GBK/GB18030 encoder，接到 GET/urlencoded/plain 表單。新增 acceptCharset 反射及動態 iframe target 解析，不強制 style/layout。
- 官方測試揭露初始空白 iframe 的舊 load 事件可誤送到新導航 handler；以導航代次及 initial-load 狀態阻止過期事件。
- 五種代表表單案例各 1,000 個斷言，5/5 頁全部通過：`/tmp/wpt-encoder-form-result-v4.json`。這不是全部 584 個表單案例完成。
- 本機 encoder、狀態切換、sandbox、HTML/動態 iframe 表單測試 3/3 通過（19 個 expect）：`/tmp/encoder-integration5.log`。
- 仍待完整舊編碼表單範圍、URL/href query 編碼、multipart 舊編碼及更完整表單導航。尚未進行整體啟動效能 A/B，不宣稱效能無回歸。

### 舊編碼 URL 與 Typed OM 列表（進行中）

- HTML URL 共用解析支援文件編碼的 query override：路徑及 fragment 沿用原生 UTF-8，WebSocket 等不接受 override 的 scheme 保留 UTF-8；既有百分比序列不重新解碼。unmappable 字元轉為百分比跳脫的數字參照。
- 文件編碼狀態抽到 `lib/document-encoding.js`，供 DOM hyperlink utility 與頁面 binding 共用，沒有引入 renderer/DOM 模組循環。anchor 的 search setter 也沿用相同 encoder。
- 五種官方 href 代表案例 5/5 頁通過：`/tmp/wpt-encoder-href-result.json`；本機 URL 路徑、fragment、WebSocket、百分比序列等 6 個斷言通過。
- 814 個官方 form/href 變體以 4 個 worker 擴測中，runner PID 6864（啟動時），進度 `/tmp/wpt-encoder-all-result.json`、日誌 `/tmp/wpt-encoder-all.log`；可 SIGTERM 停止，已寫入結果保留。此為 PRoot 正確性測試，不是原生效能測量。
- Typed OM parseAll/getAll 按頂層逗號分割列表；append 對每個值先驗證，拒絕 var、CSS-wide keyword 和未解析片段，無值 append 為 no-op，失敗不修改原值。只有明確 Typed OM 操作會執行此邏輯。
- 本機 Typed OM 5/5 通過：`/tmp/typed-list-unit2.log`；官方 parseAll 與 append 共 2/2 頁通過，後者 25 個斷言：`/tmp/typed-parseall-result.json`、`/tmp/typed-append-result.json`。
- 項目 3/4 仍未完成，5–7 與 IndexedDB 也仍在完整目標內；尚未提交。

### Typed OM set/reify 與規則入口（仍未完成項目 3）

- set 對每個參數獨立驗證，拒絕列表混入 pending var()，避免「合起來碰巧合法」的片段被接受；保留失敗時不修改 declaration。
- shorthand reify 保留 CSSStyleValue 的來源屬性關聯，不能將 margin 的 opaque 值轉交 padding。分類只在 Typed OM 中按屬性惰性快取，不加入一般 style/layout 熱路徑。
- CSSUnparsedValue 還原巢狀 var() 與 fallback 結構；沿用 tokenizer 的函式來源／名稱，保留字串與註解邊界，不把字串內 var 當變數。
- CSSStyleRule.styleMap 共用既有 rule declaration wrapper；物件按需建立，既有 stylesheet origin 檢查仍在 cssRules 入口。
- 官方 inline getAll、inline set、declared set 全頁通過：`/tmp/typed-getall-result.json`、`/tmp/typed-set-after.json`、`/tmp/typed-declared-set.json`；兩個 set 各 15 斷言。
- declared append 24/25 斷言通過，尚缺 `transition:var(...)` 的 CSSOM longhand 展開；這是底層 declaration 缺口，未用頁面或測試特判繞過。結果 `/tmp/typed-declared-append.json`。
- 本機 Typed OM 六項通過：`/tmp/typed-unparsed-unit2.log`。既有 math readonly error constructor 身份、完整 transform、computed/reify、CSSOM shorthand 等缺口仍待完成。

### Transition CSSOM 與 stateful form 調查

- transition 納入既有 shorthand provenance／優先權／序列化管理；沿用 expandTransition，列表長度不一致時不可縮成 shorthand，序列化重新展開驗證以免改變意義。
- Typed OM 從內部 pending metadata 取得原文，CSSOM longhand 仍按規格回傳空字串。只回傳字串，未暴露 manager。
- 原 CSSOM 8 項／147 斷言通過 `/tmp/transition-cssom-regression.log`；新 transition 測試 15 斷言通過 `/tmp/transition-cssom-unit.log`。declared append 25/25 斷言全通過 `/tmp/typed-declared-append-fixed.json`。
- 效能比較尚待背景測試結束；共用 CSSOM 原檔副本 `/tmp/css-border-before-transition.js`，沒有使用 hardlink。不得把功能通過當成效能不變證明。
- 編碼擴測遇到 ISO-2022-JP stateful form：其 target 是 data: iframe，現行 controller 因來源隔離拒絕，非 encoder 字元表失敗。
- 實驗確認 Bun fetch(data:) 錯把 charset metadata 改 UTF-8；保留 payload 處理，從 URL 用內建 MIMEType 還原 metadata。另修 HTML plaintext 不得解析 entities／結束標籤，新增本機測試。
- **data: iframe 放行已撤回**：雖然實驗版官方 stateful form 通過（`/tmp/iso-stateful-data-after3.json`），進一步安全稽核發現子框架 pageFetch 仍使用父頁面 origin。必須先補 opaque 子框架的網路與 cookie 來源隔離再啟用，不能將該實驗結果列為保留版成功。來源隔離測試暫列 todo。
- 跨來源 WindowProxy.document 現在明確拋 SecurityError；原本回 undefined，也沒有暴露 document，但不符規格。

### Opaque iframe 網路隔離已補上，重新啟用 data: 文件

- renderer 的請求只允許將 controller 既有來源降權為 opaque（布林 opaqueOrigin），不能指定其他站點 origin。controller 對 opaque 請求使用 data:, 的 null origin/site/referrer。
- 涵蓋 fetch/XHR、WebSocket（含 H2 fallback）、子資源及 media 串流；renderer 每個 frame 的通道保留自身來源，巢狀 opaque 通道不會升權。opaque document.cookie 讀寫拋 SecurityError。
- data: iframe 重新啟用，測試不再 todo。仍不開放一般跨來源 HTTP iframe 的 response 進入同一 renderer。
- 本機 sandbox/data iframe 網路隔離 2 項、30 斷言通過：`/tmp/opaque-subresources.log`。驗證無 CORS 許可的父站 fetch/XHR 失敗、有 ACAO:* 的 fetch 成功、預設無 cookie、無父頁 Referer、WebSocket Origin:null、外部 script 可載入且無父 Referer，父頁正常 cookie/fetch 保持。
- HTML 編碼／data origin 測試與早一版網路隔離合計 8 項、46 斷言通過：`/tmp/opaque-data-full.log`。現有 iframe sandbox／cookie 回歸 20 項、66 斷言通過：`/tmp/opaque-existing-regression.log`。
- 原 stateful ISO-2022-JP 表單案例保留版已通過：`/tmp/iso-stateful-safe-result.json`。814 大輪原有該頁失敗紀錄保持不覆寫，彙總時以此針對性重測覆蓋；大輪仍在執行，目前已完成 426 頁，其餘未確認。

### 項目 5：註冊語法第一步與效能限制

- 新增獨立 `property-syntax.js`，編譯 Properties & Values API 的 syntax descriptor：支援型別、literal、`|`、`+`、`#`、CSS identifier escapes，拒絕 CSS-wide／default literal、未知型別和非法組合。沿用既有 tokenizer；不可直接按原文字元 `|` 切割，因為它可能是跳脫後的 identifier 內容。
- 結果不可變，設計為註冊時解析一次；目前尚未接上 `CSS.registerProperty`、`@property`、computed value 或 cascade，**項目 5 尚未完成**。未將此解析器加入既有一般 CSS 熱路徑。
- 本機 `bun test test/property-syntax.test.js`：4 項、51 斷言全通過。尚未把這些單元測試視為官方 WPT 通過數。
- 後續效能守則：沒有註冊屬性的文件保持原有計算路徑；註冊不應觸發每次 property read 的通用包裝或全域編碼表載入。完成整合後，需比較無使用該 API 的頁面，以及大量使用該 API 的頁面；正確性通過不能代替效能比較。

### 項目 5：值驗證和 document registry 底層

- `registered-property-values.js` 沿用既有 typed CSS numeric／color 解析，支援基本數值類型、單位正規化、整數、literal、string 與列表；初始值拒絕字型相依單位與 currentColor。viewport 單位允許保留，計算時再傳入尺寸 resolver。
- `PropertyRegistry` 保存不可變的已解析 descriptor，每次成功註冊才更新 generation；錯誤不留下部分註冊，重複名稱的錯誤先於 syntax 錯誤。對照本地 Chromium `property_registration.cc` 與 `css_syntax_definition.cc`，未複製第三方程式碼。
- `bun test test/property-registry.test.js test/property-syntax.test.js test/registered-property-values.test.js`：10 項、119 斷言通過。
- **仍未對頁面暴露 API／未接 cascade**，避免對外宣稱支援卻只做驗證。後續必須補：Web IDL dictionary conversion、registry 變更失效、繼承與 initial、var 依賴及 cycles、@property 規則與作用域、動畫／Typed OM 接點。
- 值解析仍缺 mixed length-percentage math、完整 transform／URL 計算、CSS EOF 自動閉合、完整 universal declaration-value 邊界；這些不是官方 WPT 完成證據。目前新模組未被一般 renderer 載入，尚不改變一般頁面執行路徑。

### 項目 5 API／cascade 整合中，以及階段提交

- 已接 `CSS.registerProperty` 的 dictionary conversion、document registry、註冊後 style invalidation；有 registry 的文件使用專用 custom-property resolver，沒有註冊的文件使用既有函式。registry 只在每輪 compute 檢查，不在每個 property read 加檢查。
- 已支援基本 initial／inherit／unset／無效值 fallback 與依賴替換；註冊值先計算再代入其他變數，避免把 1in 原文直接繼承／代入。字型單位 resolver 改用宣告元素自己的 font-size，僅在解析相對單位時才建立字型 context。
- 本機頁面整合兩項通過（`/tmp/registered-integration.log`）。官方 register-property.html 6/6 斷言通過；inheritance 初測只剩 own font-size，var-reference 頁另有空值及 invalid declared value 的缺口，詳見 `/tmp/register-wpt-results.json`。尚未宣告完整支援，也尚未證明全頁效能無退步。
- 已提交 `8dbf1c9`：註冊語法、值驗證與 registry 基礎（10 測試／119 斷言）。這個提交尚不包含頁面 API 與 cascade。
- 已提交 `096c83c`：Canvas reset、isIdentity 與越界透明像素。提交前全數 58 個 canvas 測試通過，51,464 個斷言，`/tmp/canvas-before-commit.log`。
- 按使用者最新要求，後續完成且驗證的小區塊立即分批提交；目前自這輪開始累積 2 個提交，滿 3 個再跑完整測試。

### 空 custom declaration 修復、第三次提交及規格對照

- `df621ba` 修復 `--x:;` 被 CSS text parser 與 property manager 兩處丟棄。空 token stream 必須保留，不能視為未宣告而使用 var fallback；CSSOM `setProperty('--x','')` 仍移除該屬性。14 個相關測試／2,922 斷言通過，`/tmp/empty-custom-fixed.log`。
- own font-size 修正後，官方 `registered-properties-inheritance.html` 全頁通過，`/tmp/register-inherit-results.json`；新增本機父子不同字級測試通過 `/tmp/registered-integration-font-final.log`。
- 本地 WPT `var-reference-registered-properties.html` 的「Invalid values for registered properties are serialized as the empty string」預期別名為空，但 `/usr/local/bin/chromium-headless-shell` 對同一最小案例回傳 registered=0px、alias=0px，與本實作相同。重現 `/tmp/registered-invalid-reference.html`，輸出 `/tmp/registered-invalid-chromium.log`。**不修改上游測試或偽記 pass，也不為此改壞 fallback**。
- 已滿三個階段提交；完整 `bun test --parallel` 已排入背景 session 46852，會等編碼 runner PID 6864 結束再開始，避免爭用 CPU 導致假逾時。開始時間 `/tmp/wpt-phase-full-suite-start.txt`、日誌 `/tmp/wpt-phase-full-suite.log`、退出碼 `/tmp/wpt-phase-full-suite.exit`。尚未產生結果，不得當作已通過。

### 編碼擴測完成、mixed math 階段提交

- 編碼 runner 6864 已結束：814 個唯一案例，原輪次 813 pass／1 harness-error。唯一失敗 pathname 與已通過的 stateful ISO-2022-JP 重測相符，且重測 done、harness 與全部斷言成功。合併證據 `/tmp/wpt-encoder-combined-evidence.json`；保留原始報告不改寫，**是 814 項的組合成功證據，不是一次全綠重跑**。multipart／POST named-target 等未覆蓋部分仍未完成。
- `var-reference-registered-properties.html` 重測 15/16，唯一失敗為上段已對照 Chromium 的 invalid-value 預期差異；`/tmp/register-var-fixed-results.json`。
- `53bc469` 提交 registered value 層的 mixed length-percentage calc 及相對 URL 序列化；沿用既有 typed arithmetic 處理同量綱子式，混合式保留 px/% 雙係數，支援巢狀括號及純量乘除。4 個值測試／48 斷言通過，`/tmp/registered-values-mixed.log`。頁面 baseURL 傳遞仍在未提交整合中。
- 官方 syntax／initial 兩頁基準 `/tmp/register-syntax-results.json` 尚未在此修正後重跑。仍需 EOF recovery、完整 transform 與 image 語法。
- 完整 suite 已於 2026-12-04 04:01:07 +08:00 開始，PID 30759（啟動時）、session 46852。目前尚在跑，已見 error-reporting module 案例與 animated-image timeout 失敗，原因未定。結束後須個別檢查，不得預先歸因為競爭。

### Transform／EOF 解析準備與階段收益估算

- `183b2b5`：獨立 registered transform function 驗證器，涵蓋 matrix、translate、scale、rotate、skew、perspective 的 2D／3D 參數，沿用數值驗證 callback，拒絕空參數、錯誤量綱、數目與分隔符。2 測試／25 斷言通過；仍待接入 registered value 層。完整 suite 執行中未修改已在受測的生產模組。
- 新增但未整合的 `registered-value-tokens.js` 提供 declaration-value 的 EOF recovery／mixed block 處理，保留一般屬性 tokenizer 的嚴格行為，並拒絕 bad URL token。2 測試／20 斷言通過；仍需整合與官方案例重測，尚未提交。
- 對使用者的階段估算：385 decode + 58 reset + 814 encoder = 1,257 項；以 39,877 分母約 +3.15 百分點，16.14% → 19.30%，通過數相對 +19.5%。**尚未與總表逐項合併去重，不是新全量通過率**；未計入 Typed OM／registered properties 零散成功。不是效能提升數字。
- 完整 suite PID 30759 仍在跑（最近確認約第 6 分鐘），已見 8 個失敗；待結束後隔離重跑，勿重啟同一輪。日誌與退出碼位置同上。

### EOF adapter 提交及下一步整合注意事項

- `947f45d` 提交 registration-only EOF tokenizer adapter，3 測試／22 斷言通過（含 150,000 tokens 不得以 spread 爆呼叫堆疊），`/tmp/registered-token-check.log`。仍未接入受測中的 renderer；普通 property tokenizer 不改。
- 下次整合需同時使用 `registeredTransform` 與 `registeredValueTokens`，重跑 syntax／initial 官方頁。不要把 adapter 的 `source` 丟掉：EOF 修復後的序列化要用修復過的來源。
- 查 Chromium `css_value.cc:1192`：universal syntax 的 unparsed initial value 只需沒有待解變數，不應因為 1em／currentColor token 就拒絕。現行 `registeredPropertyValue` 應先處理 universal，再檢查 typed initial 的 context dependency；這項待整合時修正與加入測試。
- @property 整合點已確認：`parseStyleSheet` 的同一趟 balanced scanner 可收集 definitions，跟 counter.positionTries 類似並快取在 RuleIndex。CSSOM parser 已保存 type 18 的 raw rule，但缺 descriptor 驗證與 CSSPropertyRule 介面；尚未修改。
- 完整 suite 仍在原 session 46852 執行，沒有新增第二份完整 runner。此期間新增提交都是尚未接入的獨立模組，各自已跑單元測試。

### @property descriptor compiler 準備完成

- 新增 `property-rule.js`：接收既有 declaration scanner 的結果，解析跳脫名稱、syntax 字串、inherits 與 initial-value；忽略 unknown／important／格式無效的 descriptor，使用最後有效描述，最後沿用 registry 的 syntax/value 驗證。保留 syntaxText 與空 initialSource，沒有污染 document 的 JS registration set。
- `test/property-rule.test.js`：3 項／24 斷言全通過；已作獨立階段提交，尚未接上樣式表收集或 CSSPropertyRule，不能列為 @property WPT 成功。
- `parseDeclarationText` 目前只為 --custom 保留空值；接 @property 時需讓 descriptor caller 明確保留空 initial-value，不得將空初始值誤成 omitted。一般 property parsing 不改語意。
- 完整 suite PID 30759 最近確認仍存活，約第 11 分鐘，已有更多 timing／rendering 失敗。仍需等待本輪 terminal 結果後隔離驗證，不將失敗擅自視為競爭。

### 註冊值解析整合與完整測試隔離結果

- `4e267fb` 已提交 EOF recovery／transform validator 整合。universal 初始值保留 unparsed 語意；必須在 trim 前檢查字串換行，否則 `"` 後接換行會被誤接受。17 個針對性測試、165 斷言通過（`/tmp/registered-values-integrated.log`）。
- 含尚未提交的頁面整合實測：官方 initial-value 頁 29/29；syntax parsing 245/246，剩 `light-dark(none, none)` image 值。證據 `/tmp/register-syntax-integrated-final.json`。不能把這個含工作樹整合的結果當成該 commit 單獨已支援頁面 API。
- 上輪完整 suite 已結束：2768 pass、39 skip、14 fail，689.79 秒；外層 session exit 143，不能宣稱一次全綠。14 個失敗逐個重跑均確實執行 1 個測試並成功，`/tmp/wpt-phase-retry-results.json` 和 `/tmp/wpt-phase-retry-{0..13}.log`。尚無固定失敗重現。
- 未註冊屬性的 style 微基準（PRoot、1000 元素、每樣本 3 次 full compute、10 對交錯）首次中位數 44.81→54.52ms；改回直接呼叫一般 custom-property resolver 後 42.90→47.94ms。仍有偏慢，未證明無退步；未提交 registry/page cascade 整合。測試腳本 `/tmp/style-registration-bench.js`，首次日誌 `/tmp/style-registration-bench.log`，修正後 `/tmp/style-registration-bench-fast.log`。需要更穩定隔離量測／定位，不能把 correctness 當成效能通過。

### image 註冊值完成第二個階段，隔離樣式效能比較

- `eb21755`：registered `<image>` 支援 `light-dark()` 的 image-or-none 雙分支驗證（含巢狀函式），拒絕分支中的 CSS-wide keyword，巢狀 URL 依 baseURL 計算。仍保留函式等待 color-scheme，尚不宣稱完整 registered-image 繪製。
- 13 個 unit/page 測試、108 斷言通過，`/tmp/registered-images-final.log`。含工作樹頁面整合的官方 syntax 246/246、initial 29/29 全通過，`/tmp/register-syntax-images.json`；這是兩頁成功，非整個 Properties & Values API 完成。
- 為排除同程序兩份引擎的 JIT/GC 干擾，改用獨立程序順序 B/A/A/B/B/A，每程序暖機 100 次，再取 15 個樣本（每樣本 10 次全重算）中位數。基準 171.76、163.23、166.65ms；新路徑 171.39、142.47、150.38ms，未重現原先微基準的退步。腳本 `/tmp/style-registration-isolated-run.js` 與 `/tmp/style-registration-isolated.js`，數據 `/tmp/style-registration-isolated-results.json`。仍只是 PRoot 無註冊文件的 full-style 計算，不是整體啟動效能保證；registry 整合尚未提交。
- 下一步 @property 仍需：descriptor scanner 保留空 initial-value、同趟 stylesheet scanner 收集並遵守 layer 優先序、JS registration 優先、sheet 刪除/條件變化的 invalidation、CSSPropertyRule 介面及本機動態測試。不得把目前 type 18 的 raw rule 當作已支援。

### @property 樣式表與 CSSOM 整合中

- 已在原本 stylesheet scanner 同一趟收集有效 definitions，依 layer rank／來源順序選擇，JS registration 優先；definitions 變化使 style 失效。無 definitions 文件仍使用原 custom-property 路徑。新增 descriptor-only 空值保留選項，不改一般空 property 語意。
- 新增 CSSPropertyRule wrapper／唯讀欄位及 descriptor 驗證，CSSOM 僅保留有效規則；syntax string 使用 CSS 跳脫序列化，initialValue 保持指定值。這些 runtime 整合尚未提交。
- 本機 5 個頁面測試通過，涵蓋替換／移除／重新插入 stylesheet、JS 覆蓋、layer 及空 initial-value（`/tmp/property-rules-with-cssom.log`）。
- 官方 `/tmp/property-rules-string-official.json`：at-property 106/106、stylesheets 5/5、optional initial 1/1、CSSOM 40/40；shadow 0/1。`/tmp/property-shadow-reference.html` 在 `/usr/local/bin/chromium-headless-shell` 實際回傳 document/shadow 的 --y 都是未計算的 calc 字串，與我們相同；日誌 `/tmp/property-shadow-chromium.log`。不將此失敗偽記成功。Chromium style_engine.cc UpdatePropertyRules 亦僅收集 user/document author sheets。
- `877ee50` 僅提交獨立 CSS 字串序列化修正：11 測試／105 斷言通過。完整 suite 已依累積三個 commit 的規則開始新一輪，日誌 `/tmp/wpt-property-full-suite.log`、開始時間 `/tmp/wpt-property-full-suite-start.txt`、結束碼 `/tmp/wpt-property-full-suite.exit`。須等待結果，不視為已通過。
- 尚需完成並驗證 viewport/context 初始值、動畫與 Typed OM 連接、失效效能、空／跳脫 descriptor 完整序列化，以及更多 property-rule invalidation 測試。優先 1–7 和 IndexedDB 的總目標仍未完成。

### viewport 初始值計算快取準備

- `42b45dc` 新增 `computedPropertyInitials`：依 registry identity/version 與 context key 快取計算後的 initial map；同一文件的所有元素共用，不逐元素重算。保留 universal 原文與未提供 initial 的 null，不修改來源 registry，沒有需要換值時保留原 registry identity。
- 2 個測試／12 斷言通過（`/tmp/computed-property-initials.log`）：viewport resize、mixed percent/length、後續新增註冊、快取命中與 identity。尚未接入 runtime，不能列為 viewport WPT 已修。
- 新發現缺口：沒有 resolver 的註冊驗證會拒絕 `calc(10vw + 5%)`；初始值計算測試以註冊時明確提供 resolver 建立該合法輸入，並不宣稱這項驗證缺口已修。後續必須在保留符號值時驗證量綱，不能靠假 viewport 作最終計算值。
- runtime 接線需在 JS/sheet definitions 合併後、樣式計算前完成，context 包含 viewport 與 baseURL；目前 JS registry 改變／sheet rules 改變的 closure 重建不足以涵蓋僅 viewport 改變且沒有 stylesheet 的頁面。需加入獨立本機 resize 回歸測試，並跑 at-property-viewport-units 與 dynamic 官方頁。
- 完整 suite 仍為 session 65862、PID 12345（本次確認約 2 分 50 秒，存活），沒有重啟。這輪新增 helper 尚未被 production 載入，避免改動受測中的 runtime。

### viewport 修正副本驗證與 CSSOM 本機回歸

- 為保持完整 suite 的受測 runtime 穩定，本輪先在 `/tmp` 模組副本修正、尚未套回正式檔案。`/tmp/registered-viewport-fix.patch` 讓混合長度／百分比在未知 viewport 時保留符號值並驗證量綱，沒有假設零或固定 viewport；11 斷言通過（`/tmp/registered-viewport-isolated.log`）。
- `/tmp/computed-viewport-fix.patch` 接上初始值快取，context 同時考慮 viewport 與 document baseURI，確保只有 JS registration／沒有 sheet 的文件也會因 resize 重建計算初始值。副本 4 斷言通過：400x200→100x300、移除 sheet、800→200 的 JS-only resize（`/tmp/computed-viewport-isolated.log`）。副本生成器 `/tmp/prepare-computed-viewport-fix.py` 也改寫 side-effect import 的相對路徑；最初的缺模組錯誤屬副本準備問題，非 runtime regression。
- 新增尚未提交 `test/property-rule-cssom.test.js`，本機確認 CSSPropertyRule metadata／prototype／readonly 欄位、invalid insertRule、不允許建構、delete/insert 後 computed style 失效，通過 `/tmp/property-rule-cssom-local.log`。
- 完整 suite 同一 PID 12345（session 65862）本輪最後確認已跑 6 分 21 秒仍存活。完成後才套用以上兩份 patch，更新 `computed-property-initials.test.js` 去掉 mixed case 註冊時額外 resolver，再跑正式 viewport 本機／官方頁。未重啟或提前宣稱完整 suite 通過。

### viewport 正式接線與跨文件查詢缺口

- 第二輪完整 suite session 65862 已 terminal，exit 143，PID 12345 消失；日誌沒有總結、沒有 `.exit`，不能宣稱完整跑完或通過。9 個已記錄失敗逐項重跑，每項確實 1 pass／0 fail，`/tmp/wpt-property-retry-results.json`。終止原因未確認，未重啟完整 suite。
- 已套回 mixed viewport 驗證及 StyleEngine viewport context patch。新增本機正式頁面回歸 `test/registered-property-viewport.test.js`：修復前讀到 10vw/10vh（`/tmp/registered-viewport-page-before.log`），修復後 viewport/sheet/JS-only resize 皆通過。相關 10 測試／33 斷言通過（`/tmp/registered-viewport-page-after.log`）。
- 已分批提交 mixed viewport 驗證（提交訊息 css: validate mixed viewport lengths without inventing a viewport）；runtime registry 整合仍未提交。
- 官方 iframe viewport 兩頁都失敗，`/tmp/property-viewport-official.json`：24 個單位案例及 dynamic 皆讀到空字串。已定位下一步：page-realm getComputedStyle(node) 使用呼叫視窗的 hooks；page-renderer customProperties 直接查自己的 styleEngine，沒有依 element.ownerDocument 路由到同來源 iframe renderer。先做通用跨文件 getComputedStyle 路由，並驗證更新 iframe 尺寸後子頁 viewport 已同步；不可特判測試網址。

### 跨文件 computed style 已提交

- `e2ff174`：getComputedStyle 的 live reads 依元素當下 ownerDocument 路由，含 custom properties/layout bounds；移除回傳空值、adoption 切換到新文件、realm dispose 清除私有 WeakMap。只有持有合法元素 wrapper 的頁面可進入原 API，未新增跨來源 document 存取能力。
- 子頁樣式讀取先同步父頁必要排版；syncFrames 使用已同步建立的 renderer.resize，避免 promise microtask 後才更新 viewport。正常主頁無 iframe prepare callback，不額外建立 child 工作。
- 本機 `test/cross-document-computed-style.test.js` 與既有 iframe-srcdoc-sandbox／registered-property-viewport 合計 15 測試、42 斷言通過，`/tmp/cross-document-style.log`。
- 含未提交的 registered-property 整合，兩個官方 viewport 頁都通過（24 unit + 1 dynamic），`/tmp/property-viewport-routed.json`。先前空字串問題已消除；不得將此頁面 API 支援視為單獨 e2ff174 提供。
- 本次用選定 hunks 分開提交 page-realm/page-renderer 的通用路由；Typed OM、encoding、registered-property API 的其他修改仍未提交。需繼續整合與性能／完整 suite 驗證，總目標未完成。

### Registered-property 整合階段已提交，擴測缺口

- `9ac0d55` 提交 CSS.registerProperty／@property cascade／CSSPropertyRule／viewport initials 基礎整合。以 selective hunks 排除尚未完成的 Typed OM 與 encoding 修改。20 本機測試／139 斷言通過（`/tmp/property-integration-precommit.log`）。
- 未註冊文件的隔離 full-style 微基準：baseline 159.49/155.40/161.16ms，整合版150.62/160.77/155.59ms；新程序模組 import 12 組交錯中位數104.25→84.31ms。`/tmp/style-registration-final-perf.log`、`/tmp/style-registration-import-bench.json`。這些 PRoot 微基準未顯示退步，不宣稱整體瀏覽器加速。
- 官方擴測 `/tmp/property-next-official.json`：animation 1/19、Typed OM 0/2、registered var cycles 3/5、unit cycles 6/27、revert 2/4，均尚未整頁通過。缺口：動畫尚未插值 registered custom values；Typed OM 仍把所有 custom values 視為 unparsed；universal invalid-at-computed-value/cycles 錯誤回退到 initial；字型相依循環與 env 部分需處理。
- 下一輪完整 suite 改以 detached Bun runner 啟動，讓 runner 與啟動 shell 的 process group 分離，保留 exit/signal 狀態以便診斷前兩輪的143。launcher PID6635；狀態 `/tmp/wpt-property-full-detached.state.json`，日誌 `/tmp/wpt-property-full-detached.log`，runner `/tmp/wpt-property-full-detached-runner.js`。只啟動一輪；仍需監看實際程序與terminal結果。

### 2026-12-04：通用語法循環與 Typed OM 註冊值

- 已提交 `1ef42a3`：`syntax: "*"` 註冊值若因缺失變數或循環成為 invalid-at-computed-value-time，不再錯誤退回 initial/inherited 值。保留 typed registration 的 fallback，以及顯式 initial/inherit。兩個本機回歸測試修前均失敗，修後通過；相關本機測試共 7 pass。官方 `var-reference-registered-properties-cycles.html` 由 3/5 提升至 5/5（`/tmp/property-cycle-fixed-official.json`）。
- Typed OM 已在工作樹接上 StyleEngine 合併後的有效 registry，computed map 依註冊型別 reify；inline/rule 指定值仍維持 unparsed。支援動態註冊、移除與型別變更，不為一般非 Typed OM 樣式讀取增加查詢。官方 `at-property-typedom.html` 由 0/2 提升至 2/2（`/tmp/property-typedom-fixed-official.json`）；本機 Typed OM 相關 8 tests 通過。此部分尚未提交，仍不代表整個 Typed OM 完成。
- 背景完整 suite 已正常結束，exit 1、無 signal：2792 pass / 39 skip / 10 fail，2841 tests、482 files、689.17 秒（`/tmp/wpt-property-full-detached.log`）。失敗項正在逐一隔離重測，不能把整輪記成全綠。此次完整 suite 在上述兩項 runtime 修正之前啟動。
- 動畫取樣器目前只處理固定內建屬性與 transform，尚未接註冊自訂屬性的插值；不能以新增 CSS.registerProperty 入口宣稱動畫支援完成。相對字型單位循環仍待補齊。
- 上述 10 個失敗案例已全部逐一重測，確認每次實際執行 1 test（不是空篩選），均 1 pass / 0 fail。證據 `/tmp/wpt-detached-retry-results.json` 與 `/tmp/wpt-detached-retry-0.log` 至 `-9.log`。這證明當次隔離可通過，尚不能證明平行失敗的根因。

### 2026-12-04：Typed OM 階段提交與 IndexedDB 底層

- `b9b8bd0`：transition CSSOM pending shorthand / priority / serialization；9 本機 tests、162 assertions 通過。
- `5990126`：Typed OM 基礎值、數值運算、CSS factories、inline/rule/computed style maps 與有效註冊型別查詢。9 本機 tests、27 assertions 通過；相關官方 @property Typed OM 2/2。Factory-only 暖態測量中位數約 0.023 ms/realm（`/tmp/typedom-factory-cost.json`），不是整體啟動效能保證。未納入 encoding 或 worker sloppy/strict 的其他修改；完整 transform/image/IDL 等仍待完成。
- 已按每三個 commit 啟動下一輪背景完整 suite：runner PID 556（啟動時），`/tmp/wpt-typed-foundation-full.state.json` / `.log`。在新增 IndexedDB key 模組與測試之前啟動，不能用此輪宣稱覆蓋後續新增檔案。
- `3b8e57a`：IndexedDB SQLite-sortable key codec。Bun SQLite BLOB 真實排序、範圍查詢與全部鍵型別比較測試，共 3 tests / 1018 assertions 通過（`/tmp/idb-keys-revised.log`）。包括 UTF-16/lone surrogate、±Infinity/±0、日期、binary view、SAB copy、holes/cycles/proxy/detached 拒絕、getter exception，以及一萬層陣列。參考 Chromium BSD 檔案 `idb_key.cc` 與 `v8_binding_for_modules.cc` 的行為；沒有引入 C++/原生相依，SQLite 使用 Bun 內建。
- **IndexedDB 尚未對頁面暴露，也尚未完成**：仍需 origin 隔離儲存、非同步 request/event、schema/versionchange、transaction lifecycle/rollback、object store/index/cursor、structured clone、worker/跨分頁及 WPT。現在只有 internal key 基礎，未加入一般頁面啟動路徑。

### 2026-12-04：IndexedDB SQLite 交易儲存層

- `bd741e0`：新增內部 `SQLiteIDBStore`，使用 Bun 內建 `bun:sqlite`。一個實例對應一組 partition/origin/database（路由仍未接），檔名由可信 host 決定，網頁不能取得 Database handle。
- 持久保存 version、object store/index schema、序列化後資料 bytes、排序鍵與索引項。DOMString 名稱以 BLOB 保存，避免 lone surrogate 被 UTF-8 置換；SQL 僅使用綁定參數。
- 支援 readonly/readwrite/versionchange 交易、每 request savepoint、唯一索引、multiEntry 去重、索引／record cascade delete、range scan/count/delete、自動編號及 2^53 上限。請求失敗保留舊資料，交易 rollback 包含 schema 和 generator；close 回復未提交交易。
- 本機 SQLite + key 測試 7 tests／1056 assertions 通過（`/tmp/idb-storage-precommit.log`），涵蓋 disk reopen、雙連線 snapshot visibility、名稱注入防護、唯一索引衝突、generator rollback、schema rollback、跨 store 索引拒絕。未對外暴露 IndexedDB API，未增加一般頁面啟動 import。
- 下一層仍需可信 origin broker、跨頁面排程和 request/event 狀態機。不能直接讓 renderer 使用 SQLite，否則會破壞目前 seccomp／來源隔離邊界；structured clone、inline key injection、cursor state 等也尚未完成。
- Typed OM 階段完整 suite 已結束（PID 556 不再存活）：2793 pass / 39 skip / 12 fail，2844 tests、484 files、698.47 秒，exit 1、無 signal。`/tmp/wpt-typed-foundation-full.log`。
- 12 個失敗逐一隔離重測，每次確認實際執行 1 test：11 pass / 1 fail（`/tmp/wpt-typed-retry-results.json`）。仍失敗 `page-scripts.test.js` 的「a video waits for its missing audio SourceBuffer instead of outrunning sound」：一秒後預期 currentTime 0、實際 0.25（`/tmp/wpt-typed-retry-3.log`）。現有 page-renderer 音訊初始等待分支最多等待 750 ms，之後可設定 videoClockPipe；待確認該舊測試與目前播放預期是否一致。未放寬斷言、未宣稱完整 suite 全綠。

### 2026-12-04：IndexedDB keyPath 與 generated-key 注入

- `2e02b9f`：驗證 Unicode identifier 與複合 keyPath，區別 missing 與 present-but-invalid 值；只讀 own property，加上字串／陣列 length 與 native Blob/File metadata。呼叫端必須先 structured clone，再擷取鍵，避免重新執行原始 getter。
- 注入自動編號以 own data property 完成，不走 inherited getter/setter；`__proto__` 與 `constructor.prototype` 路徑不污染全域原型。multiEntry index key 過濾 invalid、依 IndexedDB 鍵相等去重，實際 getter exception 仍往外傳。
- 本機 IndexedDB 三檔測試共 11 tests／1128 assertions 通過（`/tmp/idb-key-path-fixed.log`）；包含 non-enumerable getter 在 clone 後消失、sparse keyPath、primitive intermediate、frozen object、Blob/File 欄位與 prototype pollution 邊界。
- 本層仍未接 browser API。Chromium 的做法也將生成鍵留在 host、序列化留在 renderer，讀回時再 inject key；接下來可以沿用此跨程序分工，避免在可信 host 執行網頁物件 getter。
- IndexedDB 三個階段提交後已啟動下一輪背景完整 suite：PID 31317（啟動時），`/tmp/wpt-idb-foundation-full.state.json` / `.log`，尚未結束；不可把前一輪的成功結果視為這一輪結果。

### 2026-12-04：IndexedDB 交易協調與來源隔離

- `04cc730`：單資料庫交易 FIFO、scope／schema 授權、owner disconnect 回滾、versionchange／blocked／delete 協調；舊 renderer 不回覆通知時，disconnect 仍可釋放升級等待。21 tests／1170 assertions 通過（`/tmp/idb-coordination-final.log`）。
- 新增 host-only `IDBStorageService`：由可信 host 綁定有效 origin 和 partition，不接受 renderer 自選來源；opaque origin 拒絕。資料庫名稱使用保留 UTF-16 的 framing，再以 SHA-256 產生磁碟檔名，避免路徑穿越與 lone surrogate 名稱混淆。預設記憶體儲存；持久目錄由 host 明確指定。24 tests／1191 assertions 通過（`/tmp/idb-service-all.log`）。
- 兩層仍未接入 renderer RPC 或頁面 indexedDB，不能算 WPT 通過增量；頁面事件／自動提交／cursor／structured clone／worker 整合仍需完成。
- 完整 suite 正常結束，exit 1、無 signal：2805 pass／39 skip／11 fail，2855 tests、487 files、691.93 秒（`/tmp/wpt-idb-foundation-full.log`）。除先前已單獨重現的 missing-audio SourceBuffer 測試外，其餘 10 項逐一重跑均實際執行 1 test 並通過（`/tmp/wpt-idb-retry-results.json`）；未宣稱全套全綠，也未認定平行失敗根因。此完整輪次未涵蓋後來新增的 coordinator／service，由上述專項測試驗證。

### IndexedDB KeyRange 頁面與 worker 介面

- 新增 `IDBKeyRange` only／bound／lowerBound／upperBound／includes，使用私有排序鍵與每次解碼的邊界值，避免輸入或 getter 結果被修改後影響範圍；同來源跨 realm range 亦可辨識。window/worker 均暴露，不啟動 SQLite。
- 本機 key/range 5 tests／1038 assertions 通過（`/tmp/idb-range-final.log`）。官方六頁五頁全過，共 55/56 subtests（`/tmp/idb-range-official.json`）。唯一失敗是 window 讀未宣告變數的 ReferenceError 與頁面建構子身份不符，發生在 range 呼叫前；未標為通過。
- 累積三個 commit 後啟動完整背景 suite，runner PID 28097，狀態 `/tmp/wpt-idb-range-full.state.json`，日誌 `/tmp/wpt-idb-range-full.log`；仍待完成。IndexedDB request／transaction 頁面 API 和 RPC 仍未接線，總目標未完成。

### IndexedDB renderer 交易事件狀態機

- 新增 `transaction-lifecycle.js`，由 renderer 提供包含 microtask checkpoint 的 runTask 與真正 task 排程。成功事件可追加請求；建立 task 清理後無待處理請求才自動 commit，顯式 commit 禁止追加；error preventDefault 可繼續，未取消錯誤／listener exception 使交易 abort。
- abort 忽略較晚抵達的 transport reply，先發待處理 request 的 AbortError，再發 transaction abort；commit 失敗也走 abort。SQLiteError 轉 DOM 錯誤，不將 SQL／路徑內容暴露給頁面。
- 21 項 lifecycle／queue／coordinator／service 測試、121 assertions 通過（`/tmp/idb-lifecycle-final.log`）。真實 SQLite 整合先發現重複鍵傳回 SQLiteError，修成 ConstraintError 後，取消錯誤保留兩筆資料／未取消整筆回滾均通過。
- 此模組尚未接進頁面 request/interface 或 RPC，不能列為 IndexedDB WPT 成功。完整 suite 原 PID 28097 最新確認仍存活，不重啟；新增獨立模組不改動該輪受測 runtime。

### IndexedDB host RPC 端點

- 新增 `host-endpoint.js`：一個端點只能使用 host 預先綁定的 storage client，訊息內的 origin／partition／filename 不參與路由；連線與交易編號具端點前綴，不能挪用其他端點的 handle。
- 開啟／升級／刪除／交易／請求／commit／abort 訊息可串到真實 SQLite；升級等待 renderer 完成事件後才提交，斷線中止與 schema rollback 亦測試通過。尚未註冊到 RendererHost 的 process IPC，也未暴露 indexedDB factory。
- endpoint／lifecycle／storage／coordinator／queue 共 25 tests／137 assertions 通過（`/tmp/idb-endpoint-final.log`），涵蓋偽造來源欄位無效、foreign/expired handle 拒絕、任意 backend 方法拒絕、跨 store scope 拒絕與資料寫回。
- 背景完整 suite PID 28097 確認仍在執行（7 分 30 秒），未重啟；此階段新模組仍未匯入 production runtime。

### IndexedDB request 介面

- 新增 `requests.js` 的 per-realm IDBRequest／IDBOpenDBRequest，pending 的 result/error 拋 InvalidStateError，source／transaction／readyState 唯讀；controller 更新結果、cursor 重用、升級中 database result 與 transaction 分離。
- 使用瀏覽器 BindingRealm／EventTarget 實際測試 trusted dispatch、handler 更換順序、頁面覆寫 dispatchEvent 無效與 error 取消。與 lifecycle 合計 13 tests／86 assertions 通過（`/tmp/idb-requests-final.log`）。
- 尚未接 factory/object-store，也尚未實作 request error 往 transaction/database 的父層傳遞，不能宣稱完整請求 API 可用。
- 此為上一輪完整 suite 啟動後第三個 commit；原 suite PID 28097 仍存活（10 分 52 秒），不平行重開完整 suite，待其結束後再處理下一輪覆蓋。

### IndexedDB error 傳遞與 listener exception

- `f5f4c45`：內部 EventTarget 可設定非 DOM 父層，重用 capture/bubble 路徑；request → transaction → database 的 error 取消能影響交易，stopPropagation 不等同 preventDefault，open request 保持無父層。父層只由可信 binding 設定，頁面看不到 parentNode，拒絕形成循環。
- 內部 dispatchTrustedResult 只追蹤本次 event 的 listener 拋錯，保留原有錯誤回報，不將巢狀其他事件的錯誤算入。連 throw undefined 亦正確標記。普通 DOM dispatch 不加追蹤分支。22 tests／146 assertions 通過（`/tmp/idb-event-final.log`）。
- 前輪完整 suite exit 1、無 signal：2818 pass／39 skip／13 fail，2870 tests／491 files、694.80 秒。13 個失敗全部逐一重跑成功（`/tmp/wpt-range-retry-results.json` 的 12 項，加 `/tmp/wpt-range-retry-epoch.log` 的實際 1 test）。仍未證明平行失敗原因。
- 接續啟動新背景完整 suite `/tmp/wpt-idb-events-full.state.json`／`.log`，覆蓋累積 request/lifecycle/endpoint/event-parent 提交；尚未取得結果。

### IndexedDB connection schema 與版本事件

- host open／upgradeneeded 回傳獨立的 object-store/index 描述：id、名稱、keyPath、autoIncrement、unique、multiEntry。名稱由原始排序鍵解碼保留 UTF-16；修改收到的 keyPath 陣列不會影響儲存 schema。
- 新增 per-realm IDBVersionChangeEvent，支援 Event 繼承、nullable newVersion、unsigned long long 轉換、dictionary 讀取順序；原生轉換錯誤使用定義 realm，作者 valueOf 等拋出的值保持原樣。尚未公開到頁面全域。
- 18 tests／101 assertions 通過（`/tmp/idb-schema-event-final.log`）。這些是 factory 接線準備，不代表頁面 indexedDB.open 已可使用；背景完整 suite `/tmp/wpt-idb-events-full.log` 仍需持續追蹤。

### IndexedDB 升級中 close 的語意修正

- `18ec65b`：對照官方 `IndexedDB/close-in-upgradeneeded.any.js`，close 不等同 abort：versionchange 交易正常完成時，schema/version 必須保存，但 open request 最終以 AbortError 失敗。分開 upgrading 與 close-pending，避免回傳已關閉連線為成功結果。
- 新本機測試修前失敗（open 錯誤 resolve）、修後通過，並確認 reopen 可看到已提交 schema。coordinator／endpoint 共 12 tests／46 assertions（`/tmp/idb-upgrade-close-before.log`、`/tmp/idb-upgrade-close-after.log`）。
- 下一步 value serialization 已初步實測 Bun `bun:jsc` serialize/deserialize：Map、Blob、File metadata 可 round-trip；File 的 Object.prototype.toString 雖為 Blob，但 instanceof File、name、lastModified 與內容都保留，不能以 tag 誤判遺失。SharedArrayBuffer 被 serialize 成普通 ArrayBuffer，IndexedDB storage 應拒絕 SAB，故不能未驗證就直接套用內建 serializer；需檢查 storage 特有拒絕規則與跨程序／重新開啟的行為。

### IndexedDB value codec 第一階段

- 使用 Bun structuredClone + bun:jsc serialize/deserialize。先以深度優先順序擷取可列舉屬性，getter 僅讀一次，host 只收 bytes；保留循環及 Map/Set／array／typed buffer 的共享身份。
- 實測 Bun 遺失 Error.cause，故在同一 clone graph 的 envelope side table 保存並還原，避免各自 clone 造成共享引用遺失。SAB／shared views 在 Bun 複製成普通 ArrayBuffer 前拒絕，包含 Map/Set/Error.cause 巢狀路徑。
- File/Blob 由新 Bun 子程序還原後，內容、File name／lastModified／type 均正確。5 tests／27 assertions 通過（`/tmp/idb-codec-order.log`）。初始失敗證據 `/tmp/idb-codec.log`，沒有放寬 cause／SAB 要求。
- 仍需擴測其他平台物件（例如 CryptoKey、WebAssembly.Module、特殊 Error），以及檔案來源的 Blob snapshot／renderer wrapper 整合；本模組尚未接頁面 put/add。不能視為完整 structured-clone 或 IndexedDB 支援完成。

### IndexedDB page API 接線基礎（e1aad55）

- adapter-driven factory/database/transaction/object-store 串接真實 SQLite host endpoint；涵蓋 open/upgrade、基本讀寫、inline 自動 key、request error 取消、close 中升級和回呼追加請求。尚未接 production renderer IPC，不宣稱網站已能使用 IndexedDB。
- abort 同步還原版本與 schema，保留原 store metadata 身份；本機 WPT rename-abort 的同步回復要求用於檢查時序。62 項 IndexedDB 測試／1413 assertions 全過（`/tmp/idb-page-foundation-final.log`）。
- 前輪完整 suite：2842 pass／39 skip／11 fail、647.67 秒。11 項逐項重跑全部實際執行 1 test 並成功；10 項見 `/tmp/wpt-idb-events-retry-results.json`，另一項動態名稱見 `/tmp/wpt-idb-events-retry-fragment.log`。未證明平行失敗根因，不把整套記為全綠。
- 剩餘：renderer/worker realm 與可信 origin IPC 接線、完整 index/cursor、DOMStringList、IDL 轉換及平台 value clone。

### IndexedDB index 寫入與讀取（5fb27d1）

- 頁面 adapter 新增 createIndex/deleteIndex/index 及 IDBIndex get/getKey/getAll/getAllKeys/count；尚未 production exposure，cursor/rename/完整 IDL 仍待完成。
- host 從自身 schema 取出索引定義，生成 inline key 後計算索引鍵；records/entries/generator 在同一 savepoint 更新。unique 錯誤取消後可繼續，失敗 overwrite 不刪除原索引；multiEntry 去重與既有資料 backfill 均驗證。
- 無索引的 putValue 不額外解碼 value；countIndex 使用 SQL COUNT。新操作測試拒絕跨 store scope、readonly 寫入與非 upgrade 建立索引。
- 65 項 IndexedDB 測試／1438 assertions 通過（`/tmp/idb-index-final.log`）；後補 scope/read-only 測試單跑 4 項／25 assertions 通過（`/tmp/idb-index-scope.log`）。
- 背景完整 suite `/tmp/wpt-idb-page-full.state.json` 的 runner PID 10945 / child 10947 在此階段確認存活；不是本階段索引變更的完整測試證據。

### IndexedDB live cursor（7a22a6a）

- adapter 新增 IDBCursor/IDBCursorWithValue、store/index 的 openCursor/openKeyCursor，以及 continue/advance/continuePrimaryKey/update/delete。重用 request 身份，pending 時禁止第二次移動，inline update 不允許改主鍵。
- 每次移動在當前 SQLite transaction seek 一列，不快照整份資料；可見同交易的新增/刪除。key-only index seek 不 join records。四種方向、duplicate 排序、prevunique 保留最小 primary key（與本機 WPT direction-index 預期一致）皆有測試。
- 69 項 IndexedDB tests／1503 assertions 通過（`/tmp/idb-cursor-final.log`）。測試包含 seek target、advance、錯誤參數不破壞位置、request 身份、index 維護、inline key 拒絕、唯讀/跨 scope 防護。未宣稱整套 WPT cursor conformance 已過。
- 尚需正式 renderer/worker exposure、WebIDL 邊界與平台 clone 等完整性工作。背景完整 suite PID 10945 / 10947 本階段仍確認存活（6 分 53 秒），未重開。

### IndexedDB production renderer IPC（7ef7b06）

- 正式 RendererHost/main/page-realm/page-renderer 已接通：host 第一次收到訊息才載入 SQLite service；同一瀏覽器程序的分頁共用 origin-bound coordinator。訊息 origin 僅作與 host document origin 的一致性檢查，不能選擇不同 origin/partition/filename。
- inherited about:blank 可共用來源，opaque sandbox 同步 SecurityError；導航或 renderer close 釋放 scope/connection/upgrade ack。外層 task 的 microtask checkpoint 後才清理交易；沒有待清理交易時不配置額外陣列。
- 76 項 IndexedDB tests／1520 assertions 通過（`/tmp/idb-renderer-final.log`），其中 5 項為真實 sandbox renderer：寫入與索引讀取、reload retention、Promise callback 追加請求、跨 origin 隔離、about:blank 繼承、sandbox 拒絕、跨分頁等待關閉後升級。
- 資料目前保留於瀏覽器程序內，尚未啟用 disk profile persistence；worker API、完整 DOMStringList/IDL/platform clone 與 WPT conformance 仍未完成，不算整體 IndexedDB 完成。
- 上輪完整 suite 已結束：2863 pass／39 skip／5 fail，607.18 秒。5 項逐項重跑均實際執行 1 test 並成功（`/tmp/wpt-idb-page-retry-results.json`）；平行失敗根因未證實。累積三次提交後啟動下一輪 `/tmp/wpt-idb-ipc-full.state.json`。

### IndexedDB dedicated worker 接線（8eb0c18）

- 每個 worker 使用獨立 EventTarget/Event binding 與 IPC scope。network/blob worker 繼承建立者有效來源，data worker 拒絕 IndexedDB；terminate/close 釋放連線及等待中的升級。
- worker task 在 IndexedDB 使用後才執行 microtask checkpoint/交易清理，支援 Promise callback 追加請求。現有 worker 單執行緒架構未改變。
- renderer 本機 8 項整合測試中 7 pass、1 既有 opaque iframe timeout；該項單獨重跑 1 test 通過（`/tmp/idb-worker-final.log`、`/tmp/idb-worker-opaque-retry.log`）。新增 worker 共用資料、微任務寫入、終止解除阻擋、data origin 拒絕均通過。
- 正式 WPT 本機 wptserve + production renderer：`idbcursor-direction-index.any.worker.html`、`idbcursor-direction-objectstore.any.worker.html`、`close-in-upgradeneeded.any.worker.html` 三頁全部 pass，共 9/9 subtests（`/tmp/idb-worker-wpt.json`）。不能外推為完整 IndexedDB WPT 通過。

### IndexedDB opt-in 持久化（a36864e）

- 新增 `BUNINU_INDEXEDDB_DIR`，以及 createBrowser/RendererHost 的 `indexedDBDirectory` trusted option。未設定仍使用記憶體；明確 null 覆蓋環境變數。host 以 resolve 後的目錄分 service，不接受 renderer 指定路徑。
- SQLite 檔案仍按 partition/origin/name hash 命名，第一次 open 才建立；README 說明持久化、清理與不影響 cookie/localStorage。不同目錄為不同 profile。
- 以獨立 Bun + 真實 renderer 程序驗證：寫入退出、環境變數指定同目錄讀回、另一目錄隔離、明確 null 保持記憶體、檔名 hash。1 integration test／5 assertions 全過（`/tmp/idb-persistence-null.log`）。
- 仍需擴充 database enumeration、完整 IDL/DOMStringList、clone 平台物件、跨程序同 profile version coordination 及更多官方 WPT；此階段不代表 IndexedDB 已全數完成。

### IndexedDB DOMStringList 與完整測試重跑（8771482、39dc56b）

- store/index 名稱清單改為 branded DOMStringList snapshot，保留 abort 前取得的清單內容；補 item/contains 參數檢查、unsigned index 與 readonly indexed properties。本機 11 tests／110 assertions 通過；官方 domstringlist.html 4/4 subtests 通過（`/tmp/idb-list-wpt.json`）。
- 完整 suite：2863 pass／39 skip／21 fail，675.31 秒。20 項單獨重跑通過：`/tmp/wpt-idb-ipc-retry-results.json` 中 19 項，加動態名稱 `media metadata probe: audio-only` 的 `/tmp/wpt-idb-ipc-retry-probe.log`。
- 剩餘 EventTarget subclass 測試連續兩次失敗後停止重跑並診斷；缺少 load fixture，單跑在未開腳本的初始空頁 evaluate 回 undefined。39dc56b 只補獨立 fixture，原斷言全數保留並通過（`/tmp/idb-eventtarget-independent.log`）。其他平行失敗根因仍未證實。
- 再開背景完整 suite `/tmp/wpt-idb-storage-full.state.json`，涵蓋 worker/persistence/list 與獨立 fixture 修正。

### IndexedDB object-store key reads

- 補 IDBObjectStore.getKey/getAllKeys，保留排序、範圍、查無結果及生成鍵語義。getAll 共用 EnforceRange count 轉換，先截斷再檢查（-0.5 為 0/unlimited）；index 單筆讀取忽略多餘 count 參數。
- key-only scan 不讀取或跨 IPC 傳送 value；index key-only scan 不 join records。預設 value scan 路徑保留，SQL 測試確認 key-only 結果沒有 value 欄位。
- 本機 17 tests／156 assertions 全過（/tmp/idb-key-final.log）；官方 WPT getKey、store/index getAllKeys、store EnforceRange 四頁 52/52 子測試通過（/tmp/idb-key-wpt.json）。options dictionary/getAllRecords 等仍待補，不能視為完整 IndexedDB 完成。

### IndexedDB bulk options / IDBRecord

- getAll/getAllKeys 支援 IDBGetAllOptions；Date/array/ArrayBuffer/view/KeyRange 保留 key 語義，普通物件解析 count/direction/query。用 native brand 而非 Symbol.toStringTag；轉換順序及第二個 count 的驗證有本機測試。參考本機 Chromium BSD idb_get_all_options_helper.cc 的分類規則，未複製 C++ 程式碼。
- 新增 getAllRecords 與 branded readonly IDBRecord cached properties；支援 store/index 的四方向、range/count。index unique SQL 選每組最小 primary key，prevunique 僅反轉 index key 排序；key-only 仍不 join records。
- 本機 20 tests／188 assertions 通過（/tmp/idb-options-final.log）。官方 store/index 的 getAll-options/getAllKeys-options/getAllRecords 共六頁 160/160 子測試通過（/tmp/idb-options-wpt.json）。未涵蓋完整 IDL、所有 clone 平台型別與其餘 IndexedDB 缺口。
- 上輪背景完整測試 2879 pass／39 skip／8 fail，632.61 秒；八項單獨重跑各實際執行 1 test 並全過（/tmp/wpt-idb-storage-retry-results.json）。其中兩個新 key-read 測試載入到舊模組（缺 getKey、keyOnly 未實作），是執行期間更新工作樹引起的版本混用；其他六項根因未證實。下次完整 suite 應使用無 hardlink 的固定副本，避免混版；本輪不作全綠證據。

### IndexedDB schema rename

- object store/index name setter 支援升級交易改名；同步維護 handle、schema 名稱及 scope，拒絕同名衝突／刪除物件／非升級或 inactive transaction，字串轉換失敗不修改 metadata。SQL rename 保留 records/index entries。
- 官方測試找出 abort 缺口：新建 store 的 indexNames 未清空。已補成 abort 同步清空新增 store 的索引並標記 deleted，也涵蓋新增後已刪除的 store handle。既有 metadata 保持 identity 並還原 snapshot。
- 本機 13 tests／123 assertions 通過（/tmp/idb-rename-final.log）。官方六頁首輪五頁通過，objectstore rename-abort 的一個 assertion 失敗；修正後該頁重跑全過，合併證據 36/36 子測試（/tmp/idb-rename-wpt.json、/tmp/idb-rename-abort-wpt.json）。不是首輪全綠。

### IndexedDB durability hint

- 支援 transaction 第三參數 durability（default/strict/relaxed）及 readonly durability 屬性，升級交易為 default；字典/enum 轉換錯誤同步拋出，getter 例外保留原物件。SQLite 連線初始化一次明確設定 synchronous=FULL，全部模式採相同保守同步策略，relaxed 不降低保障；不宣稱 relaxed 效能優化。
- 本機 20 tests／195 assertions 通過（/tmp/idb-durability-final.log）；官方 transaction-relaxed-durability.any.html 六項全部通過（/tmp/idb-durability-wpt.json）。不以此證明斷電測試或完整 IndexedDB conformance。
- 固定副本完整 suite /tmp/wpt-idb-schema-full.state.json，runner PID 27545，使用 /data/data/com.termux/files/home/.wpt-idb-schema-1796339260（實體複製、不使用 hardlink）；本階段仍確認存活，涵蓋至 9475181，不含此後修改。

### IndexedDB database enumeration

- 新增 indexedDB.databases() Promise API 與 host-bound RPC。記憶體 coordinator 記錄已提交版本；磁碟用獨立 readonly SQLite 連線讀已提交 metadata，未提交新建/升級不納入。
- 身分以 lossless key bytes 存於 storage_identity table，列舉驗證檔名 hash 並按可信 origin/partition 篩選；忽略非一般檔案及非 hash.sqlite 名稱。檔名不可選路徑。舊實驗檔若尚無身分 metadata，需要以原名稱開啟一次後才可列舉。README 明確說明 hash 檔名不匿名化 DB 內容。
- 本機 25 tests／236 assertions 通過（/tmp/idb-enumeration-final.log），包含 origin/partition 隔離、未提交/abort 版本、刪除、磁碟重開與 lone-surrogate/NUL 名稱。正式 renderer opaque worker Promise 拒絕測試 1/1 通過（/tmp/idb-enumeration-opaque.log）。官方 get-databases.any.html 5/5 子測試通過（/tmp/idb-enumeration-wpt.json）。SharedWorker 及跨程序同 profile 協調仍未完成。

### IndexedDB transaction argument conversion and exception ordering

- transaction(storeNames) 使用 DOMString/sequence union 規則：primitive 轉單一名稱，object 的 iterator 存取一次並逐項轉字串，無 iterator 的 object 走 DOMString。缺少必要參數拒絕，objectStore(name) 同樣只轉字串一次，避免搜尋每個 metadata 時重複執行 getter/toString。
- 區分 enum 轉換與演算法檢查：未知 mode 先 TypeError；合法 enum versionchange 的拒絕排在 closed、empty scope、missing store 之後，與本機 Chromium idb_database.cc 及官方 exception-order 測試一致。
- 本機 16 tests／152 assertions 通過（/tmp/idb-transaction-args.log）。官方十一頁擴測首輪九頁 pass、一頁 exception-order fail、一頁 deadline incomplete；修正 exception-order 後兩頁重跑都 pass（/tmp/idb-transaction-audit-wpt.json、/tmp/idb-transaction-retry-wpt.json）。超時根因未證明，不當作完整首輪全綠。

### Legacy encoder foundation split for review

- 從未提交工作拆出 legacy-encoding.js、WHATWG pinned tables/manifest/LICENSE、可重現產生器與單元測試；renderer 整合測試移至 legacy-encoding-renderer.test.js，待對應流程提交，避免基礎 commit 依賴未提交整合。
- UTF-8 使用內建 TextEncoder/URLSearchParams，ASCII 相容編碼的純 ASCII 不讀表；非 ASCII 按需讀唯讀 fd 的 sorted table，以 binary search 查詢。包含 ISO-2022-JP state、Big5 duplicate pointers、Shift_JIS excluded pointers、GB18030 ranges 和 HTML replacement references。
- 發現並修正 parseDocumentURL 對 authored object 重複字串化，保留 Symbol 拒絕。4 unit tests／24 assertions 通過（/tmp/encoding-foundation.log）；34 tables 的 header/offset/bytes/SHA256 全對上 manifest，總檔案 592164 bytes。既有 814 WPT 組合證據屬 renderer 整合，不冒稱本基礎 commit 單獨支援頁面表單。
- 固定副本完整 suite 已完成：2875 pass／39 skip／14 fail，673.66 秒，/tmp/wpt-idb-schema-full.state.json。開始逐項重跑，尚未認定根因或全綠。

### 固定副本完整測試逐項複驗

- /tmp/wpt-idb-schema-full.log 的十四項失敗全部在相同固定副本逐項重跑成功：十二項見 /tmp/wpt-idb-schema-retry-results.json；兩項動態或跳脫名稱另見 /tmp/wpt-idb-schema-retry-fragment.log、/tmp/wpt-idb-schema-retry-srcdoc.log。每項均實際執行一個測試，不是 filter 後零測試。仍未證明平行失敗根因，不把原輪次改成 pass。
- 下一輪完整測試待排，應包含 10c4d9c、8673bfc、ae63598 及 encoder 基礎，並繼續使用固定無 hardlink 副本。

### 最新範圍提醒（歷史紀錄中的「尚未提交／暴露」以此後記錄為準）

- 1 HTML decoding：實作在工作樹且有 385/385 官方重測證據，整合仍待提交。
- 2 Canvas reset：已提交，offscreen 58/58；原清單其他相關案例待核對。
- 3 Typed OM／5 registered properties：已有多個基礎與整合提交，完整 transform/image、動畫與循環仍未完成。
- 4 Legacy encoding：28f11cb 已提交純 JS encoder、官方 tables/授權與產生器；頁面表單/URL/iframe 整合留在工作樹，尚有 multipart 等缺口。
- 6 XPath／7 ElementInternals：仍待實作。
- IndexedDB：正式 page/dedicated worker IPC、SQLite CRUD/index/cursor、opt-in disk persistence、DOMStringList、bulk options/records、schema rename、durability、database enumeration 與多項官方測試已提交。完整 IDL/clone 平台型別、跨程序協調、SharedWorker 以及剩餘 WPT 仍未完成。
- 以上均不是目標完成宣告，也不是全量 WPT 通過率；不得將單元 assertions、WPT 頁數與 WPT 子測試混算。

### HTML top-level decoding staged independently

- 頂層 HTML response 使用 BOM → HTTP charset → 前 1024 bytes meta prescan → fallback；實際解碼優先 Bun TextDecoder，補 replacement/x-user-defined。selected encoding 傳入 renderer 與 document.characterSet，document encoding WeakMap 抽成共用小模組。
- 純 decoder、document classification 與真實 createBrowser HTTP navigation 共 11 tests／70 assertions 通過。另以 git checkout-index 實體寫出的固定暫存區副本（無 hardlink）測同組，確認不依賴尚未提交 iframe/form/opaque-origin 修改：/tmp/html-decoding-staged-only.log。
- iframe 整合測試已獨立為 html-encoding-renderer.test.js，留待對應程式提交；本階段不冒稱獨立完成那 385 項 iframe 重測。

### Classic worker sloppy/strict evaluation

- worker/importScripts 根據 rewriteClassicScript 的 parsed/strict 結果，同時選擇 SES __sloppyCode__ 與 sloppyGlobalsMode；原本一律 strict 使合法 sloppy 參數名 arguments 失敗。加強測試另發現 strict 未宣告變數賦值仍被 sloppyGlobalsMode 接受，亦已修正 worker 路徑。
- 乾淨副本相同測試修前失敗（SyntaxError／收不到 worker 訊息，/tmp/worker-classic-before.log），修後 1 test／2 assertions 通過（/tmp/worker-classic-staged-after.log）。工作樹 worker/importScripts/transfers 三項 5 assertions 通過，改寫層 22 tests／133 assertions 通過（/tmp/worker-classic-fixed.log、/tmp/worker-rewrite-regression.log）。測試包含明確 strict 語法與 runtime 拒絕、process/Bun 不可見。
- 頁面 compartment 也有 sloppyGlobalsMode:true 路徑；尚需另驗證 strict 頁面是否同樣存在未宣告賦值缺口，不能由此次 worker 修正外推已解決。

### iframe 解碼與載入整合驗證（2026-12-04）

- iframe 沿用 HTML 編碼判定；`data:` 保留原始 MIME charset 與 opaque origin。
- 父頁 `load` 等待隱藏 iframe 及子頁載入，過期導航不再派送舊 load 事件。
- opaque iframe 的 fetch/XHR/WebSocket/subresource 傳遞降權來源，cookie 與跨來源 document 存取受限。
- 暫存區實體副本 `.wpt-iframe-staged-2044`：新增 5/5 測試、34 斷言；既有 iframe/srcdoc/sandbox/lifetime/XML/disconnect 30/30 測試、102 斷言。
- 此提交不包含仍在工作樹中的表單／URL 編碼與 plaintext parser 整合；385 項舊編碼 WPT 的既有記錄不等於這次重新跑完整 WPT。

### URL 舊編碼整合與完整測試追蹤（2026-12-04）

- reflected URL 與 hyperlink query 使用文件編碼；path/fragment 維持 URL 原有 UTF-8 行為，UTF-8 文件沿用原生快速路徑。
- Linux renderer 在 seccomp 前只開啟唯讀索引 fd，資料表仍按需讀取，不預先載入所有映射。
- 暫存區實體副本 `.wpt-url-staged-2057`：encoder/URL 6/6 測試、27 斷言；document base/cache 9/9、41 斷言。
- 前一輪固定副本完整測試 `/tmp/wpt-encoding-staged-full.log`：2875 pass / 39 skip / 12 fail，724.06 秒。12 項在同一固定副本逐項重跑全部通過，每項確實執行一個測試；記錄 `/tmp/wpt-encoding-retry-results.json`。平行失敗根因尚未確認，不能將原完整執行標示為全綠。

### 表單舊編碼整合（2026-12-04）

- 表單依 accept-charset 有效標籤／文件編碼選擇輸出；`_charset_` 和 urlencoded/text/plain/multipart 保持一致。POST action query 使用文件編碼。
- legacy multipart 只編碼文字、名稱與檔名，檔案 bytes 保留原值，參數引號/換行按編碼後 bytes 跳脫。UTF-8 multipart 及 fetch(FormData) 保持 Bun 原生路徑。
- GET 可提交至既有或新插入的同名 iframe，不需要強制 layout。POST 同名 iframe 導航仍待補，不能將所有表單 target 支援標示完成。
- 暫存區實體副本 `.wpt-form-staged-2117`：FormData、legacy encoding、multipart、renderer 共 13/13 測試、111 斷言通過。未重跑 814 項全量編碼 WPT，沿用既有證據並保留此限制。

### POST 同名 iframe 導航（2026-12-04）

- GET/POST 共用具名 iframe 解析；POST 保留父頁、回應載入 iframe，主頁不誤導航。
- IPC host 僅接受同來源 HTTP(S) iframe 的有限 POST body/content-type，不接受任意 headers/method；保留回應 framing 與 redirect 同來源檢查。
- iframe POST 不查 GET cache、不併入 inflight GET/POST，使用 iframe navigation metadata 和可信 Origin。
- 回歸測試在前一階段實體副本失敗（父頁導航，未收到目標 iframe load），修正後通過。暫存區副本 `.wpt-framepost-staged-2131` 共 42/42 測試、231 斷言，包含 network-service、opaque frame 和表單編碼。
- 最新背景完整測試 `.wpt-url-staged-2057`：2884 pass / 39 skip / 11 fail，697.88 秒；正逐項重跑 `/tmp/wpt-url-retry-results.json`，尚未判定平行失敗根因。

### plaintext 解析與串流（2026-12-04）

- HTML plaintext 不解 entity、不解析後續標籤；保留輸入正規化、跨 write CRLF 合併、相鄰 text node 合併與 parser 重用重設。foreign namespace 不套用 HTML plaintext。
- document.write 進入 plaintext 後立即顯示不完整的 `&amp`／`<tag` 字串，不等待關閉文件、不執行其後的 script。
- 新增 5/5 測試、17 斷言；既有 parser-write 測試 1/1、3 斷言。新測試曾確認修正前 split CRLF 與串流延遲缺失。
- `/tmp/wpt-url-retry-results.json` 最新 11 個完整測試失敗已單獨重跑全部通過，每個 log 確認實際執行 1 項；不能據此認定原平行測試全綠或根因已解決。

### XPath 核心與頁面 API 進度（2026-12-04）

- 新增純 JS XPath 1.0 parser/evaluator，沒有產生 executable JS、原生 binding 或外部依賴。支援軸、predicate、函式、集合比較、namespace 與 detached/shadow tree；namespace axis 如 Chromium 回傳空集合。
- 官方 XML fixtures 直接核心評測 1024/1024（子案例，不是全清單新增 1024 頁）；6 項核心回歸測試、104 斷言通過。
- 參考 Blink 手寫 BSD-2-Clause 檔案，版權保留於 lib/xpath/NOTICE；未使用 LGPL IDL 或 generated parser。
- 頁面 API、跨 realm wrapper identity、iterator 同步失效與 resolver error reporting 仍在整合／WPT 驗證，不能將優先項目 6 標記完成。

### XPath 頁面 API 第一階段（2026-12-04）

- 暴露 XPathEvaluator / XPathExpression / XPathResult 與 Document 方法；支援 resolver、型別轉換、snapshot、iterator、節點 wrapper identity。
- iterator 啟用每份文件的同步 mutation version；detached mutation 也使其失效；checked 等非 DOM 狀態不誤失效。未使用 XPath iterator 的文件不建立計數或 observer。
- 首輪 36 頁 WPT：29 頁通過，含 1024 fixture runner；跨 realm 身份兩頁修正後重跑通過，合併證據 31/36。剩餘 5 頁包括 HTML Unicode attribute tokenization、DOMParser XML namespace（三頁）、測試內隱式例外 realm 與 resolver 跨 realm error reporting（兩頁），仍需修正。
- 暫存區實體副本 `.wpt-xpath-api-2209`：13/13 測試、136 斷言（含 MutationObserver 回歸）。首輪檔案 `/tmp/xpath-all-wpt.json`，身份重跑 `/tmp/xpath-identity-wpt.json`。
- 背景完整測試 `.wpt-forms-complete-2142`：2891 pass / 39 skip / 14 fail，750.01 秒；失敗逐項重跑中 `/tmp/wpt-forms-retry-results.json`，不能視為全綠。

### XPath 暴露的通用 HTML/XML parser 缺口（2026-12-04）

- HTML attribute tokenizer 使用 HTML ASCII whitespace／分隔字元，保留 Unicode 屬性名及非 ASCII whitespace，不再將 nonÄsciiAttribute 拆成多個屬性；名稱 NUL 正規化為 U+FFFD。
- DOMParser XML MIME 使用現有 namespace-aware XML tree parser；malformed XML 回傳 detached parsererror，不執行腳本，保留 MIME/UTF-8 metadata 與 inert document factories。HTML MIME 路徑不變。
- `/tmp/xpath-parser-wpt.json` 3/3 頁通過，與首輪／跨 realm 身份修正合併為 34/36 頁；兩頁未過為 evaluator-constructor（測試內隱式 TypeError realm）與 resolver-callback-interface-cross-realm.tentative（跨 realm 錯誤回報）。
- 暫存區實體副本 `.wpt-xpath-parser-2221`：21/21 測試、251 斷言通過，涵蓋 parser、detached Document、XPath wrapper/iterator。DOMParser XMLDocument 品牌與 DTD entity expansion 另待完整 DOMParser WPT 核對，不能宣稱已完整補齊所有 XML parser 功能。
- 前輪完整測試 14 個失敗單獨重跑皆通過，每項 log 確認實際執行 1 個案例；`/tmp/wpt-forms-retry-results.json`。原平行結果仍是 14 fail，根因未確定。

### 成員存取錯誤 realm（2026-12-04）

- 改寫後的非 callable 成員呼叫及 null/undefined 成員讀取，使用頁面內建 TypeError；非 callable 呼叫仍在參數／spread 求值後拋錯。保留作者 getter、Proxy、參數與 iterator 拋出的原始例外，不遍歷 prototype 或改動一般成員讀取的物件。
- 新增本機回歸：修正前 8 項例外身份檢查全部失敗，修正後全過；另測 optional chain 短路、求值順序與 this，2 項測試通過。6 項既有 member／SES boundary 測試通過。
- `/tmp/xpath-member-wpt.json`：evaluator-constructor.html 通過，與前面保留的結果合併為 35/36 頁。這不是 36 頁重新跑過；剩餘 resolver-callback-interface-cross-realm.tentative 仍失敗。
- 普通物件／陣列讀取交錯微測試，每組 3,000 萬次、12 組：修改前中位數 300.85 ms、修改後 287.64 ms（`/tmp/member-realm-bench-long-result.json`）。短版 300 萬次則有反向小差異，因此不宣稱整頁效能提升；未新增成功存取的 WeakMap／prototype 查詢。
- callback 建立 realm 是獨立架構缺口：SES 共享 Object/Proxy 與 literal prototype，無法安全從任意物件（尤其 revoked Proxy）反查來源。Chromium 使用 VM creation-context API；不能靠讀取作者 constructor/prototype 或只包該測試用到的建構子冒充完整支援。
- 固定副本 `.wpt-xpath-parser-2221` 的背景完整測試結束：2907 pass / 39 skip / 14 fail，710.16 秒；本輪不含本節新修改。失敗仍需逐項重跑，不能視為完整測試全綠。

### 已驗證收益合併（2026-12-04）

- 對照原始 results.jsonl，按案例 URL 去重：解碼 385、reset 58、舊編碼表單／URL 814、Typed OM 46、registered properties 12、IndexedDB／DOMStringList 38、XPath 35，共 **1,388 個原本未通過的整頁案例**。
- 沿用本文件固定基準 6,438／39,877，可估算為 7,826／39,877：**16.14% → 19.63%，增加 3.48 個百分點；通過數相對增加 21.56%**。
- 這是保留實作的分階段官方 WPT 證據合併，並非目前版本全清單重跑；已排除撤回後不可沿用的 cssMathValue.tentative.html，不計單元測試或頁內斷言數。
- 原背景輪次停止前另外自然進展至 6,647 通過；此處仍使用固定 6,438，不混用較晚快照。稽核資料 `/tmp/wpt-priority-gain-20261204.json` 保存來源檔案與 SHA-256、URL 聯集、baseline 狀態及排除項。

### IndexedDB object-store 參數與例外順序（2026-12-04）

- createObjectStore/deleteObjectStore 先驗證必要參數並轉換名稱；create 的 dictionary 按 autoIncrement → keyPath 讀取與轉換，keyPath sequence 保存快照，作者 getter/iterator 拋出的例外不替換。
- 區分沒有升級交易的 InvalidStateError 與已有但 inactive 的 TransactionInactiveError；keyPath SyntaxError 優先於重複名稱 ConstraintError。delete 的名稱只轉換一次，不隨 schema 長度重做。
- 新增 3 項測試修正前全敗，修正後與既有 page API 共 19/19 測試、184 斷言通過。正式 WPT create/deleteObjectStore exception-order 兩頁從 3/6 子測試進至 6/6；另外 worker 與一般 API 四頁 36/36，合計六頁 42/42。
- 結果 `/tmp/idb-schema-arguments-before.json`、`/tmp/idb-schema-arguments-after.json`、`/tmp/idb-schema-arguments-extra.json`。這不是整套 IndexedDB conformance 通過。
- `.wpt-xpath-parser-2221` 完整測試的 14 個失敗，逐項在同一固定副本重跑均通過；每個 log 確認實際執行 1 個測試（`/tmp/wpt-xpath-parser-retry-results.json`）。原平行測試仍記 14 fail，不把重跑成功當成已確認競爭根因。

### ElementInternals 前置：HTMLConstructor（2026-12-04）

- 已註冊的 autonomous/customized built-in class 可直接 new，使用定義的 local name／正確 native element class，constructor 只執行一次；createElement/createElementNS 保留並轉換 options.is。
- 每份 definition 使用自己的 construction stack，fresh create 走 author constructor，upgrade 才沿用現有 element；避免巢狀不同類別拿到同一 wrapper。註冊／interface 檢查先於 NewTarget.prototype getter，拒絕重複註冊同一 constructor，保留 Unicode 名稱的 ASCII-only 大寫規則。
- 新增三項本機測試，修正前全部失敗、修正後通過；固定暫存區副本 `.wpt-htmlconstructor-2300` 中 constructor、DOM platform、move、declarative shadow 與文件移轉共 53/53 測試、287 斷言通過。後續 Unicode 名稱補測三項再次全過。
- 官方 HTMLElement-constructor 與 customized-builtins 兩頁共 14/14 子測試通過（`/tmp/htmlconstructor-wpt.json`）。這是優先項目 7 的前置，尚非 ElementInternals 完成。
- 已知後續：跨 realm NewTarget 非物件 prototype fallback 尚缺精確 GetFunctionRealm；host customElements.upgrade 原本為空方法；native upgrade-target flag 的同類 reentry 仍需補測。未以局部測試宣稱整個 Custom Elements 規範已完成。

### IndexedDB index schema 參數（2026-12-04）

- createIndex/deleteIndex 補上必要參數檢查；非 nullable keyPath union 將 null/undefined 轉為字串，sequence 元素按 DOMString 轉換並保存快照。createIndex options 在演算法狀態檢查前依 multiEntry → unique 轉換，保留作者例外身份。
- index 的既有 ConstraintError → SyntaxError 順序保持不變，與 createObjectStore 不同；不把二者合併成錯誤的共通順序。
- 新增測試修正前 1 pass / 2 fail，修正後與 page API、schema 測試共 22/22、226 斷言通過。三頁官方 WPT 修正前後均 26/26 子測試通過（`/tmp/idb-index-arguments-before.json`、`/tmp/idb-index-arguments-after.json`），本區塊不計新增整頁通過數。
- 累積三個 commit 後的完整測試已在固定副本 `.wpt-htmlconstructor-full-2315` 背景啟動；進度 `/tmp/wpt-htmlconstructor-full.state.json`，日誌 `/tmp/wpt-htmlconstructor-full.log`。該副本不含本節及後續未提交修改。

### Typed OM transform 與頁面矩陣（2026-12-04）

- 補上 translate／rotate／scale／skew／perspective／matrix 元件、可變 transform list、parse/reify、維度驗證與 toMatrix；重用既有純 JS 矩陣，內部 backing object 不暴露到頁面。
- DOMMatrix／DOMMatrixReadOnly 採每頁面 wrapper 與捕捉的 intrinsics；轉換參數的作者例外保留，矩陣結果及 toJSON 使用頁面類型。NaN／Infinity 15 組完整係數與 is2D 對照本機 Chromium 一致（`/tmp/matrix-nonfinite-comparison.json`）。
- 新增 8 項測試、201 斷言通過；代表官方 WPT 8 頁中 6 頁完整通過，兩頁各剩一個既有共通缺口：strict readonly 隱式 TypeError realm、CSSMath sum/product 序列化 canonicalization。`/tmp/typed-transform-extra-results.json` 保存代表結果。
- Geometry Interfaces 尚缺 inverse、DOMPoint／transformPoint 等；不把此階段標記為整套 Geometry 或 Typed OM 完成。矩陣與 transform 運算不加入 layout 熱路徑；realm factory 微測新增約 0.07 ms，未據此宣稱整頁效能提升。
- 暫存區實體副本 `.wpt-typed-transform-20261204`：transform、matrix、既有 Typed OM 與 registered-property Typed OM 共 16/16 測試、209 斷言通過；此副本不包含未提交的 ElementInternals。

### ElementInternals 基礎、custom state 與局部失效（2026-12-04）

- 提供 attachInternals、CustomStateSet、預設 ARIA 與 available shadow root；每個元素只能 attach 一次，disabledFeatures 在註冊時讀取並轉換。預設 ARIA 不改寫作者 DOM 屬性，尚未接完整 accessibility tree。
- customElements.upgrade 實際升級既有節點，保留 wrapper identity 與閉合 shadow root 的可見範圍。兩個頁面回歸在舊實體副本全部失敗，修正後通過。
- :state() 接受 CSS identifier 與 escape，狀態名稱大小寫敏感。變動沿既有 invalidation 傳遞到祖先、兄弟、:has、shadow :host 與 nth-child/nth-last-child of 篩選；重複 add/delete 空集合不觸發更新。只有匹配相關 stylesheet dependency 時才擴及相鄰清單，無條件全頁 restyle 未加入。
- relational nth-of 回歸確認修正前移除 descendant state 會留下錯誤排名，修正後正確更新；of token 位置可選記錄，普通 property tokenization 不建立額外位置欄位。
- 官方基礎三頁全過；role 的一頁因 testdriver infrastructure 不足未執行。state 五頁中四頁全過，一頁還缺 CSSOM selector 序列化及 ::part() 接 :state()。證據 `/tmp/internals-base-wpt.json`、`/tmp/internals-state-wpt.json`；不把頁內斷言當成新增整頁。
- FACE 表單整合、完整 AX 與剩餘 custom-element registry 行為尚未完成，不將優先項目 7 標為完成。
- 前一份完整測試 `.wpt-htmlconstructor-full-2315` 結束：2916 pass / 39 skip / 13 fail，720.69 秒；失敗正在同一副本單獨重跑 `/tmp/wpt-htmlconstructor-retry-results.json`，尚未認定平行失敗根因。
- 固定暫存區副本 `.wpt-element-internals-20261204`：Internals／states、constructors、declarative shadow、selector traits/tokenizer、shadow styles、node move 共 **52/52 測試、507 斷言**通過。前輪完整測試 13 個失敗在原固定副本逐項重跑均通過，每個日誌確認實際 1 pass；保留原平行 fail 結果，不宣稱已確認競爭根因。

### Typed OM calculation 字串化與矩陣參數（2026-12-04）

- transform 內的 CSSMath 轉成 CSS calculation tree 後，使用 canonical 單位、穩定運算元排序與同類運算展平；直接 CSSMath.toString() 仍保留原本結構，原值與 values 的順序不修改。純 CSSUnitValue 保留快速路徑，不增加普通 restyle 工作。
- DOMMatrix scale/scaleSelf 省略 y 時重用已轉換的 x，作者 valueOf 只呼叫一次；修正前 a=1/d=2、修正後與桌面 Chromium 的 a=d=1 一致。
- 新增本機回歸及既有相關測試 19/19、260 斷言通過。官方 transform serialization 22/22 子測試（前為21/22），直接 math serialization 25/25；`/tmp/typed-math-transform-after.json`、`/tmp/typed-math-direct-after.json`、桌面對照 `/tmp/typed-math-reference.out`。
- Typed OM iterator 的頁面 Array/prototype 與 readonly 隱式例外 realm 尚待補齊，未把完整 Typed OM 標記完成。
- 固定暫存區副本 `.wpt-typed-math-20261204` 另含 registered-property Typed OM 回歸：20/20 測試、261 斷言通過，與其他未提交表單／shadow 修改隔離。

### CSS shadow parts 與 state selector 序列化（2026-12-04）

- 實作 ::part(name...) 與多層 exportparts 名稱轉接，沿 exposing host 的 tree scope 匹配；支援 :host::part、狀態 suffix、before/after、內外層 normal/important/inline 的 encapsulation 優先序。
- part 規則使用獨立 bucket，只有帶 part 的 shadow 元素追 host 鏈；普通 CSS 不增加全樹搜尋。不能透過 structural/class selector suffix 或 :is/:not 窺探 shadow 內部關係；DOM query 仍不穿透 shadow。
- CSSOM 保留合法 ::part 規則，並正規化 :state/::part 的 identifier 轉義與空白。原本 state-pseudo-class.html 的兩項失敗已全部通過。
- 代表官方七頁 6 pass / 1 fail（`/tmp/shadow-parts-wpt.json`）：multiple-scopes 剩餘 9 個失敗涉及尚未實作的 ::file-selector-button，本階段未列成功。既有 shadow focused 39/39、2326 斷言；最終 suffix 邊界與動態失效 7/7、58 斷言。
- Element.part DOMTokenList、其他尚未渲染 pseudo-element 與 CSS nesting 仍待補，未把整個 shadow DOM 類別宣稱完整。

### Form-associated custom elements：表單引擎與生命週期（2026-12-04）

- ElementInternals 接入既有 form owner、collections、FormData、labels、validation、disabled 與 reset；setFormValue 使用 branded FormData entry list 的快照，不呼叫作者替代的 iterator。ValidityState 與 labels 保持 live identity；失敗的 setValidity 不留下部分更新。
- form/id、fieldset、第一個 legend 及子樹移動使用定向 WeakMap／WeakRef 索引，避免每次 DOM 變動掃描整份文件。直接 new 的第一個 FACE 也初始化；註冊時捕捉 callback，不在每次變動重新查作者屬性。
- reset API 在原生控制項和重入鎖完成後同步執行 callbacks；reset 按鈕先重設控制項、把 callback 放進微任務。owner／disabled 同次變動先整批排入，避免作者重入把通知順序倒置。
- reportValidity 只在 invalid 未取消、host 仍連在原文件時報告；不可聚焦的 anchor 退回可聚焦 host，沿捕捉的 platform focus binding 保留 modal guard 與 focus 樣式失效，不呼叫作者 focus override。跨 realm 借用方法仍使用 internals 所屬文件的 hooks。
- 固定暫存區副本 `.wpt-face-complete-v2-20261204` 的 11 個相關測試檔 **58/58、583 斷言通過**；最後跨 realm reporting 補測與既有 interface **6/6、147 斷言**。新增頁面整合與五種 lifecycle／validation／reset 缺口均有修正前失敗證據。
- 官方 15 頁中 **13 頁通過**（`/tmp/wpt-face-complete-v2.json`）；其餘分別是同源純文字 iframe 沒有 document realm，以及 parser 的 table 非祖先 form owner，均記為獨立通用缺口。未把部分斷言通過算成整頁成功。
- 仍缺完整 accessibility tree、驗證泡泡、delegatesFocus、navigation state restore，以及完整 CE reaction stack 的跨元素重入順序；優先項目 7 尚未宣稱完成。
- 前輪固定副本 `.wpt-element-internals-20261204` 完整測試：2945 pass／39 skip／7 fail，742.38 秒。七個失敗在原副本逐項重跑各有實際 1 pass（`/tmp/wpt-element-internals-retry-results.json`），未認定平行失敗根因，不把原輪改記全綠。
- 最終把 native hooks 延後到首個 FACE 才安裝；普通文件的熱路徑函式 identity 保持不變，connect/disconnect 不分配 rest args。獨立程序驗證延後安裝、只裝一次及保留其他 wrapper；固定副本 `.wpt-face-final-20261204` 六個受影響檔案 **35/35、325 斷言通過**。

### IndexedDB clone 期間的交易狀態（2026-12-04）

- ObjectStore.add／put 與 Cursor.update 在同步 structured serialization 期間，僅把自己的交易暫時標為 inactive；finally 恢復活動狀態，但不復活 getter 主動 abort 的交易，也不誤觸空交易 auto-commit。
- 沿用 Bun clone／serialize；每次寫入不新增 serializer closure。其他交易仍可操作，作者 getter 的原始例外不替換，cursor 不重複 clone。
- 新增本機測試修前 1 pass／5 fail；修後與既有 page API／transaction 測試 **35/35、273 斷言通過**。官方 structured-clone-transaction-state window／worker 兩頁從 0/2 進至 **2/2、6/6 子測試**（`/tmp/idb-clone-state-before.json`、`/tmp/idb-clone-state-after.json`）。
- 對照 Chromium BSD 授權 idb_object_store.cc／idb_transaction.cc 與 IndexedDB clone-a-value 演算法，未移植 C++ 或引入原生元件。必要參數、完整 IDL、平台物件 clone、SharedWorker／ServiceWorker 與跨程序協調仍待補。

### 同源純文字 iframe 的文件存取（2026-12-04）

- 純文字回應原本已有 body，但因不是 markup 而沒有頁面 realm，導致同源 contentDocument 為 null、contentWindow.document 錯報 SecurityError。現在允許純文字文件建立 realm；回應仍以 textContent 放入，不解析 HTML，也不執行或抓取文字中的 script／image／link／style 資源。
- 新增本機 GET／multipart POST 回歸確認修前失敗；修後與 sandbox、XML iframe 共 **19/19、102 斷言通過**（`/tmp/plaintext-frame-after.log`）。
- 官方 ElementInternals-setFormValue.html 從 harness-error 進至 **整頁 55/55 子測試通過**（`/tmp/face-form-value-plaintext-after.json`）；與上一節保留證據合併為 FACE 代表頁 **14/15**，剩 table parser form pointer，並非 15 頁再次全跑。
- 尚未擴大至 scripting-off 的文件 wrapper／一般純文字 contentType metadata；不把此修正當成完整 iframe navigation 或 MIME 支援。

### Typed OM iterable／頁面 Array iterator（2026-12-04）

- CSSNumericArray／CSSUnparsedValue／CSSTransformValue 共用頁面的 Array iterable 方法；iterator 即時讀取索引，forEach 保留起始長度但可看到尚未走訪項目的新值。StylePropertyMap 使用宣告快照；只先保存文字，走到值時才 reify，keys 不建立值物件。
- 頁面 Array facade 的 iterator 委派原生內部 slot／LengthOfArrayLike，只調整結果物件及 entries pair 的 realm；不修改共享 Array.prototype。跨 realm 借用 next、array-valued elements、作者 getter/callback 例外身份均有測試。
- 定向測試 **27/27、355 斷言通過**。官方六頁 **3/6 整頁、37/48 子測試**（`/tmp/typed-iter-after.json`）；目前沒有新增整頁收益證據，不增加上方通過率估計。computed iterable 的三項與 readonly TypeError realm 八項仍保留失敗。
- CPU 微測每輪 1 萬次 × 40 項：entries native 約 14–20 ms、facade 39–45 ms；values native 11–13 ms、facade 18–19 ms。這是結果 realm 正確性的成本，約每次 next 增加 20–65 ns，不宣稱效能優化；沒有把額外處理插入 layout／restyle。
- SES Array literal 的既有共享 prototype、原生非法 receiver 與 readonly 的跨 realm TypeError 邊界仍未完成；保留 SES 對 Function.prototype.constructor 的拒絕，不以允許 host constructor 來取得相容性。

### 已驗證收益更新（2026-12-04）

- 把以上已保留的官方證據加入後，逐 URL／query 去重並串流核對原始 baseline，共 **1,434 個原本未通過的整頁案例**，比上一份 1,388 再增加 46，無撤回。
- 固定基準仍為 6,438／39,877；合併估算 **7,872／39,877，16.14% → 19.74%，增加 3.60 個百分點，通過頁數相對增加 22.27%**。
- 分項：解碼 385、reset 58、舊編碼表單／URL 814、Typed OM 52、registered properties 12、IndexedDB 49、XPath 35、ElementInternals／constructors 23、shadow parts 6。這些分類按 URL 去重後互不重複。
- 只接受 done、harness status 0、classification pass 且所有子測試成功的原始報告；Typed OM 摘要另找原始 case 報告驗證，不把摘要當證據。FACE 固定副本刻意排除純文字 iframe 修正，該頁由包含正式修正的報告覆蓋，優先序依實作版本而非單看時間戳。
- 新稽核檔 `/tmp/wpt-priority-gain-20261204-update-0940.json` 保留來源雜湊、前後聯集及排除理由，未覆寫舊稽核；iterator 修正未提供新增整頁證據，因此不另加頁數。
- 這仍是分階段官方證據合併，不是目前版本全清單重跑，也無法扣除尚未重測區域可能的迴歸。完整本機測試在固定副本背景執行，新一輪排隊等待前輪結束，避免兩輪互搶資源。

### 完整測試的 33 項失敗逐一核對（2026-12-04）

- 固定副本 `.wpt-face-final-20261204` 的原始完整輪次為 **2961 pass／39 skip／33 fail**，3033 tests、529 files、859.01 秒；保留 `/tmp/wpt-face-full.log`，不改記成全綠。
- 依使用者要求先中斷另一輪 `.wpt-typed-iter-full-20261204`，保留 log 與 interrupted 狀態；其他 agent 也停止測試，避免影響單獨重跑。
- 33 項在**發生失敗的原副本**逐項、各自新程序執行，沒有改程式／斷言或放寬期限；每次實際執行 1 test，全部 **33/33 pass，合計 72.08 秒**。逐項名稱、檔案、耗時及 log 位於 `/tmp/wpt-face-retry-results.json`，清單 `/tmp/wpt-face-retry-cases.json`。
- 原失敗有 23 項 timeout、10 項斷言／啟動錯誤。範圍包含 CSS／selector／局部繪製、QML、媒體／圖片、DOM／FACE、拖曳／選取、CDP／截圖／下載及效能時間軸。單跑通過不能證明全部只是競爭，也不能排除順序依賴。
- 已定位的測試脆弱條件：performance timeline 要求第一支 script 在 100ms 內；MP3 尾段固定 300ms 後送出，但檢查前需多次 IPC；QML 測試可能錯過 100–400ms 的暫態狀態。Document 測試失敗發生在 compositor 啟動握手，尚未執行 Document 斷言。此處未修改這些正式邏輯或放寬測試。
- MSE 原斷言「等 1 秒仍必須停在 0」與 `29c3a5d` 已加入的 750ms 音訊啟動等待後影片繼續播放政策衝突；應以實際播放事件驗證，而不是恢復無限等待音訊。
- 字幕另找到正常播放一次跨過整段 cue 時漏掉 enter／exit／pauseOnExit 的真缺口，已用可控時間重現；修復及獨立驗證另外記錄。影片像素差異原本被 SES 下 AssertionError 的第二個例外蓋掉，尚無足夠證據判定原因，先補失敗診斷，不放寬像素相等要求。
- 以上是本機 suite 的調查，不增加官方 WPT 整頁通過數。

### 失敗調查後的媒體修復與測試校正（2026-12-04）

- `5e556e3` 修復正常播放跨過整段 cue 的 enter／exit／cuechange／pauseOnExit；補上最後 tick 與 ended 同一 task，以及音訊 PCM 結束早於容器 duration 的尾段情況。seek 不補發跨過的字幕，新增 cue 也不追補過去事件；瞬間 cue 和同時間編輯不會重複送事件。
- 維持 from/until 快路徑；只有跨過邊界才二分搜尋這次區間。單純補送 missed-cue 事件、目前顯示字幕未變時，不呼叫 captionsChanged。對照 Chromium BSD 授權 cue_timeline.cc 的 missed-cue 處理，沒有引入依賴。
- 修前可控時間測試 2 pass／3 fail，另有同時間修改與 ended／duration-tail 的獨立失敗證據；最終 12 項新測試及 9 項 WebVTT 測試通過。證據 `/tmp/text-track-timeline-before.log`、`/tmp/text-track-ended-before.log`、`/tmp/text-track-ended-tail-before.log`、`/tmp/wpt-failure-review-check-tracks.log`。
- MSE 測試改為在 playing／首次正進度 timeupdate 事件內捕捉狀態，確定音訊只 append 一次 ftyp 前綴、來源仍 open 時影片照樣前進，不要求短片在多次 IPC 後仍未 ended。正式版的短暫等待、無音訊繼續播放與遲到音訊接續政策沒有改變。
- 驗證時發現既有 SourceBuffer 對沒有時間線的非空 append 提供 0.001 秒估計範圍，所以 buffered.length 不能當作是否取得可解碼音訊的證據。沒有把該估計值寫死在測試；這個 buffered API 缺口另外保留，未在此修改。
- 影片像素比較仍要求完整 buffer 精確相等；改用 Bun.deepEquals，只有失敗時才掃描差異並回報 label／alpha／尺寸／首個位置和值。故意翻轉一個 byte，已確認輸出原始差異而不是被 SES 的 AssertionError 二次錯誤蓋掉（`/tmp/wpt-raster-diagnostic-verification.json`）。先前平行像素差異的根因仍未確定。
- 僅含本次修改的實體副本 `.wpt-failure-review-20261204` 串行驗證共 **32/32**：raster 2、timeline／ended／WebVTT 21、頁面 MSE／字幕 3、音效失敗及遲到音訊 fallback 6。結果 `/tmp/wpt-failure-review-check-results.json`、`/tmp/wpt-failure-review-final-results.json`；前者保留首次新測試錯誤假設 buffered.length=0 的失敗紀錄，最終三項頁面驗證以後者為準。

### IndexedDB 必要參數與 WebIDL 順序（2026-12-04）

- ObjectStore add／put／get／delete／index／getKey、Index get／getKey、Cursor update／continuePrimaryKey 區分省略參數與明確傳入 undefined；依 brand → 必要參數 → conversion → IDB 演算法處理。advance 在作者數值轉換前檢查 receiver，正常呼叫不增加重複 WeakMap 查詢。
- Index get／getKey 的 function.length 修為 1。新增 6 項回歸修前 0/6、修後 6/6；最終 5 檔共 **34/34、331 斷言**（`/tmp/idb-required-final-local.log`、`/tmp/idb-required-final-related.log`）。
- 僅含此批修改的固定副本 `.wpt-idb-required-final-20261204` 官方 window／worker 共 **14/16 整頁通過**（`/tmp/idb-required-final-official.json`）。兩頁各剩一項 cursor advance 的 inactive／deleted 順序錯誤，保留為下一項缺口，未宣稱本批全部通過。
- 前一階段完整本機 suite 固定副本 `22e9162`：**3019 pass／39 skip／2 fail，3060 tests／534 files，617.66 秒**，使用 `--parallel=4`。兩個失敗於原副本各自重跑皆通過，保留原始失敗結果；QML fixture 的第二階段由固定 600ms timer 啟動，有競爭，fragment 的跨通道 frame 通知仍需更多診斷。證據 `/tmp/wpt-failure-review-full.log`、`/tmp/wpt-post-full-checks.results.json`。

### Registered properties 字型相對單位循環（2026-12-04）

- 將 font-size 納入 registered-property 的相依堆疊；em/ex/ch 與根元素 rem 可回到 font-size，循環中的 native declaration 視為 unset，registered value 回 initial/inherited 規則。無 registry 的一般路徑不變；viewport 與子元素 rem 不求本元素字型，其他字型 context 仍延後到需要時才建立。
- 只替換本次 cascade 的 winner 記錄，不改作者 CSSOM 或共用 declaration cache。補上 font shorthand、跨 custom alias、fallback、root rem、移除循環後重新計算等本機回歸。
- 最終 9 個相關檔案合併證據 **34/34、492 斷言**。首次放同一程序會在 host-mode 字型測試後污染 global Request，另外三檔初始化失敗；三檔分別在新程序重跑均通過，保留失敗紀錄而不改生產網路層（`/tmp/font-cycles-final-related.log`、`/tmp/font-cycles-final-isolated.json`）。
- 官方 unit-cycles.html **6/27 → 19/27**；var-reference-unit-cycles 2/2、non-computed-unit-cycles 8/8（`/tmp/property-font-cycles-after.json`）。餘下八項為七個 lh／line-height 缺口及一個 ch 浮點序列化差異；不把部分成功算成整頁收益。cap/ic 等字型 metrics、完整本元素 font-family/weight context 與動畫仍未完成。

### IndexedDB cursor 例外優先序（2026-12-04）

- Cursor 操作依 transaction active → readonly（寫入）→ source deleted → position → key-only 檢查；store／index 的演算法保留其不同的原有順序。continuePrimaryKey 在 source／direction 驗證後才檢查 position，再轉換 key；不重複查 source 或 clone 作者值。
- 對照 Chromium BSD 授權 idb_cursor.cc。四項本機回歸修前 2 pass／2 fail，修後與必要參數、clone、page API、交易生命週期和排程共 **44/44、389 斷言通過**，固定副本 `.idb-cursor-order-20261204` 只含這批修改。
- 官方 idbcursor-advance-exception-order 的 window／worker 從各 2/3 子測試進至 **2/2 整頁、6/6 子測試**。與前一批 14/16 保留證據合併為 16/16，未重跑已成功的十四頁。證據 `/tmp/idb-cursor-order-before.log`、`/tmp/idb-cursor-order-fixed-tests.log`、`/tmp/idb-cursor-order-official.json`。
- 以上未重新稽核整體 WPT 去重收益，故不直接增加上方通過率估計；完整 IndexedDB IDL、平台物件 clone 與其他既有缺口仍待完成。

### 原生 Android 完整驗證與編碼沙箱修復（2026-12-04）

- 固定副本 `0238eff` 從既有 jsgotty session 在 Termux 原生端啟動，Bun 1.4.6 `eaeb8564c`、platform=android、4 workers；完整 suite **3032 pass／39 skip／5 fail，3076 tests／537 files，379.43 秒**。原始記錄 `../wpt-run/cursor-full-0238eff/full.log` 與 `state.json`，並非 PRoot 輪次。
- 五項失敗都是 renderer 在 seccomp 後才嘗試開啟 encoding-indexes/indexes.bin，收到 EPERM。原準備條件只包含 linux，與 seccomp 已支援 android 的平台範圍不一致；這是實際初始化缺口，未歸因於平行測試競爭。
- Android 現在與 Linux 一樣，先打開固定內部索引檔的唯讀 descriptor，再安裝 seccomp；索引內容與各編碼表仍延後到首次非 ASCII 轉碼才讀，不新增啟動時整表載入、不放寬 syscall 白名單。
- 只含此修復的固定副本 `.wpt-encoding-sandbox-0238eff` 在同一原生環境驗證 **15/15、195 斷言**（表單／encoder／seccomp 11 項，另兩個 renderer 檔案 4 項）。原完整輪次失敗的五項均已成功；新增明確斷言 renderer 的 seccomp 確實啟用，避免以關閉沙箱掩蓋問題。證據 `../wpt-run/cursor-full-0238eff/encoding-after.log`、`encoding-related.log`；後者使用 package test 指令平行跑兩檔，未與其他測試同時執行。
- 保留完整輪次的五個原始失敗，不改記成全部通過；本次未重新跑整個官方編碼目錄，不另增加 WPT 整頁收益估計。

### Computed StylePropertyMap 與 CSSOM 動態索引（2026-12-04）

- computedStyleMap 直接取得 computed style，保留百分比長度，不再透過 getComputedStyle 讀 used geometry；size／keys 不建立 Typed 值或觸發 layout。320 與 1920 寬度的回歸都驗證零次 layout，隨後讀一般 CSSOM width 才進行一次 layout 並取得正確 px。
- 列舉包含繼承、註冊與有效空 token stream 的 custom properties，排除缺少／無效值；computed keys 依 normal → vendor → custom、UTF-16 code unit 順序排列，inline map 保留作者順序。iterator 的值仍是開始遍歷時的快照，新讀取反映樣式、註冊、detach／reattach。
- getComputedStyle 增加 live 唯讀數字索引及頁面 realm iterator；名稱快取以 immutable custom Map identity 為鍵。普通 named getter 保留既有 lazy 快路徑；item 先完成 WebIDL 數值轉換再讀名稱，避免作者 valueOf 修改文件時看到舊集合。非 canonical 數字字串仍可作 JS expando。
- 修復既有 -webkit-text-fill／stroke 的 CSS-wide field mapping 與 shorthand 驗證，讓已列舉／可繪製的屬性也能通過 feature query、initial／inherit／all reset。
- Typed transform 重用既有解析 operations，保留已支援函式的次序、百分比、computed 字型單位與 3D z／axis；普通 CSSOM 仍回 used matrix。repaint whitelist 接納純 metadata，既有局部 repaint 回歸保持通過，不把讀值改為強制 layout。
- 最終相關 **116/116、490 斷言**（`/tmp/typed-transform-after.log`）；早期七項 computed／index、兩項 prefixed、最後三項 transform／item 均保留修前失敗證據，檔案為 `/tmp/typed-computed-final-before.log`、`/tmp/typed-prefixed-before.log`、`/tmp/typed-transform-before.log`。
- 最後對照 Chromium 的 indexed getter，修正超出 live collection 的索引仍須沿 prototype 查找；支援中的索引維持優先且唯讀，item 仍只回 collection。新增回歸先失敗，修後索引／lazy accessor **9/9**（`/tmp/typed-index-prototype-{before,after}.log`），沒有修改共享 prototype。
- 官方 computed map 目錄的 11 個 testharness 頁合併 **11/11 通過**（`/tmp/typed-computed-final-official.json` 原10/11，加 `/tmp/typed-computed-final-prefixed.json` 的剩餘一頁）；兩個 crashtest 未執行、未列成功。
- 另五個 transform 官方頁 **3 pass／2 fail**（`/tmp/typed-transform-official-final.json`）。兩個失敗頁另與 0238eff 比較：transform property 6/33 → 7/33、computed interpolation 0/82 → 2/82，無已成功子項倒退（`/tmp/typed-transform-official-before.json`）。matrix3d／perspective／skew 等原 renderer parser 缺口、型別拒絕與完整插值仍待處理，不宣稱整個 Typed OM 完成。

### HTML parser 的 form-element pointer（2026-12-04）

- table 內的 form 元素保留在 table 並立即離開 open-elements stack，但 parser pointer 持續保留到適用的結束標籤；native controls 可關聯這個非祖先 form，FACE 仍依正常祖先／form 屬性規則。忽略巢狀 form 時先吃完完整屬性，避免引號內的 `>` 被當成文字。
- 維護 incremental parsing、fragment 祖先、template 與 foreign-content 邊界。關聯在 attributes／insertion 前建立，因此 radio checked 分組能立即看到正確 owner；移動 control／form 到不同樹或設定 form 屬性永久解除 parser 關聯，整個共同祖先一起移動則保留，clone 不複製私有 owner。
- 私有 owner 使用 WeakMap／WeakRef，只有實際產生非祖先關聯後才安裝 lifecycle hooks；不加文件掃描，一般 controls 不建立關聯記錄。
- 固定副本 `.wpt-parser-form-20261204-0238eff`：新增 **13/13**，相鄰 **65/65**（含原十二項新測試），renderer FACE **9/9**。首輪原四項回歸 1 pass／3 fail，實作後十二項首跑發現 native input 舊 wrapper 導致 pending 未清，修正後全過。證據 `/tmp/buninu-parser-form-before.log`、`-after-v1.log`、`-subtree-before.log`、`-nearby.log`、`-page-nearby.log`；subtree-before 是最後新增祖先移動反例的檔名，實際結果為通過。
- 官方相同十一頁 **4/11 → 8/11**，子項 **118/190 → 122/190**（`/tmp/buninu-parser-form-official-{before,after-v1}.json`）。table_2 修前後都失敗但首個斷言不同：table 內 script 被 foster-parenting 提前 return，腳本文字遺失且未執行；手動移除 form 與 incremental 回歸正常，這個既有 parser 缺口另拆修復。
- 其餘 template scope、input clone 狀態的官方失敗保留；尚未完成全部 FACE／HTML parser 相容性，也未把四頁直接加進尚未重新去重稽核的整體收益。

### 第三次提交後的原生完整驗證（2026-12-04，a711622）

- 固定實體副本 `.wpt-parser-full-a711622`，Termux 原生 Android Bun 1.4.6 `eaeb8564c`、4 workers：**3061 pass／39 skip／2 fail，3102 tests／540 files，399.73 秒**。`../wpt-run/parser-full-a711622/full.log` 與 `state.json` 保留原始結果。首次啟動與副本複製尾段重疊，已中止並保留 interrupted-snapshot-race 記錄；逐檔比對 2538 個 tracked files 完全一致且非 hardlink 後，才啟動此完整輪次。
- 唯二失敗是 host／SES 共用的 computed-style-connectivity 舊斷言：要求連接前後全部 Object.keys 相同，以及新增 custom property 後全部 item 名稱不變。這與本批 live numeric indexes／custom enumeration 的正確行為衝突，不是時限或競爭問題。
- fixture 保留具名 accessor 集合及標準屬性名稱穩定的斷言，另明確檢查連接時出現數字索引、custom 名稱會增加，detach 後索引消失。對照 Chromium CSSComputedStyleDeclaration::length/item 的行為；正式實作未改，也未放寬 style 值、detach、reattach 或零 layout 斷言。
- 僅此 fixture 調整的固定 worktree `.wpt-connectivity-a711622`，同一原生 Termux 執行 connectivity／indexes／lazy accessor **11/11、37 斷言，2.64 秒**（`connectivity-after.log`、`connectivity.state.json`）。兩項原失敗都通過，完整輪次仍記為原始 2 fail，不冒稱重新全跑成功。

### lh／rlh 行高單位與 registered property 循環（2026-12-04）

- 一般長度的 lh 用本元素最終 line-height，rlh 用根元素；font-size／line-height 的 lh 用父元素，根元素這兩項的 lh／rlh 用初始字型 metrics。先算字型與行高，再算其他長度，保留混合 lh/em/% 計算及 inherited unitless factor 語意。
- registered lh 同時追蹤 font-size／line-height 相依，根 rlh 同樣偵測循環；失效的 native declaration 只改本次 cascade 記錄。根行高變更會傳到明確覆寫字型／行高的後代、pseudo 及 deferred hidden styles。
- normal 行高沿用 renderer 既有 fontMetrics；只有實際解析 lh／rlh 才求值，當次 compute/query generation 的 lazy WeakMap 避免重複建立字型 snapshot。字型完成／定義移除沿用既有 metrics invalidation；未使用這些單位的路徑不建立該快取或呼叫額外 metrics。
- CSSOM 共用 LENGTH_REGEXP 同步接受 lh／rlh 及不分大小寫的長度單位，避免 style.fontSize／lineHeight／padding setter 拒絕樣式計算器已支援的值。沒有混入 font-size:0、FontFace 或 pseudo getComputedStyle 修正。
- 固定副本 `.lh-rlh-20261204`：前十四項新回歸 **0/14 → 14/14**，CSSOM setter 另有 **0/1 → 1/1**；最終單元 **15/15、184 斷言**，renderer **2/2**。實際 root setter 後幾何寬度 800→1600→1640；字型完成／移除後 geometry 與完整 pixels 均與 fresh render 一致。證據 `/tmp/lh-rlh-before.log`、`-cssom-before.log`、`-cssom-after.log`、`-renderer-final.log`。
- 相關小組 119 項通過；另兩檔因既有同程序 global Request 污染初始化失敗，分別重跑 5/5、1/1；hidden lazy 4/4、integration 6/6。最早一輪遭 SIGTERM 中止未當成功，也未把初始化錯誤歸因於本功能。正式 HEAD 與本次 patch 合併後，獨立副本的行高／computed Typed OM／registered Typed OM 交叉檢查 **22/22、192 斷言**（`/tmp/lh-rlh-typed-merged.log`）。
- 官方九頁 **6/9 整頁、48/51 子項**；unit-cycles **19/27 → 26/27**，root lh／rlh **8/8**（`/tmp/lh-rlh-official-final.json`）。餘三項：registered ch 與一般 CSSOM 序列化精度不同、FontFace 尚未暴露、document.fonts 尚未暴露；未修改官方預期，也未對 computed storage 提早取整來掩蓋精度差異。

### Typed OM 圖片型別與 URL 基準（2026-12-04）

- CSSImageValue 為不可直接建構的 opaque 型別；已支援 URL／gradient reification、跨 image property 傳遞、列表 append 與 -webkit-mask-image 別名。none、pending var、自訂屬性及 shorthand 保留原本型別；建立／讀值不下載或解碼圖片。
- 圖片私有狀態記錄原始 URL 基準；跨文件／Typed OM realm／base 變更後轉交值時保留來源 URL，不採信作者覆寫的 toString。空 URL 與 fragment 沿用原有本地語意。API 路徑才處理，不加入一般 style/layout/paint 迴圈。
- 固定實體副本 `.wpt-image-20261204` 本機新回歸 **0/8 → 8/8**，相關測試 **26/26** 與獨立程序 core **7/7**；包含不額外 fetch、URL base、跨 realm、失敗 append 原子性、prototype 無 host globals 外洩。證據 `/tmp/typed-image-before.log`、`-after.log`、`-related.log`。
- 官方六頁 **0/6 → 4/6 整頁通過**，子項淨增 6、已通過子項零退步（`/tmp/typed-image-official-delta.json`）。normalize-image、cssImageValue serialization、background-image、mask-image 全過；list-style-image 與 border-image-source 仍各 **26/33**，屬原有 CSS property 支援缺口，沒有為提高數字假稱支援。gradient 依 WPT 的型別要求實作，未宣稱與 Chromium 目前內部 reification 完全相同。
- 尚未將本節結果加入全局去重後收益數字，也未標記整個 Typed OM 完成。

### 註冊值 CSSOM 數字精度（2026-12-04）

- 註冊數值只在 getComputedStyle 的自訂屬性讀值邊界，使用 Chromium CSSNumericLiteralValue 的六位有效數字／half-even 格式；一般與 universal 自訂屬性仍保留 token 字串。內部 computed map、var() 算式、幾何與 Typed OM 不取整。
- 精確轉換用內建 DataView／BigInt；按 immutable custom map、registration 與原文快取，重複讀值不再轉換。整數有快速路徑，普通 style/layout 不使用此 formatter。
- 固定副本 `.cssom-custom-precision-20261204`，修前頁面 **0/2 → 2/2**；新增 **6/6、67 斷言**、相關 **51/51、384 斷言**。涵蓋繼承、var alias、幾何精度、Typed OM、註冊替換及 detach。`/tmp/cssom-precision-before.log`、`-after-core.log`、`-after-page.log`、`-related-*.log`。
- 官方 unit-cycles **27/27 全過**；另三頁 **29/29、65/75、15/16**，最後兩頁的 11 個既存失敗已與未改基線逐項比對一致，沒有新增退步。`/tmp/cssom-precision-official.json`、`-official-baseline.json`。
- `/usr/local/bin/chromium-headless-shell` 156 對照確認 e+06/e-07、最小 subnormal 與 half-even 格式。極大註冊值 Chromium 會 clamp 到 float32 max；本引擎既有 double range 差異本批沒有混改，也未宣稱該項等價。
- 同條件重複 CSSOM 讀值中位 **1.410µs → 1.455µs**；精確 formatter 暖機 **1.177µs**、首次 **0.19–0.35ms**，toPrecision 約 **0.252µs** 但 midpoint 語意不同。冷首輪 JIT 波動大，不作加速宣稱。`/tmp/cssom-precision-bench-baseline.json`、`-bench-final.json`。

### 三次提交後完整測試與失敗核對（2026-12-04，330b44c）

- 固定實體 worktree `.wpt-image-full-20261204`，複製完成後才從 Termux 原生 Android Bun 啟動四 workers。**3086 pass／39 skip／2 fail，3127 tests／543 files，374.62 秒**；`../wpt-run/image-full-330b44c/full.log`、`state.json`。
- 兩項單獨重跑都仍失敗（`retry.json`），不歸因於平行競爭。sizing 測試沿用「1lh 不支援」的舊斷言，已移入 ex/lh/rlh 正向支援檢查；同原生環境定點修前 **0/1 → 1/1、1332 斷言**（`fixed-sizing.log`），沒有改變 sizing production 行為。
- audio GC 案例仍在追查：診斷確認 sources/tails 集合已清空，未連接與未播放物件可回收，但實際播放後 filter/gain 仍被保留。尚未證明根因，不放寬斷言或把該項改記通過。原始完整結果保留 2 fail。

### 表格內 raw-text／template 解析（2026-12-04）

- HTML table/tbody/thead/tfoot/tr 的 script、style 與 template 使用既有 raw-text／template 路徑，不走會提早 return 的一般 foster-parenting 分支；colgroup 保留 template，但遇 script/style 先結束 colgroup 再於 table 處理。限制為 HTML namespace，SVG 不受影響。
- 實際頁面確認 scripts 依序且只執行一次、樣式生效；template 內 inline/external scripts 既不執行也不下載。表格腳本移除 form 後，後續 controls 不再錯認該 form。未放寬 inert parser 的執行權限。
- `.wpt-table-330b44c` 最終新測試 **8/8** 通過（`/tmp/parser-next-local-after.log` 中的兩個 table 檔；同輪另一個 input clone failure 另批修正）。原始修前 1/8、修後 7/8 的 log 保留：`/tmp/parser-table-before-330b44c.log`、`-after-330b44c.log`。
- 原 negative-control 另發現既存 scope 缺口：外層 div 包 table，而 table 內被搬出的 div 的 end tag 會錯關外層 div，遺失後續 row。此錯誤修前後都存在，最終 control 改成 table 直接在 body，驗證本批不影響一般 foster parenting；原問題仍待修，詳 `/tmp/parser-table-existing-scope-gap.txt`，未把它算已完成。
- 官方五頁 **3/5 → 4/5 整頁通過，14/21 → 16/21 子項**，無既有 pass 倒退；表格 form 移除案例已全過。template clearing-stack 頁仍 1/6，屬其他 scope 邊界。完整 before/after 與逐項差異在 `/tmp/parser-next-official-{before,after,delta}.json`（另外包含下一批 input clone 頁，不能混計本批收益）。

### input clone 的 checkedness 與 indeterminate（2026-12-04）

- 原生 clone 步驟複製 checked slot 與 indeterminate，保留 null（未修改）和 dirty true/false 的區別；不呼叫 setter，避免複製時影響來源 radio group。radio adapter 另複製其獨立 dirty WeakSet 狀態，不能只憑非 null slot 推斷曾被作者修改。
- 本機三項新回歸修前 **0/3**；只補 slot 時為 2/3，指出 radio adapter 遺漏；補齊後新測試加既有 element clone／radio group／form reset 共 **18/18、287 斷言**。涵蓋全部 input types、屬性後續變更、獨立來源與 clone、深複製及 form reset。`/tmp/input-clone-before-330b44c.log`、`/tmp/parser-next-local-after.log`、`/tmp/input-clone-after-330b44c.log`。
- 官方 cloning-steps.html **2/68 → 68/68 整頁通過**，沒有修改官方案例；`/tmp/parser-next-official-delta.json`。其他五個表格頁的收益在前節分開記錄。


### 三次提交後原生完整驗證（2026-12-04，34deee3）

- 固定實體 worktree `.wpt-forms-full-20261204`，完整複製完成後才啟動；原生 Termux Android Bun 1.4.6 `eaeb8564c`，四 workers：**3105 pass／39 skip／0 fail，3144 tests／548 files，118301 斷言，296.36 秒**。證據 `../wpt-run/forms-full-34deee3/full.log`、`state.json`；沒有把前輪失敗改記成功。
- 此輪未修改音訊程式，先前 filter GC 案例也通過，說明原生失敗並非穩定重現。額外最小對照已排除 ended timer 與普通 EventTarget／弱圖結構；default JIT 播放後 source 可回收、filter/gain 留存，`BUN_JSC_useJIT=0` 同案例三者皆可回收。
- JSC debug heap snapshot 明確標出 filter 與 render pull 的 node lexical scope 由 `JITWorkList` 保留；這為 runtime 編譯暫時持有提供直接證據，不以斷開合法音訊連線或放寬斷言掩蓋。診斷在 `../wpt-run/image-full-330b44c/audio-retainer-debug-played.json`、`audio-retainer-minimal-audio-inline-{default,jitless}.json`。原本 GC 測試與 production 保持不變。

### Typed OM matrix component 維度（2026-12-04）

- CSSMatrixComponent 序列化依 component 自己的 is2D，不能誤用其 matrix 的維度；toMatrix 只有在 component 要求 2D、底層為 3D 時才投影，其餘保留原 matrix 的 dimension history，並回傳獨立副本。對照 Chromium BSD 的 css_matrix_component.cc 與 dom_matrix.cc，未移植 C++。
- 只修改 Typed OM 兩個 helper，沒有增加一般 CSS restyle/layout/paint 的工作。新測試驗證 is2D 交叉組合、toggle、底層矩陣變動與替換、clone 隔離、失敗 setter 不變動及 styleMap round-trip。
- 固定實體副本 `.wpt-matrix-component-20261204`，PRoot 正確性驗證：新回歸 **0/4 → 4/4、25 斷言**，相關五檔 **22/22、285 斷言**。官方五頁修前後皆 **5/5、39/39 子項**，無既有成功倒退，也沒有新增 WPT 整頁收益；現有官方案例沒有涵蓋本次維度交叉。記錄 `/tmp/matrix-component-validation-20261204.json` 及 `/tmp/matrix-component-{before,after,related}.log`。不以此聲稱原生效能提升。


### Canvas element reset 補驗（2026-12-04）

- 針對先前尚未核對的一般 element/reset 29 頁，在固定副本 `34deee3` 以原生 Termux、兩個 WPT worker 驗證 **29/29 整頁通過**，不用修改 production。合併既有 offscreen 58/58 證據，一般 reset 行為已有兩條路徑的驗證；不能把 layers 或其他實驗性 Canvas API 也標為完成。
- 結果 `../wpt-run/canvas-element-reset-34deee3/results.json`、`run.log`、`state.json`。第一次 runner 因 native `/tmp` 與 PRoot `/tmp` 不同而在讀 manifest 前退出，保留 `manifest-path-error-*`；將 manifest/cases 實體複製至共用目錄並以明確參數指定後，才取得本節結果。未把該啟動錯誤計為案例失敗或成功。

### FontFace 與 document.fonts 實際載入（2026-12-04）

- 新增 FontFace、FontFaceSet、FontFaceSetLoadEvent，URL／buffer 走現有 CanvasKit 字型解碼及文件擁有的 provider。支援核心 descriptor、集合增刪／matching、load／check／ready、載入事件、載入後 metrics/版面失效；跨文件使用時沿原資源所有者的 fetch 權限傳遞有界 bytes，不分享可釋放的 WASM pointer。
- URL 維持既有 CORS fetch，串流超過 32 MiB 即取消；buffer 先做 brand／長度驗證並複製，拒絕 shared/detached。公開方法與 iterator 結果使用頁面 realm；真正 SES 頁面的 constructor-chain 探測無法取得 Bun/process。弱引用避免未使用 FontFace 強留整個頁面，document dispose 取消已觀察的 pending load。
- CSS 字型刷新沿用現有 extraction/cache，與完整 style/layout 共用 helper；size/has/iterator/forEach/add/delete 不重排，ready／完成事件才在需要時更新幾何。以既有 mutation records、CSSOM dirty 與 viewport/baseURL 做惰性 checkpoint；普通頁面不建立 API listeners/script-face registry，不新增像素複製。
- 保留 live script Set iterator，CSS prefix 只在定義版本改變時更新；forEach callback 中 add/delete/reinsert/clear 依 live set 行為。集合不讀作者替換的 values/entries/next 來完成內部 traversal。
- 固定副本 `.wpt-font-loading-20261204-c19f2e6`：最初真 renderer **0/3 → 3/3**，官方 **0/15 頁、1/25 子項 → 15/15 頁、25/25 子項**；最後 frozen follow-up API **16/16、161 斷言**、renderer **5/5、11 斷言**、相鄰 **27/27、632 斷言**、官方仍 **15/15**。`/tmp/font-loading-final-followup.json` 列完整證據和檔案雜湊。
- live traversal、全 layout prepare、函式原型各自做單項回退負控制，分別出現 3／1／1 失敗；這些是明確 counterfactual，不是逐 byte 還原第一草稿。函式原型回退仍被 SES 擋住 host Function，失敗為 realm identity，沒有宣稱發現可利用逃逸。`/tmp/font-loading-negative-controls.json`。
- 合併正式 `e7d9506` 後，原生 Termux 五個測試檔 **33/33、267 斷言**，包含新 API/renderer、registered serialization、font metrics 與 cycles。只補跑先前兩個未通過的 lh-unit-003／rlh-invalidation 官方頁，現在 **2/2 全過**；既有 unit-cycles 27/27 證據保留，不重跑已成功頁。`../wpt-run/font-merged-e7d9506/state.json`、各檔 `.log`、`results.json`。
- 仍缺 CSSRule 與 FontFace descriptor 的完整雙向同步及 stylesheet 重寫後身份、完整 metrics overrides／variation／sizeAdjust／oblique angles、Worker FontFaceSource、inactive document 的 CSS 收集與其餘 IDL；CSP font-src 仍是既有政策缺口。本批不宣稱全部 Font Loading 規範完成，也未重新加總去重後的全局 WPT 收益或量測整體啟動效能。

### XPath callback 的建立 realm 與錯誤回報（2026-12-04）

- 新增私有弱引用來源紀錄，SES 的 Proxy／Proxy.revocable 與 Function constructor 所建 callback 保留建立 realm；XPath callback 缺少 callable、revoked Proxy 與字串轉換的實作錯誤在 callback realm 建立及回報。作者 getter／callback／轉換主動丟出的原例外保持身份，外層 Proxy 自行處理 revoked target 的 trap 仍正常。
- Proxy 保留原生 constructor／revocable／revoke 形狀、名稱、長度與 prototype，runtime revoker 也標記 native toString。沒有替換共享 Object intrinsic，避免 Object.prototype.constructor 與 alias 身份退步；未登記的普通 object／literal／function 仍回退 API realm，不能把來源不明猜成已完成。
- 固定副本 `.xpath-callback-impl-20261204`：renderer 最初 **1/3 → 3/3**；相關 **41/41、312 斷言**，builtins **7/7、12 斷言**。追加 revoker source 回歸修前 **0/1 → 1/1**，最終 focused **9/9、50 斷言**。`/tmp/xpath-callback-{before,final,related,builtins}.log`、`-revoker-{before,final}.log`。
- 官方最後跨 realm 頁 **0/5 → 2/5 子項**，未新增整頁通過；普通 resolver **10/10**、轉換 **6/6** 保持通過。三個普通 object 來源案例仍失敗，未跳過。`/tmp/xpath-callback-official-{before,after,normal,conversion}.json`。
- 與 `dc3c726` FontFace 合併後，原生 Termux 三個獨立測試程序 **14/14、61 斷言**，包括 callback 單元、真正 SES XPath 頁面及 FontFace renderer。`../wpt-run/callback-merged-dc3c726/state.json` 與各檔 log；先前 patch 未套成功的啟動保留為 `unapplied-*`，不計作驗證。
- 沒有增加一般 member get/set 的成本；普通 Proxy 每次建立新增一筆 WeakMap 來源登記。PRoot 微測中位 **60.41ns → 239.18ns／次**（約 +179ns），這是已知局部成本，不宣稱加速或原生整頁無退步；`/tmp/xpath-callback-proxy-bench.json`。非 revocable Proxy 不分配撤銷 state。

### 三次提交後原生完整驗證（2026-12-04，7a2ff5a）

- 固定實體 worktree `.wpt-callback-full-20261204`，原生 Termux Android Bun 1.4.6 `eaeb8564c`，四 workers：**3138 pass／39 skip／1 fail，3178 tests／553 files，118540 斷言，390.94 秒**。`../wpt-run/callback-full-7a2ff5a/full.log`、`state.json`；不是全綠。
- 唯一失敗為既有 `unreferenced finished filter graphs are collected after their real tails decay`，同固定副本／預設 JIT 單跑仍 **0/1**（`retry-audio.log`、`retry-audio.json`）。前節已有相同症狀及 JITWorkList heap root 證據；本批沒有修改音訊程式／放寬 GC 斷言，也不以間歇性為由改記成功。後續仍需處理 runtime 持有與非同步 GC 驗證界線。
- 最初完整啟動意外繼承原生互動 shell 的診斷值 `BUN_JSC_useJIT=0`，Bun FFI／sandbox 出現初始化失敗；確認子程序環境後中止，保存 `jitless-aborted-state.json`／`jitless-aborted-full.log`，不算正式驗證。清除 shell 變數並讓 runner 顯式排除此值後，才取得上方結果；state 同時記錄測試環境。

### 已完成音訊尾音 GC 修正（2026-12-04）

- 音訊圖的 sources／tails 已清空仍不能回收，heap snapshot 將 filter 直接指向 JITWorkList；舊 pull 內的 source-completion closure 也會使 node 成為 captured lexical binding。對照目前 Bun 使用的 WebKit：非同步編譯的 plan 可在下一次 tier-up 發布前保留 OSR live values；空 timer／Bun.gc(true) 不保證發布它。這不是同一 job 的 WeakRef keep-alive，亦非以延長 GC timeout 解決。
- source completion 改為 scope helper，保持 ended → sources.delete → disconnect → notify 順序。biquad、混音相加及增益相乘的熱樣本迴圈拆成只接收數值／typed arrays／獨立 DSP state 的 helper，避免把 AudioNode、graph iterator 或 context 帶進這些熱迴圈；不新增 copy、不關閉 JIT、不刻意暖機、不斷開合法的靜默連線。
- 新 child fixture 在 context 仍 running、IIR 真實尾音衰減後完全停止拉取，只跨四個 timer/GC 再觀察 source/filter/gain。原版本 **0/1 → 修後 1/1**；舊版留下 filter/gain，修後全部回收。原有尾音 GC 測試沒有改 assertion／等待時間；只抽 biquad 還不足，新隔離 probe 曾抓出混音／gain 迴圈的殘留，失敗紀錄保留。
- Termux 原生 Bun 1.4.6 eaeb8564c，預設 JIT，最終與合併後驗證均 **27/27、10502 斷言**：idle 1、原音訊 24、真實 SES／host renderer 2。`../wpt-run/audio-gc-fix-7a2ff5a/{final,merged}-validation.json` 與對應 fresh log；原完整輪次仍保留 3138/39/1，不冒稱重跑全綠。
- 六個交錯獨立程序的持續播放微測（每聲道暖機4096／測16384 quanta）中位：mono 耗時 **217.80→191.55ms**、CPU **316.96→260.87ms**；stereo 耗時 **342.69→279.59ms**、CPU **420.58→389.08ms**。每組最終 PCM packet 指紋相同，既有 PCM／重接／automation／stereo／尾音測試也通過。這不是整頁效能保證；較短的256/2048 quanta測量，stereo CPU曾 **63.95→76.01ms**，因此不宣稱所有冷啟動情境都加速。兩份原始結果為 `bench-results.json`、`bench-sustained-results.json`。

### 註冊自訂屬性動畫第一階段（2026-12-04）

- CSS keyframes／Element.animate 共用既有時間線，加入 case-sensitive custom tracks；註冊 numeric、length/percentage、angle/time/resolution 與 legacy sRGB color 可插值，未註冊或不相容語法保持離散。重用既有註冊語法計算，不猜 percentage 的基準盒；重要宣告優先，keyframe !important 忽略。
- 動畫值先更新 custom map、var alias 與原生屬性的 computed style，再處理繼承與後代。一般動畫不建立 custom context／複製 declaration map；有 custom tracks 才走新增路徑。時間線與事件只取樣一次，native tracks 也只套一次。
- 合併複查另抓出混合 script/CSS animation 的 underlying 差異：custom branch 中缺省 CSS width 端點原誤用20，應沿用下層 script 動畫結果60；新增測試 **110（錯）→130（對）**。第一個 CSS op 前捕捉下層結果，同批 CSS 共用，保持現有 native pipeline 順序，不宣稱全部 composite-order 已完成。
- 最終 v2 副本單元7、renderer2、相鄰17：**26/26、132斷言**；合併9fbe6b9後 Termux 原生同五檔也 **26/26、132斷言**。`/tmp/registered-animation-v2-final.json` 與 `../wpt-run/registered-animation-merged-9fbe6b9/state.json`。第一版引擎／頁面新增整合修前6 fail→6 pass，另外2個純helper tests修前已通過，未誤記全部從零增加。
- 官方五頁於v1 **1/5→4/5整頁、4/26→13/26子項**；v2只修混合native底層順序並做上述合併回歸，沒有把未重跑官方頁稱作v2實測。普通style／native animation PRoot交錯微測差異信賴區間跨零，未觀察顯著退步但不宣稱整頁加速；原始數據 `/tmp/registered-animation-bench.json`。
- 仍缺 WAAPI finish/setKeyframes/完整timing、document-task穩定時間線、transitions、add/accumulate、repeatable-list/transform/image 插值、animation-taint/字型依賴循環與動畫值影響 position-try 的重算，項目5尚未完成。全局去重收益尚未重算，不能把此13個子項直接加到整頁通過率。

### IndexedDB 頁面 Blob／File 與 Error.cause（2026-12-04）

- codec 原先用 host instanceof Blob 判斷；頁面的隔離 prototype 使真正 Blob/File 被當普通物件儲存，讀出後失去 bytes／MIME／File metadata。改以捕捉的原生 getter 檢查不可偽造的 slots，不讀作者 getter、Symbol.toStringTag 或 constructor。Error.cause 的非 enumerable 圖邊也納入接收端 Blob/File prototype 還原，保持共享 identity／循環。
- 原生品牌結果使用私有 WeakMap；真 Blob 改 prototype 不會失去 slots，普通物件不能藉 prototype/tag 取得品牌，Proxy（包含 revoke 前後）仍拒絕且不執行其 traps。弱鍵不額外延長物件生命，沒有新增 page 權限或磁碟位置設定。
- 修前 codec、真頁面、獨立 Error.cause 三個負控制皆確實失敗；最終副本 Termux 原生 **62 tests／685斷言全過**。涵蓋頁面、dedicated worker、跨獨立程序持久化、index/cursor/getAll、metadata、圖共享與安全 constructor chain。合併943e782後再收緊安全探針，僅 constructor 呼叫本身的 TypeError 可算被阻擋，非函式結果或執行錯誤不算成功；正式樹 **12/12、143斷言**。`../wpt-run/idb-blobs-7a2ff5a/{cached-validation,merged-state}.json`。
- 官方window/worker十頁 **0/10→9/10**，修前 **4/19**、修後 **19/20** 回報子項（原失敗會提早中止，分母不可直接等同）。blob-contenttype.worker 的資料庫／Blob步驟已通過，剩既有 `XMLHttpRequest is not defined`，沒有冒稱worker XHR已實作。`official-baseline.json`／`official-cached.json`；全局去重收益尚未重算。
- 整體 codec（快照＋clone＋serialize）原生暖態中位：重用單筆原版 **12.69µs**／未快取修版 **19.73µs**／快取修版 **12.78µs**；重用500筆 **2.329／4.363／2.317ms**。但全新單筆仍 **11.47→16.24µs**，全新500筆 **2.573→5.006ms**；首次brand檢查與WeakMap分配有成本，不能宣稱全面無退步。此為修正資料遺失所需的API邊界工作，未加入style/layout路徑，也未為性能改用可偽造判斷。`bench-cached.json` 同時保留reuse/fresh、冷/暖及未快取對照。
- 預設仍為記憶體；只有 BUNINU_INDEXEDDB_DIR／indexedDBDirectory 指定目錄才啟用SQLite跨程序持久化。沒有默默新增使用者磁碟資料。IndexedDB全項仍未完成。

### 三次提交後原生完整驗證（2026-12-04，d0bcab4）

- 這輪包含音訊 GC（9fbe6b9）、註冊自訂屬性動畫（943e782）、IDB Blob/File（d0bcab4）。固定 worktree `.wpt-audio-animation-blob-full-20261204` 的2563個 tracked files逐檔比對一致且沒有hardlink，完成後才啟動測試。
- Termux 原生 Android Bun 1.4.6 eaeb8564c、四 workers、預設JIT：**3156 pass／39 skip／0 fail，3195 tests／558 files，118702斷言，432.26秒**。`../wpt-run/audio-animation-blob-full-d0bcab4/{snapshot,state}.json`、`full.log`。
- 舊音訊尾音GC、新停止拉取GC、混合CSS/script動畫端點與真頁面IDB Blob/File都在本輪通過，沒有靠單跑重試改寫完整結果。39個原有skip仍如實列出；這是專案測試，不是整份官方WPT全部通過。
- 目前下一階段的Canvas layers/filter、Animation.finish與共用timing、iframe自己POST草稿都還在獨立副本，沒有混入此受測commit，也未算作完成。


### iframe 自身 POST 與導航攔截資料（2026-12-04）

- 子頁 requestNavigation 原先只轉交前三個參數，丟掉 POST body，導致 iframe 自己提交表單時變成 GET。現在保留第四個參數，包含 srcdoc、三種 enctype／Big5、連續提交與帶 fragment 的 POST；父頁位置不改變，也不借用 GET 資源快取。
- 子頁的 opaque origin 只以既有布林降權通道傳遞，請求使用 Origin:null 且不借用父頁 Referer；父頁向 opaque named target 提交仍保留真正發起者的父頁來源。沒有允許 renderer 指定任意可信來源，沒有放寬原本跨來源 iframe 載入限制。
- embedder 的導航事件如果取消或同步移除 iframe，停止後續 fetch。回歸另抓出既有 CustomEvent 的 host detail 沒進 binding：dispatch 可明確接收安全 payload，導航只傳無 prototype、無 callable 的 URL record，SES 與直接 QML listener 都可取得 URL，不把任意 host event.detail 自動暴露。
- 固定副本 PRoot Bun 1.4.6 25c4fca9e：原始轉交負控制 **0/2**；只轉交 POST 並補 event payload、但沒有來源／存活檢查的對照 **1 pass／3 fail**，分別精確重現兩種 opaque Origin 錯誤與移除後多送一筆 POST。修後新增 **9/9、78斷言**，相鄰四檔 **22/22、158斷言**，合計 **31/31、236斷言**。`../wpt-run/form-self-post-review-20261204/validation-proot-v2.json` 與 `proot-v2-*.log`；finally 已確認恢復副本 source bytes。
- 合併222ded2後的正式樹，再逐檔獨立程序驗證自身POST、註冊動畫頁面、IDB Blob renderer 與 QML WebEngine：**18/18 全過**。`merged-proot.json` 記錄三個變動檔案 SHA256 與各檔結果。這是 PRoot 正確性證據，不是原生效能數據；本輪未重跑整份官方 WPT，不新增全局通過率估算。
- 最初原生草稿為7/9，失敗正是 event detail 遺失；runner 的負控制 regex 另包含一個原已成功案例，原預期通過數寫0而提前停止。原紀錄保存在 `v1-evidence/`，沒有改寫為成功；v2 明確核對1 pass／3 fail及實際斷言位置。
- 同源子頁 Referer 的 pathname 目前仍沿用頂層 URL，完整跨 browsing-context target／導航流程仍待補；項目4尚未宣稱全部完成。

### Canvas layers、filter 與 shadow（2026-12-04）

- beginLayer/endLayer 保留巢狀 save/restore、群組 alpha、filter 與 shadow；尚未關閉最外層時保留上次顯示的根 bitmap，讀回／輸出則依規則拒絕。reset、resize、dispose 釋放保存的 native Paint／layer，不重建無關 DOM。
- 使用現有 CanvasKit WASM 的 saveLayer、ImageFilter、PictureRecorder；filter 先處理輸入再套輸出 clip，保留畫布外可被陰影移入的內容，非結合律 blend 分開合成陰影與前景。對照隨附 Skia 3c68f3f 的錄製範圍實作，使用 RTree 保守命令 bounds，另排除空路徑，避免空的 copy 清掉目的畫布。沒有新增 binary 或依賴。
- 修正既有零 blur／非零 offset 陰影的空 filter disposal，以及 drawImage／QML 臨時圖片遺失 filter/shadow；保留來源清理與 taint。一般繪製不經 PictureRecorder，僅在陰影設定變動時更新 effect 判斷，既有梯度快路徑保持直接繪製。
- 原草稿新增案例 **2 pass／21 fail → 23/23**，最後另補三個真回歸，修前 **0/3 → 3/3**。最終 frozen 五檔 PRoot **91/91、51744斷言**；合併 d39b450 後原生 Termux 四檔 **30/30**，包含 QML shader 與 canvas style snapshot。證據 `../wpt-run/canvas-final-20261204/validation-tests.json`、`merged-native.json`，均保存檔案雜湊。
- 第一版官方 **34/34 頁**（`../wpt-run/canvas-layers-20261204/official-after.json`）；最後版未重跑該34頁，不混稱同一輪。與 `/usr/local/bin/chromium-headless-shell` 的67個畫布像素比較，premultiplied 最大差2，clip案例完全相同；另18個零長路徑組合也一致。未支援 Path2D 的案例如實排除並列為缺口，沒有當成通過。
- 原生四組交錯程序、輸出像素一致：drawImage 中位 **5.493→5.014ms（−8.7%）**，save/restore **4.052→3.432ms（−15.3%）**，gradient **59.959→59.979ms**；path 最後五樣本合併耗時 **+0.18%**、CPU **+3.34%**，solid 的 JIT 波動大。全程序合計 **3202.67→3196.62ms**，無顯著啟動差異，不能宣稱全面加速或所有路徑零成本。`benchmark-summary.json`、`validation-bench.json`。
- 仍缺 Path2D、實驗性 CanvasFilter 物件／序列 descriptors、字型／viewport 相對 filter 長度、SVG URL filter 與其餘 IDL。本批不重新估計全局去重 WPT 通過率。

### Animation.finish 與共用 effect timing（2026-12-04）

- 自然播放、currentTime seek 與 finish 共用相位／進度計算，包含 delay/endDelay、零或無限 duration、fractional iterations、iterationStart、方向及 fill；反向 steps 使用正確的 before flag。不能只把 finish 的最後一格硬設為100%，否則2.5次動畫在 pause 或相同時間 seek 後會跳回錯誤端點。
- finish 同步更新時間與 computed style，完成事件排入 task，重複 finish 不多送；取消後可重新完成／播放，document dispose 取消待送事件。無限 effect end 明確丟 InvalidStateError 且不改原狀態；不對無限完成時間反覆建立 timer。常見單次正向動畫保留簡單算術分支，每個 effect 重用取樣輸出物件。
- 原生 Termux Bun 1.4.6 eaeb8564c，固定副本新增 **0/13 → 13/13**，相鄰七檔 **33/33**，合計 **46/46、634斷言**。另外以未發布的「只改 finish 端點」草稿作兩個負控制，都精確失敗；最後確認 control 原始內容已恢復。`../wpt-run/animation-timing-20261204/runs/native-first/progress.json` 保存每個子程序／hash／斷言。
- 同一原生環境四頁官方 WPT **0/4 → 1/4 整頁、6/31 → 13/31 子項**，沒有既有 pass 倒退；反向 step easing 整頁通過。其他失敗仍為 task 內時間漂移、setKeyframes、add/iterationComposite、transition 等，沒有跳過或改寫官方預期。`runs/native-official-first/progress.json` 及各頁 JSON。
- 原生四組AB/BA微測保留全部資料／輸出指紋。v1短批次的wall差異不一致，CPU略增；因此增加暖機與單批工作量做v2。較完整的StyleEngine中位：無動畫 **23.667→23.364ms**、CPU **42.120→41.107ms**；paused單次動畫 **34.678→33.435ms**、CPU **68.455→70.124ms（+2.44%）**。直接sample仍受JIT雙峰影響，連沒有修改的無動畫路徑都出現大幅跳動，因此不宣稱數十百分比加速。未見一致的wall退步，但CPU小額成本及不能推論整頁效能的限制仍保留；`runs/native-bench-timing-v{1,2}/progress.json`。
- 這是 effect timing 的一階段實作；ready/finished promises、playbackRate、完整 WebIDL/easing、極小數時間容差與上述剩餘項目仍待補，不能稱整個 Web Animations 或項目5已完成。

### 三次提交後原生完整驗證（2026-12-04，8537503）

- 包含 iframe 自身 POST（d39b450）、Canvas layers/filter（e1dd881）、動畫 finish/timing（8537503）。固定實體 worktree `.wpt-forms-canvas-timing-full-20261204` 的2569個 tracked files逐檔一致、nlink皆為1，無hardlink；沒有包含未驗證的Worker XHR草稿。
- Termux 原生 Android Bun 1.4.6 eaeb8564c，四workers、預設JIT、BUNINU_IDLE_PRIORITY=1：**3201 pass／42 skip／0 fail，3243 tests／563 files，119195斷言，248.37秒**。`../wpt-run/forms-canvas-timing-full-20261204/{snapshot,state}.json`、`full.log`。這是專案完整suite，不是全WPT。
- 相比上次39個skip，多出的3個皆為實際PulseAudio輸出整合（不同sample rate、127.0.0.1:4713播放、獨立audio文件）；本輪沒有可用的該音訊服務，未修改skip條件或冒稱音訊輸出已驗證。尾音GC／停止拉取回收仍通過。其餘原有skip清單相同。
- 動畫長樣本的全部暖態合計，paused StyleEngine wall為−0.18%、CPU為+4.93%，與前節「各程序中位再取中位」不同；兩者都保留，不能選擇較好數字冒稱產品加速。詳 `../wpt-run/animation-timing-20261204/runs/native-bench-timing-v2/summary.json`。

### Dedicated Worker 非同步 XHR 與網路生命週期（2026-12-04）

- Window 與 Worker 共用原有非同步 XHR／fetch 演算法，Worker 擁有自己的 EventTarget、ProgressEvent、Blob/File/FormData、Request/Response/Headers 介面。相對 URL 依 Worker 最終 script URL 解析，保留 method/header/body/CORS、upload、timeout、abort 的既有處理；Worker 不暴露 responseXML，responseType=document 不啟用文件解析。
- Worker terminate、self.close 或頁面導航會取消待收 headers／stream body／XHR upload／初始及 importScripts 請求，終止後不再送回事件。resource fetch-abort 僅可取消同一 renderer child 的請求；Worker 不消費頁面 preload，避免取消別人的下載。Window 非 HTML/XML 的 document response 保留原本早退，沒有多建 inert parser。
- HTTP 仍經既有 controller CORS／cookie／scheme 檢查；renderer 只能明確降權為 opaque，不能指定新的可信來源。data Worker 使用獨立 opaque Blob token，不能讀取／撤銷父頁 Blob 或繼承 file 文件的讀檔權；一般file頁的script/style/image仍可載入。registry使用實際document origin，保留srcdoc、about:blank及sandbox的繼承／隔離。
- 靜態獨立審查在測試前抓出並修正三個草稿問題：非HTML/XML多建parser、file origin=null被誤封、srcdoc Blob origin不一致。上述路徑有本機正負控制。沒有新增權限設定、native binary或依賴，也未改layout/raster熱路徑；本批沒有整頁效能量測，不宣稱加速。
- Termux 原生 Bun 1.4.6 eaeb8564c：正式修前負控制證明真正Worker可執行但XMLHttpRequest為undefined；副本新增 **11/11、59斷言**，鄰近十檔 **59/59、365斷言**。`../wpt-run/worker-xhr-20261204/runs/{first,nearby-official-first}/progress.json` 保存 frozen hashes／各檔logs；沒有以import錯誤當成負控制成功。
- 官方 **5/5頁、5/5子項**：IDB Blob content-type window／worker、Worker document responseType、responseXML不可用及close時取消XHR。先前IDB十頁中的最後一個Worker XHR阻擋點現在通過，但本輪未重跑其餘九頁，不把歷史證據冒稱同輪全十頁。
- 合併正式版後，Worker XHR、iframe自身POST、document base、OffscreenCanvas、QML WebEngine、Blob API及既有Worker/fetch相關page scripts **53/53、403斷言**。`merged-native.json` 與各檔log。完整suite依三個實作commit的週期再跑，尚未將本批算入前節8537503的完整結果。
- sync XHR、module workers、任意動態importScripts、真正平行Worker CPU、SharedWorker／ServiceWorker及其他IndexedDB IDL／平台clone／跨程序協調仍待完成。此批只解決非同步網路與對應IDB Blob測試缺口。

### IndexedDB 介面 metadata 第一階段（2026-12-04）

- realm-local IDB介面建立時補齊prototype不可寫、operation／getter／setter的標準名稱，以及IDBDatabase／IDBTransaction建構子對EventTarget的繼承。保持原函式與參數列表，不包裝每次CRUD呼叫或getter；不修改共享Object／Function intrinsic。
- 固定8537503控制與副本，Termux原生六項新回歸 **0/6 → 6/6**，相鄰六檔 **40/40**，修後合計 **46/46、279斷言**。官方IDL：Window **179/207 → 189/207**，Worker **102/207 → 183/207**；總共增加91個子項，兩頁都還沒全過，整頁通過增量仍為0。`../wpt-run/idb-idl-20261204/runs/native-{baseline,first}/`。
- 合併Worker XHR正式版後，本批IDL、Worker XHR、IDB Blob renderer共 **20/20**；`merged-native.json`記錄來源hash與每檔結果。未重跑整份suite，依三個實作commit週期累積。
- 剩餘Window18／Worker24個IDL失敗主要為非繼承建構子的Function.prototype身份、indexedDB全域屬性形狀、Worker建構子全域可列舉性、事件handler非法receiver與TypeError來源realm；後者已追到通用event binding，下一階段處理。這些不是SQLite交易或資料保存失敗，不能把metadata完成寫成IndexedDB全項完成。

### IndexedDB 全域介面與事件品牌（2026-12-04）

- 在每個 realm 初始化 IDB 建構子／方法的 Function.prototype 與全域 descriptors；Window 的 indexedDB 是 own readonly accessor，Worker 從實際 WorkerGlobalScope.prototype 繼承。SES 使用真正 compartment.globalThis，移除舊的 Worker Symbol.hasInstance 模擬；沒有修改共享 intrinsic 或賦予宿主權限。依 WebIDL，getter 的 null/undefined receiver 先替換成本 realm global。
- 通用事件 getter 不再因為缺少選用 prepareHandler hook 而跳過 receiver 驗證；非法呼叫使用該 realm 的 TypeError。IDB handlers 另外先查私有 slots，拒絕 Window fallback、其他 IDB 介面、Proxy 與用 EventTarget 偽造的原型；真 IDB instance 改可見原型仍保留品牌。OpenDBRequest 由私有 open 標記識別，普通 Request 不可借用其 handler。
- IDBKeyRange 改為明確拒絕呼叫／建構的普通 function，避免 class 在進入 body 前自動拋出 host TypeError。保留原來的 private bounds、static 方法、getter descriptors、名稱／參數長度與不可寫 prototype；沒有在每筆 CRUD 增加包裝，也未改 SQLite 格式或磁碟策略。
- v3 固定副本、Termux 原生 Bun 1.4.6 eaeb8564c：五項負控制各自精確失敗，一項隔離正控制修前已過；修後新增 **6/6**、相鄰十檔 **82/82**，合計 **88/88、415斷言**。v2 原始失敗保留：Window null receiver 被錯認視窗；Worker 的 typeof require 檢查被測試宿主 Bun 預編為字串，改用真正動態的頁面檢查，沒有放寬沙箱預期。`../wpt-run/idb-idl-v3-20261204/runs/native-first/progress.json`。
- 合併時新增 KeyRange 直呼的明確負控制 **0/1 → 1/1**，正式樹相關四檔 **31/31**。官方 IDL 同一環境 Window **189/207 → 207/207**、Worker **183/207 → 207/207**，兩頁現在完整通過，合計增加42個子項／2個整頁；不是整套 IndexedDB 已完成。`merged-native.json`、`merged-official-{window,worker}.json`、`key-range-before.log` 均保留，整體去重 WPT 統計尚未重算。
- 剩餘 IndexedDB 平台物件 structured clone、跨程序協調及其他尚未重跑的語意測試仍需處理；WorkerGlobalScope 的完整 EventTarget 整合也不在本批範圍。完整專案 suite 依第三個實作 commit 的週期接著驗證。

### 三次提交後原生完整驗證（2026-12-04，837aa49）

- 包含 Worker XHR（1cae805）、IDB metadata（ff7222b）、IDB globals／brands（837aa49）。固定實體 worktree `.wpt-worker-idb-full-20261204` 的2575個 tracked files逐檔一致且 nlink=1；原生 Termux、四workers、預設JIT、BUNINU_IDLE_PRIORITY=1。
- 原始結果 **3224 pass／42 skip／1 fail，3267 tests／566 files，119292斷言，253.79秒**。`../wpt-run/worker-idb-full-20261204/{snapshot,state}.json`、`full.log`。沒有將失敗整輪改記成功，也沒有包含下一節動畫時鐘修正。
- 唯一失敗是 image-decode.test.js 的錯誤來源測試：預期 EncodingError，CDP evaluate 回傳 undefined，案例耗時6.307秒。同一 immutable snapshot、相同原生JIT與priority環境單獨重跑，**1/1、8斷言通過，約1.047秒**，未改程式或斷言；`image-decode-isolated.log`。
- 已查到 renderer 原有 Promise evaluation 超過5秒會回傳 undefined，這能解釋表面的錯誤，但尚未證明該次 image promise 為何停住，不能僅憑單跑成功斷言只是競爭。圖片 request／GC 生命週期仍在診斷。42個skip繼續包含三項缺少PulseAudio服務的實際輸出測試。

### 動畫 task／frame 穩定取樣（2026-12-04）

- classic script、CDP evaluate、已包裝的 timer／event task 與完整 microtask checkpoint 共用惰性動畫時間；rAF整批callbacks、各自microtasks及繪製共用同一raw monotonic frame sample。一般 performance.now 仍持續前進，對外rAF參數仍走既有精度限制，避免混用raw／coarsened時間造成倒退。
- 每次StyleEngine.compute透過小helper保留同一取樣scope，包含第一次發現CSS動畫的情況；不加每元素分支、不增加timer、不改Promise或ALS。task清理放finally，保留既有IDB microtask→交易cleanup→afterTask順序；無動畫不讀額外時鐘。
- 原生固定控制的六個頁面測試 **1 pass／5 fail → 6/6**，另五個clock unit通過。合併837aa49後相關六檔 **34/34**，包含IDB交易microtask與timer／rAF；官方 at-property-animation **7/19 → 13/19子項**，無既有pass退步，整頁仍未通過。`../wpt-run/animation-clock-v3-20261204/merged-native.json`、`merged-official.json`；原v1鄰近測試另有61/61證據，不混稱同輪。
- v2曾因測試把兩個100µs時鐘讀值相減後比較8ms而誤報（如8.2−0.2略小於8）；v3改比相同絕對deadline，增加凍結時鐘的迴圈上限，動畫500ms／60px等精確斷言不變。失敗log與原測試保留在外部診斷資料，不修改瀏覽器時間精度來迎合測試。
- 真RendererHost、64個元素、三版本正反兩輪，長樣本每style批2048次compute／10批暖機／4批取樣；來源hash及輸出fingerprint一致。helper版穩態style wall **+0.04%**、renderer CPU **−3.14%**；包含cold／warmup全部style wall **−0.10%**、CPU **−1.30%**，無一致退步。完整helper wall **−0.23%**，但startup兩次平均約 **+30ms**、cold style CPU **+2.60%**，不宣稱普遍加速或零成本。
- 早期短樣本style暖態CPU曾+16.37%，同一未修改v1在長樣本也未重現（全階段CPU+0.72%），不能把後續差異全歸功於helper。完整cold／warmup／warm、renderer與controller CPU及限制見 `runs/native-clock-v3-long/summary.json`；計數含renderer背景JIT／GC，不是純主執行緒profile。
- 仍缺未進runTask的ESM／fetch或stream promise continuation，以及同agent跨文件時間同步與Document.timeline介面。剩餘官方六項為一項setKeyframes與五項registered-property transitions，項目5沒有宣稱完成。

### Geometry 介面與 Worker 暴露（2026-12-04）

- 補上各 realm 自己的 DOMPoint／DOMPointReadOnly、DOMRect／DOMRectReadOnly，包含私有品牌、可變／唯讀座標、負寬高邊界、非有限數值、fromPoint／fromRect、toJSON 與 matrixTransform。DOMMatrix.transformPoint 重用現有純 JS 矩陣運算，保留齊次座標及 2D 特例；參數 getter 可修改矩陣，轉換後才讀取最後的私有紀錄。
- Dedicated Worker 建立自己的六個 geometry 介面，不借用 Window 建構子或方法；依介面暴露限制拒絕 CSS matrix 字串，沒有 Window-only stringifier／setMatrixValue。Window 提供 SVGPoint／SVGRect alias。數值轉換保留作者例外，內建 TypeError 與 JSON 結果使用介面本身的 realm，不信任可覆寫的全域建構子。
- Termux 原生 Bun 1.4.6 eaeb8564c，固定副本新測試 **9/9**、相鄰 **33/33**，合計 **42/42、419斷言**。修前透過真正 RendererHost 與 Worker 確認 Window 缺四個、Worker 缺六個介面，並以既有 DOMMatrix 位移 `[7,9,true]` 作正控制；不是 import 缺少檔案造成的假失敗。`../wpt-run/geometry-factories-20261204/runs/native-first/`。
- 同環境官方七頁修前 **0/7**（五頁 fail、兩頁 harness-error），修後 **7/7、141/141子項**；兩個修前無法註冊子項的頁面也有真正執行。合併動畫時鐘修正後再驗證新測試 **9/9** 及上述七頁全過。`runs/native-baseline-official/`、`runs/native-merged/` 保存原始結果與來源 hash；本批實測新增七個整頁，約固定39,877清單的 **0.018百分點**，未重算全局去重總數。
- 此批是 IndexedDB 平台物件複製的前置介面：只有 host 可用的 Point／Rect snapshot／hydrate，**尚未接進 IDB codec、未修改 SQLite 格式**。一般 layout、矩形回傳、繪製與資料庫 CRUD 熱路徑不變。DOMQuad、ImageData 複製、完整 matrix inverse／IDL 與既有 Matrix 跨 realm 品牌等仍待補，不能稱 Geometry 或 IndexedDB 全項完成。

### Pending image.decode 的 GC 生命週期（2026-12-04）

- 追查完整 suite 的圖片解碼失敗時，以原始 image-loading.js／WeakElementSet 建立延後資源探索的最小負控制。Termux 原生確認：只保留 Promise 的 detached Image 在 GC 後消失，decode 永不 settle；強持有 Image 的對照正常回 EncodingError。這證明通用生命週期缺陷，但未追溯出原完整 suite 究竟是哪個 src 失敗，兩者不混稱。
- 改為每個 page realm 保留尚未 settle 的 decode request。成功、錯誤、來源改變／移除、request throw 以及 realm dispose 都先釋放引用再 resolve／reject；dispose 也攔住尚未執行的檢查 microtask。保留原本的弱資源索引，沒有把全部圖片改成強集合，也沒有新增全域強 Map。
- 同一 probe 修後確認 pending 圖片存活並完成、沒有 decode 的弱圖片仍被回收，完成後全部可回收。六項新測試涵蓋多個 request、來源取消、falsey throw、同步完成後再 throw、不同 realm scope 與 GC 清理；相鄰四檔一併通過，**13/13、59斷言**。合併 geometry 正式版後再跑相同五檔，仍 **13/13**。
- 證據 `../wpt-run/image-decode-gc-20261204/runs/native-image-decode-v1/progress.json` 與 `merged-native.log`，包含 frozen 來源／測試 hash、before／after probe 與原生 Bun revision；沒有修改 CDP 五秒 timeout 或放寬既有 EncodingError 斷言。Chromium image_loader.cc 的 DecodeRequest 強持有與完成後清理提供了相同生命週期的參考；本批為本專案的獨立 JS 實作。

### 三次提交後原生完整驗證（2026-12-04，84f0ff0）

- 包含動畫 task／frame 時鐘（98165d2）、Geometry（a379dfd）、圖片 decode GC（84f0ff0）。固定實體 worktree `.wpt-clock-geometry-image-full-20261204` 的2585個 tracked files逐檔一致且無hardlink；SHA清單保存於 `../wpt-run/clock-geometry-image-full-20261204/source-hashes.json`。
- Termux 原生 Android Bun 1.4.6 eaeb8564c，四workers、預設JIT、BUNINU_IDLE_PRIORITY=1：**3251 pass／42 skip／0 fail，3293 tests／571 files，119448斷言，237.24秒**。`snapshot.json`、`state.json`、`full.log` 保存完整原始結果；先前失敗的 image-decode 與新增 GC 壽命案例這輪都通過。
- 42個skip沿用原環境限制，包含三項缺少PulseAudio服務的實際輸出；未放寬條件。這是專案完整suite，不是完整WPT，也沒有包含下面尚在下一輪週期的 Typed OM 修改。

### Typed OM 可修改 property map 的品牌驗證（2026-12-04）

- StylePropertyMap 的 set／append／delete／clear 現在先確認是真正可修改的 map，再執行作者的 property 名稱轉換。之前借用方法對 computed readonly map 的 clear 不會正確丟 TypeError，其他方法也會在拒絕錯誤 receiver 前執行 toString。新品牌用私有 WeakSet，不依賴 prototype／instanceof，真正 inline map 修改可見原型後仍可使用。
- 固定 a379dfd 副本、原生 Termux 負控制 **1 pass／1 fail → 2/2**；連同既有 Typed OM／transform 共 **13/13、130斷言**。合併84f0ff0後新兩項再測通過。證據 `../wpt-run/typed-map-brands-20261204/{before,after,merged-native}.log`、`manifest.json`。
- 僅在明確呼叫 map mutator 時驗證；一般 CSS、layout、computed 讀取與逐幀動畫沒有新增檢查。本批不宣稱完整 Typed OM readonly／跨 realm 功能完成，也沒有重跑整類官方WPT或新增全局通過率估計。

### DOMMatrix 品牌、重入與複製前置（2026-12-04）

- 用模組私有 WeakMap 識別跨 realm 的真正矩陣，保留各 realm 獨立建構子／prototype；內部另存 readonly kind，mutable getter／setter／Self 方法不能借用到唯讀矩陣、Proxy 或偽造原型。原本的跨工廠 `isMatrix=false` 斷言改成接受真品牌，沒有允許共享可修改 prototype。
- 建構子明確驗證 new.target，直接呼叫及數值／iterator 內建轉換錯誤使用定義介面的 TypeError，保留作者例外。setter 與 preMultiplySelf 在作者轉換完成後重取目前紀錄，避免參數 getter 呼叫 setMatrixValue 後寫入舊紀錄。host-only snapshot／hydrate 保存 mutable／readonly kind、非有限數值及 is2D 歷史，拒絕稀疏／不一致的快照，保留 placeholder 上已產生的 IDB key。
- 原生前測重現 readonly 被 setter 修改及 constructor 錯誤 realm，既有 translate `[7,9,true]` 仍正常。v1 probe 錯把 SES 中已正確的 root prototype 當成負控制，故先停下；v2 只修診斷預期為正控制，生產 patch 未變，v1原始檔／失敗log保留。沒有把既有正確行為算成新增修復。
- 原生 frozen v2 **8個新測試＋25個相鄰測試＝33/33、481斷言**；九頁官方 **199/199子項** 通過，包含前批七頁 Geometry 的保護性重測。合併e9c17d5後新八項與九頁再次全過。`../wpt-run/matrix-brands-v2-20261204/runs/native-{first,merged}/`；沒有量官方修前新增整頁數，因此不填全局通過率增量。
- 沒有新增排程、IPC、磁碟或 layout 工作；新增檢查限 Matrix 顯式操作。此批仍未改 IDB codec／SQLite 格式，未涵蓋 inverse／flip、完整 IDL descriptors 或其他 Geometry 缺口。

### Path2D 核心與 Canvas 路徑繪製（2026-12-04）

- Window／Worker 提供各自的 Path2D 介面，重用已有 CanvasKit WASM PathBuilder，支援 copy／SVG、CanvasPath 幾何、addPath 與 fill／stroke／clip。私有 WeakMap 識別跨 realm 真品牌；不接受作者偽造 ge()/native handle。以空 Proxy 讓既有 structuredClone／IDB 拒絕不可序列化的 Path2D，不在每次資料複製額外掃描圖。
- addPath 只依 DOMMatrix2DInit 詞典順序讀取2D欄位，完成所有作者轉換後才取來源 snapshot，支援自身相加、重入、alias 衝突與非有限值 no-op。繪製不改目前路徑；字串 getter 重設畫布後重取 context。所有借用 snapshot 在成功／例外時釋放，PathBuilder 由弱生命週期回收；沒有新增依賴或 native binary。
- 原生 Termux Bun 1.4.6 eaeb8564c，修前真 RendererHost 確認 Path2D 不存在，修後 SVG 圖形像素正確。新增23項與相鄰90項合計 **113/113、51830斷言**。四頁官方 element／offscreen 的 fill／clip evenodd **0/4 → 4/4**；合併6aeaf0e後新23項及四頁再次通過。證據 `../wpt-run/path2d-core-20261204/runs/native-path2d-v1{,-extra}/`、`merged/runs/native-merged/`，來源與測試雜湊皆保存。
- 普通 fillRect／current-path fill／fill-rule 混合微測沒有建立 Path2D，原生 AB/BA 四個獨立程序像素指紋一致。暖態每批中位 wall **304.952→299.444ms**、CPU **302.738→297.073ms**；全部暖態總 wall **−0.84%**、CPU **−0.75%**。包含冷批／暖機總 CPU **+0.54%**，未見一致退步，不把小幅波動稱為整頁加速。原始樣本與 `summary.json` 保留。
- 尚缺 Path2D hit-test overload、非法 SVG 的有效前綴恢復及其餘 Canvas IDL；Worker OffscreenCanvas context 原有借用 parent realm 的問題也未混稱修好。這四頁新增約固定清單的 **0.010百分點**，不是全局去重重跑統計。

### 三次提交後原生完整驗證（2026-12-04，bafa431）

- 包含 Typed OM mutator 品牌（e9c17d5）、DOMMatrix 品牌／重入（6aeaf0e）、Path2D 核心（bafa431）。固定實體 worktree `.wpt-matrix-typed-path-full-20261204` 的2592個 tracked files逐檔一致且 nlink=1，沒有hardlink；原生 Android Bun 1.4.6 eaeb8564c，四workers、預設JIT、BUNINU_IDLE_PRIORITY=1。
- 原始完整結果 **3283 pass／42 skip／1 fail，3326 tests／576 files，119665斷言，402.92秒**。`../wpt-run/matrix-typed-path-full-20261204/{snapshot,source-hashes,state}.json` 與 `full.log` 保留，沒有改記全綠。
- 唯一失敗是既有 headless-shell 的 dynamic data-image 截圖：頁面10ms timer換src，測試固定睡150ms後拍到不同像素。同immutable snapshot、相同環境單跑未改測試 **1/1、48斷言**（2.14秒）；獨立事件診斷的首次截圖也已正確（timer約34ms、load約57ms），尚未重現原輪的具體停留階段。不能只憑單跑通過排除真錯誤。
- 靜態流程確認換src還需資源IPC、解碼與下一幀，獨立compositor截圖不等待之後的timer更新，150ms不是完成條件。正在補以真實圖片完成狀態同步的測試，不延長任意sleep；此節不把診斷視為已修復。42個skip維持原條件，包含三個缺少PulseAudio服務的輸出整合測試。

### KeyframeEffect 與動態替換 keyframes（2026-12-04）

- Element.animate、KeyframeEffect 建構及 setKeyframes 共用 keyframe 轉換，接受 iterable／property-indexed 輸入，依規範讀取 dictionary 與支援的 enumerable CSS properties，保留 specifiedOffset 與 computedOffset。getKeyframes 回傳 realm-local 新物件；不洩漏內部 Map／engine callback，來源與回傳物件改動不會偷偷改動畫。
- 完成所有作者 getter／iterator／字串轉換後才原子替換 frames；失敗不回滾作者已成功的重入操作。setKeyframes 保留播放時間及 paused／finished／canceled 狀態，只失效對應元素，不新增完成 timer，也不重啟 canceled 動畫。普通逐幀 sampler 未加新分支。
- v2 發現每次 CSS manager／token 重建造成 API 準備成本增加，未合併該版本。v3 在作者轉換後重用有數目及字串長度上限的 primitive grammar cache；不快取作者物件或可變結果，linear easing 有直接路徑。另依 Chromium CSSOM 規則省略 border shorthand 的初始分量，全初始 public 字串可空，但 sampler 保留有效輸入；不改一般 CSSOM getter。
- Termux 原生固定控制六項真頁面負控制 **0/6 → 6/6**；v3 新 parser/engine8＋page6 與相鄰50，共 **64/64、470斷言**。五頁官方子項 **13/180 → 174/180**，增加161；三頁首次全過，setKeyframes **79/80**、at-property-animation **14/19**。正式合併 bafa431 後新14項及五頁結果再次相同。`../wpt-run/keyframe-effects-v3-20261204/runs/native-first/`、`merged/runs/native-merged/` 保存完整證據。
- API-entry AB/BA 微測仍有明確局部成本：共用 animate/cancel 每次 wall 中位 empty **1.610→2.670µs**、numeric **2.275→3.210µs**、custom **2.461→3.581µs**、mixed **4.116→5.141µs**；CPU 分別 **3.494→7.570、3.581→7.448、3.798→7.571、5.612→8.158µs**（含背景JIT／GC）。新增標準驗證與可觀察 snapshot 有成本，不能稱零退步；改善後較未合併v2的 numeric7.5–12.8µs／mixed20.7–25.1µs 明顯降低，但沒有整頁效能保證。原始所有樣本與 `runs/preparation-summary.json` 保留。
- 剩餘六個官方失敗是一般 left 動畫插值，以及五項 registered-property transitions；完整 KeyframeEffect timing／target／effect assignment、composition／ownership 仍待補，不把本批寫成 WAAPI 完成。三個新整頁約固定清單 **0.008百分點**，未做全局去重重測。

### 動態圖片截圖的完成條件（2026-12-04）

- headless-shell 測試的 fixture 在 timer 換 src 後公開 image.decode() promise，截圖前等待它完成；移除固定150ms sleep，原有像素 hash 斷言不變。這是測試同步修正，沒有更動瀏覽器的圖片排程、解碼或截圖行為。
- 原生 Termux 的受控本機 gate 實驗，來源未放行時原等待方式 **0 pass／1 fail／1斷言**，實際hash為2144746771946176461，與完整suite失敗相同；放行後等待decode **1 pass／0 fail／3斷言**，hash恢復13180946466078993112。證據 `../wpt-run/dynamic-image-readiness-20261204/native-{old,new}.log`、`runs/*/report.json` 與PNG。
- 固定bafa431副本套測試修正，以及合併b28e6e0正式樹各 **1/1、49斷言**，耗時約1.86秒與2.72秒；`native-fixed.log`、`native-formal.log`。受控實驗證明固定等待不足，並未重現完整suite當次具體延遲來源，也不把原3283/42/1改記全綠。下次完整suite仍依三個實作commit週期執行。

### Canvas 目前路徑及 Path2D 命中測試（2026-12-04）

- 補齊 isPointInPath／isPointInStroke overload，含預設 fill rule、參數轉換順序、真正 Path2D 品牌、重入及 resize 後的 context。查詢點使用 canvas 座標，以反矩陣映射至路徑空間；不受 clip、alpha 或零尺寸 bitmap 限制。stroke 使用現有線寬、cap、join、miter 與原生 on/off dash，snapshot／outline 在所有出口釋放。
- 既有 CanvasKit shim 的兩參數 isPointInPath 會拒絕呼叫，Path2D overload 讀取不存在的 copy()。原生真頁面負控制重現，修後新15項＋相鄰113項 **128/128、51897斷言**；10頁 WPT **0/10 → 6/10**，合併5d8465f正式樹新15項與10頁結果再次相同。證據 `../wpt-run/path2d-hit-test-20261204/runs/native-path-hit-v1/`、`merged/runs/native-merged/`。
- 命中方法在首次取得時單獨快取，不為普通 fillRect/fill/stroke 增加每次呼叫分支。普通 drawing AB/BA 像素一致，暖態 wall 中位304.167→251.363ms、CPU269.926→250.222ms；控制組兩個程序差異很大，不能稱為效能提升，但未見一致退步。保留全部樣本及 benchmark-summary.json，不以刪去較慢樣本作結論。
- 尚未解決的四頁是 element/offscreen 的超大 CTM basic case，以及 scaled dashes；前者 Number.MAX_VALUE transform 可能超出 CanvasKit float 範圍，不應誤稱一般邊界問題。任意多段 dash、SVG 有效前綴恢復及其餘 Canvas IDL 仍待補。六個新整頁約固定清單 **0.015百分點**，未重算全局去重通過率。

### DOMMatrix 反矩陣與翻轉（2026-12-04）

- 補 inverse／invertSelf／flipX／flipY，沿用私有係數與跨realm真品牌，不讀可覆寫的public getter。readonly操作產生呼叫所在realm的新mutable matrix；invertSelf只修改真mutable receiver。奇異矩陣全NaN並將is2D設false；成功運算保留原is2D歷史。
- 2D affine單獨求逆以保留精確結構係數，3D以部分主元消去法處理；避開vendored inverse用 `|| 0` 吞掉NaN的行為。flip與Chromium相同，只反轉對應欄位，不讓其他欄的非有限值污染結果。不改CSS/layout原有矩陣運算熱路徑，不加依賴。
- 原生固定控制確認四個API缺失、原有算術仍正常；修後新12＋相鄰29項 **41/41、5131斷言**。七頁官方子項 **51/81 → 77/81**，五頁首次全過；餘下四項均是尚未支援的scaleNonUniform。合併a9c4832後新12項及七頁再次相同。證據 `../wpt-run/matrix-inverse-20261204/runs/native-matrix-inverse-v1/`、`merged/runs/native-merged/`。
- 五個新整頁約固定清單 **0.013百分點**，沒有全局重跑統計。此為KeyframeEffect之後第三個實作commit（另有圖片同步test-only提交），接著執行原生四workers完整suite。

### 三次提交後原生完整驗證（2026-12-04，4a8d8f3）

- 包含 KeyframeEffect（b28e6e0）、Canvas hit-test（a9c4832）、Matrix inverse／flip（4a8d8f3），以及動態圖片等待條件（5d8465f）。獨立實體 worktree `.wpt-keyframe-path-matrix-full-20261204` 的2601個tracked files逐檔一致、regular files nlink=1；沒有hardlink。原生 Android Bun 1.4.6 eaeb8564c、四workers、預設JIT、BUNINU_IDLE_PRIORITY=1。
- **3325 pass／42 skip／0 fail，3367 tests／582 files、124684斷言，297.28秒**。`../wpt-run/keyframe-path-matrix-full-20261204/{snapshot,source-hashes,state}.json` 與 `full.log` 保存證據；stdout／stderr共用單一log fd，避免兩個獨立寫入位置覆蓋輸出。
- 本輪未包含後續scaleNonUniform、IndexedDB geometry或inset sampler候選。42個skip保持原條件，包含缺PulseAudio服務的三項真輸出測試；沒有將skip算作pass，也未混稱整份WPT完成。

### DOMMatrix 非等比縮放補齊（2026-12-04）

- scaleNonUniform(x=1,y=1) 重用既有私有scaleSelf算式，兩軸各自預設1，不能誤用scale(x)而讓y跟著x。與Chromium DOMMatrixReadOnly::scaleNonUniform相同，固定z=1、origin=0；不新增非標準scaleNonUniformSelf。
- 補兩項focused，涵蓋readonly／mutable、新結果、獨立預設、argument轉換順序、重入、私有品牌、不同factory結果與自訂realm TypeError控制，保留非有限值。原生連同inverse相鄰測試 **14/14、4842斷言**；兩頁官方由前批 **33/37 → 37/37**，現在DOMMatrix-002／003整頁通過。`../wpt-run/matrix-scale-non-uniform-20261204/report.json`、log及官方JSON保存。
- 兩個新整頁約固定清單 **0.005百分點**；與前批五頁的成功證據合起來涵蓋七頁，但本次只重跑這兩頁。沒有修改一般CSS/layout熱路徑。

### IndexedDB 幾何平台物件與儲存格式相容性（2026-12-04）

- Window／Worker 的IDB保存DOMPoint／DOMRect／DOMMatrix及各自ReadOnly版本，接收端以自己的私有factory恢復真品牌。快照只讀內部slots，不受作者getter、toJSON、prototype或expandos影響；空placeholder與side table處於同一Bun clone graph，保留循環、別名、Map key、Set與Error.cause關聯。host索引／key-path只見neutral placeholder，不洩漏座標或wire metadata；讀取後才注入auto key。
- SQLite marker升為2以阻止舊版新連線誤讀；格式1讀值相容且不重寫舊records。遷移用BEGIN IMMEDIATE保護schema／identity檢查與marker更新，失敗原子rollback；每次交易檢查marker，沒有每筆CRUD額外查詢。已開啟的舊程序無法追補新guard，須先關閉再升級；跨程序完整協調仍未完成，限制記於 `lib/indexeddb/README.md`。
- v2原生控制Window／Worker六品牌原先全數遺失，修後恢復；新增17＋相鄰65項 **82/82、711斷言**，獨立程序舊writer→新migration→舊reader拒絕→新reader成功亦通過。v1診斷腳本漏括號、v2官方選取漏SVG alias且遇既有重名harness-error，原失敗保留；沒有改瀏覽器來遷就診斷。`../wpt-run/idb-geometry-v2-20261204/runs/native-first/`。
- v3普通codec微測有11.8%額外成本，未合併。v4只有真正geometry才配置side table與format2 envelope，普通值繼續format1；新增此回歸後 **18/18、192斷言**，正式合併0ee0eeb後也相同。ABBA微測中位：2000次codec **14.251→14.240ms**、500次交易 **0.486→0.504ms**、500次CRUD **4.871→4.959ms**、100次open **10.414→10.315ms**。保留交易guard的小固定成本，不宣稱全部路徑零成本或整頁加速。
- 官方兩頁各六個geometry子項 **0/12→12/12**；Window全頁子項10/25→16/25、Worker15/24→21/24，既有pass無退步。Window仍是FileList被描述為Array造成duplicate name的harness-error，Worker仍有其他fail，**新整頁通過數0**。v4與正式合併均保存完整結果於 `../wpt-run/idb-geometry-v4-20261204/{runs/native-first,merged/runs/native-merged}/`；沒有把子項成功當成整頁成功。ImageData、Error realm、FileList與不可序列化平台物件等缺口待續。

### 全域建構子別名的標準名稱（2026-12-04）

- 原本markNativeApi依序處理global keys，SVGPoint／SVGRect別名會改寫共用DOMPoint／DOMRect函式的name及native字串。現在與既有member alias規則一致：若原名稱仍由同一global own data property指向該函式，保留canonical name；不用global getter推測，也不替原本不相干的implementation名稱保留假名。
- Window／iframe真頁面負控制已重現，修後新增5＋相鄰及native masking35項 **40/40、171斷言**；Worker作原有正控制，不宣稱原先壞掉。正式合併9e7bfe5後新增5項再次通過；`../wpt-run/native-global-alias-20261204/runs/native-first/`、`merged/runs/native-merged/`。
- 僅介面初始化時處理，常見name等於key直接短路；不改每次API呼叫或JS改寫熱路徑。這修正IDB WPT中的geometry標籤，但不是FileList變Array或其重複測試名稱的修正，不計額外整頁通過。

### 三次提交後原生完整驗證（2026-12-04，fc9df65）

- 包含scaleNonUniform（0ee0eeb）、IndexedDB geometry（9e7bfe5）及global constructor aliases（fc9df65）。獨立實體副本 `.wpt-scale-idb-alias-full-20261204` 的2612個tracked files逐檔一致、regular files nlink=1；原生Android Bun 1.4.6 eaeb8564c、四workers、預設JIT、BUNINU_IDLE_PRIORITY=1。
- **3350 pass／42 skip／0 fail，3392 tests／589 files、124964斷言，418.13秒**。`../wpt-run/scale-idb-alias-full-20261204/` 保存snapshot、source hashes、state與完整單一fd日誌；未把skip列為成功。這是專案完整suite，不是全量WPT結果。

### CanvasPath 參數轉換與可重入畫布（2026-12-04）

- moveTo／lineTo／曲線／rect／arcTo／arc／ellipse 在介面邊界按順序轉成 unrestricted double；全部轉換完成後才忽略非有限值或檢查負半徑。共用Path2D轉換器，保留作者例外身分、以定義realm建立TypeError／DOMException，補正必要參數數目和function.length。作者轉換中可重設畫布，因此操作前重新取得current context，避免碰到舊native handle。
- 原本ellipse的布林endAngle未轉成0，CanvasKit的Number.isFinite(false)直接丟棄路徑；這不是dash輪廓精度問題。獨立副本三個真頁面負控制均失敗，修後新增10＋相鄰128項 **138/138、52000斷言**。兩頁官方element／offscreen `isPointInStroke.scaleddashes` 皆 **fail→pass**；新增兩整頁約固定清單0.005百分點。
- 只在第一次取得方法時選擇專用wrapper，一般draw函式沒有新增每次呼叫的分支。ABBA微測中位每輪一般draw wall **2.446→2.448µs**、CPU **4.018→4.032µs**；數值path wall **4.155→4.049µs**、CPU **7.055→6.323µs**，像素指紋一致。一般路徑差異不足以宣稱提升；不把局部微測當整頁效能。
- 正式合併fc9df65後，新增10項與官方兩頁再次全數通過；`../wpt-run/canvas-path-coercion-20261204/` 保存patch、來源hash、負控制、完整官方結果、ABBA原數據與彙整，`merged/` 保存合併驗證。超大CTM的有限float限縮、任意dash陣列等仍待下一階段，未算已解決。

### Typed OM 數值轉換與唯讀 map 的品牌（2026-12-04）

- 數值API重用geometryNumber的WebIDL轉換，Symbol／BigInt（含物件轉換結果）、非callable @@toPrimitive與無primitive結果都以介面定義realm的TypeError拒絕；作者自行拋出的例外保持身分。StylePropertyMapReadOnly.get／getAll／has先查私有品牌再轉換property，不再經由作者可覆寫的this.getAll間接分派。
- 修正前Window／iframe三個真頁面負控制全數失敗；修後新增5＋相鄰36項 **41/41、312斷言**。正式合併ecc6088後新增5項再次通過。五頁官方共 **73/73** 子項前後均通過，未算新增整頁；`test/wpt/typed-om-conversion-cases.json` 保存範圍。
- v1單元fixture將必要的declaration factory設為null；v2把可化簡成CSSUnitValue的add結果誤當CSSMathSum。先後改用實際CSS declaration及顯式CSSMathSum，保留所有原斷言並增加初值檢查，production沒有為了這兩個fixture失敗修改。負控制、失敗與修正後資料保留於 `../wpt-run/typed-om-conversion{,-v2,-v3}-20261204/`，合併結果在v3的merged目錄。
- 沒有加入通用JS成員存取trampoline；一般CSS/layout不走這些API轉換。語言層readonly assignment的精確例外realm仍是獨立缺口，沒有宣稱本次解決。

### 動畫 physical inset 與固定宣告取樣快取（2026-12-04）

- top／right／bottom／left支援數值長度、百分比與affine calc、font-relative units、auto／initial／unset的離散切換；缺少端點時使用當下underlying inset。樣式相依長度與easing每次重新計算，不快取computed結果；不支援的端點保留整條underlying track，避免略過中間keyframe後伸展錯誤區段。支援paused setKeyframes立即更新真實layout，清除後還原。
- 早期v1測試用了缺anchor-side的無效anchor()；v2改成有效語法並確認解析保留後，75項通過、官方setKeyframes由79/80→80/80。但v2兩組ABBA有排程／JIT雜訊，部分既有路徑CPU上升，因此未直接合併。所有舊結果保留，不挑掉慢樣本。
- v3按immutable frame identity快取既有數值／discrete宣告的解析結果，避免每幀對所有屬性flatMap、regex與parse；補動態underlying endpoint回歸。修改keyframe或stylesheet產生新frame list，弱快取自然失效。**76/76相關測試、623斷言**；官方setKeyframes 80/80、getKeyframes 1/1，新增一整頁約固定清單0.0025百分點。
- 暖機100000次後、重用同一fixture、不主動GC，每個方向七批100000次的ABBA中位CPU µs/sample：empty **0.446→0.114**、opacity **1.842→0.463**、numeric **2.280→0.932**、transform **4.062→1.689**。這是舊取樣路徑約58～75%下降，不包含DOM/layout/paint，也不把新增inset的工作量當成舊路徑加速。`../wpt-run/animation-insets{,-v2,-warm,-v3}-20261204/`保存分階段原始資料。
- logical inset、shorthand、inherit／revert／var、percentage-dependent min/max/clamp、add／accumulate及完整transitions仍未補齊。

### 三次提交後原生完整驗證（2026-12-04，09ab4dc）

- 固定實體副本 `.wpt-canvas-typed-insets-full-20261204`，2622個tracked files與正式09ab4dc逐byte一致、一般檔案nlink=1。原生Termux Bun 1.4.6 eaeb8564c、四workers、預設JIT，沒有hardlink。
- 原始結果 **3373 pass／42 skip／1 fail，3416 tests／595 files，125152斷言，693.43秒**。唯一失敗是既有live audio長繪圖追趕測試，讀到currentTime 0.576，當時wall 0.8848秒、下界0.7964；不將重跑結果覆蓋這次失敗。`../wpt-run/canvas-typed-insets-full-20261204/`保留完整log與來源／環境資料。
- 同一副本未改測試單跑1/1；另外時間戳診斷再次重現舊斷言失敗：wall1.0049秒時currentTime0.816，約1.54ms後音訊回呼追到1.040。直接證明這次失敗可由斷言早於補送造成，不能把固定sleep當音訊完成條件。
- 改為隔離子程序的可控clock／timer：五次140ms間隔各補1248frames，500ms間隔上限2000frames，普通批次512frames；檢查每批只保留一個timer、late yield為0、checkpoint、量化時鐘、PCM非靜音及關閉清理。重放48b6c91a以前的96ms政策時相同斷言失敗；現行實作24/24、10513斷言、686ms。不改生產排程，也不放寬為任意等待後通過。
- `../wpt-run/audio-catchup-diagnostic-20261204/`保留原測試、時序、負控制、測試來源hash與結果；完整suite仍按原始3373/42/1記錄，下一次全測沿用三個實作commit週期。

### Structured clone／IndexedDB 的 Error 接收 realm（2026-12-04）

- 沿用既有clone結果圖的exposure走訪，將Bun原生Error的七種標準prototype換成接收Window／Worker初始化時捕獲的prototype。不讀作者name／constructor，不再次clone，不改message／stack／cause或共享身分；已還原的非enumerable cause仍沿同一圖處理。SQLite格式與舊資料不變。
- 真實Window負控制兩項失敗，Worker一項原本就通過；修後新增6＋相鄰27項 **33/33、439斷言**。包含constructor被替換、Map／Set／array別名、循環cause與私有native Error品牌。正式合併後新增6項及官方兩頁再次得到相同結果。
- 官方IndexedDB structured-clone的Window `?101-last` 從 **16/25→21/25**，Worker **21/24維持不變**。Window仍有FileList造成的重複測試名稱harness error，加上ImageData與不可clone平台物件缺口；因此只計新增5個子項，整頁／全局百分比不增加。`../wpt-run/clone-error-realms-20261204/`保存固定來源、負控制、所有官方原始結果與merged驗證。
- 只在realm初始化建立七筆對照，及既有Error分支查一次Map；一般CSS／layout／render與普通clone圖分支沒有增加工作。這批沒有宣稱原生structuredClone已支援Error.cause，也未宣稱完整IDB serialization完成。

### Canvas 變換數值邊界的未合併實驗（2026-12-04）

- 實驗採Chromium的finite double→float saturation，補scale／translate／transform／setTransform的WebIDL轉換。真頁面兩項負控制重現缺口，但新增unit **3 pass／2 fail**，因此尚未合併或算通過增量。
- 原生CanvasKit直接probe證實兩個額外缺口：極大scale之後resetTransform留下0.9999999403953552而非1；singular setTransform會因shim把null inverse交給PathBuilder而throw。不能以放寬matrix斷言掩蓋，需另處理底層目前路徑／CTM的狀態管理。`../wpt-run/canvas-transform-boundary-20261204/`與固定實驗副本保留原始失敗及probe；這批沒有進入正式版。

### IndexedDB 拒絕不可序列化的平台物件（2026-12-04）

- IDB既有圖走訪在普通物件／geometry分支檢查renderer的私有品牌，拒絕Event、EventTarget（含IDB database／transaction／request）、MessageChannel、MessagePort及本realm global；不讀其expandos，不將它們悄悄變成空record。已關閉／移轉的port仍保持不可儲存品牌，跨iframe事件及改過prototype的真物件也會拒絕；只有偽造prototype的普通record仍可儲存。
- 原有Event私有欄位與EventTarget弱品牌直接重用；channel／port以弱集合補保留品牌。普通渲染與事件派送不加檢查，只有建立messaging物件增加登記。儲存時的原生clone types、array、已走訪節點略過新callback；不新增第二次圖走訪、磁碟操作或儲存格式。
- 真Window／Worker／iframe三項負控制全失敗，修後新增5＋相鄰22項 **27/27、272斷言**。合併後五項、兩頁官方再次通過相同子項，既有MessageChannel／Worker移轉測試也通過。官方Window `?101-last` **21/25→23/25**（仍有FileList重複名稱harness error），Worker **21/24→23/24**；新增4子項，仍不算新增整頁。
- ABBA普通儲存微測的合併CPU中位µs/op：flat **16.627→16.726（+0.6%）**，nested **37.066→37.815（+2.0%）**；兩個方向漲跌相反，輸出fingerprint相同。Wall flat各輪約14～15µs；nested控制32.5／34.9、候選164.0／31.4，有一段wall大幅超過CPU的等待，保留而未排除，不能宣稱整體零退步或加速。`../wpt-run/idb-uncloneable-platform-20261204/{runs,benchmark,merged}/`保存原數據。
- 一般structuredClone／postMessage對這些JS平台物件的拒絕仍待另外補齊；本批只修IDB的serialization contract，沒有宣稱全部平台型別完成。

### ImageData 私有品牌、跨 Window 與參數轉換（2026-12-04）

- 抽出共用私有品牌，外框架的真 ImageData 可交給本頁 accessor／createImageBitmap，不接受 prototype／toStringTag 偽造。buffer／length 使用 Bun 原生品牌及 native accessor；拒絕 shared／resizable backing，遵守轉換順序與 detached buffer 錯誤，捕獲 Window intrinsics 避免作者覆寫全域建構子。
- 對照 Chromium 的 overload generator、image_data.cc 及 WPT，修正兩／三參數 unmatched object 的 numeric fallback、四參數的 buffer-only overload，以及 signed dimension 上限；既有 page-scripts 將 `new ImageData({},1)` 誤期待 TypeError，改成 IndexSizeError 並保留 realm 檢查。v1/v2 的相關錯誤測試預期保留在實驗證據，沒有算成標準符合。
- v3 真頁面負控制四項全失敗；v4 新10項全通過，正式合併再次10/10，既有 readback／putImageData／bitmap／Worker 整合2/2。三頁官方 **2/3→3/3（8/9→9/9 子項）**，新增一整頁約固定清單0.0025百分點；早期版本相鄰66項曾通過，最終版本完整suite接著按三次實作提交週期驗證。
- v1/v3 微測發現 allocation 分支約增加0.06µs CPU，未直接採用。v4 普通 constructor 重用JS已配置的this，避免額外Object.create；readback仍沿用原像素陣列、沒有新增pixel copy。ABBA合併CPU中位µs/op：readback **0.1327→0.1310**、supplied pixels **0.2855→0.1255**、allocated pixels **0.1984→0.1726**；wall分別 **0.0950→0.0935、0.2352→0.1063、0.1028→0.1012**。小數值及GC有波動，不宣稱整頁加速；所有版本、負控制、來源hash和原樣本保留在 `../wpt-run/image-data-brands{,-v2,-v3,-v4}-20261204/`。
- 本批只補8-bit ImageData；float pixel formats、完整 structuredClone／IDB serialization 未完成。Worker 暫沿用原來與 OffscreenCanvas 配對的介面，不單獨換掉 constructor 導致 readback instanceof 回歸。

### 三次提交後原生完整驗證（2026-12-04，70edfee）

- 固定實體副本 `.wpt-clone-idb-image-full-20261204`，2633個tracked files逐byte一致且一般檔案nlink=1。原生Termux Bun 1.4.6 eaeb8564c、四workers、預設JIT；涵蓋Error realm、IDB不可序列化平台品牌、ImageData前置修正及音訊測試同步修正。
- 原始結果 **3394 pass／42 skip／1 fail，3437 tests／601 files、125303斷言，540.26秒**。音訊測試已通過；唯一失敗為QML parentless測試預期0個tile卻看到1個。完整結果不改記全綠。`../wpt-run/clone-idb-image-full-20261204/`保留來源、環境和單一fd日誌；第一次因snapshot的hardlinks欄位誤用空陣列而被runner拒絕，修正為false後才真正執行，兩份啟動紀錄均保留。
- 同一固定副本原parentless測試單跑1/1；受控加入650ms觀察延遲後，log明確顯示已到第2階段，舊斷言重現0/1。原fixture的400ms timer自動把tile重新接回，比對第1階段前就可能已跳過該狀態。
- 改為觀察第1階段及offscreen文字量測後，才由測試觸發重新接回；保留原3個斷言並增加2個階段確認。同樣650ms延遲下 **1/1、5斷言**；不改QML生產排程或可見性，也不靠放寬預期值。`../wpt-run/qml-parentless-handshake-20261204/`保存原測試、前後延遲對照、固定來源hash及正式樹結果。全測仍按三次實作提交週期，不因test-only修正再全跑。

### IndexedDB ImageData 與相容性格式 3（2026-12-04）

- 8-bit ImageData 保存私有尺寸／色彩空間及像素，重複 image、Map key、Set、Error.cause 共享同一還原物件；像素與外部另存的data／buffer獨立。參考Chromium序列化的raw pixel語意，不複製C++實作；在訪問該image時即快照，不受後續getter改值／detach影響，子陣列只複製自身範圍。忽略作者expandos、prototype、tag、public data／length／buffer getter，拒絕detached及Proxy。
- format-3 envelope只用於真正image，普通值維持format1、geometry-only維持format2。SQLite marker升為3；格式1／2遷移先取得寫入鎖、驗證schema和identity，再原子更新marker，不重寫舊bytes／keys／page版本。所有side tables完整驗證後才hydrate，重複或跨類別target、錯誤尺寸／pixel type均拒絕；host索引只見neutral placeholder。
- Window使用捕獲factory恢復品牌／pixel prototype。Worker沿用現有與OffscreenCanvas配對的父factory，保留readback instanceof關係，不宣稱Worker獨立realm或一般structuredClone／postMessage已支援ImageData。沒有改持久化位置、預設啟用策略或Canvas讀回copy行為。
- 原生Window／Worker／iframe三項負控制全失敗；v2 unit5/5後，真頁面抓到imageApi初始化先後錯誤而停止。v3把factory移至IDB接線之前，斷言不變；新11＋相鄰33項 **44/44、384斷言**，包含獨立程序持久化、legacy bytes原樣保存、identity rollback、generated key與錯誤record回滾。合併7136263後新增codec／page8項及官方兩頁再次一致。
- 官方 `structured-clone.any.html?101-last` Window **23/25→24/25**，仍有FileList失敗及duplicate Array測試名的harness error；Worker **23/24→24/24、整頁pass**。只計一個新增整頁，約固定清單0.0025百分點。真正舊format2 writer→新migration→舊已開connection拒絕下一交易／舊新open拒絕→新reader成功，另有實際程式對照通過。
- ABBA普通資料CPU中位µs/op：write flat **17.068→15.401**、write nested **36.649→35.612**、read flat **4.749→4.847**、read nested **4.086→3.852**；wall四者分別 **14.630→14.456、33.194→32.701、4.727→4.662、3.839→3.800**。四種輸出fingerprint一致，read flat約+2.1%而其他方向不同，不宣稱全面零成本或整頁加速。讀寫既有clone圖中增加私有品牌判斷，沒有第二次整圖走訪／每筆SQLite查詢。
- `../wpt-run/idb-image-data-v2-20261204/`保留負控制和初始化失敗；v3保存固定source hashes、全部原生測試、官方結果、跨版本compatibility、ABBA樣本和merged驗證。FileList、其他平台serialization及跨程序完整協調等仍待續，IndexedDB整項尚未完成。

### FileList 介面與 input 選取身分（2026-12-04）

- 原本 input.files 是帶 own item 的凍結 Array，DataTransfer.files 每次產生新 Array。現在 Window／Worker 暴露非法公開建構的真正 FileList 介面；私有跨 realm 品牌、唯讀索引／length、item(unsigned long)、迭代及 ordinary expandos 分別遵守介面語意。input.files 可直接共用真清單，null／undefined 或非 file input 不改選取，偽造原型或 Proxy 不會取得選檔能力。
- DOM 私有檔案陣列和公開物件分離；value=""／form.reset() 更換清單後 getter 更新，舊清單仍保留原來內容。頁面覆寫 length 不改表單提交資料。真實 HTMLDrag 和 synthetic DragEvent／ClipboardEvent 共用頁面的 DataTransfer 介面，以私有品牌驗證，未開放任何宿主檔案路徑，也未新增 DataTransferItemList 檔案拖入功能。
- 原生三項真頁面負控制全失敗。修後新增7＋相鄰19項 **26 pass／0 fail、309斷言**（pointer 的 Chromium 對照仍依原設定 skip）。官方 FileAPI/filelist-section/filelist.html **3/7→7/7**、HTMLInputElement files.html **21/24→24/24**；新增兩整頁，約固定清單0.005百分點，非全量重跑估計。
- v1 跨 iframe 斷言誤以 instanceof 能排除另一 realm；實際 probe 顯示它同時匹配兩邊，但 prototype 精準等於來源 iframe TypeError.prototype，故 v2 改為直接檢查 prototype。v3 靜態檢查另外發現新建構子與真拖曳物件身分不一致，補通用修正及回歸。`../wpt-run/file-list-interface-v{1,2,3}-20261204/` 保留負控制、失敗、固定來源hash與全部原始結果；v3 merged 保存正式合併再次驗證。
- ABBA 在未變動的 FileList getter 路徑（v2/v3 同碼）反覆讀取0／8／128個選檔，CPU µs/read **0.229→0.253、0.576→0.245、6.138→0.263**；wall **0.250→0.235、0.731→0.237、6.198→0.262**。空清單 CPU 多約0.023µs，並未宣稱所有路徑更快；非空清單不用每次重新暴露每個 File。無 CSS/layout 熱路徑改動。
- 這階段是 FileList 介面前置修正；IndexedDB FileList serialization、一般 structuredClone／postMessage、DataTransfer.items 仍待續，未算完成。

### IndexedDB FileList 序列化與格式 4（2026-12-04）

- 只有私有 FileList 品牌能通過 renderer indexed Proxy 的特例；包住真物件的另一層 Proxy、偽造或 revoked Proxy 仍拒絕，不執行其 traps。只讀取原本選檔器授予的內部 File，不保留宿主路徑、不重新開檔，也不讀作者 length／item／constructor／toJSON。
- 格式4以同一份原生clone圖儲存檔案清單表；還原成唯讀indexed Proxy後，僅含FileList的圖額外以非遞迴方式接回array／record／Map／Set／Error.cause引用。FileList與其File在圖外的別名、循環、插入順序，以及geometry／ImageData同圖還原均保留。遵守File API的sub-serialization；Chromium本地serializer註解也明載其FileList內外File不去重屬非標準行為，未照搬此差異。
- 一般record仍是format1，geometry為2、ImageData為3；它們不新增空FileList表、不走額外圖遍歷。SQLite marker升為4；1／2／3的原始record bytes、資料庫version和identity在原子migration後不變；失敗rollback。使用真正舊format3程式驗證，舊已開連線下一交易與舊新open均拒絕新格式，新reader可以重開讀取。
- 候選相關 **35/35、909斷言**；新增混合三種平台表回歸後，合計 **36項**。正式合併再次驗證新增10項（codec5＋真頁面2＋storage2＋跨程序1）。混合回歸首次使用錯誤的fixture建構子位置geometry.DOMPoint，修為geometry.interfaces.DOMPoint；未修改production或刪除斷言，原來源和失敗結果留在merged，修正後留在merged-v2。
- 官方Window structured-clone.any.html?101-last **24/25→25/25、整頁pass**，Worker維持 **24/24 pass**；新增一整頁，約固定清單0.0025百分點。真選檔器通道取得非空清單後，Window與Worker讀回File品牌、內容、metadata與別名；另以兩個全新host／renderer程序確認持久化，無外部網站依賴。
- ABBA普通record中位CPU µs/op，flat write **18.151→15.192**、nested write **41.197→33.974**、flat read **5.412→5.167**、nested read **4.095→3.907**；wall分別 **14.771→14.243、33.972→32.810、4.768→4.847、3.847→3.796**。輸出fingerprint一致，flat read wall小幅上升；不以微測宣稱整頁效能提升。`../wpt-run/idb-file-list-v{1,2}-20261204/`保留全部負控制、固定hash、官方結果、compatibility與benchmark資料。
- 一般structuredClone／postMessage的平台支援、IndexedDB其餘WPT與跨browser程序完整協調仍待續，沒有將整個IndexedDB標成完成。


### 三次提交後原生完整驗證（2026-12-04，f4d32a4）

- ImageData／FileList／IndexedDB FileList 三個 implementation commits 後，固定實體副本 `.wpt-idb-file-list-full-20261204` 的 2648 個 tracked files 逐檔相同，無 hardlinks。原生 Termux Android arm64 Bun 1.4.6 `eaeb8564c`，child env 移除 `BUN_JSC_useJIT`、保留 `BUNINU_IDLE_PRIORITY=1`，四個 worker。
- **3423 pass／42 skip／0 fail，3465 tests／611 files、126168 斷言，283.25 秒**，exit 0。`../wpt-run/idb-file-list-full-20261204/{snapshot.json,source-hashes.json,state.json,full.log}` 保存固定來源與完整原始結果。前一輪 70edfee 的 1 fail 原始紀錄仍保留；本輪包含 7136263 的明確 QML handshake，該測試通過。
- 首次 checkout 在啟動測試前因 inode 耗盡而失敗：原生端與 PRoot 均只餘 50 inode，儲存空間尚有約107GB。當次沒有跑 suite；已將本階段五份實驗副本封存成帶 SHA-256 manifest 的 ZIP，核對全部 bytes／CRC 後才移除展開副本。封存、失敗及各階段測試資料均保留。釋放後重新建立並核對副本才執行上述完整測試；後續以封存減少重複展開的 inode 消耗。


### Typed OM 跨 Window 的值品牌（2026-12-04）

- numeric／math／keyword／transform／unparsed／variable-reference 的私有值表由模組共用；同源 iframe 交付的真正物件可供另一個 Window 的算術、建構子、getter／setter 及 transform list 使用。保留來源物件身分及後續修改，結果物件與錯誤仍由被呼叫方法的 realm 建立，不修改來源原型。
- 既有 image 與 DOMMatrix 已採用跨 realm 私有品牌。這次沿用同類方式，不以作者 prototype／constructor 判斷，偽造、包裹 genuine value 的 Proxy 及 revoked Proxy 仍拒絕；typed-interface 參數與 receiver 檢查不觸碰作者 traps。CSSStyleValue 的原始屬性關聯跨 realm 保留，不能將外來 margin opaque 值誤當字串接受為 padding。沒有放寬跨來源 iframe 存取、沒有新增公開內部資料入口。
- 固定副本 `.typed-value-realms-20261204`：四個本機真 iframe 測試 **0/4 → 4/4**；相鄰 **41/41** 通過。六頁官方 WPT 修前修後均 **83/83** 子項全通過，未計入新增整頁。第六頁最初誤寫不存在的 inline/set.html，兩筆 incomplete 仍保存；正確 set.tentative.html 另跑 before／after，各15/15。`../wpt-run/typed-value-realms-20261204/` 保存負控制、固定來源 hash、原始日誌及對照摘要。
- 四輪 ABBA，CPU µs/op 中位 numeric read **1.388→1.362**、numeric create **1.380→1.282**、transform matrix **13.919→13.318**；wall **1.048→1.042、1.138→1.025、13.219→12.572**，輸出 fingerprint 一致。未觀察到局部退步，不以此微測宣稱整頁加速。一般 CSS／layout 未增加分支，realm 建立少配置八個 WeakMap。
- 此階段只修值物件的跨 realm 品牌；StylePropertyMap borrowed methods 的跨 realm 所有權、語言層 readonly exception realm、computed transform／插值及其餘 WPT 仍待處理。


### Typed OM 跨 Window style maps 與內部 append（2026-12-04）

- 借用另一 Window 的 StylePropertyMap 方法時，保留來源 declaration、computed registration、connectivity、image base 及可寫性；回傳的新值／陣列與錯誤使用被呼叫方法的 realm。來源與可寫性合併成單筆私有 WeakMap record，避免多層查表。修改 computed map prototype 不會取得寫入能力；偽造／包裹／撤銷 Proxy 在作者參數轉換前即拒絕。
- append 呼叫捕捉的內建 setter，不再查找作者可替換的 this.set；頁面覆寫 instance／prototype set 不會破壞內部追加。一般 CSS／layout 路徑沒有新增工作。
- 四個本機真 iframe 負控制 **0/4 → 4/4**；相鄰 **45/45**。六頁官方 WPT 修前修後均 **85/85**，逐一比對名稱與結果，未算新增整頁。來源與測試 hashes、原始失敗、v1 production 與 v2 結果保存在 `../wpt-run/typed-map-realms{,-v2}-20261204/`。
- 初版 microbenchmark 曾有讀值 CPU 上升，故沒有提交；改成合併私有 record 後再驗證。v2 分程序 ABBA 又觀察到 control 本身由約8降到4µs，整輪不可直接當成版本差異；原始資料保留。另採同程序雙版本充分暖機、15組短 ABBA／BAAB 相鄰取樣：CPU 配對中位差 read **−0.30%**、set **+0.47%**、append **+0.05%**；wall **−0.12%、+0.11%、+0.77%**。未觀察顯著局部退步，也未宣稱加速；保留此通用相容性修正。原始 CPU 中位µs/op為 **3.043→2.993、9.897→9.872、28.138→28.898**，分組配對比率和全體中位數屬不同統計，不混用。所有輸出 fingerprint 一致。
- 此階段仍未完成 CSSNumericArray 唯讀 indexed 行為、完整 computed transform／插值及其餘 Typed OM WPT。


### CSSNumericArray 唯讀索引與私有數學運算元（2026-12-04）

- 按 [WebIDL indexed legacy platform object](https://webidl.spec.whatwg.org/#legacy-platform-objects) 與 [CSSNumericArray](https://drafts.css-houdini.org/css-typed-om/#cssnumericarray) 補正：length 是 prototype 上的 branded readonly getter；indexed descriptors 可 configurable，但拒絕所有 index 重定義與既有 index 刪除，拒絕 preventExtensions，仍允許普通 expandos。跨 realm 借用 getter 驗證私有真品牌，偽造／Proxy／revoked Proxy 失敗且不觸發作者 traps。參考本地 Chromium BSD 的 css_numeric_array.h／idl，未複製 GPL/LGPL 程式。
- CSSMathValue 保留私有 operands，算術、轉換、比較、calculation 序列化只讀此陣列；第一次公開 values getter 才建立來源 realm 的 view，後續保留同一身分。作者改寫公開 iterator／length 只影響作者自己的迭代，不會竄改內部計算；operand 的 value 變更仍生效。一般 layout／CSS 核心計算不受影響。
- 真正負控制 **0/4 → 4/4**，相鄰 **49/49**。六頁官方 WPT 前後皆 **147/154**：arithmetic、to、toSum、equals、parse 五頁全過，cssMathValue 仍16/23，剩7個readonly assignment TypeError realm舊問題，未隱藏或視為成功。首次v1測試fixture漏傳factory options，三項在setup提早失敗；改正測試與benchmark後v2重新跑全部before／after，production未變。原始失敗、hash、corrected negative controls與結果在 `../wpt-run/typed-numeric-array{,-v2}-20261204/`。
- 同程序雙版本暖機、11組短ABBA／BAAB，CPU配對中位數 math create **−42.2%**、convert **−14.6%**、serialize **−23.9%**。完整公開readonly view有必要成本：create＋讀view **+22.2%**、重讀view **+87.6%**；整體CPU中位µs/op分別 **0.952→1.066**、**0.028→0.0525**，後者絕對增加約0.025µs。保留此通用正確性修復，但不聲稱所有微路徑更快。只算private math而不取公開view時免配置Proxy，全部輸出fingerprint一致。
- review另外指出既有unit leaf的公開toString可影響CSSMath字串化；此階段未混入修正。完整computed transform／插值、readonly assignment exception realm等仍未完成。


### 三次提交後原生完整驗證（2026-12-04，31be1f7）

- 跨 Window 值品牌、跨 Window style maps、CSSNumericArray 三個 implementation commits 後，以 `.typed-numeric-array-20261204` 固定實體副本執行原生 Termux `bun test --parallel=4`。2651個tracked files逐byte相同、無hardlinks；啟動及退出均再次核對SHA-256，保留預設JIT與BUNINU_IDLE_PRIORITY=1。Bun1.4.6 `eaeb8564c` Android arm64。
- **3434 pass／42 skip／1 fail，3477 tests／614 files、126245斷言，342.26秒**，exit1。唯一失敗是 `finished filter graphs are collectible without another audio pull`：source已回收，filter／gain仍留存。同固定來源預設JIT單跑 **3/3通過**；不將原完整輪次改記全綠、不增加等待、不修改斷言或停用JIT。
- `f4d32a4→31be1f7` 的整個lib/audio、engine-globals及此fixture／test無變更。前面已有JITWorkList保留根的證據，本輪僅能列為尚待新heap root釐清的間歇失敗；不能直接宣稱同一根因或真leak已排除。`../wpt-run/typed-om-full-20261204/`保留snapshot／source-hashes／full.log／state與三次audio-repeat原始結果。
- 為減少inode消耗，上一階段兩份已結束Typed OM候選副本已封存為各自artifact內的worktree-source.zip；核對CRC、SHA-256 manifest及nlink後才移除展開副本。當前full副本保持不變，可供下一批負控制。


### Typed OM 數值葉節點的內部序列化（2026-12-04）

- CSSMathSum／Min／Max 等序列化改用建立realm時捕捉的內建CSSUnitValue stringifier；不讀作者能改寫的value.toString／call／apply，不觸發其getter。直接String(unit)仍保留作者自訂行為，單位值後續修改與來源Window身分不變。一般CSS/layout不新增分支。
- 兩個本機回歸 **0/2→2/2**，相鄰 **53/53**；六頁官方仍 **147/154**，同7個語言層readonly error realm舊失敗，沒有新增失敗或整頁增量。`../wpt-run/typed-leaf-serialization{,-v2}-20261204/`保存負控制、固定hash、原始v1與v2全部結果。
- v1為了共用函式，讓直接unit.toString多一層wrapper，microbenchmark顯示約+6.8%CPU，故未提交。v2保留直接方法本體原碼，只捕捉內部呼叫。11組短ABBA／BAAB，CPU中位µs/op unit **0.104→0.107**、sum **0.287→0.281**、min **0.423→0.423**；wall **0.106→0.108、0.258→0.260、0.397→0.395**，fingerprint一致。相鄰配對CPU差約+2.9%、−9.6%、+0.7%，wall約+1.5%、+2.7%、−1.4%；不宣稱穩定加速，單位字串化原路徑未添加工作。


### Canvas roundRect 共用轉換與重入（2026-12-04）

- Canvas 2D 與 Path2D 共用roundRect WebIDL轉換：四個必要座標、拒絕BigInt、DOMPointInit按w/x/y/z順序、nullish字典與sequence轉換、iterator protocol／IteratorClose、按corner順序判定nonfinite和negative。保留作者拋出的原始例外；內建TypeError／RangeError使用已捕捉的頁面intrinsics，即使作者換掉全域constructor也不受影響。
- 座標／radius getter或iterator若重設畫布，所有作者hook結束後重新取得current context，再畫到新path；不繼續使用被刪的CanvasKit context。幾何body逐byte不變，未改CTM／dash，也未新增一般DOM/style/layout工作。
- 原生本機兩個page負控制 **0/2→2/2**；新增unit7＋page3，加相鄰112，合計 **122/122**。十頁官方element/offscreen badinput、nonfinite、negative/empty radius、DOMPointInit **2/10→10/10**，新增8整頁，約固定39877清單 **+0.0201百分點**（只計這批，不是全量最新通過率）。每頁done及harness status正常，原有通過未減少。
- `../wpt-run/canvas-roundrect-boundary-20261204/runs/native-roundrect-v1/`保留原始before/after、source hashes與逐頁JSON；正式合併使用測過的相同bytes。此批沒有跑效能benchmark，不聲稱加速。Worker的OffscreenCanvas inherited error realm、超大/奇異CTM等其餘Canvas缺口仍保留。


### IndexedDB explicit commit 與 listener／backend 錯誤（2026-12-04）

- 明確commit已開始後，success listener丟錯不再造成回滾；同一handler先commit再throw也保留提交。listener仍正常回報例外，沒有吞掉頁面error事件。未commit的running transaction仍因listener throw而abort。
- dispatch前若已committing，晚到backend request error仍強制abort，之後error listener的preventDefault不能救回失敗寫入；若error已交給script，handler取消它再commit，則保留後續queued work。對照Chromium Blink request的handled-error計數與transaction finishing guard，只改lifecycle分支，不放寬SQLite transaction、IPC或序列化。
- 原生Window／Worker各9個真SQLite情境：每realm原有4個錯誤結果＋5個保留正控制，修後 **18/18**，另讀新交易確認磁碟列資料符合commit／rollback。6unit＋2renderer＋43相鄰，合計 **51/51**。官方 `idb-explicit-commit-throw.any.html`／`.any.worker.html` **0/2→2/2**，新增2整頁，約固定清單 **+0.0050百分點**。
- `../wpt-run/idb-explicit-commit-20261204/runs/native-first/`保存固定source hash、真正負控制與before／after官方結果；正式使用測過的相同bytes。本批不改非IDB熱路徑，未跑效能benchmark、不宣稱加速。完整`idb-explicit-commit.any`另有不同object store scope被單一SQLite queue串行化的既有互等缺口，仍需處理，未將整類標示完成。


### 三次提交後原生完整驗證（2026-12-04，80d4860）

- Typed OM leaf 序列化、Canvas roundRect、IndexedDB explicit commit 三批之後，固定副本 `.wpt-canvas-idb-full-20261204` 的2658個tracked files與正式HEAD逐byte一致，regular files均nlink=1；執行前後都核對SHA-256。原生Termux Android arm64 Bun1.4.6 `eaeb8564c`，預設JIT、BUNINU_IDLE_PRIORITY=1、四workers。
- **3455 pass／42 skip／0 fail，3497 tests／619 files、126391斷言，612.54秒**。本輪音訊idle GC回歸通過；不將前輪31be1f7的間歇失敗紀錄覆寫，也不據此宣稱已確定其根因。這是專案suite，並非全量WPT通過率。
- `../wpt-run/canvas-idb-full-20261204/`保留snapshot／source-hashes／state與單一fd完整日誌。已完成的roundRect及explicit-commit候選副本分別封存到其artifact的`candidate-source.zip`，驗證CRC／SHA-256 manifest後才移除展開副本；此輪full副本保持固定，供下一批負控制使用。


### IndexedDB keyPath 陣列身分與 schema 隔離（2026-12-04）

- IDBObjectStore／IDBIndex的陣列keyPath改為每個wrapper懶建立一份公開快取，使用初始化時捕捉的realm Array。同一wrapper重複讀取保持身分，不同交易的wrapper彼此獨立；公開陣列仍可修改，私有schema／key extraction不受影響。string／null原路徑不變；升級abort還原metadata後，舊wrapper仍保持公開快取身分。
- Window／Worker各三種情境及iframe，共七項真頁面負控制均重現；修後新增7＋相鄰34項 **41/41、297斷言**。驗證升級中與普通write後重新開啟資料庫，主鍵及索引鍵均使用原schema。偽造／Proxy／revoked Proxy在觸碰作者trap前拒絕，getter反射不洩漏宿主權限。
- 官方object-store及index keyPath各Window／Worker四頁 **0/4→4/4**，子項 **4/8→8/8**，新增4整頁約固定39877清單 **+0.0100百分點**。原本成功的index單元素／多元素array key控制均保留。
- v1診斷曾誤把Window及iframe陣列realm當成既有正控制，實測它們也使用了host原型；v2只修正before預期觀察，正式候選及after斷言不變。兩輪來源hash、原始結果與修復前後證據保留於 `../wpt-run/idb-keypath{,-v2}-20261204/`，沒有把診斷腳本的預期錯誤算成產品回歸。
- 不更改一般CRUD、codec、SQLite格式或交易佇列；新陣列僅在首次keyPath getter時建立，沒有每筆資料的複製。此批未做benchmark，不宣稱加速；不同store scope互等與持久化並行隔離仍待續。


### AnimationEffect timing 查詢與指定值（2026-12-04）

- 新增AnimationEffect基底及getTiming／getComputedTiming。每次回傳呼叫方法realm的新dictionary，保留指定duration:auto／fill:auto與computed的0／none差異；使用私有animation時間，覆寫公開currentTime不會劫持查詢。idle／cancelled時間為null，支援paused、負delay／endDelay、fractional／infinite iterations、方向與easing。接收端驗證私有品牌，偽造／Proxy拒絕；查詢不改排程或播放狀態。
- timing建構重用既有easing parser與指定值快取，保留linear快速分支，回傳canonical easing並拒絕無效值。原sampleEffectTiming函式逐byte不變；公開currentIteration與dictionary只在API查詢時計算，不在逐幀取樣配置。
- 本機五項真頁面負控制 **0/5→5/5**，另3unit及76相鄰，合計 **84/84、676斷言**。官方getComputedTiming **0/41→26/41**、KeyframeEffect constructor **155/175→172/175**；setKeyframes **80/80**、at-property-animation **14/19**保持不變，逐名比對無既有pass退步。新增43子項，但**新增整頁0**，不增加全局通過率。
- getComputedTiming剩15項均要求目前Chromium IDL／timing.cc沒有的startTime欄位；原準備稿預估6項，實際還有整份dictionary比較也包含它，按實測15項失敗保留，不為舊WPT增加假欄位。constructor剩composite設定／預設及target；registered-property transitions仍5fail。完整duration union、updateTiming／effect ownership等另待處理。
- 原生四程序ABBA，每種case暖機100000次後七批100000次，既有sampler CPU中位µs/sample：empty **0.204→0.202**、opacity **0.793→0.755**、numeric **1.667→1.628**、transform **5.265→5.296**、insets **2.898→2.905**；wall **0.182→0.179、0.682→0.668、1.541→1.489、4.884→4.962、2.741→2.726**。全部fingerprint一致，未見明顯取樣退步；這不涵蓋API建構／新增查詢、DOM／layout／paint，也不宣稱整頁加速。
- `../wpt-run/animation-effect-readback-20261204/`保留來源／測試hash、負控制、所有官方原始結果與ABBA樣本；正式合併使用同一份已測bytes。


### IndexedDB 記憶體資料庫的 scope 排程（2026-12-04）

- 私有`:memory:`資料庫允許重疊readonly及與writer不相交scope的reader繼續前進；衝突檢查包含前面尚在等待的交易，防止reader插隊。writer仍全域串行，versionchange保持排他。共用SQL交易不擴大邏輯權限，reader abort不會回滾別人的writer；restart／rollback狀態不明時關閉queue，已成功COMMIT的writer不被後續reader restart失敗改記abort。
- 此路徑依賴單一coordinator完全控制私有記憶體庫，未複製整庫／資料圖。**持久化SQLite仍用FIFO**，不能在可能有外部writer時重啟reader snapshot；磁碟並行與跨browser-process協調仍待完成。儲存格式、clone wire format及非IDB路徑不變。
- Window／Worker兩個bounded負控制都重現舊版互等，持久化FIFO兩個正控制保留。v2新增16＋相鄰54，合計 **70/70、506斷言**；官方16頁全過、38子項全過。另對照其中4頁：within-database與explicit-commit的Window／Worker修前均harness timeout（已完成子項0、0、9、9），修後1、1、12、12完整通過，新增4整頁約固定39877清單 **+0.0100百分點**。其餘12頁只有after覆蓋，不算新增。
- v1功能通過，但短微基準一般read／write配對CPU約+11.2%／+4.6%，未合併。v2加入singleton快路徑、reader計數，省掉無工作時的額外microtask；原生同程序三版本交錯長測，每模式每版本暖機100000次、每樣本5000交易、15組ABC/CBA。v2配對CPU read **+0.17%**、write **+2.45%**，wall **+1.58%／+1.64%**；全部CPU中位µs/transaction **5.8449→5.8598、12.8448→13.0284**。預先列出的後半組配對CPU為 **+1.13%／−1.04%**。未觀察到v1那樣穩定的明顯退步，不宣稱加速或每條路徑零成本。較短v2測量的read CPU +6.23%及全部原始波動樣本也保留，未刪outliers。
- `../wpt-run/idb-memory-scopes{,-v2,-before,-benchmark-v3}-20261204/`保存凍結hash、v1來源快照、before／after全部原始結果及benchmark。正式合併的8個source／test檔逐byte等於通過驗證的v2；此批是keyPath、timing readback之後第三個implementation commit，接著執行固定副本完整suite。


### 三次提交後原生完整驗證（2026-12-04，765df32）

- keyPath 公開陣列隔離、effect timing 查詢、記憶體 IDB scope 排程三批之後，使用 `.wpt-idb-scope-timing-full-20261204` 固定副本；2670個 tracked files 與正式 HEAD 逐byte相同，regular files 均 nlink=1，測試前後驗證 SHA-256。原生 Termux Android arm64 Bun1.4.6 `eaeb8564c`，預設 JIT、BUNINU_IDLE_PRIORITY=1、四 workers。
- **3486 pass／42 skip／0 fail，3528 tests／624 files、126536 斷言，549.99秒**。音訊 idle GC 本輪通過；保留31be1f7的原始間歇失敗，不據此宣稱已找到全部根因。這是專案 suite，不是全量 WPT。
- `../wpt-run/idb-scope-timing-full-20261204/` 保留 snapshot／source-hashes／state／完整單一 fd 日誌。初次準備因原 AGENTS.md 權限0600、checkout0644差異而停止，當時未啟動測試且內容一致；複製原始750個檔案權限後，重新核對副本才開始上述測試。副本執行期間沒有修改來源。


### AnimationEffect.updateTiming 與播放狀態同步（2026-12-04）

- 補上 OptionalEffectTiming 的已知欄位轉換、驗證與原子更新；作者 getter 只讀一次，轉換失敗保留原值，重入已成功的更新不回滾。共用私有 timing 物件，保留指定 auto、paused currentTime 及既有 keyframe cache；更新後重新排完成期限與取樣失效，不重啟 canceled 動畫。finished 延長沿原時間線恢復，縮短不倒退已觀察時間；同 task 暫時結束可取消未提交通知，finish() 已提交事件仍保留。
- e5791a6 固定控制組與候選在原生 Termux、Bun 1.4.6／Android arm64 驗證：修前 5 個真頁面案例均在 missing updateTiming 負控制失敗；修後新增 6 unit＋5 page 與相鄰84個，共 **95 pass／0 fail、750 assertions**。官方 updateTiming **17/68→67/68，增加50個子測試**；剩1項依賴尚缺的 Animation.ready。getComputedTiming 26/41、constructor 172/175、setKeyframes 80/80、at-property-animation 14/19 均維持原結果；逐案例比對無 pass→fail，**新增整頁通過數為0**。
- 原生 AB/BA 效能守門保留實測正負差：既有五種 sampler 的 CPU **+0.66%～+4.82%**、wall **+0.40%～+3.82%**；API preparation 十二組 CPU **−10.09%～+4.72%**、wall **−4.75%～+6.56%**。所有 sampler checksum 與 preparation invalidation／timer／clear 計數一致。sampler 程式未加入新的每幀轉換，但本輪量測仍有小幅正差，**不能宣稱全面變快或零成本**；這批是通用相容性補齊。
- ready／finished promises、pending play/pause、公開 Animation／DocumentTimeline、playbackRate／反向播放、完整 effect ownership 等仍待補；不為過時 WPT 加入 getComputedTiming().startTime。證據：`../wpt-run/animation-update-timing-20261204/runs/native-first/`、`runs/native-bench-{ab,ba}/`、`benchmark-summary.json`；後續設計在 `../wpt-run/animation-pending-ready-20261204/design.md`。


### Canvas line dash 的轉換、所有權與重入（2026-12-04）

- setLineDash 完整走 iterable／WebIDL 數值轉換後才驗證非負有限值；錯誤保留作者例外，invalid value 維持原 dash。以私有陣列交付 CanvasKit，避免原本 odd array 被延長、even array 被保留引用，以及 frozen array 失敗。iterator／數值 getter 若 reset 或 resize 畫布，完成轉換後重新取得有效 context。
- prototype setter 使用定義方法 Window 的 captured TypeError，getLineDash 使用該 Window 的 Array prototype 回傳新陣列，支援跨 Window 借用且不洩漏宿主權限。一般 cached drawing 路徑未增加分支；setLineDash 邊界只在該方法首次查找時選定。Worker factory realm 的既有缺口仍保留。
- 固定 e5791a6 控制組與候選原生串行：四個真頁面負控制 **0/4→4/4**，新增9 unit＋5 page與相鄰119，合計 **133/133、52047斷言**。九頁官方 **8/9→9/9**，子項9/10→10/10；新增1整頁約固定39877清單 **+0.0025百分點**，沒有原pass退步。手動setLineDash頁的正控制／reset／scaled-dash hit-test均保留。
- 額外官方WebIDL sequence頁 **2/8→4/8**，generator及自訂own Symbol.iterator兩項轉為成功。其餘三項Array prototype／iterator prototype／hole accessor及URLSearchParams錯誤realm仍失敗，原始結果保留，不算新增整頁。這批未做benchmark，不宣稱加速；完整多段dash hit-test、超大／奇異CTM、SVG錯誤恢復等仍待處理。
- `../wpt-run/canvas-line-dash-20261204/{runs/native-line-dash-v1,extra-sequence/runs/native-sequence-v1}/` 保留固定hash、修前實際斷言失敗及全部官方前後結果；兩組來源均不在驗證中途切換。正式五個source/test檔逐byte使用測過的凍結版本。另發現roundRect／DOMMatrix先前錯誤呼叫IteratorClose，已獨立記錄，未混入此批。


### IndexedDB 持久化 reader snapshot 底層 A（2026-12-04）

- 新增只能由可信 host 明確要求的 SQLite readonly connection pool；**正式 persisted transaction queue 尚未接入，仍為 FIFO**。每個 active lease 有獨立 SQL snapshot，真正讀表後在同一 snapshot 驗證 identity、format、version 與 scope。只有 idle connections 限量重用，避免 active reader 上限造成相互等待死鎖；completed lease 無法再存取重用的連線。readonly、query_only、操作 whitelist／scope 共同限制，沒有對頁面暴露 SQL、Database 或檔案路徑。
- 僅明確建立 pool 時啟用 WAL，依實際 sqlite_version 檢查已修 WAL-reset 的版本，保留 FULL synchronization，未延長 busy timeout／複製全庫／新增 binary 或依賴。主連線關閉時嘗試釋放全部 readers，rollback／close 即使丟 falsey error 也保持錯誤與其他清理。reader 使用 Bun Database.filename 所表示的相同 runtime 正規化路徑；未將初稿對空白檔名的錯誤推測當成已證實舊 bug。
- 固定765df32控制組與A候選原生串行，Bun1.4.6 `eaeb8564c`、SQLite **3.54.1**。新增15個真SQLite＋7個fault lifecycle，以及相鄰39，共 **61/61、387斷言**。外部writer及主writer提交不改舊snapshot，新lease能讀新值；舊lease拒用、identity/schema/version錯誤不自動修補、read-only與scope檢查、回收後無WAL鎖均通過。控制組真開庫證明原本沒有reader factory，兩邊原persisted FIFO正控制均保留。這批只完成底層，**無新增官方WPT整頁主張**。
- 普通begin／CRUD方法本體不變。同程序雙版本長暖機（每模式每版本100000次）、15組交錯ABBA／BAAB、每樣本5000交易；配對CPU read **−2.05%**、write **+1.25%**，wall **+0.65%／+0.41%**。全部CPU中位µs/transaction **3.8784→3.9043、6.2562→6.1577**；配對比率與全體中位屬不同統計。未見明顯普通交易退步，不聲稱整頁加速。新lease checkout＋snapshot＋count＋commit 絕對中位 **9.113µs CPU／4.368µs wall**，沒有舊API對照，也不是持久化並行整體收益。
- `../wpt-run/idb-persisted-readers-a-20261204/runs/native-first/` 保留來源hash、runtime source ID、before／after探針、所有測試與benchmark raw samples。正式4個source/test檔使用凍結相同bytes。Stage B仍需接上scope scheduler、實際頁面／Worker／WPT，以及只按scope查store的效能處理；跨browser-process blocked／versionchange協調不由WAL自動提供。


### 三次提交後原生完整驗證（2026-12-04，5d17e6a）

- updateTiming、Canvas line dash、持久化 IDB reader 底層三批之後，使用固定 `.wpt-readers-animation-full-20261204` 副本，2680個 tracked files 逐byte相同、regular files nlink=1，前後核對 SHA-256。原生 Android arm64 Bun1.4.6 `eaeb8564c`、預設 JIT、四 workers。
- **3532 pass／42 skip／1 fail，3575 tests／630 files、126835斷言，297.85秒**。唯一失敗是既有間歇音訊 idle GC：source 已回收，filter／gain 在四個 GC 檢查時仍存在。本次完整結果保留為失敗，未以單獨重跑取代；也未確認屬於本批迴歸。
- `../wpt-run/readers-animation-full-20261204/` 保存 state、來源 hashes 及完整日誌；相同固定來源在 `../wpt-run/audio-idle-recheck-5d17e6a-20261204/` 另跑30次原始fixture皆通過，20次加入失敗時 heap snapshot 的fixture亦未重現。這只能證明獨立執行未重現，不能宣稱已修復或排除 runtime／負載因素；並行診斷另記錄。
- 四程序並行診斷第34例重現 filter／gain 未回收，同批其他三例結束後即停止（共36例，35通過、1重現）。離開 WeakRef 觀察job、再一次GC後的heap snapshot已無這些節點；證明該次保留是暫時的，尚未取得保留當下的root，不能據此更改測試期限或歸咎特定來源。


### WebIDL sequence 失敗不關閉輸入 iterator（2026-12-04）

- roundRect 與 DOMMatrix／DOMMatrixReadOnly 的 sequence 轉換錯誤改為直接傳遞，不讀取 iterator.return。作者 getter／數值轉換失敗時，generator 保持暫停並可繼續；正常完成與 next 失敗亦不額外關閉。對照本機 Chromium BSD `native_value_traits_impl.h:858–887` 及 `script_iterator.cc:473–480`，同時修正兩個先前誤要求 IteratorClose 的測試，記錄修正斷言的原因。
- 固定765df32控制組重現新增unit中的3個失敗及真頁面失敗；原生候選新增4 unit＋1 page與相鄰36項，合計 **41/41、346斷言**。頁面覆蓋 Canvas、OffscreenCanvas、Path2D 及兩種 DOMMatrix 共10組邊界情境。官方三頁前後不變：DOMMatrix **130/138**，element／offscreen roundRect badinput 各 **1/1**；沒有既有pass退步，**新增整頁0**，不增加全局通過率。
- 正式六個source/test檔逐byte等於凍結候選；`../wpt-run/sequence-iterator-close-20261204/runs/native-sequence-close-v1/` 保存前後原始結果與 hashes。本批只移除錯誤的失敗路徑副作用，未做benchmark，不宣稱加速。Canvas完整dash、Array prototype跨realm橋接及DOMMatrix其餘八個官方失敗仍未完成。


### HTML 未加引號的屬性尾端斜線（2026-12-04）

- 表單base-target回歸測試發現既有tokenizer將 `<base href=/assets/>` 的最後斜線切掉，錯誤存成 `/assets`，相對action因此解析成 `/submit`。保留原fixture，修正HTML解析器：`/>`候選先把斜線留在attribute token；若未引號值完整吃到該字元，便不是self-close。引號／ASCII空白外的斜線仍保留foreign-content自閉合語意，重複屬性被忽略也不改token判定。一般`>`路徑未新增額外掃描。
- 修前4個新unit中3項失敗、1項正控制通過，真頁面1項失敗；修後unit4＋page1及原base-target7全部通過。加上8個相鄰檔共 **53/53、626斷言**；涵蓋SVG／MathML、innerHTML、DOMParser及XML正控制。三頁官方前後均pass、共5子項不變，**新增整頁0**。
- `../wpt-run/html-unquoted-slash-20261204/runs/native-unquoted-slash-v1/`保存原生before／after與來源hash。候選也含獨立base-target修正，兩批分開提交；parser三檔逐byte使用已測版本。未做解析速度benchmark，不宣稱加速。原base-target v1的兩個失敗日誌仍保留，未用修改引號或放寬網址斷言消除失敗。


### 表單空 target 採用文件 base target（2026-12-04）

- 保留submitter formtarget優先於form target；選定值為空時，採文件tree order第一個HTML namespace的base[target]。該base的target即使空字串也停止搜尋；href與target可由不同base提供。每次提交讀取最新狀態，包括formdata事件中的修改／移除／重排；不因外來namespace的base而改變目的地。
- 7項本機GET／POST回歸在修前均失敗。修後保留未引號base網址案例，與前一批parser修正共同驗證 **7/7**；連同parser及相鄰共 **53/53、626斷言**。檢查Big5實際query/body、Referer、Origin及目的iframe，包含opaque目的frame仍用提交來源的Origin。三頁官方前後均通過、5子項不變，**新增整頁0**。
- 只改目標名稱的選取，不擴張既有導航權限或重用目的frame的來源權限。`_parent`／`_top`／sibling及新視窗仍需獨立處理initiator、sandbox與user activation，不算本批完成。依據與邊界在 `../wpt-run/form-base-target-20261204/routing-boundaries.md`，原始before/after日誌及最終成功結果分別保留在base-target與html-unquoted-slash artifacts。正式兩檔逐byte等於已測候選；未宣稱效能收益。


### 完整驗證與 Path2D sequence 舊斷言修正（2026-12-05）

- 固定 e1ab17d 副本在原生 Termux、Bun 1.4.6 `eaeb8564c`、`bun test --parallel=4` 完成：**3552 pass／39 skip／1 fail，3592 tests／635 files／127119 assertions，329.55 秒**。原始結果保存在 `../wpt-run/parser-form-full-20261204/`，不改寫為全綠。
- 唯一失敗是 `canvas-path2d-page.test.js` 漏改的舊斷言：fdaa843 已依 WebIDL 正確移除元素轉換拋錯時的 IteratorClose，但此頁仍期待 `iterator.return()` 被呼叫。Chromium `native_value_traits_impl.h` 的 `CreateIDLSequenceFromIterator` 也是直接傳回轉換例外，不關閉 iterator。其餘四個介面 realm TypeError 與原始 sentinel 身分均正確。
- 只修正該項預期為 false，保留例外、realm 與其餘正控制，不改 production。原生重跑該檔及兩個 sequence 回歸檔 **10/10 通過**，執行前後 source hash 一致，證據 `../wpt-run/path2d-sequence-assertion-20261205/`。
- 音訊 GC 測試本輪通過；先前偶發失敗仍保留待查，不能用本輪通過認定根因已修復。


### IndexedDB 持久化 scope 排程與 WAL 整合 B（2026-12-05）

- 持久化 SQLite 正式接入獨立 readonly WAL snapshots；同 scope 的 readers、互不重疊的 reader／writer 可前進，較早 waiting writer 阻擋後方重疊 reader，versionchange 仍獨占。單一 writer 使用 primary，commit／rollback 不重啟既有 reader snapshot；memory 排程實作不變。
- 每次交易在自己的 SQL snapshot 驗證 storage identity、format、精確 version 與 store scope。只查要求的 store IDs，不再列舉完整 schema。只有確定不支援安全 WAL 的 NotSupportedError 才退回 FIFO，其餘 I/O／identity 錯誤保持可見。保留 FULL durability、唯讀連線與操作白名單，頁面不能取得 SQL／磁碟能力。
- 固定5d17e6a控制與候選原生驗證：新增18 unit＋2 Window／Worker實例、相鄰68，合計 **88/88、518 assertions**。官方持久化設定16頁／38子項全過；其中4頁有真 before timeout→after pass，其餘12頁只有after證據。這4頁已在memory路徑通過，**不再次增加全域預設WPT整頁計數**。跨browser-process的blocked／versionchange協調仍未完成。
- 原生SQLite3.54.1，記憶體排程ABBA對照無明顯退步（paired CPU readonly −1.14%、readwrite −3.65%，wall +1.01%、−1.53%），不宣稱memory加速。持久化readonly wall中位數：原DELETE FIFO **21.213 µs**、舊程式手動WAL **9.732 µs**、新WAL scoped **9.150 µs**；主要改善來自WAL，同WAL後半樣本有約1–3%波動，不宣稱排程本身穩定加速。
- 另外以每交易確實改變資料、持續計數並重開庫驗證，三版本各 **2300筆**、FULL設定不變。9組輪替ABC/CBA全保留：原DELETE／舊WAL／新WAL單筆wall中位數 **1288.361／116.317／106.537 µs**，CPU **306.845／74.965／72.795 µs**。新／原paired wall −91.14%、CPU −74.65%；新／同WAL paired wall −7.87%、CPU −5.31%。後半方向相同，但仍只是本機小交易測量，不外推整頁或大型資料收益。先前same-value put結果未當作真變更寫入，原紀錄保留。
- Scope validation獨立測量：scope1、總store1／100／1000，wall約 **8.107→7.817／42.048→7.630／390.502→7.420 µs**；只說明移除無關schema列舉，不外推瀏覽器啟動。
- 證據分別在 `../wpt-run/idb-persisted-scopes-20261204/`、`../wpt-run/idb-persisted-scopes-performance-20261204/`、`../wpt-run/idb-persisted-scopes-changing-write-20261204/`。正式8個source/test/list檔逐byte等於已測凍結候選，均為獨立檔案（nlink=1）。


### DOMMatrix CSS none 與空白語法（2026-12-05）

- 重用既有CSS token parser，DOMMatrix／ReadOnly／setMatrixValue正確接受大小寫、註解及跳脫後的單一none識別字。只有原始空DOMString可直接建立identity；純CSS空白、純註解、NBSP、分裂識別字、global keywords等保持SyntaxError。失敗不改矩陣，原始toString例外與轉換次數保留；Worker仍拒絕CSS字串，數值建構不變。
- 原生凍結對照：unit **1 pass／3 fail→4 pass**，頁面 **1 pass／1 fail→2 pass**；含相鄰矩陣、realm、geometry與Typed OM，共 **32/32、832 assertions**。官方DOMMatrix-001 **130/138→138/138**；Worker CSS string **11/11→11/11**，逐項比對無倒退或刪除。新增 **1整頁，約+0.0025百分點**（39877分母）。
- 僅改顯式矩陣字串解析入口；未改每幀CSS layout／sampler，不宣稱效能加速。`../wpt-run/dom-matrix-none-20261204/`保存修前失敗、完整前後結果與source manifest，正式4檔逐byte等於已測候選，無hardlinks。Canvas其餘極端矩陣／dash／filter／跨realm缺口仍未完成。


### 三次提交後原生完整驗證（2026-12-05，74c6a24）

- 對74c6a24建立獨立固定副本，2691個tracked檔逐byte／mode比對一致、nlink皆1。原生Termux、Bun1.4.6 `eaeb8564c`、`bun test --parallel=4`：**3579 pass／39 skip／0 fail，3618 tests／639 files／127556 assertions，298.55秒**。
- 覆蓋bebf160的Path2D舊斷言修正、d8943d8的持久化IDB scope排程與74c6a24的DOMMatrix CSS語法。原生完整紀錄 `../wpt-run/persisted-matrix-full-20261205/`，修前失敗紀錄仍保留。音訊GC此輪通過，但不代表先前偶發失敗已找到根因。
- 這是repo完整test suite，不是39877頁官方WPT重跑；priority1–7與完整IndexedDB目標仍有已列明的缺口。


### 不存在全域變數的 ReferenceError realm（2026-12-05）

- 改寫層的missing-global helper建立時擷取頁面ReferenceError，拋錯時使用該建構子；正常變數讀取、typeof undeclared、undefined／null及作者getter原例外維持原樣。事後竄改公開ReferenceError getter不會影響內部例外，未放寬SES／host globals或改寫規則。
- 74c6a24固定對照Window重現constructor／prototype不符；Worker原本已符合，保留為正控制。新增unit與Window／Worker頁面加相鄰，共 **213/213、655 assertions**。官方 `idbkeyrange_incorrect.any.html` **6/7→7/7**，Worker **7/7→7/7**，新增 **1整頁，約+0.0025百分點**；實際根因是通用JS例外身份，不是SQLite。
- 只有helper建立時多一次擷取、缺少名稱拋錯時改建構子，成功讀取路徑不增加工作；未做benchmark，不宣稱加速。`../wpt-run/reference-error-realm-20261205/runs/native-first/`保留before probe、官方前後與所有focused結果，正式4檔hash與已測候選一致。

### IndexedDB 數值參數的 realm 與版本上限（2026-12-05）

- 沿用既有 `geometryNumber` 的 WebIDL ToNumber，補上 open(version)、bulk count、cursor.advance 和 DOMStringList.item 的 primitive／boxed BigInt、Symbol 與 ToPrimitive 錯誤；內部 TypeError 在介面初始化時擷取，作者 getter／轉換函式拋出的原值不替換。數值輸入保留 inline truncation／range，DOMStringList 的 unsigned-long wrapping 不變。
- 依 Blink 的 unsigned-long-long EnforceRange 與官方測試，open 的版本上限由不正確的 2**64 改為 Number.MAX_SAFE_INTEGER；2**53 同步拋錯，MAX_SAFE_INTEGER 實際可開啟。內部 SQLite 格式與舊資料不變，沒有對一般 put/get、clone、排程或 layout 加入工作；顯式數值 API 多 typeof guard，未做 benchmark，不聲稱零成本。
- 固定74c6a24負控制確認兩個 realm 的版本上限錯誤及 Window 轉換例外身份。原生 Termux 新增2項加相鄰26項 **28/28、286斷言**；官方14頁 **81/84→84/84子項、12/14→14/14整頁**，Window open 27/29→29/29、Worker 28/29→29/29，其餘12頁維持全過。新增 **2整頁，約+0.0050百分點**，未重算全局去重比例。
- `../wpt-run/idb-number-boundary-20261205/runs/native-first/` 保留修前正負控制、全部官方前後結果與來源 hashes；正式4檔與凍結候選一致。同步修正文檔仍稱 persisted FIFO 的過期描述；跨程序協調、sequence 邊界與其餘 IndexedDB 語意仍待完成。

### IndexedDB sequence 轉換的 iterator 與例外（2026-12-05）

- transaction 的 iterable storeNames、createObjectStore／createIndex 的 iterable keyPath 改用 WebIDL sequence 轉換；只讀取一次 next、先讀 done 再讀 value，錯誤時不呼叫 iterator.return。原本 Array.from 的 IteratorClose 會造成額外作者副作用，現已移除。介面自己產生的 TypeError 使用已擷取的 realm，作者拋出的 undefined／null／0／物件保持原值。
- 原生修前控制在 Window／Worker 都實際觀察到字串轉換失敗後讀取 return getter；成功 iterable 的順序、複合 keyPath、純字串 scope 和轉換中 close 仍為正控制。修後新增2項加相鄰35項 **37/37、304斷言**；官方8頁／156子項前後均全過，**新增整頁數0**，沒有用相鄰已通過頁重複計算收益。
- 改動限 sequence API 邊界，普通字串 scope、CRUD、SQLite 與渲染路徑不變；未做 benchmark，不聲稱 iterable 轉換零成本。`../wpt-run/idb-sequence-boundary-20261205/runs/native-first/` 保留固定來源與前後結果；控制74c6a24尚未包含數值修正，但兩個受測 sequence 入口與數值階段的基線逐byte相同，未混算其收益。跨程序協調與其他未覆蓋 IndexedDB 語意仍待續。

### 三次提交後原生完整驗證（2026-12-05，6513fd8）

- ReferenceError realm（fec5570）、IDB數值邊界（cf77bab）與sequence（6513fd8）之後，固定副本2697檔逐byte／mode一致，nlink全為1。首次完整輪出現5項明確mkdtemp ENOSPC與1項WebView逾時，發現後停止；不是程式修復成功或純競爭的證據。完整原始log／interrupted state留在 `../wpt-run/idb-boundaries-full-20261205/`。
- 將兩個已完成實驗副本封存ZIP、逐檔核對內容與manifest後移除展開副本，釋放inode；原生建立暫存目錄與64檔成功。再核對同一快照全部hash/mode，完全不改測試或timeout，重跑 **3586 pass／39 skip／0 fail，3625 tests／642 files／127569斷言，267.11秒**。原生Termux Bun1.4.6 eaeb8564c、四workers，結果在 `runs/native-after-space/`。
- 這輪包含上述7個新增測試，不含尚未合併的動畫ready或Canvas multi-dash候選；39個skip保持原條件。原先WebView逾時此輪未重現，未進一步斷言其根因；專案suite與官方39877頁WPT的計數仍分開。

### IndexedDB 剩餘範圍重新分類（2026-12-05，只讀盤點）

- 原始819個IndexedDB URL中的818個未通過，來自尚未實作IDB的舊輪，**不是目前失敗數**。彙整可找到的歷史focused結果，按URL path/query去重取最新檔案，114頁／1272子項有整頁成功證據（70 Window、44 DedicatedWorker）；它們跨commit/runtime，不冒稱這次HEAD全數重跑。來源、hash、去重限制完整保存於 `../wpt-run/idb-remaining-audit-20261205/`。
- 已確認的大宗環境缺口：185頁SharedWorker＋185頁ServiceWorker，舊輪都在harness啟動階段失敗、零子項，目前原始碼仍未提供這兩種環境。合計370頁為原819頁的45.2%、固定39877頁的 **0.928百分點潛在上限**，並非保證實作後都通過。需真正跨renderer的shared worker registry／MessagePort transport，再處理service worker registration與lifecycle，不能只加構造子名稱。
- 其餘335個Window／DedicatedWorker URL在此盤點沒有較新結果，先保留為未重驗證；舊錯誤多是當時沒有IDB，不能憑舊表杜撰新的backend缺口。另列有界transaction lifecycle清單供後續重測。
- Chromium `chrome/browser/process_singleton.h` 明確限制同一user-data-dir同時一個browser instance；目前單browser coordinator已跨renderer/Worker協調。兩個獨立browser顯式使用同一持久化目錄仍有versionchange／blocked通知限制，但屬profile多實例設計風險，**不把分散式資料庫協調誤列為官方IDB測試的必備功能**，亦未從中虛報WPT收益。

### Canvas 多段虛線的 stroke 命中（2026-12-05）

- isPointInStroke 原本只處理一組on/off，其餘pattern被當實線。多段pattern現在以現有CanvasKit WASM的ContourMeasure／getSegment組合曲線，保留各contour phase、closed seam join、cap及轉換後的狀態；只在這個顯式命中API進入新路徑。普通paint與二項dash的native路徑不變，沒有新增binary或dependency。零長單線沿用Skia自己的退化線預處理，不以JS猜epsilon；各失敗出口釋放WASM資源，保留dash數量與數值進度界限。
- v1漏掉零長線on phase，v2修正後新增unit為9/10，失敗是測試把端點誤當空隙。以 `/usr/local/bin/chromium-headless-shell` 156.0.8078.79確認offset4時x6應命中、x5.75命中、x6.25不命中；v3只修這一個錯誤期望並加內外點檢查，production與v2逐byte相同。v1/v2原始失敗、Chromium結果及hash均保留，未放寬邊界幾何。
- 原生v3新12項由修前0/12→12/12，加相鄰共 **122/122、52884斷言**。Window／Worker另用結構化負控制要求真實布林命中結果，API缺失／Worker錯誤不能算重現。官方9頁／10子項前後全過，**新增官方整頁數0**。
- 原生ordinary fillRect／current-path fill的ABBA全部像素指紋相同，8個measured樣本每側：wall中位258.850→233.365ms（−9.85%）、CPU258.775→232.400ms（−10.19%），總wall−9.23%、CPU−9.15%。這組未見一般繪圖退步，但舊繪圖程式未變，不能把波動解讀為新helper使一般paint加速，亦非整頁效能結論。
- `../wpt-run/canvas-multi-dash-20261205/validation-v3/runs/native-multi-dash-v3/`保存前後、相鄰、官方及raw bench；暫換檔案後已核對原bytes/mode還原，再將測過的4檔正式套入。其他Canvas極端CTM、SVG recovery、filter／IDL缺口仍保留。

### 舊編碼第4項原定816頁結案（2026-12-05）

- 重新對帳原清單為584個form、230個href及2個direct encoder頁；先前814成功證據確實缺GBK／GB18030直接encoder兩頁，而非還差兩種表單導航功能。8c1c8d1原生Termux重跑：GBK **49/49**、GB18030 **254/254**，兩頁harness完成、無網路／基礎設施錯誤。原定816項均已有成功證據，但為跨批次合併，不冒稱816頁本輪全部重跑。
- 舊baseline兩頁各1子項成功，本輪全過；原始URL與歷史814結果的對帳在 `../wpt-run/priority4-encoding-audit-20261205/`，本輪raw在 `../wpt-run/priority4-idb-lifecycle-20261205/`。只完成原編碼範圍，不宣稱所有HTML表單／跨context導航已完成。

### IndexedDB 刪除object store同步失效索引（2026-12-05）

- 刪除store時清空其index metadata並標記現存索引失效，保留舊handle的name／keyPath；沿用現有upgrade snapshot在abort時還原原有索引，新建索引保持deleted。與Blink `IDBObjectStore::MarkDeleted`／`RevertMetadata` 的處理一致，不改SQLite儲存格式、交易排程或普通讀寫路徑。
- 新增Window／Worker各3種本機回歸：舊store刪除＋同名重建後abort、新store刪除＋同名重建後abort、刪除重建正常commit。檢查刪除當下、abort同步返回、事件與重開後的真實資料／schema；修前 **0/6→修後6/6**。連同相鄰共 **37/37、275斷言**，來源hash前後一致。
- 官方index-metadata-revert Window／Worker **4/6→6/6**；multiple-metadata-revert Window **1/3→3/3**。相同multiple Worker修前harness逾時、修後3/3，原逾時保留，沒有把零斷言當成同根因重現。另6頁相鄰abort-order／large-results／store-metadata全部通過。本批明確斷言修復3整頁，額外Worker逾時轉綠不當作已證明因果的增量。
- 後續deactivation-timing Window／Worker均4/5，剩「native event兩個listener之間的microtask checkpoint」；這是新定位的通用callback時序缺口，本批未混修。26頁生命週期清單目前只跑到12頁，剩14頁保留未測。證據 `../wpt-run/idb-deleted-store-indexes-20261205/` 與原始baseline `../wpt-run/priority4-idb-lifecycle-20261205/`。

### IndexedDB 升級交易結束後的open request狀態（2026-12-05）

- complete／abort的listener及其microtasks結束後，透過既有task cleanup清除open request的transaction並回到pending，不再等後端最終open回覆才清理。之後success／error仍在原排程送達，恢復done；不改一般交易／CRUD路徑，並釋放transaction對open controller的引用。
- 六個Window／Worker本機案例涵蓋正常commit、主動abort、未處理request失敗造成abort。第一版修前 **0/6**，均明確在下一task仍讀到舊transaction；最終版加查兩層microtasks、第二listener、pending時result/error限制及最後done。最終新增6＋相鄰31，共 **37/37、275斷言**。
- 原生官方6頁upgrade lifecycle＋4頁request result/error，共 **10頁、20子項全過**。其中5頁有本輪修前斷言失敗的證據（backend-aborted Window／Worker、committed Window／Worker、user-aborted Window），另user-aborted Worker只有after，不冒稱6頁全有before對照。沒有用暫停後尚未執行的清單補成功數。
- 對照本機Chromium156的相同fixture：transaction、事件／microtask、pending及error時序一致；Chromium已快取過的result在pending仍可讀，raw保留。此處依其IDBRequest::result中的pending檢查及官方request-result測試保留InvalidStateError，不把CachedAttribute的觀察當成規範要求。未宣稱全部六種操作逐屬性與Chromium相同。
- `../wpt-run/idb-upgrade-request-lifetime-20261205/`保留初版／v2／final來源hash、全部測試及Chromium結果。額外worker-termination-aborts-upgrade頁harness timeout／0子項，已定位`postMessage(); close()`丟棄已排出的訊息，獨立交由Worker修正；不算本批通過。callback之間checkpoint與versionchange/blocked時序仍待完成。

### 三次提交後的完整測試（4553d41，2026-12-05）

- 在逐byte／mode核對、無hardlink的獨立快照，由原生Termux Bun 1.4.6執行 `bun test --parallel=4`；結果 **3610 pass、39 skip、0 fail，128739斷言，646檔，255.91秒**。來源hash在執行前後一致，輸出與state保存於 `../wpt-run/idb-lifecycle-full-20261205/`。
- 這是專案完整單元／整合測試，不是39877頁WPT全部重跑；39個原條件skip仍未被當成成功。完成後重新計算每3次提交執行一次完整測試的週期。

### CSS 二維matrix接入computed style與實際畫面（2026-12-05）

- 原本inline／Typed OM能保存`matrix()`，但computed transform變成none，畫面、bounds和hit-test沒有套用矩陣。現在用現有CSS token與數值解析，建立不可變的六係數operation，沿既有affine路徑完成繪圖、命中與computed map。保留前後transform順序、百分比參照框、transform-origin及resize；matrix的e/f仍為CSS像素。只對matrix list進入新解析分支，沒有新增依賴。
- 註解可能含括號與matrix字樣，已加token化後的重入防護，避免fallback無限遞迴。非法參數／型別不再只套用旁邊的有效transform。動畫暫保留整條endpoint離散切換，避免新增matrix被當angle產生NaN或丟掉相鄰operation；真正矩陣插值、3D與其他未支援transform仍待完成。
- v1測試漏傳內部animate的controller，原始0/6包含fixture錯誤，不算真實缺陷。v2僅補三處參數、未改斷言；原生負控制為unit **1/6**、真頁面 **0/4**，after新增10項與相鄰合計 **42/42、258斷言**。另外真頁面probe明確確認修前inline有值而computed為none、bounds未變，修後三者一致。
- 官方原始static reftest 001/002/003/004/007以本機來源繪圖、與各自reference的PNG逐byte比較，由 **0/5→5/5**，不是放寬像素容差。五頁testharness選測逐子項比對無pass→fail，整頁通過仍3/5；不把reftest的新增5頁計入原39877個testharness分母。
- ordinary sampler效能守門發現同程序第二組偏慢：交換新舊import／fixture順序後opacity與transform仍是第二組較慢，不能用第一方向宣稱production退步。正反方向等權幾何比率：opacity wall−4.23%／CPU−7.23%、numeric +1.57%／−1.11%、transform +1.04%／−0.18%、insets +0.37%／−1.79%。短empty樣本仍有偏差，另以每樣本200萬次、warmup200萬次正反測量，wall約+0.14%、CPU約+0.74%；全部輸出指紋一致。這些是微型量測及順序偏差診斷，未見穩定一般取樣退步，不宣稱整頁加速或統計等價。
- 功能／raw來源hash在 `../wpt-run/css-matrix-computed-v2-20261205/runs/native-first/`；v1失敗及所有正反方向bench保留於 `../wpt-run/css-matrix-computed-20261205/`，含`benchmark-summary.json`。項目3與5仍未完成。

### 繼承來源的iframe建立Dedicated Worker（2026-12-05）

- 驗證Worker關閉時發現既有constructor以`new URL(document.URL).origin`判斷來源，使about:blank／srcdoc錯成null而拒絕父來源腳本。改在constructor取一次既有可信`documentOrigin()`，初始URL、redirect最終URL及worker儲存來源共用同一snapshot；data worker仍為opaque，sandbox不會因父文件來源取得權限。沒有變動一般事件、style或layout路徑。
- 原生before probe確認blank／srcdoc錯誤拋SecurityError，同時opaque／cross-origin拒絕控制成立；after涵蓋blank/srcdoc直接載入與同源redirect、opaque sandbox拒絕且不fetch、跨源constructor／redirect拒絕、data worker不能存IDB。新增4項＋相鄰25項 **29/29、104斷言**。
- 五頁官方Window／Worker Blob及XHR控制均harness完成、各1/1成功。runner最後因close-worker-with-xhr-in-progress的networkErrors而停；逐項查原測試在100ms後主動terminate，唯一錯誤正是其trickle圖片XHR的AbortError，屬預期取消。保留runner原failed狀態與raw，另外記錄人工分類，不將網路錯誤欄全數忽略，也不為此重跑已成功案例。
- 證據：`../wpt-run/worker-inherited-origin-20261205/runs/native-first/`。Worker出站訊息清理與SharedWorker／ServiceWorker仍另批處理。

### Worker self.close保留已送出的訊息（2026-12-05）

- 區分Worker自己的關閉與擁有者取消：`self.close()`停止後續Worker task、取消網路／XHR／IDB並清理仍由Worker持有的ports，但已送到擁有者queue的訊息繼續依序派送。`terminate()`及creator iframe移除仍會取消這些訊息。關閉後尚有出站task的Worker保持可被creator清理；已交給listener的port在作者立即再次轉送時不被舊task誤清除。
- 丟棄的訊息會清理尚在轉移中的port及其排隊的巢狀transfer，不呼叫作者方法；使用迭代走訪避免大量transfer造成參數／遞迴限制。未變更普通layout／style路徑，未宣稱效能加速。
- 真實before probe以獨立MessagePort見證Worker已執行及task barrier：不close收到兩則、self.close收到零則，並非把timeout當作訊息遺失。原生候選新增與相鄰 **45/45 tests、138斷言**，包含同一task／Promise checkpoint的後續訊息、立即再次轉送、外部terminate、iframe disposal與IDB startup取消。
- 官方Worker close與IDB termination共5頁／9子項通過，補跑XHR terminate控制1頁／1子項通過。新增的port-termination控制仍harness timeout；固定4553d41舊版同樣timeout／零子項，且原始碼確認MessagePort事件target錯指Worker scope，另批修復，不把這一頁列為成功。原runner failed狀態、所有raw與後續補測分別保留於 `../wpt-run/worker-close-outgoing-20261205/v3/runs/native-first/`、`native-supplement/`，來源hash前後一致。
- SharedWorker／ServiceWorker、callback之間的microtask checkpoint及其餘IDB生命週期仍待完成；本批為完整測試後第3次提交，接著在固定快照跑專案suite。

### 三次提交後的完整測試（22b8e75，2026-12-05）

- 在2711個tracked檔案逐byte／mode核對、無hardlink的獨立快照，由原生Termux Bun 1.4.6執行 `bun test --parallel=4`：**3635 pass、39 skip、0 fail，128830斷言，3674 tests／651 files，261.74秒**。執行前後來源hash一致，記錄位於 `../wpt-run/worker-close-full-20261205/`。
- 包含二維matrix畫面／computed整合、繼承來源Worker與self.close訊息修正；尚未包含callback checkpoint、MessagePort target及動畫插值候選。這是專案suite，不是官方WPT全量重跑，skip未計入成功。

### 二維matrix動畫真正插值（2026-12-05）

- `matrix()`不再只在兩個endpoint之間離散切換。獨立純JS數學helper按Chromium BSD gfx與CSS Transforms的分解方式，插值平移、帶正負號的縮放、shear及最短旋轉，再組回矩陣；不是直接對六個係數線性相加。保留相鄰transform順序、明寫rotate的角度路徑、缺少function時的identity補齊、百分比與transform-origin對即時盒尺寸的依賴。奇異endpoint保留整串離散；可逆endpoint之間的反射允許中間scale為零。
- 修前真頁面probe確認static矩陣已正常，只有動畫中點錯成endpoint；engine四項與三個頁面斷言確實失敗，另外兩項既有離散邊界維持成功。候選新增、舊matrix與相鄰合計 **53 tests／388斷言全過**，包含computed Typed OM、實際geometry／hit-test、截圖像素、resize、zoom及反射。
- 官方computed interpolation由 **2/82→4/82**；inline **0/41**、Typed OM transform **7/33**、normalization **28/28**、interpolated map **1/1**保持不變，沒有既有成功子項退步。新增2子項，**新增整頁0**；unmatched suffix、3D／perspective及其餘動畫語意仍待完成。
- 原生正反兩個fresh process同時交換module與fixture順序，普通sampler每批50萬次，empty每批300萬次；warmup同量，每側每方向8個measured樣本，全部狀態／輸出指紋一致。等權平衡後median wall／CPU變化：opacity **+0.57%／−0.95%**、numeric **−0.61%／−0.73%**、普通transform **−2.41%／−1.36%**、insets **−1.35%／−1.66%**、empty **−0.64%／+1.18%**；未見穩定普通取樣退步。這是舊workload微型量測，不宣稱新增矩陣分解無成本或整頁加速。
- 原始結果、所有正反方向樣本、hash／mode還原紀錄在 `../wpt-run/css-matrix-interpolation-20261205/runs/native-first/`、`bench-native-first/`。正式6檔逐byte等於已驗證候選；暫時離散的舊none測試改為奇異endpoint，並新增none到可逆matrix必須插值的相反控制，未放寬斷言。

### Typed OM數值型別與property相容性（2026-12-05）

- StylePropertyMap的set／append先完成WebIDL variadic union轉換，再以私有numeric/math record判斷維度及property相容性；不再把CSSNumericValue任意轉字串，讓unitless zero、錯誤維度或transform等不接受數值的property混過檢查。讀取平台物件私有資料，避免作者覆寫type／unit／value／toString影響內部轉換，並保留後續參數getter修改較前值及例外的順序。
- 以Bun.JSON5從Chromium BSD css_properties.json5產生191個property／10組mask的4.5KB表；查詢Map於首次numeric assignment才建立，普通CSS layout／style計算不查表。補完整BSD授權、來源commit／hash、產生器及NOTICE。原生產生器輸出與候選metadata逐byte相同；此項不宣稱整頁效能加速。
- 原生修前真probe確認錯誤numeric transform被接受且改掉原值，字串transform正控制仍正常；修後新增與相鄰 **25 tests／209斷言全過**，含跨realm品牌／例外、作者getter、unitless zero與維度、shorthand／custom property、變動與拋錯的參數coercion。正式runtime／generator／授權逐byte等於候選，兩個測試僅移除過期draft標頭註解。
- 六頁官方逐名比對無成功回歸：transform **7/33→30/33**、width **80/95→83/95**、margin **140/161→153/161**；opacity **28/31**、animation-duration **30/32**、display **43/60**維持。共新增 **39子項、0整頁**，未把其他reification或序列化缺口標為完成。原始before／after／generator結果與hash保留於 `../wpt-run/typed-property-type-boundary-20261205/runs/native-typed-types-v1/`。

### IndexedDB native callback 之間的 microtask checkpoint（2026-12-05）

- 原先只在整個 task 結束清理交易，第二個事件 listener 看不到第一個 listener 排入的 microtasks，新建交易也沒有及時失效。現在只有內部明確標記的 native task event 會在完整 callback（含 onhandler return-false、例外回報及來源 context 還原）後 checkpoint；同步 dispatchEvent／click／reset 與巢狀作者事件保持同步，不用 isTrusted 猜測。頁面與同 agent iframe 共用待清理交易集合，DedicatedWorker 保持獨立，dispose 會移除 owner。
- 新增7個 unit、4個真頁面回歸，加相鄰共 **73/73、167斷言**；修前負控制確實有到件與錯誤順序。官方 deactivation-timing Window／Worker **4/5→5/5**，upgrade 時序各3/3維持，共4頁16子項全過，新增 **2整頁（約+0.0050百分點）**。只為IDB接上此明確事件入口，不宣稱所有非同步DOM事件或全部IDB語意已完成。
- v3／v4普通八listener派送取樣總時間分別+6.76%／+3.30%，因此未合併。v5將checkpoint接入既有realm callback包裝，原生8個交錯獨立process各測一／八listener、每例262144次：頁內取樣中位−20.87%／−9.16%，總和−18.34%／−6.20%；八listener CPU取樣總和仍+3.69%，含同工作量暖機則−6.34%，CPU中位不變。未見一致整體退步，但不聲稱CPU穩定加速或整頁收益。
- `../wpt-run/event-callback-checkpoint-20261205/v5/runs/native-checkpoint-v5/` 保存所有raw、source hash/mode與review-summary；v3／v4原始結果保留。正式7檔與v5凍結測試來源一致，函式時序修正沒有新增layout／afterTask工作。

### 文件替換後的動畫 finish 通知（2026-12-05）

- renderer 重用動畫engine時，dispose 原先永久設為disposed，後續新文件動畫雖能到finished狀態，卻不再送finish事件。改用generation辨認排程所屬文件：舊microtask失效，新動畫正常派送；不改一般動畫sample、插值或frame排程。
- 新增真實KeyframeEffect.updateTiming回歸，同時要求丟棄舊通知、新動畫狀態／opacity正確及只收到new:finish。原生修前0/1，結構化證據為events空陣列而finished／opacity已正確；修後1/1，加相鄰共 **32/32、330斷言**。沒有新增官方整頁成功數或聲稱效能收益。
- `../wpt-run/animation-engine-generation-v2-20261205/runs/native-first/`保存before／after與來源hash。獨立runner以兩份engine搭配同一組相鄰依賴，未修改正式樹；正式套入2檔與已測候選逐byte一致。這是ready動畫後續整合需要的獨立生命週期修正，ready及其餘動畫語意仍未結案。

### 三次提交後的完整驗證與IDB剩餘生命週期重驗（2026-12-05）

- matching matrix插值、Typed OM數值型別、native callback checkpoint累積三次提交後，固定a5d8e80的2722檔快照逐byte／mode核對、nlink皆1，由原生Termux Bun1.4.6四workers執行完整suite：**3666 pass、39 skip、0 fail，129053斷言，3705 tests／658 files，269.80秒**。來源前後hash一致；`../wpt-run/event-checkpoint-full-20261205/`保存原始輸出。這輪不含稍後提交的generation修正，並非全量官方WPT重跑。
- 在5aed010另外重跑5頁尚需確認的IDB生命週期：empty transaction Window／Worker、inflight worker termination、transaction-lifetime Window／Worker，**5/5頁、9/9子項**全過；包括先前定位的No Blocked事件時序。`../wpt-run/idb-lifetime-checkpoint-recheck-20261205/`保存本輪完整來源hash及逐頁結果；不把其他未跑的IDB頁一併算成功。

### ARIA sequence<Element>失敗不關閉使用者iterator（2026-12-05）

- 依WebIDL sequence轉換與Chromium NativeValueTraits的直接例外傳遞，移除element轉換失敗時多餘的IteratorClose。保持先驗證receiver、只讀一次next、原本反射陣列與作者拋出的0／null／物件不變；沒有更動普通繪圖／樣式路徑或新增依賴。
- 原有interface單元錯誤期待generator已關閉，此輪更正該斷言並保留修前來源／測試成功原始log。獨立結構化負控制實際觀察到return getter被讀及generator提前關閉；新增unit修前2/4、真頁面1/2，修後新增與相鄰 **14/14、196斷言**。另查borrowed setter的例外realm、各iterator階段作者例外及成功snapshot，沒有僅靠反轉舊斷言宣稱修好。
- 官方shadow-including-root **7/7**、accessibility-values **49/49**前後均過，新增官方整頁數0。`../wpt-run/aria-sequence-iterator-close-20261205/runs/native-aria-sequence-v1/`保存全部前後、官方與hash／mode復原紀錄；正式4檔與已測候選一致。

### 不同 transform 函式的二維矩陣後綴插值（2026-12-05）

- 相同前綴仍逐函式插值，保留多圈 rotate；第一個不同函式起，依原順序合成其餘二維矩陣再分解插值。百分比 translate 延後到已知參照框時求值，computed Typed OM 使用零尺寸參照；CSSOM used value、繪製與命中共用現有 resolver，resize／transform-origin 不會鎖住舊尺寸。奇異或溢位的端點回退整個列表，3D／perspective 仍另待實作。
- 固定來源修前：新增 engine 2/7、page 1/3；更新的原 computed-page 測試 4/5。修後含相鄰測試 **64/64、539斷言通過**，涵蓋非交換順序、前綴轉圈、百分比 resize、origin、geometry／hit-test、截圖像素、奇異與溢位回退。舊測試期待尚未支援的 mismatch 採離散值已過期，改為同輸入的解析式係數斷言，另保留真正不支援的3D整列回退測試。
- 官方六頁逐子項對照無原有成功退步：list-interpolation **12/76→24/76**；computed 4/82、inline 0/41、Typed OM transform 30/33、normalization 28/28、interpolated map 1/1維持。**新增12子項、整頁0**；不把局部成功當完整transform支援。

### 三次提交後的完整驗證與剩餘範圍重驗（2026-12-05）

- 固定 d5297ea 的 2727 檔快照，來源逐 byte／mode 相同且 nlink 全為 1，原生 Termux 執行完整專案 suite：**3684 pass、39 skip、0 fail，129250 斷言，3723 tests／663 files，271.58 秒**。前後來源 hash 一致；`../wpt-run/matrix-suffix-full-20261205/` 保留紀錄。不是全量官方 WPT 重跑。
- 同一固定來源重驗 IDB abort ordering、metadata rollback、large-request abort 及 worker termination：**11 頁、37 子項全部通過**，原始結果在 `../wpt-run/idb-abort-recheck-20261205/`。這些頁面有舊成功紀錄，不全數當新增收益。
- 原始項目 7 的重驗另保存於 `../wpt-run/priority7-element-internals-audit-20261205/v4/`；當時 30 頁中 21 頁有成功證據，3 頁本輪真失敗（part-lang、part-dir、disabled-delegatesFocus），6 頁仍待驗。該 runner 曾在兩個連續失敗後繼續，保留原始結果並修正後續批次停止判定；不將未驗項目算成功。

### 語言選擇器與 Shadow Part 的即時更新（2026-12-05）

- 補齊共用 `:lang()` 解析及匹配：CSS identifier／string 列表、空語言與未知語言的區分、ASCII 不分大小寫、`xml:lang` 優先、斷開文件後的繼承及跨 ShadowRoot host 繼承。語言範圍在 selector parse 階段解碼，匹配依 [RFC 4647 §3.3.2](https://www.rfc-editor.org/rfc/rfc4647.html#section-3.3.2) extended filtering，不跳過 singleton 邊界；一般 CSS `direction` 不參與語言判斷。
- 語言屬性變更僅在使用 `:lang()` 的樣式表中沿既有局部失效路徑傳遞，包含 `:has()`、相鄰元素及 `::part()`。未將一般 DOM 變更改成整頁重算，也未宣稱有量到效能提升。
- 原生 before proof 確認普通 selector／`:empty` 已正確，只有語言匹配與樣式錯誤；修後證據、17 個本機／相鄰測試及 **142 斷言全過**。官方 part-lang **0/2→2/2**、disconnected **0/1→1/1**、singleton matching **2/10→10/10**，無既有成功倒退；**新增 3 整頁、11 子項，約 +0.0075 百分點**（39877 分母）。完整凍結來源與 raw 在 `../wpt-run/css-lang-selector-20261205/`。
- 此階段涵蓋元素屬性語言；HTTP Content-Language／meta 語言後備尚待補。`:dir()` 與焦點委派繼續保留在項目 7 缺口，不把這三頁成功視為項目 7 結案。
- `../wpt-run/css-matrix-suffix-v4-20261205/runs/native-first/`保存 before／after、來源hash與還原結果；正式8檔逐byte等於已測候選。v2的舊期待失敗與v3誤納入launch log的harness失敗均保留，v4只白名單凍結輸入。本批沒有benchmark，不宣稱加速；新合成僅走先前不支援的mismatch分支，一般translate／scale／rotate resolver不變。


### ElementInternals 自訂提交按鈕的核心行為（2026-12-05）

- 實作 ElementBehavior／HTMLSubmitButtonBehavior 的私有跨 realm 品牌、behaviors 所有權及唯讀 FrozenArray；依 WebIDL 轉換順序處理重入／例外，不呼叫作者覆寫的 getter 取得內部狀態。接上既有表單 validation、requestSubmit、FormData、GET／POST／target 覆寫和 dialog 關閉，包含取消點擊、disabled fieldset 及巢狀原生按鈕的優先順序。依 Chromium BSD 原始碼獨立實作，未引入 native 或外部依賴。
- 原生修前 probe 先確認普通表單可提交，再確認 Behavior API 確實缺失；修後新增14項及相鄰35項，共 **49 tests／618斷言全部通過**。正式11檔逐byte／mode等於已驗證 v3 候選，沒有再改來源。
- 官方原始 API 頁 **1/15→15/15**。dialog 頁修前因未定義 constructor 而 harness error、零子項，原 runner 因此停止；保留該失敗，另以同一凍結來源續驗 after **3/3**、harness成功且無網路／基礎設施錯誤，不把修前零子項當成三個斷言失敗。本批兩個整頁變為成功，約 **+0.0050百分點**（39877分母），其中 API 頁有逐斷言對照。
- 證據保存在 `../wpt-run/element-submit-behavior-v3-20261205/` 與 `../wpt-run/element-submit-behavior-v3-dialog-20261205/`；舊 v1 基線不符的 preflight 拒絕也完整保留。本批不宣稱加速，普通 layout／style 熱路徑不變；未 attach behavior 時一般 click 僅走快速返回。
- 尚未完成 Enter／Space、隱式提交與預設按鈕、`:default`、預設 focusability／tabindex 及完整 AX，不能把這一階段當作整個項目7完成。


### 文字方向選擇器、auto 更新與 sibling 查詢順序（2026-12-05）

- 共用 HTML directionality 演算法提供 `:dir()`、UA computed direction 與表單 dirname：explicit dir、父節點／shadow host 繼承、bdi 隔離、tel 預設及 auto input／textarea／slot。文字首個 strong character 使用 Unicode17 官方 DerivedBidiClass 資料，Bun 產生器以固定SHA驗證、套用預設分類並逐codepoint檢查壓縮結果；附 Unicode V3 授權，runtime不下載資料。
- auto 文字／屬性／控制值變更沿既有失效路徑更新；沒有方向規則或auto元素的一般頁面保持快速返回，未將普通 DOM 變動改成全頁重排。CSS direction 不會反過來影響 `:dir()` 或 dirname。
- 第一版已修 part-dir，但官方查詢測試揭露原有通用問題：`div + *`／`div ~ *` 會先返回較晚的外層 sibling，querySelectorAll 也錯序；多行 `:is()` 等則被誤解析。含 sibling combinator 的查詢改以真正 subject 的 tree order 走訪，沿用 right-to-left matcher 與 cache 失效；普通 compound／descendant 路徑不改。多行 functional arguments 交給各偽類驗證。兩項 vendor 修改以 patch0020 登記。
- native before probe 確認上述 query 問題不依賴 dir；修後新增10項＋相鄰48項，共 **58 tests／607斷言全過**，包括 scope、不跨shadow、結果去重與變更後cache。5頁官方 before／after 無既有成功退步，合計 **0/90→90/90**，5整頁全過，約 **+0.0125百分點**（39877分母）。含 part-dir 2/2、querySelector 4/4、form-associated 22/22、assorted 41/41、dynamic 21/21。
- `../wpt-run/css-dir-selector-v2-20261205/` 保留凍結來源、before／after與restored紀錄；第一版官方失敗留在原 `css-dir-selector-20261205/`，未覆蓋。正式19檔逐byte等於已測候選；此為相容性修正，未宣稱量到整頁加速。項目7的焦點／其餘表單缺口仍待補。


### 三次提交後完整驗證與空偽類參數驗證（2026-12-05）

- lang、Behavior與dir三次提交後，固定88f436b的2743檔快照逐byte／mode核對、無hardlink，原生Termux四workers執行完整suite：**3713 pass／39 skip／0 fail，129595斷言，3752 tests／670 files，284.66秒**。來源前後hash、mode與symlink目標一致；原始結果於 `../wpt-run/directionality-full-20261205/`。不當作全部官方WPT重跑。
- 隨後補上多行／空函式解析的語法邊界：除了允許空 forgiving list 的 `:is()`／`:where()`，其他 functional pseudos 必須先驗證有非空參數，不能等找到元素才拒絕。真實before為 `.absent:not()`／`.absent:nth-child()`／`.absent:has()`回傳null，且`:has()`未拋錯；after統一SyntaxError。匹配到元素時舊`:not()`已拋不精確的DOMException，因此第一個probe期待完全不拋錯並不成立，該失敗原樣保留，沒有當作生產修復證據。
- v2要求匹配與無匹配、空fragment、不同CSS空白及forgiving branch皆正確，新增＋相鄰 **13 tests／338斷言全過**；正式2檔逐byte相同。`../wpt-run/selector-empty-functions-v2-20261205/`保存前後與還原證據，v1停止結果仍保留。本項只改parser cache miss的參數驗證，不改selector匹配／樣式熱迴圈。

### Shadow DOM 焦點委派與事件目標階段（2026-12-05）

- `delegatesFocus` 先選出真正可聚焦的 shadow descendant，再判斷 disabled／modal 限制；disabled FACE host 不會錯誤阻止其 shadow 內的可聚焦子元素。補上 ShadowRoot.activeElement 的 tree-scope retargeting、nested／closed root、blur host 與 slotted light-DOM 的區分。
- composed 事件在 shadow-adjusted host 的 capture／bubble 回呼皆暴露 AT_TARGET，非 bubbling 事件也正確經過 host。私有 capture phase 與公開 eventPhase 分離，巢狀 dispatch 保存／還原；label 預設動作只執行一次。vendor 差異登記為 patch0021。
- 原生修前 proof 確認普通 focus 正常、委派 focus 失敗；修後新增9項＋相鄰63項，共 **72 tests／413斷言全過**。官方 disabled-delegatesFocus **0/1→1/1**、blur-on-shadow-host **0/2→2/2**；event-composed 控制維持2/9，沒有原有成功倒退，但該頁仍未完成。原始項目7已有 **25/30頁成功證據**（分批、不同提交的證據，非同次完整重跑）。
- 8個交錯 before／after process 的普通事件 dispatch：單 listener wall 中位數−3.77%、總和−1.44%；8 listeners 中位數−0.71%、總和−0.47%；renderer CPU 總和分別−0.88%／−0.69%。有反向配對波動，沒有一致退步，不宣稱顯著加速。
- `../wpt-run/shadow-focus-delegation-v2-20261205/runs/native-focus-v2/` 保存 proof、全部測試、benchmark與hash／mode還原證據，正式8檔逐byte等於已驗證候選。v1因缺 ShadowRoot.activeElement 的真失敗原樣保留，v2補getter與第9項回歸後通過。

### WPT 鍵盤動作橋接及 Chromium 對照（2026-12-05）

- 僅在 test runner 加入 `action_sequence` 的 key／none sources；透過既有 context.press 產生真實 trusted keydown／keyup，沒有用網頁 dispatchEvent 假造輸入。保留跨呼叫 pressed／modifier 狀態、repeat、未按下的keyup忽略、tick最大pause與串行執行；整個payload先驗證才派送。依 [WebDriver keyboard actions](https://w3c.github.io/webdriver/#keyboard-actions) 實作。
- 此階段仍明確拒絕 pointer／wheel、跨 frame context、尚未列入的特殊鍵及多codepoint字串，記為 infrastructure gap，不把824項全部算已解決；也未接 send_keys／click。測試端路由不會進入發行版瀏覽器。
- 原生 **5 tests／23斷言通過**，包含逐事件isTrusted、文字輸入、preventDefault、modifier／repeat與拒絕時無部分副作用。v1測試 fixture 把原生 fetch 的bytes本文直接交JSON.parse而失敗，v2改成與runner相同的文字解碼，原v1紀錄保留；沒有為fixture更改production。
- 原始 disabled-keyboard 官方頁由26/30且有unsupported，變為 **29/30、harness成功、無network／infrastructure錯誤**。3項trusted事件全部成功；剩一項 untrusted shadow事件以 `{bubbles:true}` 建立卻期待穿越shadow，未設定composed。以 `/usr/local/bin/chromium-headless-shell`（Chrome156.0.8078.79）跑同一完整官方頁與鍵盤橋接，亦 **29/30且同一斷言失敗**。保留WPT失敗，不改預設composed迎合它，也不當作第26個整頁成功。
- 證據在 `../wpt-run/wpt-keyboard-actions-v2-20261205/native-first/` 及 `chromium-result.json`。主工作樹採用已測試的3份source；此批純測試基礎設施，不增加普通瀏覽的runtime成本。

### 三次提交後完整驗證：焦點、selector參數與WPT鍵盤橋接（2026-12-05）

- 固定9a59f45的2749檔獨立副本逐byte／mode核對、全部regular files nlink=1；原生Termux執行 `bun test --parallel=4`：**3727 pass／39 skip／1 fail，129812斷言，3767 tests／673 files，288.60秒**。來源前後驗證一致；不能當作全綠。唯一失敗為 `audio-idle-gc`，running context中source已回收，但filter／gain當次GC尚未回收。
- 同一固定來源、同一native Bun另外8個fresh test processes單獨重跑該檔全部成功，沒有重試至過才丟掉失敗。音訊實作與上次green版本相同，靜態檢查未找到新增長期引用；四次GC不保證JSC暫時根已清除，仍將本輪失敗保留為GC時機待追蹤，未為此改production或弱化斷言。
- 完整原始結果在 `../wpt-run/focus-keyboard-full-20261205/`，單獨重跑在 `../wpt-run/audio-gc-recheck-9a59f45-20261205/`。為避免inode耗盡，上一個已結束且clean的directionality full副本已封存到其artifact的 `source-snapshot.tar`，逐檔內容／mode／symlink驗證後才釋放原副本inode；原始測試log與manifest完整保留。

### MessagePort 與 ArrayBuffer 混合傳送的失敗原子性（2026-12-05）

- 訊息 getter 可重入並移走外層 transfer list 的 port；原先外層雖拋 DataCloneError，buffer 卻已被 detach。僅在 port／native transferable 混合路徑使用私有 envelope 的最後 getter 驗證 port 所有權，讓 native structuredClone 在最終 detach 前拒絕失效清單。正常成功仍保留稍後 getter 寫入的 bytes、cycles 及 view alias，不以提前複製 buffer 代替 native transfer。
- 原生 Window／Worker before 均實際觀察到錯誤後 buffer 長度0；候選新增與相鄰共 **29 tests／99斷言通過**。正式路徑的新增6個unit＋1個真頁面再次 **7/7、31斷言通過**，來源前後hash一致。證據在 `../wpt-run/message-port-transfer-atomicity-v2-20261205/` 與 `../wpt-run/message-port-transfer-atomicity-shipping-20261205/`。
- 8個交錯process的混合傳送中位數每1000次由2.0248變為2.5920ms（約+28%，每次+0.567微秒）；buffer-only總和−5.60%、中位+1.23%，沒有一致退步。CPU取樣受GC影響，不宣稱加速；這是必要的失敗語意修正，普通無混合transfer路徑保持不變。完整raw與summary保留於 `../wpt-run/message-port-transfer-atomicity-bench-20261205/runs/native-first/`。

### Animation ready／pending 與空動畫的繪圖註冊（2026-12-05）

- Element.animate 的待執行 play／pause 接入文件共用 frame service，在 rAF 前完成狀態及 ready microtasks；補上 lazy owner-realm ready Promise、取消拒絕與新一代 promise、seek／finish／updateTiming 互動及文件 dispose。內部服務沒有作者可取消的 rAF handle，不為每個動畫另外輪詢。
- 邏輯動畫以 target-keyed WeakMap 保留，只有非空 effect 加入可列舉的繪圖清單；空動畫仍保持時間、完成通知及 getAnimations 行為，卻不必持續觸發全頁動畫掃描。只有 keyframe 轉換完成後的空／非空狀態改變才更新清單，重入清空／取消不會復活效果，也保留 composite 順序。
- 整合v1原生新增與相鄰 **185 tests／1362斷言通過**，修前8個真頁面有明確 missing API 負控制。官方8頁合計 **360→365/397子項**：ready 1/4→4/4、pending 0/4→2/4，其餘原有成功沒有倒退；僅ready新增整頁成功，約+0.0025百分點。pending、startTime、finished、完整timing／composition仍未完成。
- v2僅調整engine的清單更新與重入測試；外部生命週期25/25通過，最後正式整合另外 **18 tests／79斷言**及結構化renderer proof全過，其餘8份來源逐byte沿用已測v1。正式10檔對應 `../wpt-run/animation-pending-ready-visual-v2-20261205/` manifest，全部raw及來源還原證據保留。
- 普通動畫sampler交錯測試未見一致退步；空動畫取樣總wall／CPU約−82.5%／−84.0%。早期短numeric replace曾有CPU退步，因此未立即採用；v2改完後以每block50萬操作、交換方向的長測驗證：相對正式版wall總和−0.41%、CPU−1.46%，沒有重現短樣本的退步，不宣稱一般動畫顯著加速。短測不利數據及長測均保留在 `../wpt-run/animation-ready-visual-v2-20261205/evidence-api-long.json`。

### MessagePort 空 transfer list 快路徑（2026-12-05）

- 先完整轉換作者 transfer iterable，再對結果為空的清單直接執行原有 native clone；略過無意義的兩次filter、Set及空port搬移。不能用輸入array.length猜測空清單，仍保留自訂iterator、getter順序、falsey例外與DataCloneError。
- before／after正控制與相鄰共 **21 tests／84斷言通過**；相對import的正式5項再驗 **5/5、28斷言通過**。兩臂都保留同一正式MessageEvent實作，不混入尚未接受的event target候選。
- 原生16個真Window／Worker benchmark子程序，均先4000筆暖機再8×1000筆FIFO正確性及吞吐測量。Window頁內中位2.6→2.0ms／1000筆，總和−22.9%；Worker中位4.6→4.5ms，總和−5.33%。IPC-inclusive wall總和分別−15.9%／−6.87%；Worker有兩對external total約+1.99%／+0.75%，原樣保留，沒有宣稱每次皆更快。CPU使用原始/proc ticks（40→31、62→47），不將粗ticks換算成精確毫秒。
- `../wpt-run/message-port-empty-transfer-20261205/runs/native-first/`保存全部raw、配對分析與來源還原；正式測試在 `../wpt-run/message-port-empty-transfer-shipping-20261205/`。這是通用訊息路徑改善，未新增官方整頁成功數。

### 三次提交後完整驗證：傳送原子性、動畫ready及空清單快路徑（2026-12-05）

- 固定77e6a31的2760檔副本逐byte／mode核對且沒有hardlink，原生Termux `bun test --parallel=4` 結果 **3772 pass／39 skip／1 fail，130043斷言，3812 tests／681 files，289.71秒**。來源前後相同；新提交沒有其他失敗，但完整suite仍非全綠。
- 唯一失敗仍為 `audio-idle-gc`；本次精確結果為source／filter已回收、gain未回收（`[true,true,false]`），與上一輪filter／gain都未回收不同。正在用真正洩漏的舊版對照有界且分task的GC觀測，尚未以重試或跳過掩蓋。
- `../wpt-run/message-ready-full-20261205/` 保存完整raw及snapshot。前一輪focus-keyboard副本已完成逐檔封存與archive checksum驗證後釋放inode，原始失敗log與snapshot manifest仍保留。

### Animation finished 的 Promise 與完成通知（2026-12-05）

- 加入 lazy owner-realm `finished` Promise，連接自然完成、finish、seek、updateTiming、play／pause及cancel；同步完成先解決ready，再解決finished，最後排finish事件。取消後建立新Promise世代；同一task進出finished不會誤解決。作者then getter重入取消／延長及document dispose皆保留新狀態，不增加每frame的Promise查詢。
- 原生修前25個明確缺失控制及真renderer proof；修後新增35項加相鄰73項，共 **108 tests／696斷言通過**。相同本機HTML在 `/usr/local/bin/chromium-headless-shell` Chrome156與候選比較，cancel／extend的完整Promise／事件trace及最終狀態一致。
- 原始官方finished頁修前4/22；修後13項已回報、11通過，但負速播放的natural-boundary卡住harness，**整頁仍未完成**。保留原始失敗，再以不改callback／斷言的名稱選取診斷驗證19個正速子項，**3/19→19/19**、既有成功無倒退；排除的3個零／負速案例仍是實作缺口，不計新增整頁或WPT百分比。完整播放速率、startTime和其他timing／composition仍在總目標內。
- 普通API六種情境交錯ABBA／BAAB，wall總和−0.04%至−3.67%、CPU−0.12%至−6.22%，不宣稱顯著加速。短numeric取樣CPU曾+2.74%，長樣本兩方向合計−6.75%；空取樣同process長樣本曾+12.31%，再用8個獨立process、各200萬操作消除雙模組JIT干擾，wall中位−0.72%／總和−2.76%、CPU中位−0.82%／總和−3.44%。不利raw全部保留，沒有一致跨測法退步；sampler迴圈本身未改。
- 證據於 `../wpt-run/animation-finished-state-20261205/`、`animation-finished-positive-diagnostic-20261205/`及`animation-finished-bench-20261205/`。正式6檔逐byte／mode採用已驗候選，額外正式路徑35項／223斷言亦通過才提交。

### 音訊GC失敗的JSC保留引用診斷（2026-12-05）

- 分task、有界1.5秒觀測的候選在4併發48個current子程序中仍有2個gain未回收，故已還原，未提交fixture或弱化原本精確斷言；真正洩漏舊版4個負控制仍會失敗。單純延長觀測不是已驗證修復。
- 新的failure-only heap probe再次抓到2個current保留gain，next-task snapshot後仍未回收。原parser因primitive marker不出現在JSC heap而誤報target不存在；舊錯誤報告保留，離線v2改以實際Structure→prototype→GainNode constructor識別，並對舊版filter／gain和current兩份gain自驗。
- 此輪current gain的next-task heap皆由 **JSC JITWorkList直接保留**，無觀測WeakRef或音訊JavaScript強引用路徑；同task heap才帶有deref觀測邊。這定位了本輪失敗來源，尚非可提交的修復，也不據此宣稱完整suite全綠。`audio-idle-retainer-bounded-20261205/runs/native-first/`保存全部heap／raw及新舊分析。

### Worker 共用執行環境的準備（2026-12-05）

- 將既有 DedicatedWorker 的 compartment、timers、script/import 載入、網路／Blob／XHR／IDB 及清理抽到 `worker-runtime.js`；`workers.js` 保留建構、creator origin、公開 facade、接收 realm、OffscreenCanvas transfer 與存活集合。傳送、錯誤及存活通知仍由引擎提供 callback，不向頁面增加宿主權限。這是後續真正 SharedWorker 的共用基礎，**尚未提供 SharedWorker／ServiceWorker，也沒有新增整頁 WPT 成功數**。
- 修前保留行為控制 **12 tests／145 斷言** 通過；修後原生 Termux 的 13 檔合計 **71 tests／329 斷言** 通過，涵蓋 startup FIFO、import、transfer、同 URL 載入合併後獨立取消、self.close 的已送訊息、IDB 關閉／升級解除阻塞、origin／seccomp、XHR、OffscreenCanvas 及 callback checkpoint。主 runner 及第一次補跑因預期數目漏算參數化案例而停，實際測試皆成功；保留原 failed 紀錄、核對原測試數量後只補跑未執行項目，並非重跑成綠。正式新增測試另驗證 **3/3、12 斷言**。
- 16 個新 renderer 的 ABBA／BAAB 交錯量測，Dedicated 訊息批次外部 wall 中位數 **+1.25%**、總量 **+1.82%**，CPU 中位數不變、總量 **−4.44%**；MessagePort wall 中位數 **−1.43%**、總量 **−1.12%**，CPU 不變。各批約 10–12ms，CPU tick 精度 10ms，沒有一致的 wall／CPU 退步，亦不聲稱加速。原始結果與來源 hash 在 `../wpt-run/shared-worker-runtime-v6-20261205/`、兩個 `shared-worker-runtime-supplement*-20261205/` 及 `shared-worker-runtime-perf-20261205/`。

### Scoped custom-element registry 與跨文件 identity（2026-12-05）

- 提供真正可建構的 `CustomElementRegistry`、scoped `define`／`upgrade`／`initialize`，接上 createElement、attachShadow、HTML parser、clone／adoption、lifecycle 與 `:defined`。明確的 null registry 保留等待狀態，不與預設 global registry 混同；一般 global 元素不新增逐元素 registry 紀錄。跨同源文件保留同一 custom wrapper，避免遺失 private fields、expandos 與建構身分；opaque frame 的存取檢查仍保留。
- Registry 不可 structured-clone／IDB 儲存：優先使用 Bun 原生 `markAsUncloneable`，第一次建立時以私有物件實測能力，舊 Bun 缺少／stub／拋錯時退回 Proxy；IDB 使用既有私有品牌拒絕，不先讀作者 expando。原型替換、跨 realm、subclass 與失敗 transfer 不會繞過；沒有新增依賴或宿主權限。
- 初始 v2 的本機控制24項、相鄰75項通過；官方 upgrade **0/5→5/5**、define **0/3→3/3**、Construct **0/3→3/3**。其中 upgrade 補上原項目7的一頁，原30頁已有 **26頁分批成功證據**。後續 v5 修正真實 clone 缺口後，16項／97斷言及 Construct 3/3通過；正式6個測試檔再驗證 **30/30、127斷言**。這是分階段證據，不宣稱三頁官方在最終版同次重跑。
- v2 普通DOM量測 create總wall約+1.7%、CPU−0.4%，innerHTML總wall約−8.1%；後續 Proxy 版本導致 registry 查詢明顯變慢，故未採用。v5 原生標記相對v2四個新renderer交錯：scoped get頁面中位數−1.3%、global get−9.9%、scoped create−1.8%；registry建立約+3.3%（含新增不可複製標記），CPU中位數不變、總量+13.3%，批次僅約11ms且tick精度10ms。沒有聲稱所有操作加速；避免將不可複製檢查加在每次查詢。來源、錯誤版本與全部raw保留於 `../wpt-run/scoped-custom-element-registry-v2-20261205/` 至 `scoped-custom-element-registry-v5-20261205/`。

### 三次提交後完整驗證：finished、Worker runtime、scoped registry（2026-12-05）

- 固定 d2a36b2 的獨立快照2775個tracked檔案，來源bytes、實際mode與symlink目標一致，普通檔案nlink皆1；原生Termux Bun1.4.6 eaeb8564c、`bun test --parallel=4` 執行 **3830 pass／39 skip／1 fail，3870 tests／691 files／130339斷言，302.56秒**。執行後再次核對凍結來源；原始state／full.log／manifest在 `../wpt-run/worker-registry-full-20261205/`。
- 唯一失敗仍是 `audio-idle-gc.test.js` 的回收斷言，本輪回報 `[true,false,false]`。保留原始失敗，不以重跑或放寬斷言算成功，也不將先前JSC heap診斷當成此次未取heap的直接證據。此三個提交沒有新增失敗，完整suite仍非全綠；下一次完整驗證重新累計三個提交。

### ElementInternals 可省略參數與 setlike iterator 描述子（2026-12-05）

- `setValidity()` 現在以空字典清除既有無效狀態，並更新自訂控制項及所屬 form 的 valid／invalid selectors；保留品牌、跨 realm 例外與轉換失敗原子性。`setValidity.length`／`setFormValue.length` 改為0／1，CustomStateSet 的 Symbol.iterator 改為不可列舉；不增加逐幀或一般DOM路徑工作。
- 原生修前新測試0/5，修後含相鄰 **31/31、966斷言**；正式位置再驗證8/8、695斷言。官方validation14/14、ARIA49/49維持，focused IDL **23/26→25/26**，新增2子項、無原有成功倒退；不計新增整頁，也不當作原始broad IDL結案。
- 剩餘setlike測試期待 keys.name 為 keys，但[現行Web IDL §3.7.12.4](https://webidl.spec.whatwg.org/#es-setlike-keys)要求 keys 與 values 是同一函式，故保留規範行為。桌面 `/usr/local/bin/chromium-headless-shell` Chrome156實測 keys 不等於 values、keys.name 為 keys；同一官方頁亦25/26，但失敗的是setValidity.length。兩邊失敗不同，不能宣稱Chrome也在keys失敗；HTML現行IDL的flags已是optional。
- 原始兩輪focused IDL失敗觸發停止政策，raw failed狀態保留；來源已還原核對，再套用已測4檔。證據在 `../wpt-run/element-internals-idl-boundary-v3-20261205/` 與 `../wpt-run/element-internals-idl-chromium-20261205/`，含規範對照；項目7仍26/30頁分批成功證據。

### Window／Worker structuredClone 傳遞 options（2026-12-05）

- 兩個入口原本只傳value，忽略第二參數，使transfer清單與其getter從未執行；現將optional options傳給啟動前捕獲的Bun內建structuredClone，仍經原有接收realm資料曝露，function.length維持1。沒有加catch重新包裝作者錯誤，也未引入另一套clone walker。
- 本機Window／Worker修前真probe確認buffer仍4bytes、未引用transfer仍3bytes、transfer getter未執行且重複／非法transfer被忽略；修後驗證分離、共享backing／view identity、轉移時資料getter順序、失敗不分離、options／iterator／data getter原樣拋出falsey值。新增2項與相鄰13項合計 **15/15、95斷言**。證據 `../wpt-run/structured-clone-options-20261205/runs/`。
- 這是IndexedDB late-detach案例暴露的通用前置缺口；原生codec單測本來就有執行真正transfer，但頁面包裝沒有。另保留診斷：Window的非法primitive transfer所拋TypeError原型仍屬宿主，Worker正確；既有一般clone的特殊平台物件／MessagePort完整支援也不在此兩行修改中，不宣稱整個structuredClone結案。本次沒有執行官方整頁，故不增加WPT整頁統計。

### CSS declaration 註解邊界與單次 delimiter 掃描（2026-12-05）

- declaration／keyframe 語法檢查原先把註解裡的括號當成真實分隔符，會丟棄合法 matrix keyframe，也可能把未閉合的 calc 誤判為合法。現在只在遇到註解或可能被註解分隔的 var 名稱時做 token-aware 遮罩，保留字串、跳脫及 unquoted url 的字面 `/*`；註解轉空白，不能拼接兩個 identifier。
- 普通路徑改為單次 delimiter switch，移除每字元兩次括號 includes 與配對物件建立；沒有額外全字串預掃。冷路徑沿用原 balance 規則，保留深度限制。原生修前新增測試1/4，修後新增與相鄰 **16/16、207斷言**通過，真實暫停動畫的合法 matrix 中點也恢復為 translate 20。沒有執行新的官方整頁範圍，不增加整頁成功數。
- v1／v4 的普通字串效能退步，因此未採用；全部 raw 保留。v5 相同工作量、8個獨立process交錯ABBA／BAAB，short／functions／variables 的wall中位數分別 **−59.98%／−62.69%／−58.09%**，CPU **−55.81%／−61.62%／−57.42%**，各配對同方向。這是該語法函式的局部成本，不推論整頁加速同樣比例。
- `../wpt-run/css-declaration-comment-balance-v5-20261205/`保存凍結來源、修前／修後、相鄰與benchmark原始結果；正式只採用一個production檔與四項新測試，未帶入尚未完成的transform-preparation候選。IndexedDB／ARIA實驗仍未提交，不在本批驗證範圍。

### 第三次提交後完整測試（2026-12-05，779f27d）

- 原生 Termux、預設 JIT、4 workers；從已提交 tracked revision 建立獨立快照，逐檔核對內容、實際 mode 與 symlink，沒有 hardlink。結果 **3,842 pass／39 skip／0 fail，131,070 斷言，695 檔、299.97 秒**。
- 本輪 audio-idle-gc 通過，但先前 JSC JITWorkList 保留引用的間歇失敗仍保留，不據單輪成功宣稱根因已修復。尚未提交的 IndexedDB codec 與新增測試刻意排除，不能用本結果證明它們通過。
- 原始證據：`../wpt-run/css-comments-full-20261205/{snapshot.json,source-hashes.json,state.json,full.log}`。完整測試週期重新從零計算。

### IndexedDB native snapshot v4 長區塊效能閘門（2026-12-05，未接受）

- 原生 Termux 預設 JIT、8個獨立process依ABBA／BAAB排列，保留每process全部8批樣本，按process中位數再彙總；來源已恢復，完整raw在 `../wpt-run/idb-native-snapshots-long-bench-20261205/balanced/native-first/`。
- plain codec／4KiB／64KiB／1MiB／plain CRUD 的wall中位數變化依序為 −48.81%／−22.77%／**+11.69%**／−16.58%／−23.91%；CPU依序 −47.75%／−17.68%／−1.36%／−14.77%／−22.91%。64KiB wall總量亦+7.17%，故不能據其他項目改善而接受。本候選尚未提交，下一步檢查固定buffer複製／配置成本，舊短區塊與本輪全部證據保留。

### Map／Set 接收 realm 原型（2026-12-05，驗證中）

- 原生 clone 結果的 Map／Set 原先只遍歷內容，未轉成接收頁面的原型。候選以 native brand 判定、捕獲的 forEach 遍歷，初始化時保存接收 realm 原型；不呼叫作者 iterator／constructor，不再次複製圖。
- 真實 Window 修前新測試失敗、Worker控制通過；修後新增與相鄰共7項／88斷言通過，涵蓋structuredClone、IDB、循環與共享引用、Blob／File與transfer。官方Window `structured-clone.any.html?81-100` **18/20→20/20**。證據 `../wpt-run/idb-map-set-receiver-draft-20261205/`。
- 本輪仍帶著未提交的native-snapshot v4 codec；提交前還需隔離為已提交codec驗證，以及Worker官方控制與一般clone效能檢查，不先將此整頁加入已提交版本的成功數。

- 後續已將native-snapshot v4停放到實驗目錄，正式codec恢復HEAD；同樣7項／88斷言通過，官方Window與Worker各20/20。因此Map／Set修正不依賴v4。一般物件clone的8process交錯效能測量進行中，未提交。

- 最終一般物件clone成本：8個獨立原生process交錯ABBA／BAAB，每process6批、每批50,000次。wall中位數−0.002%／總量−0.20%，CPU中位數+0.73%／總量+0.56%，配對有升有降，未見一致退步，不聲稱加速。原始 `bench-results.json` 保留。本批只提交接收realm修正與其兩項測試；native-snapshot候選與測試不納入。

### 事件路徑不受 Window 同名元素影響（2026-12-05）

- ARIA官方頁卡住的獨立根因：底層Event.composedPath讀公開parentNode，走到Window後可讀到同名元素並返回文件形成循環。改讀既有內部parentNode／shadow host欄位；不新增visited Set、不禁止合法ID、不特判網站。
- 修前有界getter測試直接失敗；修後含shadow、非Node EventTarget、load與相鄰事件行為 **27/27、35斷言**。三div最小頁原本逾15秒被停止，修後680ms；完整未改寫ARIA測試頁834ms完成、5/27通過。其餘22項仍屬待補ARIA功能，不能把能跑完當作整頁通過。
- 全部縮減與失敗證據保留在 `../wpt-run/aria-element-reflection-callback-diagnostic-v1-20261205/`；初版diagnostic漏installLog的錯誤亦保留註記。正式只提交內部事件路徑與兩項本機回歸測試，ARIA候選未納入。

### Element ARIA 元素引用完成此批（2026-12-05）

- 新增8個Element ARIAMixin元素引用屬性，弱explicit引用、live tree scope、receiver-realm FrozenArray快取與同步attribute失效；屬性改回同值仍正確清除explicit引用，conversion失敗保留原狀態與作者例外。一般未使用ARIA引用的renderer只走boolean guard，不配置逐元素狀態或觸發layout。原創實作，未複製LGPL程式碼。
- 原生本機及相鄰38項／465斷言通過，正式路徑13項／152斷言通過。官方主要頁5/27→27/27、disconnected頁0/2→2/2、ElementInternals控制49/49維持；新增24子項、2整頁，並未完成完整accessible-name／AX範圍。
- 8個獨立renderer交錯量測：attribute／create／innerHTML wall中位數−2.98%／+0.39%／−0.74%，CPU中位數−10.06%／−2.16%／−6.00%；無一致退步，CPU計數10ms粒度，不推論整頁加速。來源與完整raw在 `../wpt-run/aria-element-reflection-v2-20261205/runs/event-fixed-v2/`。

### 三次提交後完整驗證與非 DOM 事件父節點修復（2026-12-05）

- 固定 `605aa4f` 的 2787 個 tracked 檔案副本，原生 Termux `bun test --parallel=4`：**3855 pass／39 skip／4 fail，131221 斷言，699 files，360.78 秒**。不是全綠；原始結果保留於 `../wpt-run/aria-reflection-full-20261205/`。
- 四個失敗均為 IndexedDB 錯誤事件冒泡／取消。`c4c9fbb` 將 Event 路徑改讀內部 parent slot，但 bindings 的非 DOM `setParent` 還寫公開 `parentNode`。統一 setter 及循環檢查使用同一內部 slot，保留 Window 同名元素修復，不恢復公開 getter 路徑。
- 新增作者 parentNode getter、內部 detach／cycle 控制；修前 requests **7 pass／3 fail**，修後 requests／page API／Event 路徑／接收 realm **30/30、209 斷言**。另真實 Window／Worker explicit-commit、transaction lifecycle、ARIA page **15/15、67 斷言**。未新增逐事件掃描或資料複製；沒有宣稱整頁加速。
- 本輪音訊 GC 未失敗，但不據單輪成功宣稱先前 JSC JITWorkList 保留根因已修好。未提交的快照候選仍排除於完整測試；原完整失敗不能被局部重跑覆蓋。

### IndexedDB native snapshot v5：拒絕並拆分成本（2026-12-05）

- 固定 buffer 改為捕獲的 native Uint8Array 複製，正確性 **43/43、1092 斷言**通過。`../wpt-run/idb-native-snapshots-v5-draft-20261205/`保存原始結果與實際 a13c6e8 revision；codec 已還原。
- 原生 Termux 8 個獨立程序 ABBA／BAAB，保留每程序全部8樣本：plain／4KiB／64KiB／1MiB／CRUD 的wall中位數變化為 **−50.08%／−27.75%／+15.51%／+17.91%／−23.84%**，CPU為 **−49.06%／−20.43%／+6.96%／+2.21%／−22.50%**。64KiB為穩定退步，候選不接受；未因正確性通過或其他項目較快而提交。
- 證據 `../wpt-run/idb-native-snapshots-v5-long-bench-20261205/`。連續 v4／v5不符效能門檻後停止盲目重跑；下一步將普通已擁有物件圖的重複clone省略與native訪問時快照拆開。已建立獨立草稿，尚未執行；完整native訪問順序仍是目標缺口。

### IndexedDB 拆分快路徑與保守 Error 快照（2026-12-05，尚未提交）

- 普通已擁有圖的 clone 省略候選通過35項／1035斷言、官方8頁126子項修前修後皆成功；但8程序交錯測量中4KiB wall中位數+34.04%、CPU+23.25%，波動大仍不足以證明不退步，**未接受且還原**。證據 `../wpt-run/idb-owned-envelope-isolated-20261205/`，不排除較慢樣本。
- 改為獨立 Error 相容性候選，保留所有圖既有最終native clone與buffer路徑。捕獲own data message/cause descriptor、name/stack讀取順序、原生錯誤類型與同圖cause別名；函式／symbol立即拒絕，避免多讀後續getter。
- 保守v1留下不可複製cause的後續getter順序失敗，原始紀錄保留。v2 **42/42、1249斷言**，包含Window／Worker與19種Chromium觀察一致；官方4頁46子項修前修後皆成功。`../wpt-run/idb-error-snapshots-conservative-v2-20261205/`。效能仍在測量，不當成已接受或全IndexedDB完成。

### Error 候選效能尚未放行（2026-12-05）

- 保守v2八程序測量完成且還原；Error wall中位數+52.87%、CPU+39.84%，有明顯波動但不足以放行。全部原始值保留於同artifact的bench，未提交。
- v3將私有空白Error範本預先序列化，再用既有bun:jsc deserialize產生獨立native slots；仍保留最後全圖clone。42/42、1249斷言通過。專門Error負載8程序ABBA／BAAB、每程序8個50000操作區塊：wall中位數+3.09%／總量−16.34%，CPU中位數+3.61%／總量+3.32%。**仍未接受**，未把正確性當作效能不退步的證據。來源與結果在 `../wpt-run/idb-error-snapshots-template-v3-20261205/`。
- 暫停這條優化的反覆試驗，保留Error／native snapshot缺口；轉回Typed OM既有component-preserving transform候選驗證，整體目標不縮減。

### Typed OM／動畫：保留2D transform元件與快取靜態端點（2026-12-05）

- 接受 v8 的component-preserving 2D transform候選：保留translate／scale的元件種類、順序、百分比與identity padding；重複scale先按元件插值再合成，奇異的不匹配列表維持整體離散fallback。CSSScale序列化保留正確維度。非網站特判。
- 只預先解析數字／px／百分比／角度的已知靜態函式；相對單位、var、math、註解及未知語法仍走即時解析。百分比保持符號值，resize仍讀取live reference box。layout／paint沿用flat數值欄位，Typed OM要求時才惰性建立component metadata；沒有增加opacity每幀lookup。
- 凍結v8在實際a13c6e8重驗：修前精確失敗控制成立，修後與相鄰 **105/105、749斷言**；正式7檔再驗 **39/39、339斷言**。官方6頁逐名稱無成功退步；list interpolation **24→30/76**，computed interpolation **4→36/82**，其餘0/41、30/33、28/28、1/1不變。新增38子項，**零新增整頁**，不宣稱項目3／5結案。
- 原生Termux八個單版本獨立程序ABBA／BAAB，所有樣本保留：transform穩態取樣四組配對均更快；配對幾何平均wall中位數 **−87.30%**、CPU **−84.81%**，總量 **−76.38%／−84.08%**。這不是整頁或冷啟動速度；首個sample多做一次靜態端點準備並保留快取。
- 額外opacity／numeric／transform／insets／matrix AB與BA控制按實際module hash正規化，兩方向CPU與wall中位數均無退步；個別wall總量有大波動，全數保留，未以混合匯入結果取代獨立程序門檻。
- 證據 `../wpt-run/css-transform-components-v8-20261205/runs/native-current/`、`native-isolated-current/`、`native-ordinary-current/normalized-summary.json` 與外部formal.log。先前v6的退步資料仍保留。

### Animation playbackRate／startTime 與 seamless rate 更新（2026-12-05）

- 新增有限 playbackRate、document-relative startTime、updatePlaybackRate；支援零速率保持、負向完成邊界與 fill、pending ready 世代及重入。Typed OM 時間只讀內部槽，例外由定義 realm 建構。仍缺 Animation／DocumentTimeline 公開建構子等，不宣稱完整 WAAPI。
- 原生修前負控制成立；修後21項及相鄰38項通過，另2項共用時鐘／描述子重入隔離通過。正式3檔23/23、169斷言。rAF量化為0.1ms，連續性斷言按速率縮放此誤差；離散狀態仍精確比較。
- 官方finished修前harness timeout僅回報11/13，修後22/22整頁通過；startTime 0/6→3/6（剩3項缺Animation建構子），ready 4/4、pending 2/4維持；逐名稱無原成功退步。不能把修前未完成分母當同批22項已跑完。
- v3–v5的建立／取消與seek退步資料保留，未接受。v6共用引擎時鐘／速率helper，描述子先由DefineProperties轉成內部快照，再處理target；finally清空函式引用，重入與拋錯有測試。普通unit-rate numeric seek保留快速路徑。
- 原生8程序ABBA／BAAB，取消通知實際清空、全部樣本保留：sample wall中位數+0.12%／CPU−1.09%，seek +0.05%／−1.09%，create-cancel −7.82%／−10.24%。read wall+1.74%／CPU−0.96%，單區塊約4ms且配對方向不一，不宣稱讀取加速或整頁收益。舊不清空timer的量測也保留，不用新結果刪除舊失敗。
- 證據：`../wpt-run/animation-rate-start-time-v6-20261205/`。此為第三個提交，完整suite待執行；未提交的IndexedDB候選不納入。

### 三次提交後完整驗證（2026-12-05，d6c2387）

- 原生 Termux Bun 1.4.6 eaeb8564c、`bun test --parallel=4`：**3901 pass／39 skip／0 fail，131526斷言，706檔，343.99秒**。固定2794個tracked檔案的內容、實際mode、symlink目標與nlink1已於執行前後核對；未提交IndexedDB候選排除。
- `../wpt-run/animation-rate-full-20261205/`保存snapshot、source-hashes、state與full.log。首次建副本遇ENOSPC；清理可由Git與雜湊清單重建的舊副本後，寫入稍後恢復，未把失敗嘗試算作測試。完整測試週期重新從零計算。
- 音訊GC本輪通過；不據單輪成功宣稱已修復先前間歇性根因。整體1–7與IndexedDB目標仍未完成。

### DocumentTimeline 整合候選（2026-12-05，尚未接受）

- 原生 draft 負控制缺少公開 API；接線後 3/4 頁面測試通過，第四項揭露父頁讀 iframe 時間線沒有共享 task 時間。iframe 移除後 inactive 本身已正確。失敗 raw 保留於 `../wpt-run/document-timeline-draft-20261205/`。
- v2 候選以惰性、同步 task 範圍共用 host timestamp，保留各文件 time origin；沒有動畫讀取的 task 不讀時鐘。DocumentTimeline 四項真頁面與十五項相鄰動畫測試全過；巢狀跨 Window 清理／零讀取兩項單元測試全過。
- `../wpt-run/document-timeline-integration-v2-20261205/` 保存來源 hash、負控制、修後與相鄰 raw；runner 已驗證還原正式 page-realm 與 animation-clock。新 module／page tests 暫留未追蹤候選，尚未提交、尚無官方 WPT 新增整頁數，效能與更完整 frame／跨文件驗證仍待進行。完整 Animation 建構子／effect ownership 仍在目標內。

### DocumentTimeline 官方擴測與效能閘門（2026-12-05，未接受）

- v2 官方 constructor 0/4→4/4、duration 0/1→1/1；ready 4/4、pending 2/4不退步。style-change-events仍0/2，缺Animation建構子。
- v3 補frame task入口傳遞既有取樣時間，避免先讀其他Window時產生另一個時間戳；四頁面＋十五相鄰＋三單元全通過。擴測Document.timeline 1/1，但document-timelines 2/3，實際失敗為rAF 140.5與timeline 140.508177不相等。
- v4公開timeline改用既有performance clock.relative，內部動畫時鐘仍保留raw precision。四官方頁全過（4＋1＋1＋3＝9子項，原正式版四頁均未通過）；這是候選證據，尚未算入正式完成數。
- 兩版均做八程序原生ABBA／BAAB頁面對照，每頁ordinary／animation各400000次讀取、checksum一致。v4啟動中位數642.00→642.53ms、ordinary wall355.24→355.83ms、animation367.69→375.48ms；renderer CPU raw ticks ordinary19→21、animation29.5→31.5。v3 CPU則12.5→13、21→21。跨輪baseline本身也變慢，尚不能分離環境波動與候選成本；因此未接受、未提交，正式來源已hash驗證還原。
- v2最初clock微測試反覆讀取缺少的module export，導致不合理巨大速度差；保留raw但不採信。將函式預先捕獲後，無動畫task／animation讀取大致持平，frame百萬次多約1.2ms，仍需後續診斷。不可用有缺陷的第一次微測試宣稱加速。
- artifact：`../wpt-run/document-timeline-integration-v2-20261205/`、`../wpt-run/document-timeline-integration-v3-20261205/`、`../wpt-run/document-timeline-integration-v4-20261205/`。新正式路徑單元測試仍為未追蹤候選，不能掃入其他commit。

### DocumentTimeline 接受與提交前驗證（2026-12-05）

- 補做相同候選v4的原生暖機診斷：八個新renderer交錯ABBA／BAAB，每類兩輪暖機、四輪量測，每輪100萬次讀取。所有checksum一致；每程序先取中位數再跨程序取中位數。ordinary CPU ticks14.25→14（−1.75%）、animation13.25→13.25；wall180.57→181.64ms（+0.59%）、186.80→187.77ms（+0.52%），callback執行時間130.80→127.15ms與65.40→64.425ms。沒有穩定的持續執行退步證據，不宣稱加速。
- 冷啟動本輪648.61→665.25ms（+2.56%）；前一輪642.00→642.53ms，保留波動、不宣稱改善。原生telemetry顯示CPU policy頻率上限低於硬體最大值（例如policy6為2246400／4320000kHz），無法僅據此斷言限制原因。前面所有raw與不利結果仍保留。`page-warm-summary.json`與各程序初末環境在v4 artifact。
- 正式採用v4三個production檔；公開時鐘沿用既有0.1ms精度，內部計算維持raw。新增四個單元、三個task-clock、四個真頁面測試；與相鄰合計 **26 pass／78斷言**，精度斷言改為與rAF嚴格相等。`final-state.json`、`final-test-hashes.json`、`final.log`保存正式來源驗證。
- 官方新增 **4整頁／9子項**（約+0.0100百分點，以39877為分母）；style-change-events仍缺Animation建構子，加入追蹤清單而非標成完成。未攜入未接受IndexedDB候選。此批為上次完整suite後第1個commit，依約累積3個再跑完整suite。

### Animation 建構子前置：idle／null target 引擎候選（2026-12-05，未提交）

- 私有prepared.initiallyIdle入口建立真正idle：沒有pending play、timer、visual registry或invalidate。null target效果可pause／seek／finish／自然完成，永不進visual registry或傳null去全頁invalidate。idle／cancel後修改effect也不必重繪。
- 新增5項本機負控制確實失敗；候選與相鄰共 **32 pass／197斷言**。尚未公開Animation建構子，沒有新增官方WPT整頁。
- `../wpt-run/animation-initial-idle-20261205/`保留首次連續工作量與32程序分項ABBA／BAAB。原先2.26ms read wall不變、process CPU+30.65%；分項新程序、加長工作量與暖機後等待compiler後，read wall−0.25%、CPU−0.03%，沒有重現該幅度。分項sample wall−2.87%、CPU−6.80%；seek wall+0.68%、CPU+1.74%；create/cancel wall+1.01%、CPU+1.59%。小幅額外成本仍待消除，因此未提交v1。
- v2將null target的invalidate／attach分支提前選成函式，普通動畫更新不再反覆判斷null。5項＋相鄰27項已通過並還原來源；`../wpt-run/animation-initial-idle-v2-20261205/bench-isolated-state.json`追蹤目前seek／create-cancel交錯測量。runner會自動還原正式來源，測量完成後必須再確認hash與結果才採用。
- 已讀Chromium BSD animation.cc Create／constructor／setEffect：effect轉移先把前owner設null而非cancel；null timeline僅用文件作內部生命週期掛接，不等同active timeline。後續ownership／timeline實作設計及尚未執行的Chromium最小比較script保存在v1 artifact。完整目標未縮減。

### Animation effect 所有權候選（2026-12-05，未提交）

- idle v2分項結果：seek wall+1.07%／CPU+1.17%，create/cancel wall−0.18%／CPU+0.79%；不作確定加速宣稱，繼續與所有權接線共同驗證。
- 原生Chromium最小比較已執行，使用`/usr/local/bin/chromium-headless-shell`：null timeline的play／pause維持pending且ready不解決；直接finish到終點仍為paused、startTime null。effect轉移前owner變null/finished但不cancel，pending保留。來源及JSON在`../wpt-run/animation-initial-idle-20261205/chromium-constructor-probe.*`。
- 所有權v3使用跨realm私有animation records，補effect nullable setter、錯誤品牌原子性、轉移解除舊owner但保留播放狀態、替換target時移除舊visual登記、舊effect修改不再影響新owner。修正轉自reverse的effect殘留playbackBackwards。Binding與sampler bridge合成一個物件，attach為共享方法，避免多建包裝及closure。
- v3五單元＋三真頁面及相鄰32項，合計 **40 pass／237斷言**，before負控制失敗；runner均驗證還原。`../wpt-run/animation-ownership-v3-20261205/`保存plan／來源／raw。公開Animation constructor尚未接線，官方新增整頁仍0。
- 八程序交錯create/cancel：wall86.57→72.31ms（−16.48%）、process CPU124.09→128.35ms（+3.43%），程序間變動明顯。未接受提交，下一步分離main／背景thread CPU以判斷成本，不能把wall下降直接當總CPU改善。舊v1/v2 raw保留。

### idle 與 effect 所有權階段接受（2026-12-05）

- v3追加八程序原生逐thread診斷：各程序8次量測加總main ticks的跨程序中位數為45.5→45；HeapHelper為29.5→27。JITWorker幾乎為0（僅一個after程序1 tick），背景CPU主要可見於HeapHelper，不能宣稱前一次3.43%就是JIT。process CPU中位數91.87→85.64ms，本輪未重現穩定增幅；wall波動47–170ms，保留raw、不宣稱固定效能提升。
- `bench-threads-summary.json`與逐程序threadTicks保存於ownership-v3 artifact。結合前輪wall下降、這輪main／process CPU沒有持續退步證據，採用v3。新功能的ownership lookup只在顯式替換，sampler仍直接讀frames/timing。
- 正式來源重新驗證 **40 pass／237斷言**（`final.log`、`final-state.json`、`final-test-hashes.json`）。四頁官方逐名稱無成功回歸：effect 0/2→1/2、startTime3/6、finished22/22、getComputedTiming26/41。新增1子項、0整頁；未宣稱公開Animation建構子完成。
- 本批為上次完整suite後第2個commit；下一個commit後跑完整suite。未接受的IndexedDB測試仍排除。下一階段需接Animation constructor及null／custom timeline，不可把null timeline當文件預設timeline。

### KeyframeEffect target migration（2026-12-05）

- 補公開 target getter/setter；回傳 effect 所屬 realm 的元素 wrapper，接受 null／undefined 清除，錯誤 receiver／非 Element 在修改狀態前拒絕。沿用既有 effect ownership migration 更新視覺目標，不重設播放時間或 ready 狀態；相同 target 不產生任何失效通知，未綁定的 effect 不觸發排版。
- 檢視 Chromium `KeyframeEffect::setTarget`／`RefreshTarget` 的目標刷新設計，未複製程式碼。公開 accessor 使用頁面 Function prototype，沒有暴露 host constructor。
- 原生 Termux 修前新增五項 0/5，修後含跨 realm getter 新案例及相鄰測試 **19/19、93 斷言**。頁面測試確認 50% 播放進度換目標、清空及重新接回時，舊／新元素 computed opacity 正確，時間維持 500ms。
- 官方 target.html 前後 **1/24 → 1/24**，無既有通過退步、無網路／基礎設施錯誤；未新增整頁通過數。其餘仍受公開 Animation constructor、marginLeft 插值、pseudoElement 等缺口阻擋，不宣稱此官方頁或 WAAPI 已完成。原始結果保留 `../wpt-run/keyframe-target-20261205/`。
- 本批是第三個累積 commit；接著對固定 tracked snapshot 跑完整 suite，排除未接受的 IndexedDB 候選。

### 第三次提交後完整 suite 與個別重跑（2026-12-05）

- 固定 `588b9a3811516dc680cbd79ec47c97d91bc6a17d` tracked snapshot，共2806 entries，執行前後驗證內容雜湊、mode、symlink與nlink1；未採用的IndexedDB實驗檔不納入。原生Termux `bun test --parallel=4`：**3920 pass／42 skip／8 fail，131633斷言，714檔，681.15秒**。runner state記錄child exit 1，不以外層runner exit 0誤報成功。
- 八個失敗全位於page-scripts.test.js：七個媒體／MSE案例、一個動態stylesheet載入。保留原始失敗；同一固定副本單獨重跑整檔 **172 pass／0 fail，441斷言，22.16秒，exit 0**，八項皆通過。
- 兩輪均可見PulseAudio 127.0.0.1:4713 ECONNREFUSED；未啟動音訊服務的重跑仍通過，不能斷言缺音訊即根因，亦未證明一定是競爭。沒有修改斷言或放寬timeout來消除失敗。
- 原始snapshot／source-hashes／state／full.log／retry-page-scripts.log保留於 `../wpt-run/keyframe-target-full-20261205/`。動畫本批測試無失敗；本次完整suite週期已跑，下一週期從零計算，以上不冒稱完整suite零失敗。

### 公開 Animation 建構子與自訂／null 時間線（2026-12-05）

- 新增 `Animation(effect?, timeline?)`，與 Element.animate 共用原有引擎；前者初始 idle，後者維持 autoplay。驗證 effect／timeline brands 後才移轉所有權，支援 subclass、null effect、建立者文件的預設時間線及自訂 DocumentTimeline origin。timeline 直接存於既有 Playback record，避免額外 WeakMap／record配置。
- 私有 timeline clock 保留建立文件的生命週期與原始時間；公開 startTime 使用該 timeline 的 origin。null／inactive timeline 不借用主文件clock、不排程ready或持續視覺polling；未解析localTime不當成0採樣。普通動畫保留原本unit-rate localTime helper。
- Chromium最小對照揭露：inactive timeline 的 idle finish 為paused，但pending play後finish為finished且ready仍pending；pending pause亦不可被finish自行解除。本批依實測修正，沒有以猜測的ready語意放行。對照保留 `../wpt-run/animation-constructor-v2-20261205/null-{oracle,finish-oracle}.json`。
- 修前公開建構子新增六項0/6，最後新增與相鄰回歸 **59/59、259斷言、11檔、18.60秒**。另加 inactive timing mutation 負控制，修前錯誤套用opacity=0；修後不採樣、不排程輪詢。
- 官方五頁逐項前後比對：constructor **0/9→9/9**、effect **1/2→2/2**、startTime **3/6→6/6**、target **1/24→1/24**、document-timelines **3/3→3/3**，沒有既有通過退步或基礎設施／網路錯誤；新增 **3整頁、13子項**。全局去重收益尚未重新稽核。
- 原生八程序ABBA／BAAB頁面測量v2：create/cancel wall中位數25.375→25.525ms（+0.59%）、renderer CPU ticks74→73；讀取wall13.675→13.700ms（+0.18%）、ticks17.5→16.5。不宣稱速度提升。
- 最後sampler測量首次短暖機出現70.49→293.38ms、CPU83.22→128.16ms，不排除此失敗資料。將暖機與樣本各加到8區塊後，八程序wall158.57→160.89ms（+1.46%）、CPU166.90→169.69ms（+1.67%）、主thread ticks中位數15→15，未重現數倍差距；仍有小幅波動，不聲稱零成本或把成因直接歸給JIT／GC。所有raw保留v4及v4-long資料夾。
- 最終來源雜湊、官方與本機結果保存 `../wpt-run/animation-constructor-v4-20261205/`；早期v1–v3亦保留。此為完整suite後第1個commit，按既定每3個commit再跑完整。
- 尚缺可寫timeline遷移、reverse／persist／commitStyles／其餘完整Animation IDL、pseudoElement、margin／其他屬性插值及composition等；不宣稱WAAPI或優先項目5已完成。

### 四邊 margin／padding 動畫與 easing 外插候選（2026-12-05，未提交）

- 將既有 inset tracks 擴充到 physical margin／padding，快取 immutable keyframe 結構；相對長度仍依當下 computed style 解析。支援 shorthand 展開、longhand 覆蓋、缺少端點採 underlying、auto 離散插值及 padding 非負範圍。尚未包含 logical properties 或完整 CSS-wide cascade。
- 第一輪官方比較出現兩個原本偶然通過的 margin 案例退步：effect easing 超出 [0,1] 後被 segment linear easing 截斷。修正共用 sampleEasing 的 linear／cubic endpoint 外插，對照 Chromium BSD cubic_bezier.cc 的切線規則，不做網站或測試特判。第一輪失敗 raw 保留 animation-box-20261205。
- 第二輪原生官方逐名稱比較：target 1/24→5/24、margin-interpolation 18/144→72/144、padding-interpolation 16/144→72/144；無原有通過退步、無 infrastructure／networkErrors。新增114子項、0整頁。剩餘失敗涉及 transitions 與 pseudoElement 等，完整目標未完成。
- 本機與相鄰回歸23 pass／190斷言／5檔／2.54秒，包含真頁面 layout、target migration 及 effect easing overshoot 後 padding clamp。原始修前 box 六項全失敗。
- 八程序 ABBA／BAAB：既有 opacity sampler wall105.605→104.752ms、CPU117.424→117.003ms；既有 inset sampler wall23.582→23.853ms（+1.15%）、CPU29.080→30.130ms（+3.61%）。不隱藏成本、尚未接受提交；繼續以10倍工作量確認 inset。所有暖機／樣本／thread CPU／來源hash保留 ../wpt-run/animation-box-v2-20261205/。

### box tracks 固定端點優化與最終驗證（2026-12-05）

- v2十倍工作量仍為wall224.620→233.672ms、CPU261.955→271.290ms，確認不能直接採用；失敗資料完整保留。
- v3僅將有限的純px端點在建立track時解析一次；font／viewport／percentage／math／underlying等仍保留動態解析。八程序ABBA／BAAB長測wall226.092→163.438ms（−27.71%）、CPU262.347→195.358ms（−25.54%），改善原有inset路徑。不是跳過動畫或延遲重繪。
- v4在固定padding端點建立時亦維持原本非負範圍處理，採樣熱路徑不變。最終官方仍為target5/24、margin72/144、padding72/144，相對HEAD逐名稱無既有通過退步、無基礎設施錯誤。本機23/23、190斷言、2.38秒。
- 剩餘CSS transitions目前只實作少量allow-discrete屬性，尚未建立一般可插值transition或完整CSSTransition控制器；pseudoElement亦缺，不能以新增114子項宣稱上述三個官方頁完成。
- 原始資料、每輪來源及SHA256保留animation-box-v3／v4-20261205；之前v1／v2亦保留。
- v4最終opacity既有路徑八程序交錯wall105.491→103.971ms、CPU115.519→115.464ms；未見退步。來源hash已確認為after，採用本批。這是前次完整suite後第2個commit，下個小階段提交再跑完整suite。

### 分段 linear() easing（2026-12-05）

- 原本只接受linear()語法卻當普通直線取樣；現在建立有序輸入／輸出點，補缺省百分比、雙百分比平臺、遞減位置clamp、重複位置跳躍及區間外線性外插。取樣用binary search，解析沿用有界easing cache，不增加DOM遍歷。一般linear關鍵字及cubic／steps保持原路徑。
- 語法至少需要兩個stop，百分比必須相鄰，可在數字前或後；specified／computed序列化包含math及非有限值標準化。參考Chromium BSD ui/gfx/animation/keyframe/timing_function.cc的區間選取規則，獨立實作JS。
- 修前新增三項皆失敗；最終原生與相鄰回歸26 pass／208斷言／6檔／2.41秒。官方output2/5→5/5、syntax16/35→35/35、percentage-first2/11→11/11，cubic-bezier output4/4保持；新增31子項、3整頁，逐名稱無成功退步，無infrastructure／networkErrors。
- 八程序ABBA／BAAB既有opacity sampler wall105.782→102.551ms、CPU118.845→113.228ms；未見退步，不承諾固定改善幅度。來源hash／官方／本機／全部暖機與效能raw保留../wpt-run/linear-easing-v2-20261205，首輪缺calc(NaN)序列化的資料也保留。
- 此為前次完整suite後第3個commit，接著建立固定tracked snapshot跑完整suite，未採用IndexedDB候選仍排除；完整目標1–7與IndexedDB尚未全部完成。

### 偽元素動畫與 CSSOM 候選（2026-12-05，未提交）

- 查到兩個獨立缺口：KeyframeEffect沒有保存pseudoElement，動畫誤套主元素；getComputedStyle完全忽略第二參數。候選加入目標pseudo的私有記錄／遷移、獨立pseudo採樣及CSSOM偽元素讀取，切換不改播放時間。
- 首輪本機移轉案例失敗，補CSSOM讀取後與target單元6/6、29斷言通過。官方target從5/24→15/24；剩九項是沒有content的非生成偽元素。
- 新增僅顯式CSSOM查詢時的非生成pseudo樣式解析，不將其放進render tree，官方target已24/24。raw在../wpt-run/pseudo-target-{first,second,official,official-v2}-20261205.*。新增非生成盒尺寸不變回歸待跑。
- 本批尚未做效能接受、完整pseudo selector／功能型pseudo、custom properties與隱藏樣式等邊界審查，不能視為所有偽元素功能已完成，不提交。
- 前三commit固定snapshot完整suite仍在原生背景執行：../wpt-run/linear-easing-full-20261205，PID8523／child8545。本候選不在該snapshot內，不能用其結果證明候選。

### 第三次提交完整 suite 已完成（2026-12-05）

- 固定2992a3da61328d560a5030eff788be1b67160a02的tracked snapshot，2813 entries，前後驗證hash／mode／symlink／nlink1。原生Termux bun test --parallel=4：3950 pass／42 skip／0 fail，131736斷言，719檔，330.45秒，child與runner exit0。
- 結果與全量log在../wpt-run/linear-easing-full-20261205。未採用的IndexedDB候選與目前偽元素候選均不在副本內。本次三commit週期歸零。
- 偽元素候選追加Chromium oracle（/usr/local/bin/chromium-headless-shell）：動畫選擇器拒絕前後空白；CSSOM非冒號開頭參數讀主元素；escaped pseudo合法。修正候選轉換並新增Symbol／legacy參數測試，原生8/8、31斷言通過，raw在pseudo-target-v3-20261205。仍須補功能型pseudo選擇器、偽元素custom properties讀取與動畫，以及候選效能驗證；最新backdrop採樣接線尚待測試，未提交。
- 偽元素custom properties候選已接上讀取、registered-property插值、依賴var()的原生屬性重算與important保護；普通主元素custom tracks會排除pseudo effects。本機初輪9/9、32斷言通過，新增escaped／important案例尚待最終跑。原生官方v4 target仍24/24、無lost或infrastructure。
- v4八程序既有opacity sampler wall124.080→126.688ms（+2.10%）、CPU137.714→142.309ms（+3.34%）；100個元素各before／after且無動畫的樣式workload wall15.227→15.334ms（+0.70%）、CPU46.756→48.032ms（+2.73%）。全部暖機／樣本保存在pseudo-target-v4-20261205。不當作確定無成本，尚未提交，後續減少普通路徑額外判斷再驗證。
- v5將principal／pseudo視覺registry分開，普通sampler不再每幀過濾pseudo；沒有pseudo動畫時跳過偽元素hook，也避免在一般偽元素樣式計算多建回傳包裝。相鄰20/20、74斷言通過；新增獨立scheduler案例驗證pseudo-only連續3影格及目標遷移後cancel清理（通過），修正分流後samplePseudo仍須續排影格。
- v5八程序opacity wall104.116→105.918ms、CPU115.699→117.672ms；程序after其中一輪wall116.71／CPU141.13仍保留。無動畫pseudo樣式8程序raw在style-bench-summary.json；未宣稱所有成本消失。v6僅真正pseudo effect才增加pseudo欄位，保留普通effect物件結構，重新原生交錯量測中。尚未提交。
- v6普通effect保留原shape仍不穩：八程序wall102.838→108.244ms、CPU112.746→127.167ms（+12.79%），保留並拒絕採用此候選。v7對精確字串linear加入computedEasing／sampleEasing快速路徑（結果就是輸入，不需組style快取鍵或查曲線表），不影響linear()或物件轉字串；正在與原HEAD整體候選交錯比較。
- v7原生八程序ABBA／BAAB：普通opacity採樣wall103.736→61.378ms（−40.83%）、CPU116.853→73.193ms（−37.36%）。只對精確linear字串直接回傳，CSS語法／物件轉換／分段linear()皆維持原路徑，無網站特判。
- 最終相鄰回歸53 pass／798斷言／9檔／5.77秒，含非生成pseudo不多畫box、custom property隔離／important／cancel恢復、escaped selector及持續影格／遷移／清理。官方target5/24→24/24，逐名稱無lost、無infrastructure，新增19子項、1整頁。原始結果及source hash在pseudo-target-v7-20261205。
- 本階段處理主元素／before／after／backdrop的WAAPI目標與既有simple pseudo查詢；功能型pseudo選擇器、完整highlight／view-transition呈現、pseudo CSS @keyframes及更多CSSOM used-value幾何仍是後續缺口，未宣稱整體偽元素或優先項目5完成。
- v7無動畫樣式八程序wall12.883→13.121ms、CPU36.910→38.689ms（+4.82%），因此未接受提交；即使普通動畫變快也不掩蓋樣式路徑成本。下一候選將一般generated pseudo還原原本inline計算，只有存在pseudo動畫才呼叫新增helper，並把已算出的style/custom傳入避免動畫路徑重算。該候選待重新量測，不在v7 source snapshot內。
- v8普通generated pseudo還原inline路徑，18/18、277斷言回歸通過。短測wall12.892→12.826ms，但process CPU38.054→40.244ms；單樣本約13ms、CPU約40ms，尚不能把全數差距歸為主thread樣式計算。保持同一候選，以每樣本100次（原5次）的20倍工作量、8暖機／8樣本／8程序ABBA／BAAB補測，原短測完整保留，不用挑最好一輪當證據。
- v8二十倍工作量完成：八程序樣式wall264.740→263.924ms（−0.31%）、CPU286.166→285.284ms（−0.31%），未重現短測process CPU增幅。不以此證明原短測是何種成因，所有raw保留。
- 最終來源SHA256與nlink1已驗證，53/53、798斷言、9檔、5.79秒；官方target保持5/24→24/24、無lost／infrastructure。結合v7未改動的普通sampler快速路徑收益及v8較長樣式量測，接受本階段。這是完整suite後第1個commit；完整目標與前述功能型pseudo／CSS動畫缺口仍未完成。


### Animation.reverse()（2026-12-05）

- 以既有 private play 控制流程反轉 effective pending rate，不呼叫作者覆寫的 `.play()`；inactive/null timeline 拒絕、無限 effect end 失敗恢復 pending rate、零速率正規化。參考 Chromium BSD Animation::ReverseInternal，未新增採樣迴圈或額外排程。
- 新增四項修前 0/4 的回歸測試；最終原生與相鄰測試 **44/44、238 斷言、5 檔、10.09 秒**。首次測試偶發時間比較失敗，100 次診斷發現端點 1000.0000000000001 ms 的浮點誤差，僅給上界 1e-9 ms 容差，未修改動畫時間來迎合斷言。
- 官方 reversing-an-animation **1/18→18/18**、finish-promise-after-reverse-delay **0/1→1/1**；finished **22/22**、ready **4/4** 保持；style-change-events **10/13→11/13**。逐名稱無既有 pass 退步、無 infrastructure/networkErrors；新增 **19 子項、2 整頁**，未重算全域去重總數。
- 短版八程序採樣 wall58.040→58.784ms、CPU68.644→69.884ms；十倍工作量首輪 wall584.983→585.434ms、CPU682.258→689.145ms。反轉交錯順序再跑八程序，wall603.555→591.499ms、CPU709.450→689.557ms，未重現穩定退步；所有暖機及原始資料保留，不宣稱此功能本身加速。
- 證據在 `../wpt-run/animation-reverse-20261205/`；前後來源 hash、還原後正式來源與 nlink1 已核對。這是完整 suite 後第2個提交，下個提交再跑全量。
- 後續缺口：Chromium animation.idl 的 timeline 是可寫屬性，目前只有 getter，需補轉換、時鐘切換與 pending task 語義；style-change-events 另一失敗涉及 prototype 屬性清單。未宣稱動畫或整體1–7／IndexedDB完成。
- 11個尚未採用的IndexedDB候選依使用者要求搬出repo至 `../wpt-run/indexeddb-unaccepted-experiments-20261205/`，manifest記錄原路徑與SHA256；未丟棄，未納入正式suite。


### Animation.timeline setter（2026-12-05）

- 更正先前只有getter的缺口：依Chromium BSD animation.idl／Animation::setTimeline接入可寫timeline。保留對外startTime，依新origin換算內部時間；已解析start清除舊finished hold並重算狀態。保留paused hold；pending play/pause改由新時間線服務，沿用ready promise；null／inactive不偷用文件時鐘。
- 引數先以內部品牌驗證，相同timeline不做失效或重排。作者覆寫currentTime不會被當引擎時鐘；setter realm/receiver能力有回歸測試。普通未切換動畫仍沿用原採樣函式，只有顯式切換改動clock。
- 三項負控制修前0/3；加入品牌與作者getter案例後原生相鄰 **38/38、164斷言、5檔、12.29秒**。官方 setting-the-timeline **0/16→16/16**、style-change-events **11/13→12/13**；無lost、無infrastructure/networkErrors。新增 **17子項、1整頁**；剩餘style-change-events為prototype屬性清單，尚未完成ScrollTimeline等進度型時間線。
- 八程序ABBA/BAAB、每樣本500萬次opacity採樣：wall中位數710.785→653.868ms、CPU827.833→761.319ms，沒有觀察到整體退步。但程序之間波動大，不將差異宣稱為此setter帶來的固定加速。保留所有raw、暖機、thread CPU及前後來源hash於 `../wpt-run/timeline-setter-20261205/`。
- 正式來源還原與hash/nlink1核對完成。本批是完整suite後第三個commit，接著執行固定tracked snapshot完整suite；結果尚待取得，不將相鄰成功誤當完整suite成功。

### 完整 suite 發現 play 可建構迴歸（2026-12-05）

- 固定6f836e5的完整suite在 `animation-shared-clock.test.js` 發現真正失敗：924064f將private play抽為一般function後，公開 `.play` 意外具有 [[Construct]]，`Reflect.construct` 不再拋TypeError。不是並行競爭，不調鬆斷言。
- 改成同名推導的arrow function，保留共享private play路徑與原邏輯，但恢復不可建構性。原生既有測試 **2/2、22斷言、98ms**；修前失敗見全量原始log，修後 `../wpt-run/animation-play-nonconstructible-20261205.log`。
- 完整suite此時仍在跑；既有snapshot不包含本修正，不得宣稱它全過。已停止等待中的Animation.id候選驗證runner（PID27839），優先處理全量失敗；id候選留工作區未提交。
- 全量已結束：固定6f836e584a1a36d6ec8c24d8c6468fbc75033037，2817 entries前後hash/mode/symlink/nlink1驗證一致；原生 **3965 pass／42 skip／1 fail，131751斷言，723檔，462.30秒**。child及runner exit1；唯一失敗為上述play可建構迴歸，其修後既有測試2/2通過。沒有重跑全量，不宣稱全量零失敗。證據 `../wpt-run/timeline-setter-full-20261205/`。完整suite週期重新計算，修復commit算下一輪第一個實作提交。


### Animation.id DOMString 屬性（2026-12-05）

- 將id放到Animation.prototype，以內部品牌存取；未設定預設空字串，顯式setter重用既有encodingString作DOMString轉換。先驗證receiver，再讀取作者轉換方法；Symbol拋頁面TypeError、作者例外保留身份且失敗不覆寫舊值。
- 原生負控制0/2，修後與timeline／constructor／reverse相鄰 **19/19、19斷言、11.02秒**。官方id **1/2→2/2** 新增1整頁；style-change-events **12/13→13/14**（因新增prototype項目而動態增加測試），仍有1項失敗，不冒稱該頁全過。逐名稱無lost、無infrastructure/networkErrors。
- 證據、來源hash與前後log在 `../wpt-run/animation-id-20261205/`。不改sampler、style/layout或排程；id欄位只在顯式設定時加入，未增加逐幀工作。本批未做新的性能跑分，不宣稱零成本。
- Element.animate options中的id／timeline尚待接線，需保留WebIDL字典與keyframes讀取順序；此批不冒稱整個Animatable或Animation介面完成。這是本輪第2個實作commit，下個提交後跑完整suite。


### Element.animate id／timeline 選項（2026-12-05）

- 在effect timing／pseudo選項後、keyframes解析前讀取與轉換id／timeline；保存轉換結果，作者keyframe getter後續改動options不影響已讀值。timeline品牌失敗與Symbol id在keyframes副作用之前拒絕；初始化id走private record，不呼叫作者改寫的prototype setter。
- 明確timeline:null建立idle animation；預設timeline仍autoplay，自訂DocumentTimeline使用既有clock。原始值duration重用geometryNumber：數字字串／boolean轉數字，無效字串、BigInt／Symbol拒絕；null／undefined維持預設字典語義。
- 新增前四項負控制0/4；含primitive union修正的最終相鄰 **20/20、20斷言、4檔、11.42秒**。官方Animatable/animate **149/153→152/153**，Animation/id **2/2**不變；逐名稱無lost或infrastructure/networkErrors。新增3子項、0整頁；剩餘失敗涉及replaceState與動畫替換生命週期，尚未完成。rangeStart／rangeEnd、完整composite字典轉換仍待支援。
- v2建立／取消1萬次、八程序ABBA/BAAB：數字wall99.483→99.001ms、renderer ticks16.5→15.5；字典wall100.443→103.739ms、ticks14.5→16，因此未接受。最早1千次量測的cpu是controller自身，不能當renderer CPU；raw仍保留。
- v3省去預設id／timeline的暫存options物件與wrapper，只對非預設值保存metadata。最終八程序數字wall100.793→98.410ms、renderer ticks17→17；字典wall102.489→100.807ms、ticks14.75→14。未見退步，不承諾固定速度提升。資料在 `../wpt-run/animation-options-v3-20261205/`；v1/v2失敗與量測保留 `../wpt-run/animation-options-20261205/`。
- 正式來源hash/nlink1已驗證。這是本輪第3個提交，接著固定新snapshot執行完整suite，包含前次play可建構修正；尚未取得結果。

### 第三次提交後完整 suite 與固定副本逐檔重跑（2026-12-05）

- 固定72980bf9e43433caafb5ae7f6006506405f5e6fd，2819 entries前後hash/mode/symlink/nlink1驗證；原生 `bun test --parallel=4` 得 **3886 pass／41 skip／61 fail、另1 unhandled error，131581斷言，725檔，341.43秒**。child/runner exit1，不宣稱全量通過。
- 多個失敗呈現renderer startup退出(code0)、CDP closed、ECONNRESET及exit141，橫跨動畫、表單、字型和Canvas。未依症狀直接斷言是資源競爭或OOM；當時MemAvailable約8GB也不能排除其他資源限制。
- 等全量結束後，以完全相同snapshot、逐檔獨立程序重跑 **31檔：146 pass／1 skip／0 fail**，再驗snapshot hash/mode/nlink1一致。具名案例依來源名稱定位；四個unnamed失敗依當時交錯log的前一檔案標頭選擇，這部分歸屬仍是間接證據，不聲稱61個失敗都已逐項證明根因。
- `../wpt-run/animation-options-full-20261205/` 保留full.log、state、failure-map（含歸屬依據）、逐檔retry logs與retry-state；未修改斷言、未刪原失敗。新AnimationPlaybackEvent候選不在該snapshot內，其驗證等上述重跑結束後才執行。完整suite週期重新計算，後續若再遇startup中斷應加IPC生命週期診斷。

### AnimationPlaybackEvent 候選與量測修正（2026-12-05，尚未採納）

- 候選包含 CSSNumberish 時間、頁面 realm／品牌、finish／cancel 快照及晚加入 listener。v3 相鄰原生24/24，官方constructor 0/2→2/2；尚未提交功能，不計入正式完成數。
- 發現先前建立／取消 benchmark 的同步 evaluate 返回時，未必已派送所有 cancel 事件；該 wall 數據不能代表完整事件生命週期。新增等待最後 cancel 事件的量測，CPU仍讀renderer子程序ticks，保留舊raw不覆蓋。
- 完整派送v3八程序ABBA/BAAB：數字wall200.664→198.831ms、ticks26→26；字典218.552→214.894ms、27.5→27；有listener262.008→338.591ms、36.5→38，因此不接受此版。
- v4讓wrapEvent一次選好原型，避免逐事件第二次換原型。原生功能5/5；八程序數字204.783→204.601ms、ticks26→26；字典213.536→214.855ms、26→27；有listener266.459→280.784ms、34.5→35.5。仍有可見成本，候選未提交，需繼續調查，不能宣稱零退步。
- repo外證據：`../wpt-run/animation-playback-event-v3-20261205/`、`../wpt-run/animation-playback-event-v4-20261205/`。來源已還原候選after並驗SHA256/nlink1；所有失敗版本和暖機數據保留。本紀錄不是實作commit，不增加完整suite週期計數。

### 暫停收尾與目標數量估算（2026-12-05）

- 目標已暫停；動畫事件候選未採納、未計入正式完成數。v5–v7量測及診斷保留在repo外同名目錄；v6修正事件時間未沿用公開timeline精度的問題，v7合併listener查詢與派送，v8另試空capture階段略過不必要的browser settings讀取。
- v8原生相鄰 **37 pass／0 fail、65斷言、6檔、15.93秒**。效能量測在第一個完整樣本產出前因暫停而中止，沒有可採納的v8效能結論；先前版本仍有listener路徑成本疑慮。不能以功能通過宣稱此候選已完成。
- 候選完整保存在 `../wpt-run/animation-playback-event-v8-20261205/`：`plan.json`與`files/`保存來源及前後hash；`shelved/`保存新module與最終測試；`pause-state.json`記錄封存狀態。已核對nlink1及SHA256，正式tracked來源回到3455fd8的HEAD，新檔移出repo；已確認沒有本輪量測／renderer程序殘留。
- **數量口徑：WPT整頁URL案例，不是頁內子測試或本機bun test數。** 原定擴大範圍1–7為1,823，IndexedDB舊失敗清單818，合計約2,641（未重新去重）。最近一次完整收益稽核為1,434個原先失敗整頁；它包含少量額外範圍，近期新增成果也尚未全部重新整合。因此對話中的「約1,400–1,500已有成功證據、約1,100–1,200待補或重驗證」僅為量級估算，不能作精確相減或目前HEAD通過率。
- IndexedDB最近盤點的819個URL中，114頁有歷史整頁成功證據；其餘約705頁待結案：370頁涉及未提供的SharedWorker／ServiceWorker環境、335頁缺較新驗證。705不是目前已確認失敗數，亦不直接與上述收益帳相加。
- 主要缺口仍為Canvas filter／極端CTM／SVG與IDL、Typed OM computed／插值／realm、動畫替換生命週期／composition／transitions等、XPath最後跨realm案例，以及ElementInternals剩餘約4頁與相關行為。編碼優先項目1與4原定範圍已有完成證據。尚未完成整體目標，也未重新執行全域WPT統計；暫停期間不再啟動測試。
