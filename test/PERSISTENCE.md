# Buninu Browser 持久化設計與驗證計畫

第一版採用 **opt-in**。本文件記錄待實作規格與效能基準。現有程式只有 IndexedDB 支援指定持久化目錄，另有獨立的腳本快取。

## 啟用與隔離

| 設定 | 預期行為 |
| --- | --- |
| 未設定 `BUNINU_PERSISTENT` 或值為 `0` | 維持現有記憶體模式及既有 IndexedDB 選項 |
| `BUNINU_PERSISTENT=1` | 啟用持久 Cookie、localStorage 與 IndexedDB 落盤 |
| `--user-data-dir=PATH` | 選擇資料根目錄，本身不啟用持久化 |
| `BUNINU_INDEXEDDB_DIR=PATH` | 單獨指定 IndexedDB 的實際目錄，優先於 Profile 的 indexeddb 目錄，也可獨立啟用 |
| `--incognito` | 最高優先，三種網站資料均不讀寫既有 Profile，也不使用指定的 IndexedDB 目錄 |

僅字串 `1` 啟用新功能。保留嵌入端明確傳入的 `indexedDBDirectory`，包括以 `null` 禁用 IndexedDB 落盤。無痕模式仍優先。第一版的無痕範圍限上述三種資料，既有腳本快取策略不變，不能據此承諾完全不留痕跡。

**預設維持 volatile 是相容性要求。** 即使 Casty 傳入 `--user-data-dir`，或該目錄已有上次啟用時留下的資料，沒有 `BUNINU_PERSISTENT=1` 就不得讀取、建立、更新或清除新 Profile。啟動時在主程序一次決定模式。關閉時沿用現有路徑，不掛新異動監聽器，不新增持久化 IPC、背景工作、計時或效能取樣。原有的 IndexedDB 明確指定目錄和腳本快取保持原行為。

## 目錄與檔案

Linux 和 Termux 的預設根目錄為 `$XDG_CONFIG_HOME/buninu-browser`，未設或非絕對路徑時用 `~/.config/buninu-browser`。腳本快取仍在 `$XDG_CACHE_HOME/buninu-browser/scripts`，預設為 `~/.cache/buninu-browser/scripts`。

```text
~/.config/buninu-browser/
├── cookies.sqlite
├── local-storage.sqlite
└── indexeddb/
    └── <sha256>.sqlite
```

指定 `--user-data-dir=/tmp/my-browser` 時，以上三項改放在 `/tmp/my-browser/buninu-browser/`。不加 `Default/`。檔案按需建立，SQLite 運作中可能另有 `-wal` 與 `-shm`。不同根目錄預設互相隔離，顯式共用 IndexedDB 覆寫目錄時例外。

Casty 的 `startBrowser()` 傳入 `~/.casty/profile`。它的 `cleanProfile()` 會清理 `Default/` 下白名單以外的項目。兩種引擎的資料放在各自的子目錄，避免清理或誤讀對方資料庫。

```text
~/.casty/profile/
├── Default/                  Chromium
└── buninu-browser/           Buninu
    ├── cookies.sqlite
    ├── local-storage.sqlite
    └── indexeddb/
```

實作後可在專案目錄執行以下命令驗證。Casty 的測試應使用隔離的測試 HOME，避免清理日常 Profile。

```sh
BUNINU_PERSISTENT=1 bun buninu-browser.js --headless --user-data-dir=/tmp/my-browser
CASTY_BROWSER="$PWD/buninu-browser.js" BUNINU_PERSISTENT=1 bun ../casty/index.js
```

## 資料格式

第一版使用 `bun:sqlite`。新資料庫用 `PRAGMA user_version` 標記格式，遷移以交易執行。新建的私有資料夾權限為 0700，檔案為 0600，包含 SQLite 輔助檔。不可修改使用者既有的父目錄權限。第一版沒有額外加密，能讀取資料庫的程序也能讀取登入狀態。診斷紀錄不寫入 Cookie 值、Storage 內容或授權資料。

| 檔案 | 資料模型 |
| --- | --- |
| `cookies.sqlite` | `cookies(name, value, domain, path, host_only, secure, http_only, same_site, expires, creation_time)`。沿用 CookieJar 的唯一鍵 `(name, domain, path)`，時間使用 Unix 毫秒，保留建立順序與同時間的穩定排序 |
| `local-storage.sqlite` | `local_storage(partition, origin, key, value, position)`。唯一鍵為 `(partition, origin, key)`。key、value 用 UTF-16LE BLOB，保留空字串、NUL 和未配對代理碼元。依 position 還原列舉順序 |
| `indexeddb/<sha256>.sqlite` | 沿用現有分區、origin、資料庫名稱組成的身分編碼及雜湊檔名，保留 schema、鍵值編碼、bun:jsc 序列化及交易語意 |

Session Cookie 和 sessionStorage 僅留在記憶體。第一版不新增 History、Preferences、HTTP Cache 或 Cache Storage 落盤，也不匯入 Chromium 格式。

## 讀寫與效能策略

### 讀取

- 由主程序管理資料目錄與授權。renderer 不接收檔案路徑或任意 SQL。關閉持久化時，不建立新儲存 worker、資料庫或定時器。
- CookieJar 在第一次網路請求前完成非過期持久 Cookie 的載入，包含 HttpOnly。後續建立 HTTP 標頭和讀取 document.cookie 走既有記憶體路徑。保留現有 Secure、HttpOnly、SameSite、Domain、Path 和有效期判斷，renderer 只取得允許腳本讀取的資料。
- localStorage 以主程序確認的分區及 origin 為單位載入。第一版保持現有 origin 隔離，尚無額外分區時用固定預設分區。首段頁面腳本執行前備妥該範圍的快照，不載入無關網站。相同範圍有未提交修改時先合併，避免重新導覽讀回舊值。
- renderer 保留同步 Map，讓 getItem、length、key、具名屬性存取都不必同步跨程序查詢。IndexedDB 繼續按需開啟，沿用現有交易排程。

### 異動與提交

1. Cookie 在主程序通過 CookieJar 驗證後才記錄異動。只保存有效期限有限且尚未過期者。持久 Cookie 被 Session Cookie 覆寫、被刪除或已到期，均須移除磁碟舊列。拒絕的寫入不能改動舊列。
2. localStorage 同步更新 Map。涵蓋 setItem、removeItem、clear、具名屬性寫入及刪除。值未變時略過。依序將差異送到主程序，校驗來源與文件世代。短時間連續寫入可批次傳送，不能等到落盤才讓其他同來源文件看見變更。
3. 主程序依唯一鍵合併待寫異動。覆寫保留原位置，刪除再新增排到末尾。clear 只清除該範圍，丟棄此前待提交的舊值，保留其後新增項目。只合併磁碟寫入，不吞掉可觀察的 Storage 事件。
4. 使用下節的自適應排程。只調整 Cookie 和 localStorage 的磁碟提交。記憶體生效時間、文件同步、IndexedDB 的交易提交與中止語意不變。
5. 每個新資料庫每批一筆交易，重用預備敘述，採 WAL 和 synchronous=FULL。兩個資料庫各自提交。建議由主程序管理一個按需啟動的 Bun Worker，將同步 SQLite 寫入及 checkpoint 移出網路和 CDP 事件迴圈。先量測啟動、額外記憶體與資料複製成本。
6. 同一資料庫依序提交。寫入期間收到的新異動保留在下一批，成功後只確認該批世代。遇鎖定採有界重試，保留未成功的異動並限制排隊記憶體。持續失敗要回報，不能假裝已保存或刪除舊資料。第一版建議同一 Profile 單一瀏覽器寫入，遇第二個寫入者明確回報衝突，避免兩份記憶體狀態互相覆蓋。

### 自適應提交頻率

TCG 和 unkernel 中，Worker 仍可能和 renderer 共用有限的 CPU 與磁碟頻寬。直接量測當前成本，不依平台名稱、網站或 CPU 型號選策略。下列數值是第一版待驗證的起點，尚未在模擬環境量測。

| 參數 | 初值或範圍 | 用途 |
| --- | --- | --- |
| 一般等待時間 | 250 ms 至 4 s，初始 250 ms | 把短時間的修改合併，降低同步寫入頻率 |
| 最舊待寫異動 | 5 s | 正常運作時優先排程，避免連續寫入或負載長期偏高造成飢餓 |
| 一批上限 | 256 鍵或 256 KiB，先到者為準 | 限制一次序列化、IPC 和交易工作量。使用合併後的鍵數與估計編碼大小 |
| 同時在途批次 | 整個 Profile 最多 1 批 | 兩個資料庫共用一條寫入佇列，依最舊異動時間公平選擇 |

**排程方式**

- 有第一筆待寫異動才記錄單調時間並安排一次性計時器。相同鍵被覆寫仍沿用首次待寫時間。佇列空時取消計時器，不靠固定輪詢或頁面 requestIdleCallback。
- 計算一般提交時間為「最舊待寫時間加目前等待時間」和「上次完成時間加目前等待時間」兩者較晚者，最晚以最舊待寫時間加 5 s 為目標。計時器遲到、已有交易在途、鎖競爭或寫入失敗時仍可能超時，紀錄實際等待時間。到期時只送一批，完成後重新排程，不補跑錯過的計時器。
- Worker 以單調時鐘量測從開始交易到 COMMIT 返回的耗時，包含同步 I/O。主程序利用既有排程計時器量測實際觸發時間減預定時間，負值取零。分開記錄送出至收到回覆的總時間，以區分交易與排隊成本。即使缺少細粒度計時，也保留最低等待時間。
- 單批交易超過 8 ms，或計時器遲到超過 16 ms，下一輪等待時間加倍，最高 4 s，並清除連續順暢計數。交易低於 2 ms 且遲到低於 4 ms，連續 4 批才將等待時間減半，最低 250 ms。其他情況保持間隔並重設計數。失敗的交易走有界重試，不能算作順暢批次。
- 交易慢且批次含多鍵時，下一批的鍵數和位元組上限也減半，最低 16 鍵和 16 KiB。連續 4 批順暢時再倍增至初始上限。若只有排程延遲，先降低頻率。單筆合法值超過批次上限時可單獨送出，不拆散鍵值，不改變網站配額。單次 fsync 本身很慢時，縮小批次無法消除該次停頓。
- 滿批不直接觸發同步寫入。積壓時依最舊時間選批，在各批之間讓出事件迴圈。對同一範圍維持操作順序，尤其是 clear 與後續新增。佇列達記憶體預算時優先合併可替代的項目，向上游施加流量控制並回報持續超載。不得靜默丟棄已接受的更動。持續超載時無法同時保證固定延遲、有限記憶體及無限寫入吞吐量。
- 優先刪除與正常關閉可跳過一般等待，仍須遵守先後順序和單批在途限制。不得為了縮短提交耗時而關閉同步保護。另監測 WAL 大小和 checkpoint 耗時，避免只量一般提交而漏掉偶發長停頓。

例如從 250 ms 開始，連續三批偏慢會依序變成 500 ms、1 s、2 s。之後四批連續順暢才回到 1 s。若佇列已清空且接下來 10 秒都沒有異動，這段期間提交次數為零。

### 關閉與異常

正常關閉、SIGINT、SIGTERM 時，先接收 renderer 尚未送完的異動，再提交剩餘批次、等待確認並關閉連線。需核對 `lib/headless-shell.js` 的同步 close 與退出順序。測試立即導覽、renderer 更換和 Casty 結束子程序的情形。

強制終止或斷電可能遺失尚未提交的變更，包含 Cookie 刪除。WAL 無法復原仍在記憶體或 IPC 途中的資料。建議刪除持久 Cookie 和清除網站資料時提前提交，明確清除操作待提交成功後才回報完成。恢復時檢查已提交交易完整性及有效期。

## 原生 Termux SQLite 初測

Bun 1.4.6，裝置家目錄內的暫存資料庫，WAL、synchronous=FULL。每種方式暖機 3 輪，輪替順序後各量 21 輪。表格為每輪總時間。最後一列量測已合併到單一鍵後的寫入成本。

| 每輪工作 | 中位數 | P95 |
| --- | ---: | ---: |
| 100 個鍵逐筆自動提交 | 16.20 ms | 17.38 ms |
| 100 個鍵合成 1 筆交易 | 0.57 ms | 0.66 ms |
| 1 個鍵、1 筆交易 | 0.19 ms | 0.27 ms |

這是簡化的 SQLite 寫入基準，未含資料庫開啟、真實 schema、序列化、IPC、佇列、合併演算法及頁面工作。不能直接換算成瀏覽器加速比例。下列程式可在可寫入的測試目錄用 Bun 執行，依序輸出樣本數、中位數、P95 和最大值。

```js
import { Database } from "bun:sqlite";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";

const dir = mkdtempSync(join(process.cwd(), "storage-bench-"));
const db = new Database(join(dir, "test.sqlite"));
try {
  console.log(db.query("PRAGMA journal_mode=WAL").get());
  db.run("PRAGMA synchronous=FULL");
  db.run("CREATE TABLE kv(k BLOB PRIMARY KEY, v BLOB NOT NULL)");
  const put = db.query("INSERT OR REPLACE INTO kv VALUES(?,?)");
  const keys = Array.from({length:100}, (_, i) => Buffer.from(String(i), "utf16le"));
  const values = [Buffer.alloc(256, 65), Buffer.alloc(256, 66)];
  const write = (mode, value) => {
    for (let j = mode === 2 ? 99 : 0; j < 100; j++) put.run(keys[j], value);
  };
  const batch = db.transaction(write);
  const times = [[], [], []];
  for (let i = 0; i < 24; i++) {
    for (let j = 0; j < 3; j++) {
      const mode = (i + j) % 3;
      const value = values[i % 2];
      const start = performance.now();
      (mode === 0 ? write : batch)(mode, value);
      const ms = performance.now() - start;
      if (i >= 3) times[mode].push(ms);
    }
  }
  for (const row of times) {
    row.sort((a,b) => a-b);
    console.log(row.length, row[10], row[19], row[20]);
  }
} finally {
  db.close();
  rmSync(dir, {recursive:true});
}
```

## 實作驗收清單

- [ ] 用本機 HTTP 測試頁與兩次獨立的瀏覽器程序，檢查首個請求的 Cookie 和首段腳本的 localStorage、IndexedDB。不要用同一程序重新整理代替重啟。
- [ ] 分別驗證預設關閉、顯式啟用、僅指定資料根目錄、IndexedDB 覆寫、無痕模式與兩個不同 Profile。無痕不得讀到已存在的值，也不得改寫該 Profile。
- [ ] 驗證 Session Cookie、sessionStorage 不跨程序留存。覆蓋 HttpOnly、Secure、過期、刪除、同名不同路徑、持久轉 Session 及建立順序。
- [ ] 驗證跨來源隔離、同來源同步、具名屬性操作、刪除再新增、clear 後再寫、特殊 UTF-16 值、立即換頁與 renderer 重建。
- [ ] 驗證頁面及 Worker 的 IndexedDB 既有版本、升級、交易提交及中止，確認舊目錄仍可讀。
- [ ] 用獨立 HOME 啟動 Casty 兩次，確認 Buninu 資料保留。核對 Chromium 目錄的變化符合 Casty 自身清理規則，Buninu 不讀寫 Chromium 資料庫。
- [ ] 測試正常退出、強制終止、鎖定、唯讀、磁碟寫滿、第二個瀏覽器及不相容的資料庫版本。檢查檔案權限和失敗回報。
- [ ] 固定 CPU、開啟 BUNINU_IDLE_PRIORITY=1，交錯比較關閉、空 Profile、已有資料三組。分開記錄首次請求、首段腳本、首幀、記憶體、IPC 次數與位元組、交易數、提交耗時、排隊延遲、關閉等待與 rIC 逾時。至少涵蓋純讀取、同鍵連寫、多鍵連寫和持續寫入，報告中位數與 P95。

### 自適應排程驗收

- [ ] 先用持久化模式寫入測試資料，再移除環境變數並保留同一個 `--user-data-dir` 啟動。確認讀不到前次內容，關閉後舊資料未變，空目錄也不建立新檔。比對原版，新增的儲存 Worker、IPC、計時器和資料庫開啟次數均為零。
- [ ] 使用可控制的單調時鐘及模擬寫入延遲，驗證上限、下限、四批恢復、持續重寫同鍵、超大單鍵、跨資料庫公平性、在途時又收到異動、計時器遲到與清除後立即退出。
- [ ] 分開在原生 Termux、TCG、unkernel 測試。記錄虛擬 CPU 數、磁碟後端及是否可跨重啟保存。交錯比較 volatile、固定 250 ms、自適應三組。另用宿主端量測 CDP 回應時間和畫面停頓，避免客體時鐘暫停使延遲被低估。
- [ ] 同時報告主程序延遲 P95、P99、最大值，提交頻率、最大排隊位元組、最舊未提交時間、超過 5 s 次數、正常退出耗時和強制終止後遺失的異動。只有交易數下降不足以判定改善。
