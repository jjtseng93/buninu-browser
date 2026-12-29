# Buninu Browser 持久化設計與驗證計畫

本文件記錄設計與驗收計畫。**Profile 持久化**保存一般網站資料，**Session Restore** 選擇性延續上次瀏覽階段。兩者預設都關閉。

目前實作適用於 headless 和 Wayland 主視窗。每個 Profile 同時只允許一個主程序寫入。Headless 以 `headless`、Wayland 以 `wayland` 作為單一主分頁的還原 ID。嵌入端可傳入 `restoreTabId`，關閉時需等待 `await browser.close()`。還原範圍限網站資料，不重開網址。獨立的 QML WebView 子控制器不取得外層 Profile 的寫入鎖。多分頁還原、opener 複製及完整的跨頁 Storage 事件仍為後續工作。未啟用時保留原本的記憶體生命週期。

## 啟用與隔離

| 設定 | 預期行為 |
| --- | --- |
| 未設定 `BUNINU_PERSISTENT` 或值為 `0` | 維持現有 volatile 模式。單獨設定 `BUNINU_RESTORE_SESSION=1` 也不啟用新 Profile |
| `BUNINU_PERSISTENT=1` | 保存持久 Cookie、localStorage、IndexedDB、Cache Storage 及 OPFS。預設開始新的瀏覽階段 |
| 同時設定 `BUNINU_PERSISTENT=1`、`BUNINU_RESTORE_SESSION=1` | 額外保存並還原 Session Cookie 與原分頁的 sessionStorage |
| `--user-data-dir=PATH` | 選擇資料根目錄，本身不啟用任一功能 |
| `BUNINU_INDEXEDDB_DIR=PATH` | 沿用現有覆寫規則，IndexedDB、Cache Storage 和 OPFS 共用此目錄。可獨立使用，不啟用其他持久化功能 |
| `--incognito` | 最高優先，所有下列網站資料僅在記憶體中使用，不讀寫或清除任何 Profile、覆寫目錄或還原快照 |

兩個新環境變數都只接受字串 `1` 作為啟用值。保留嵌入端明確傳入的 `indexedDBDirectory`，包括以 `null` 禁用 IndexedDB、Cache Storage 和 OPFS 落盤。無痕模式仍優先。既有腳本快取策略不變，不能據此承諾完全不留痕跡。

**預設維持 volatile 是相容性要求。** 即使 Casty 傳入 `--user-data-dir`，或該目錄已有上次啟用時留下的資料，沒有 `BUNINU_PERSISTENT=1` 就不得讀取、建立、更新或清除新 Profile。啟動時在主程序一次決定模式。關閉時沿用現有路徑，不掛新異動監聽器，不新增持久化 IPC、背景工作、計時或效能取樣。既有明確指定的儲存目錄和腳本快取保持原行為。

## 重啟與還原語意

以下假設使用同一 Profile，沒有另行指定儲存目錄。表格描述跨程序重啟後的結果。

| 資料 | 預設 volatile | 僅持久化 | 持久化並還原上次瀏覽階段 |
| --- | --- | --- | --- |
| 持久 Cookie | 不保留 | 未過期者 | 未過期者 |
| Session Cookie | 不保留 | 不保留 | 恢復上次瀏覽階段仍有效的項目 |
| localStorage | 不保留 | 保留 | 保留 |
| sessionStorage | 不保留 | 不保留 | 只恢復原分頁對應的儲存範圍 |
| IndexedDB | 不保留 | 保留 | 保留 |
| Cache Storage | 不保留 | 保留 | 保留 |
| OPFS | 不保留 | 保留已提交內容 | 保留已提交內容 |

- Session Cookie 仍由同一瀏覽階段的 CookieJar 管理，依 Cookie 規則跨分頁共用。兩次啟動都開啟還原且有有效快照時才延續。僅啟用持久化的一般啟動會使舊還原資料失效，之後再開啟還原也不能復活已結束的登入階段。
- sessionStorage 依頂層分頁、分區及 origin 隔離。即使未啟用持久化，同一分頁重新整理、同來源導覽、歷史返回與 renderer 更換也應保留對應資料。新開獨立分頁不得因網址相同就套用舊快照。透過 opener 建立分頁時，依標準處理初始複本，後續異動彼此獨立。
- 主程序用穩定的分頁還原 ID 關聯快照。明確關閉分頁時清除其資料，退出瀏覽器時只保存仍開啟的分頁。若前端未提供原分頁還原身分，視為新分頁。Session Restore 不恢復 JavaScript 堆積、執行中的任務或連線。
- Cache Storage 是網頁透過 `caches` 管理的 Request／Response 資料，與 HTTP Cache 和腳本快取分開。持久化不依賴 Service Worker 正在執行，資料仍可因明確清除或儲存空間回收而移除。

語意依據見 [RFC 6265 §5.3](https://www.rfc-editor.org/rfc/rfc6265.html#section-5.3)、[WHATWG Storage](https://storage.spec.whatwg.org/) 與 [HTML Web Storage](https://html.spec.whatwg.org/multipage/webstorage.html)。明確開關與快照失效規則是 Buninu 的設計選擇。

## 目錄與檔案

未傳入 `--user-data-dir` 時，依下表由左至右選擇可用的絕對路徑。家目錄由 `homeDirectory()` 取得。

| 平台 | Profile 預設路徑 | 備用路徑（依序） |
| --- | --- | --- |
| Linux、Termux | `$XDG_CONFIG_HOME/buninu-browser` | `~/.config/buninu-browser` |
| Windows | `%LOCALAPPDATA%\buninu-browser` | `%APPDATA%\buninu-browser`、`%USERPROFILE%\AppData\Local\buninu-browser` |
| macOS | `~/Library/Application Support/buninu-browser` | 無 |

找不到根目錄時發出警告並維持 volatile，不能暗中使用工作目錄。明確指定的資料根目錄優先，即使沒有家目錄也可用。若已選定的目錄無法開啟，應回報錯誤，避免誤用另一份 Profile。

腳本快取沿用 `scriptCacheDirectory()`，不隨 Profile 搬移。Linux 和 Termux 使用 `$XDG_CACHE_HOME` 或 `~/.cache`，Windows 使用 `%LOCALAPPDATA%` 或家目錄下的 `AppData\Local`，macOS 使用 `~/Library/Caches`。其下皆為 `buninu-browser/scripts`。

```text
~/.config/buninu-browser/
├── profile-lock.sqlite       SQLite 單寫入者鎖
├── cookies.sqlite
├── local-storage.sqlite
├── session-storage.sqlite    僅啟用還原時建立
└── indexeddb/
    ├── <sha256>.sqlite
    ├── cache-storage.sqlite
    ├── rtc-wrapping-key     僅產生憑證時建立
    └── buckets/
        ├── buckets.sqlite
        ├── file-system.sqlite
        └── <uuid>/
            ├── <sha256>.sqlite
            ├── file-system.sqlite
            └── cache-storage.sqlite
```

指定 `--user-data-dir=/tmp/my-browser` 時，以上項目改放在 `/tmp/my-browser/buninu-browser/`。不加 `Default/`。檔案按需建立，SQLite 運作中可能另有 `-wal` 與 `-shm`。不同根目錄預設互相隔離，顯式共用覆寫目錄時，IndexedDB、Cache Storage 和 OPFS 會一起共用。

Casty 的 `startBrowser()` 傳入 `~/.casty/profile`。它的 `cleanProfile()` 會清理 `Default/` 下白名單以外的項目。兩種引擎的資料放在各自的子目錄，避免清理或誤讀對方資料庫。

```text
~/.casty/profile/
├── Default/                  Chromium
└── buninu-browser/           Buninu
    ├── cookies.sqlite
    ├── local-storage.sqlite
    ├── session-storage.sqlite
    └── indexeddb/
        ├── <sha256>.sqlite
        ├── cache-storage.sqlite
        ├── rtc-wrapping-key
        └── buckets/
```

可在專案目錄執行以下命令驗證。Casty 的測試應使用隔離的測試 HOME，避免清理日常 Profile。

```sh
BUNINU_PERSISTENT=1 bun buninu-browser.js --headless --user-data-dir=/tmp/my-browser
BUNINU_PERSISTENT=1 BUNINU_RESTORE_SESSION=1 bun buninu-browser.js --headless --user-data-dir=/tmp/my-browser
CASTY_BROWSER="$PWD/buninu-browser.js" BUNINU_PERSISTENT=1 bun ../casty/index.js
```

## 資料格式

第一版使用 `bun:sqlite`。新資料庫用 `PRAGMA user_version` 標記格式，遷移以交易執行。新建的私有資料夾權限為 0700，檔案為 0600，包含 SQLite 輔助檔。不可修改使用者既有的父目錄權限。第一版沒有額外加密，能讀取資料庫的程序也能讀取登入狀態。診斷紀錄不寫入 Cookie 值、Storage 內容或授權資料。

| 檔案 | 資料模型 |
| --- | --- |
| `cookies.sqlite` | 第 2 版的唯一鍵為 `(name, domain, host_only, path, partition_key)`。其餘欄位為 `value, secure, http_only, same_site, expires, creation_time, session_id`。時間使用 Unix 毫秒，保留建立順序與同時間的穩定排序 |
| `local-storage.sqlite` | `local_storage(partition, origin, key, value, position)`。唯一鍵為 `(partition, origin, key)`。key、value 用 UTF-16LE BLOB，保留空字串、NUL 和未配對代理碼元。依 position 還原列舉順序 |
| `indexeddb/<sha256>.sqlite` | 沿用現有分區、origin、資料庫名稱組成的身分編碼及雜湊檔名。內部格式 6 支援 RTCCertificate 與 OPFS 檔案和目錄控制代碼，開啟格式 1 到 5 的資料庫時會更新格式標記，保留網站版本、記錄和索引。升級前應關閉舊版瀏覽器並備份設定檔，舊版無法讀取更新後的資料庫。 |
| `indexeddb/rtc-wrapping-key` | 產生 RTCCertificate 時按需建立的 32 位元組金鑰，供主程序封裝憑證私鑰。POSIX 權限為 0600。備份時需連同資料庫妥善保護，遺失後無法復原對應私鑰。這無法防止取得整個設定檔的人讀取金鑰。未開啟持久化時只用記憶體。 |
| `indexeddb/cache-storage.sqlite` | 沿用 `lib/indexeddb/browser-storage.js` 和 `lib/cache-storage/store.js`，按需建立並依 origin 隔離。指定覆寫目錄時直接放在該目錄下 |
| `indexeddb/buckets/buckets.sqlite` | Storage Buckets 的名稱、期限與配額按 origin 和分區隔離，僅在使用時建立。`navigator.storage.persist()` 需要主程序授予 `persistent-storage`，才會在這裡記錄預設儲存區免於回收的狀態。授權本身只在此次瀏覽器工作階段有效，無法開啟磁碟儲存。資料放在主程序分配的 UUID 子目錄，刪除後重建會使用全新識別碼。未啟用持久化時只使用記憶體 |
| `indexeddb/buckets/file-system.sqlite` | 預設 OPFS 依分區和 origin 隔離。路徑只供資料庫定位，網頁不能指定主機路徑。每個檔案上限 64 MiB。`createWritable()` 在串流成功關閉時提交。安全環境中的 Dedicated Worker 支援 `createSyncAccessHandle()`。預設 `readwrite` 獨占存取，預設儲存區會在 Worker 暫存變更，`flush()` 和 `close()` 等候提交。強制終止 Worker 會遺失尚未提交的內容。`read-only` 允許多個讀者，`readwrite-unsafe` 允許多個寫入者存取同一份內容。具名 bucket 和共享寫入每次修改都會提交並檢查配額。IndexedDB 存入控制代碼後可讀到後續提交的內容，存入 File 則保留當時的快照。未開啟持久化且無獨立目錄設定時，資料只留在記憶體 |
| `indexeddb/buckets/<uuid>/` | 每個 bucket 使用獨立的 IndexedDB、Cache Storage 與 OPFS（`file-system.sqlite`）。容量依序列化內容、索引與檔案計算，預設 1 GiB，超額時回滾整筆寫入。一般持久化不授予免於回收的權限 |
| `session-storage.sqlite` | 建議以瀏覽階段 ID、分頁還原 ID、分區、origin 和 key 識別資料，沿用 localStorage 的值編碼與順序規則。另記錄可還原的分頁身分 |

持久 Cookie 的 `session_id` 為 NULL。僅在啟用還原時才保存 Session Cookie，標記所屬瀏覽階段，`expires` 為 NULL。還原時維持 Session Cookie 的生命週期，不補上永久有效期限。第一版不新增 History、Preferences 或 HTTP Cache 落盤，也不匯入 Chromium 格式。

### OPFS 的檔案鎖與頁面生命週期

- 同一份檔案可以共用相同模式的 `siloed` 串流、`read-only` 控制代碼或 `readwrite-unsafe` 控制代碼。不同模式互斥。`exclusive` 串流和 `readwrite` 控制代碼均為獨占。目錄改名或搬移前，先檢查所有子項目的鎖。
- `FileSystemObserver` 以來源、分區和 bucket 為界。有人觀察檔案時，預設儲存區的獨占同步寫入會提早發布變更。同一文件可用 `unobserve()` 或 `disconnect()` 停止觀察。
- 可暫停的 Dedicated Worker 隨文件進入上一頁與下一頁快取前，先提交同步控制代碼暫存的變更，並保留檔案鎖。只有快取頁面持有衝突鎖時，主程序可以淘汰它們並釋放鎖。未關閉的可寫串流會捨棄未提交的內容。
- 第三方文件必須透過獲授權的 `StorageAccessHandle.getDirectory()` 才能使用第一方 OPFS。撤銷權限會使這批控制代碼失效，原有的 `navigator.storage.getDirectory()` 仍使用該文件的分區。

## 讀寫與效能策略

### 讀取

- 由主程序管理資料目錄與授權。renderer 不接收檔案路徑或任意 SQL。關閉持久化時，不建立新儲存 worker、資料庫或定時器。
- 第一次以持久模式開啟舊版 `cookies.sqlite` 時，以單一交易將舊資料保留在未分區的範圍。第 1 版只記錄一般 Cookie，無法從舊資料推回分區。升級後只支援第 1 版的舊程式會拒絕開啟此資料庫。其他資料庫維持原版本。
- 未分區的 Cookie 使用空白鍵。`Partitioned` 需要 `Secure`，分區鍵包含頂層網站的協定及可註冊網域，並區分祖先鏈是否跨站。伺服器收到的名稱與值不含分區鍵。
- CookieJar 在第一次網路請求前完成非過期持久 Cookie 的載入，包含 HttpOnly。若還原有效，須在同一時點恢復符合瀏覽階段的 Session Cookie。後續建立 HTTP 標頭和讀取 document.cookie 走既有記憶體路徑。保留現有 Secure、HttpOnly、SameSite、Domain、Path 和有效期判斷，renderer 只取得允許腳本讀取的資料。
- localStorage 以主程序確認的分區及 origin 為單位載入。第一版保持現有 origin 隔離，尚無額外分區時用固定預設分區。首段頁面腳本執行前備妥該範圍的快照，不載入無關網站。相同範圍有未提交修改時先合併，避免重新導覽讀回舊值。
- 還原分頁時，在首段腳本執行前備妥對應的 sessionStorage。不得只用 origin 查找，或讓 renderer 自行選擇其他分頁的 ID。
- renderer 保留同步 Map，讓 getItem、length、key、具名屬性存取都不必同步跨程序查詢。IndexedDB 繼續按需開啟，沿用現有交易排程。

### 異動與提交

1. Cookie 在主程序通過 CookieJar 驗證後才記錄異動。持久 Cookie 與 Session Cookie 互相覆寫時，依唯一鍵替換並同步更新期限與瀏覽階段。未開啟還原時，Session Cookie 覆寫持久 Cookie 必須刪除磁碟舊列。刪除或過期時清除對應資料。拒絕的寫入不能改動舊列。
2. localStorage 同步更新 Map。涵蓋 setItem、removeItem、clear、具名屬性寫入及刪除。值未變時略過。依序將差異送到主程序，校驗來源與文件世代。短時間連續寫入可批次傳送，不能等到落盤才讓其他同來源文件看見變更。
3. 主程序依唯一鍵合併待寫異動。覆寫保留原位置，刪除再新增排到末尾。clear 只清除該範圍，丟棄此前待提交的舊值，保留其後新增項目。只合併磁碟寫入，不吞掉可觀察的 Storage 事件。
4. 使用下節的自適應排程。適用於 Cookie、localStorage 及選配的 sessionStorage 快照。記憶體生效時間、文件同步、IndexedDB 和 Cache Storage 的既有交易語意不變。
5. 每個新資料庫每批一筆交易，重用預備敘述，採 WAL 和 synchronous=FULL。各資料庫分別提交。建議由主程序管理一個按需啟動的 Bun Worker，將同步 SQLite 寫入及 checkpoint 移出網路和 CDP 事件迴圈。先量測啟動、額外記憶體與資料複製成本。
6. 同一資料庫依序提交。寫入期間收到的新異動保留在下一批，成功後只確認該批世代。遇鎖定採有界重試，保留未成功的異動並限制排隊記憶體。持續失敗要回報，不能假裝已保存或刪除舊資料。第一版建議同一 Profile 單一瀏覽器寫入，遇第二個寫入者明確回報衝突，避免兩份記憶體狀態互相覆蓋。

### 自適應提交頻率

TCG 和 unkernel 中，Worker 仍可能和 renderer 共用有限的 CPU 與磁碟頻寬。直接量測當前成本，不依平台名稱、網站或 CPU 型號選策略。下列數值是第一版待驗證的起點，尚未在模擬環境量測。

| 參數 | 初值或範圍 | 用途 |
| --- | --- | --- |
| 一般等待時間 | 250 ms 至 4 s，初始 250 ms | 把短時間的修改合併，降低同步寫入頻率 |
| 最舊待寫異動 | 5 s | 正常運作時優先排程，避免連續寫入或負載長期偏高造成飢餓 |
| 一批上限 | 256 鍵或 256 KiB，先到者為準 | 限制一次序列化、IPC 和交易工作量。使用合併後的鍵數與估計編碼大小 |
| 同時在途批次 | 整個 Profile 最多 1 批 | 受自適應排程管理的資料庫共用一條寫入佇列，依最舊異動時間公平選擇 |

**排程方式**

- 有第一筆待寫異動才記錄單調時間並安排一次性計時器。相同鍵被覆寫仍沿用首次待寫時間。佇列空時取消計時器，不靠固定輪詢或頁面 requestIdleCallback。
- 計算一般提交時間為「最舊待寫時間加目前等待時間」和「上次完成時間加目前等待時間」兩者較晚者，最晚以最舊待寫時間加 5 s 為目標。計時器遲到、已有交易在途、鎖競爭或寫入失敗時仍可能超時，紀錄實際等待時間。到期時只送一批，完成後重新排程，不補跑錯過的計時器。
- Worker 以單調時鐘量測從開始交易到 COMMIT 返回的耗時，包含同步 I/O。主程序利用既有排程計時器量測實際觸發時間減預定時間，負值取零。分開記錄送出至收到回覆的總時間，以區分交易與排隊成本。即使缺少細粒度計時，也保留最低等待時間。
- 單批交易超過 8 ms，或計時器遲到超過 16 ms，下一輪等待時間加倍，最高 4 s，並清除連續順暢計數。交易低於 2 ms 且遲到低於 4 ms，連續 4 批才將等待時間減半，最低 250 ms。其他情況保持間隔並重設計數。失敗的交易走有界重試，不能算作順暢批次。
- 交易慢且批次含多鍵時，下一批的鍵數和位元組上限也減半，最低 16 鍵和 16 KiB。連續 4 批順暢時再倍增至初始上限。若只有排程延遲，先降低頻率。單筆合法值超過批次上限時可單獨送出，不拆散鍵值，不改變網站配額。單次 fsync 本身很慢時，縮小批次無法消除該次停頓。
- 滿批不直接觸發同步寫入。待寫資料估計達 4 MiB 時跳過一般等待，依最舊時間選批，在各批之間讓出事件迴圈。降到 2 MiB 後恢復一般排程。這兩個門檻只調整頻率，無法限制記憶體用量。持續超載時的上游流量控制仍待實作。
- 優先刪除與正常關閉可跳過一般等待，仍須遵守先後順序和單批在途限制。不得為了縮短提交耗時而關閉同步保護。另監測 WAL 大小和 checkpoint 耗時，避免只量一般提交而漏掉偶發長停頓。

例如從 250 ms 開始，連續三批偏慢會依序變成 500 ms、1 s、2 s。之後四批連續順暢才回到 1 s。若佇列已清空且接下來 10 秒都沒有異動，這段期間提交次數為零。

### 關閉與異常

正常關閉、SIGINT、SIGTERM 時，先接收 renderer 尚未送完的異動，再提交剩餘批次、等待確認並關閉連線。需核對 `lib/headless-shell.js` 的同步 close 與退出順序。測試立即導覽、renderer 更換和 Casty 結束子程序的情形。

啟用還原時，正常退出應在所有相關提交成功後才標記該瀏覽階段可還原。不同資料庫的提交不具跨檔原子性。快照缺漏、世代不符或未完成時，略過不完整的還原資料，不回退到已失效的登入狀態。第一版不保證異常退出後能恢復分頁。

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

## 原生 Termux 瀏覽器初測

同一 Bun 程序逐次建立瀏覽器，關閉備用 renderer，載入本機 HTTP 頁面。每輪輪替三組順序，第一輪暖機，以下為其餘五輪中位數。每次寫入測試透過一次 evaluate 將 localStorage 同一鍵從 0 改寫至 999，計時包含往返通訊。已有資料組每輪都先確認讀到上次的 999。

| 模式 | 建立至 navigate 返回 | 同鍵連寫 1,000 次 | 等待 close 完成 |
| --- | ---: | ---: | ---: |
| volatile | 862.75 ms | 3.90 ms | 0.67 ms |
| 空 Profile | 901.75 ms | 4.53 ms | 5.62 ms |
| 已有資料 | 880.31 ms | 4.44 ms | 5.40 ms |

在 renderer 合併重複寫入前，已有資料組的同鍵連寫中位數為 6.18 ms。這組短測只涵蓋單一鍵，無法推估整頁效能、持續寫入或 TCG 和 unkernel 的表現。

## 已有測試

- 原生 Termux 使用獨立 HOME，透過 Casty 的 startBrowser 和 CDP 依序啟動一般、無痕、一般三次，每次以 SIGTERM 正常退出。第一次寫入 Session Cookie、localStorage 和 sessionStorage，無痕讀不到，第三次三項均恢復。資料位於 `~/.casty/profile/buninu-browser/`。
- `bun test test/persistence.test.js` 驗證平台路徑、模擬時鐘、鎖競爭、合併異動、未完成的還原記錄及清除整個分頁。
- `BUNINU_IDLE_PRIORITY=1 bun test test/persistence-browser.test.js` 以本機 HTTP 頁面及獨立程序驗證初次讀取、跨來源切換、重啟、無痕及還原開關。
- `bun test --isolate test/private-file-store.test.js test/file-system-messaging.test.js test/indexeddb-history.test.js test/document-storage-access.test.js` 驗證 OPFS 儲存、檔案鎖、通知、頁面快取及權限撤銷。
- 平台路徑單元測試透過傳入平台名稱驗證。Windows 與 macOS 仍需實機驗證，尤其是 Windows 強制終止程序時無法依靠 SIGTERM 清空佇列。

## 實作驗收清單

- [x] 用本機 HTTP 測試頁與獨立瀏覽器程序，檢查首個請求的 Cookie、首段腳本的 localStorage 和載入後的 IndexedDB 資料庫清單。
- [ ] 分別驗證預設關閉、顯式啟用、僅指定資料根目錄、IndexedDB 覆寫、無痕模式與兩個不同 Profile。無痕不得讀到已存在的值，也不得改寫該 Profile。
- [ ] 驗證僅啟用持久化時 Session Cookie 和 sessionStorage 不跨程序恢復。覆蓋 HttpOnly、Secure、過期、刪除、同名不同路徑、持久轉 Session 及建立順序。
- [ ] 驗證單獨開啟還原不啟用持久化。兩個開關同時啟用並重啟後，首個請求帶有適用的 Session Cookie，HttpOnly 仍不可由腳本讀取。驗證登出、關閉還原後再次開啟、快照中斷和世代不符時不復活舊值。
- [ ] 同來源兩個分頁寫入不同 sessionStorage 值。驗證重新整理、跨來源後返回、renderer 更換、關閉其中一頁及重啟還原。確認原分頁首段腳本讀到正確值，新開獨立分頁不繼承。
- [ ] 以兩個獨立程序寫入及讀回 Cache Storage 的 Request／Response、標頭和二進位內容。分別測試預設、Profile、覆寫目錄與無痕模式，驗證跨來源隔離與刪除後重啟。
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
