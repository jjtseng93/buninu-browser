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
4. 第一筆異動啟動 **250 ms 固定窗口**，後續異動不重設計時器。建議先以 256 個待寫鍵或 256 KiB 待寫資料作為提前提交門檻，實測再調整。沒有異動時不輪詢。這是排程目標，排隊、鎖等待和同步磁碟仍會增加延遲。
5. 每個新資料庫每批一筆交易，重用預備敘述，採 WAL 和 synchronous=FULL。兩個資料庫各自提交。建議由主程序管理一個按需啟動的 Bun Worker，將同步 SQLite 寫入及 checkpoint 移出網路和 CDP 事件迴圈。先量測啟動、額外記憶體與資料複製成本。IndexedDB 不套用 250 ms 延遲。
6. 同一資料庫依序提交。寫入期間收到的新異動保留在下一批，成功後只確認該批世代。遇鎖定採有界重試，保留未成功的異動並限制排隊記憶體。持續失敗要回報，不能假裝已保存或刪除舊資料。第一版建議同一 Profile 單一瀏覽器寫入，遇第二個寫入者明確回報衝突，避免兩份記憶體狀態互相覆蓋。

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
