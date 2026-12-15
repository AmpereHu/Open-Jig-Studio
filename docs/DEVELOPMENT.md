# Open Jig Studio 開發筆記

給維護者與貢獻者的架構、決策與待辦紀錄。日常指令與架構重點另見 repo 根目錄的 `CLAUDE.md`。

## 定位

治具設計軟體：治具實體不存在，用輔助線在碳纖維板上定義切割邊界 → 沿線切割 → 開彈簧槽／挖空 → 輸出 STL → 3D 列印成專屬治具。下一階段：固定 PIN／固定孔／固定件添加，尚未實作。

## 已實作

- 板件庫 28 片（`data/plates.json`），搜尋、寬度篩選、縮圖
- 2D 畫布組裝、孔位磁吸、105×165 mm 規定框檢查、圖層與 Z 高度
- 輔助線系統：直線／折線／對稱鏡像／孔位基準、拖曳、端點吸附孔心、0.1 mm 微調、距中心與距基準孔標籤；折線切換保留側可只切除折線圍出的區域；切割可分成多塊，每塊各成一個治具
- 彈簧槽：矩形／梯形（上下寬可調）／圓角長槽、對稱雙槽與間距；與既有孔重疊時合併成一個開口，超出保留區或只相切時擋下
- 開孔：預設與自訂孔徑、X／Y 陣列、對稱開孔、點擊或拖曳定位、點選刪除孔／長孔
- Three.js ExtrudeGeometry 3D（1.5/3 mm 實際板厚）、爆炸圖
- 切割排版（依厚度分組、kerf、利用率）
- 匯出 DXF／PNG／設計 JSON／binary STL（厚度可選，預設 3 mm，封閉實體檢查）
- 多件治具組、任意多邊形挖空、鑽孔／倒角標註、.jig.json 專案檔、6 種配色主題
- 三語介面（繁中／English／日本語）、首次進入同意視窗

## 資料來源

板件數據由 X 網友 @gomiaru 分享的 DXF 解析，經原作者同意收錄與公開再散布（2026-12-15）；若 TAMIYA 或其他權利人提出異議，維護者將配合移除 DXF 相關數據。DXF 無標籤、作者提醒可能有誤，切割前實測孔位。

處理流程（在 `tools/` 下執行）：`python3 extract.py <來源.dxf>`（內部執行 `parse_dxf.py` 的解析段，輸出 `plates_raw.json`）→ `python3 normalize.py`（輸出 `plates.json`，28 片，id 1–27，20 列拆為 20A/20B）→ 複製到 `data/plates.json` → `python3 build_plates.py` 產生 `js/data/plates.js`。來源 DXF 與中間檔不進 repo。

## 內容政策

- Repo 只放通用治具設計工具本體、板件資料與文件。**不得**加入任何第三方治具產品的名稱、預設、尺寸、成品資料或模擬，以免侵權。
- 不放預置示範專案／導覽／預置治具組：預置成品容易像第三方產品，工具以空白設計區起始。
- 第三方名稱與已撤下的措辭由 `tools/check.py` 的 `FORBIDDEN` 清單掃描。

## 模組化結構

原本單檔 `index.html` 已拆為原生 ES modules，無建置工具鏈：

- `index.html`：版面骨架，載入 `css/themes.css`、`css/app.css`、Three.js CDN（cdnjs 0.160.0，defer）與 `js/app.js`（module）。
- `js/state.js`：共用可變狀態集中在 `S` 物件（各模組以 `S.xxx` 存取，避免循環 import 的 live-binding 問題）、幾何輔助、復原/重做、實例工廠、`hooks` 晚綁定回呼。
- `js/canvas2d.js` 板件庫/2D 畫布/互動/選取面板/圖層；`js/guide-lines.js` 輔助線設計與預覽；`js/slots.js` 彈簧槽/挖空/鑽孔倒角；`js/fit-tools.js` 導輪測試與尺規；`js/jig-set.js` 治具組與 ZIP；`js/geometry.js` 多邊形運算；`js/exporters.js` STL/DXF/PNG 與 `.jig.json`；`js/nesting.js` 排版；`js/view3d.js` Three.js 3D；`js/i18n.js` i18n runtime；`js/disclaimer.js` 免責聲明與同意視窗；`js/app.js` 主題/行動版面板/init。
- 模組間有循環 import，靠函式宣告 hoisting 與「頂層求值不讀取對方 const」維持安全。
- 單檔打包：`python3 tools/build_single_file.py` → `dist/index.html`（內嵌 CSS、依序串接模組並去除 import/export；Three.js 仍走 CDN），可雙擊開啟。`dist/` 有進 repo，改 JS/CSS/HTML 後要重建（`check.py` 會擋）。

## i18n

- 所有使用者可見字串在 `js/locales/{zh-TW,en,ja}.js`（key 完全一致，`{0}` 佔位符插值）；`js/locales/index.js` 為 registry。新增語系：複製 locale 檔翻譯 values（保留 key、佔位符與 HTML 標籤）＋ registry 加一筆。
- 程式中組字串時，標點用 `punct.*` key（`listJoin()`、`t('punct.open')` 等），不要硬寫全形標點。
- 含子元素的容器不可加 `data-i18n`（`applyI18n` 會以 textContent 覆寫子節點），文字須包在獨立 span；`check.py` 會檢查。
- 群組值（前/後/側/其他）是專案檔儲存的資料值不翻譯，顯示時以 `groupLabelKey()` 對照 `group.*`。
- 文件語系：`README.md` 為繁中主版，其他語系為 `README_<LANG>.md`，頂部語言切換列與內容結構保持一致。

## 部署

目標為 Cloudflare Workers Static Assets：`python3 tools/build_site.py` 以白名單把 `index.html`、`css/`、`js/`、`assets/` 複製到 `public/`，再 `npx wrangler deploy`（`wrangler.jsonc`）。只部署執行所需檔案。

## 決策紀錄

- 2026-12-14：改名 Open Jig Studio（舊專案檔 app 欄位仍相容）；原創 app icon；`server.py` 本機測試伺服器；拆分 ES modules；i18n 抽離（後加日文）；移除全部預置示範／導覽。
- 2026-12-15：取得 @gomiaru 同意，授權 GPL-3.0；加 `tools/check.py`。
- 2026-12-15：不改寫為 Next.js、不加廣告，維持純靜態架構；目標部署 Cloudflare。
- 2026-12-15 維護性整理：
  - 首次進入同意視窗（`js/disclaimer.js`，自 `i18n.js` 拆出）：閘門模式需勾選「僅供個人、非商業使用」，存 `localStorage['open-jig-studio-consent']`；條款實質變更時遞增 `CONSENT_VERSION`。
  - 板件資料單一來源：`data/plates.json` → `tools/build_plates.py`。
  - `check.py` 擴充：語系 key 存在性與 HTML 標籤一致、`data-i18n` 子元素、板件同步、`MODULE_ORDER`、跨模組頂層名稱衝突、bundle 語法、`dist/` 是否最新。
  - 修正：3D 檢視開啟即拋錯（爆炸圖數值 span 被 `applyI18n` 刪除）；專案名稱／備註與「儲存專案／另存新檔／開啟專案」按鈕未接線；排版圖與排版 DXF 中已切割治具位移；載入治具組後導輪掛到錯的板；英文／日文介面啟動時切割模式提示仍是中文、切換語言會清掉已選孔；開啟專案檔會改寫使用者儲存的語系；日文另存新檔「コピー」累加；免責聲明視窗開啟時 Delete 鍵仍會刪除背景物件；DXF 座標只有 2 位有效小數；3D 重建未釋放材質／貼圖；英文介面混入全形標點與不完整 HTML。
  - 移除死碼：空的 `drawJig*`、`S.jigPreviewCache`、`S.i18nApplying`、不可達的 cut mode 判斷與 legend 變數等；state.js 脫離欄位的註解歸位。

- 2026-12-15 STL 匯出「幾何不是封閉實體」：「開孔」工具原本只檢查圓心在板內，重複按會疊出完全相同的孔，三角化因而失敗（實例：邊界邊 548）。現在 `holeAddErrors()` 擋下與既有孔／長孔重疊或相切、孔緣超出外形的新孔；`shapeForSTL()` 合併完全相同的重複孔（舊專案檔可直接匯出），其餘重疊或相切的孔改報明確錯誤。
- 2026-12-15 對稱輔助線「切換保留側」可保留兩端：原本保留區是所有半平面的交集，對稱線切換後兩端互斥、結果為空。現在 `designCut()` 讓只在 x=0 一側的對稱線作用於自己那一半、鏡像作用於另一半（跨過 x=0 的對稱線維持交集）；外形改用 `polygonIntersectionLoops()` 求交，取代 Sutherland–Hodgman（多塊時會產生零寬度連接邊，STL 無法封閉）。結果可分成多塊，面積小於 1 mm² 的碎片視為移除；套用切割時每塊各成一個治具（名稱加 `-1`、`-2`），原點移到各自中心、世界位置不變；彈簧槽、挖空、加工孔依所在那塊檢查與烘入。隨機切割 1200 組、1694 塊全部可匯出封閉 STL。
- 2026-12-15 新孔、彈簧槽、挖空可與既有孔／長孔重疊：重疊的部分以 `mergeOpening()` 合併成一個開口（存成 `inst.slots` 多邊形，圓孔以外切多邊形近似）；只相切（±0.01 mm）、合併後圍出孤島或無法合併時仍擋下。被合併的孔留在 `inst.holes`（輔助線、彈簧槽基準孔、導輪以索引引用孔，刪除會錯位），由 `cutHoles()` 在 2D、3D、STL、DXF、排版中略過落在長孔或較大孔內的孔，2D 以虛線顯示為基準。`regionLoops()`（交集／聯集共用）改為以中點是否在其他多邊形內判斷邊的去留，取代兩側取樣，修正分割點距頂點約 1e-4 mm 時聯集遺失外框的問題；輸出移除距離小於 5e-4 mm 的頂點。STL 匯出時長孔也加次微米偏移，避免長孔水平邊與圓孔頂點共線時 earcut 漏三角形。隨機測試：新孔 900 組、彈簧槽 33 組合併後全部封閉，28 片原始板件不變。
- 2026-12-15 折線「切換保留側」只切除折線圍出的區域：原本每條線的保留區是各線段半平面的交集（必為凸形），L 形折線切換後只剩對角象限，無法只切掉角落。現在 `auxSideRegion()` 把折線頭尾延伸到外框，以整條折線把平面分成兩側，切換保留側就是取另一側（可為凹形），兩側面積相加等於原板；直線行為不變。延伸後自交的折線沒有明確兩側，退回舊的半平面交集。同一方向彎曲且總轉角小於 180° 的折線，保留側文字改為「只保留／只切除折線圍出的區域」；保留／移除標籤放在最長線段旁。隨機切割 900 組、1282 塊全部可匯出封閉 STL。
- 2026-12-15 開孔工具補上自訂孔徑（0.5–20 mm）、X／Y 陣列（各最多 20 孔，間距可為負值）與刪除模式。刪除孔時 `removeHole()` 同步修正所有以索引引用孔的資料（輔助線與彈簧槽基準孔、`S.datumHole`、`S.holePick`、導輪），被刪的引用改為無或移除；刪除長孔／開口後若原本合併的孔互相重疊會提示。合併進開口的孔只在點中心附近時才選到孔，點開口其他位置刪除整個開口。

## 待改善（2026-12-15 審查，尚未處理）

- `ensureAuxTarget` 在 `pushHistory()` 前就清掉待處理的輔助線／彈簧槽／挖空，切換目標板後無法完整復原。
- `makeInstance` 對不存在的板件 id 無防護；手改或惡意的專案檔可讓載入治具組拋錯並留下半清空的狀態。
- Z 高度滑桿每次按下都推一筆復原紀錄，鍵盤調整則不推。
- `role="button"` 的清單列只有 click，鍵盤無法操作。
- 重複邏輯：「清除待處理設計狀態」約 6 份且已分歧；`snapshot`／`restore`／`buildProjectObject`／`applyProjectData` 四處手動維護同一組欄位；標籤膠囊繪製約 8 份；板件外形→路徑轉換約 5 份、孔／槽過濾規則不一；105×165 規定框常數散落多檔。
- 各模組在求值時直接綁定約 110 個 DOM 元素，任一 id 改名即讓整個 app 停止；可改為各模組匯出 `init()` 由 `app.js` 依序呼叫。
- 約 60 個 locale 字串內含 HTML 與 JS 依賴的元素 id（例如 `canvas.030`–`043`），翻譯時容易弄壞；`check.py` 已檢查各語系標籤一致，長期應把結構移回程式、locale 只放純文字。
- `t` 在多處被區域變數遮蔽（`const t=e.target` 等）。
- `S.machines` 實際存鑽孔／倒角標註，命名易誤解；`inst.sx` 只為舊專案檔相容而保留。
- STL 仍會失敗的幾何：切割線恰好與圓孔相切時孔仍被保留，無法匯出封閉實體；可要求孔緣至少留一點壁厚。各狀態檢查（彈簧槽、挖空、加工孔）同樣只把「重疊」當錯誤、「相切」只警告。
- 合併進開口的孔仍計入板件列表與圖層的孔數。
- Three.js 以 UMD `three.min.js` 0.160.0 載入，官方已棄用；升級需改為 ES module 載入。
