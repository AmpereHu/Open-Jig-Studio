# Open Jig Studio 開發筆記

給維護者與貢獻者的架構、決策與待辦紀錄。日常指令與架構重點另見 repo 根目錄的 `CLAUDE.md`。

## 定位

治具設計軟體：治具實體不存在，用輔助線在碳纖維板上定義切割邊界 → 沿線切割 → 開彈簧槽／挖空 → 輸出 STL → 3D 列印成專屬治具。下一階段：固定 PIN／固定孔／固定件添加，尚未實作。

## 已實作

- 板件庫 28 片（`data/plates.json`），搜尋、寬度篩選、縮圖
- 2D 畫布組裝、孔位磁吸、105×165 mm 規定框檢查、圖層與 Z 高度
- 物件（組件）：多片板件組成一組，整組選取、拖曳、旋轉（任意角度）、鏡射、上下翻面、複製、隱藏；整層或單片上下移一層，Z 自動重算；圖層以樹狀顯示；切割成多塊時自動成組
- 板件顏色：每片或整個物件選色，2D／3D／排版圖同步
- 加工項目（切割線／孔／開口）：列在圖層清單，可從清單或畫布選取，預覽後複製到其他板件
- 輔助線系統：直線／折線（可加圓角）／貝茲曲線／圓弧／鋼筆繪製／對稱鏡像／孔位基準、拖曳、端點吸附孔心、0.1 mm 微調、距中心與距基準孔標籤；折線切換保留側可只切除折線圍出的區域；切割可分成多塊，每塊各成一個治具
- 彈簧槽：矩形／梯形（上下寬可調）／圓角長槽、對稱雙槽與間距；與既有孔重疊時合併成一個開口，超出保留區或只相切時擋下
- 開孔：預設與自訂孔徑、X／Y 陣列、對稱開孔、點擊或拖曳定位、點選刪除孔／長孔
- Three.js ExtrudeGeometry 3D（1.5/3 mm 實際板厚）、爆炸圖
- 切割排版（依厚度分組、kerf、利用率）
- 匯出 DXF／PNG／設計 JSON／binary STL（厚度可選，預設 3 mm，封閉實體檢查）
- 多件治具組（物件保留相對位置，ZIP 依物件分資料夾）、任意多邊形挖空、鑽孔／倒角標註、.jig.json 專案檔、6 種配色主題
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

- `index.html`：版面骨架，載入 `css/themes.css`、`css/app.css`、Three.js 的 import map（cdnjs 0.187.0 ES module，含 SRI 雜湊）與 `js/app.js`（module）。
- `js/state.js`：共用可變狀態集中在 `S` 物件（各模組以 `S.xxx` 存取，避免循環 import 的 live-binding 問題）、幾何輔助、復原/重做、實例工廠、`hooks` 晚綁定回呼。
- `js/canvas2d.js` 板件庫/2D 畫布/互動/選取面板；`js/objects.js` 物件（組件）與圖層樹；`js/plate-colors.js` 板件顏色；`js/plate-items.js` 加工項目與複製到其他板件；`js/guide-lines.js` 輔助線設計與預覽；`js/slots.js` 彈簧槽/挖空/鑽孔倒角；`js/fit-tools.js` 導輪測試與尺規；`js/chassis.js` 底盤參考圖層；`js/chassis-format.js` 底盤 JSON 格式說明；`js/jig-set.js` 治具組與 ZIP；`js/geometry.js` 多邊形運算；`js/curves.js` 輔助線曲線幾何（貝茲、圓弧、圓角）；`js/exporters.js` STL/DXF/PNG 與 `.jig.json`；`js/nesting.js` 排版；`js/view3d.js` Three.js 3D；`js/i18n.js` i18n runtime；`js/disclaimer.js` 免責聲明與同意視窗；`js/about.js` 關於視窗（版次來自 `js/version.js`）；`js/app.js` 主題/行動版面板/init。
- 模組間有循環 import，靠函式宣告 hoisting 與「頂層求值不讀取對方 const」維持安全。
- 單檔打包：`python3 tools/build_single_file.py` → `dist/index.html`（內嵌 CSS、依序串接模組並去除 import/export；Three.js 仍走 CDN），可雙擊開啟。`dist/` 有進 repo，改 JS/CSS/HTML 後要重建（`check.py` 會擋）。

## i18n

- 所有使用者可見字串在 `js/locales/{zh-TW,en,ja}.js`（key 完全一致，`{0}` 佔位符插值）；`js/locales/index.js` 為 registry。新增語系：複製 locale 檔翻譯 values（保留 key 與佔位符；值一律為純文字，不含 HTML）＋ registry 加一筆。
- 程式中組字串時，標點用 `punct.*` key（`listJoin()`、`t('punct.open')` 等），不要硬寫全形標點。
- 含子元素的容器不可加 `data-i18n`（`applyI18n` 會以 textContent 覆寫子節點），文字須包在獨立 span；`check.py` 會檢查。
- 群組值（前/後/側/其他）是專案檔儲存的資料值不翻譯，顯示時以 `groupLabelKey()` 對照 `group.*`。
- 文件語系：`README.md` 為繁中主版，其他語系為 `README_<LANG>.md`，頂部語言切換列與內容結構保持一致。

## 部署

目標為 Cloudflare Workers Static Assets：`python3 tools/build_site.py` 以白名單把 `index.html`、`css/`、`js/`、`assets/` 複製到 `public/`，再 `npx wrangler deploy`（`wrangler.jsonc`）。只部署執行所需檔案。正式網址為 https://openjigstudio.com，`www` 綁定同一個站（Custom Domain，DNS 與憑證由 Cloudflare 管理；http 轉 https 由後台的 Always Use HTTPS 處理），`workers.dev` 網址已停用。

正式站由版本 tag 發佈（Cloudflare Workers Builds，production branch 為 `main`）。每次 push `main` 都會觸發建置，`tools/deploy_if_tagged.sh` 再判斷該 commit 在 GitHub 上有沒有 `v*` tag：有才部署，沒有就正常結束。

- 一般功能：commit／merge 到 `main` 後 `git push origin main`，不會上線。
- 發版：先用 `tools/set_version.py` 寫入版次並重建 `dist/`，commit／merge 到 `main`，加同名的 annotated tag（`vYYYY.MM.DD-HHMM`），tag 與 commit 一起推：

```bash
python3 tools/set_version.py v2026.12.16-1000   # 更新 js/version.js 與 dist/，再 commit
git tag -a v2026.12.16-1000 -m "說明"
git push --atomic origin main v2026.12.16-1000
```

tag 與 `js/version.js` 不一致時，`deploy_if_tagged.sh` 會中止部署，正式站維持上一版。兩次發版之間，`main` 顯示的是上一版的 tag。

觸發建置的是 push `main`，不是 push tag；commit 已推上去後才補 tag 不會部署，需手動執行 `python3 tools/build_site.py && npx wrangler deploy`。

Workers Builds 設定（Cloudflare 後台）：build command `python3 tools/check.py && python3 tools/build_site.py`，deploy command `bash tools/deploy_if_tagged.sh`，關閉非 production 分支的建置。Cloudflare 的 GitHub App 只安裝在本 repo；部署用的 API token 由 Workers Builds 建立並保管在 Cloudflare，不在 GitHub。建置結果會出現在 commit 的 checks。

## 決策紀錄

- 2026-12-14：改名 Open Jig Studio（舊專案檔 app 欄位仍相容）；原創 app icon；`server.py` 本機測試伺服器；拆分 ES modules；i18n 抽離（後加日文）；移除全部預置示範／導覽。
- 2026-12-15：取得 @gomiaru 同意，授權 GPL-3.0；加 `tools/check.py`。
- 2026-12-15：不改寫為 Next.js、不加廣告，維持純靜態架構；目標部署 Cloudflare。
- 2026-12-15：正式站改由版本 tag 發佈（Workers Builds + `tools/deploy_if_tagged.sh`）；不用 GitHub Actions，GitHub 上不必存 Cloudflare API token。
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
- 2026-12-15 待改善清單第一輪：切換目標板而丟棄另一塊板的待處理設計時先存復原點（`ensureAuxTarget(historyPushed)`，新增輔助線／彈簧槽／加工標註的按鈕改為先 `pushHistory()` 再切換，一次動作只佔一步復原）。`makeInstance` 遇到不存在的板件 id 直接拋錯，治具組零件改由 `opts.geom` 帶入自己的幾何，載入時不再查板件庫。Z 高度滑桿改在第一次 `input` 時存復原點、`change` 時重設，拖曳一次或按一次方向鍵各一步。`role="button"` 的清單列由 `app.js` 統一處理 Enter／Space，重新渲染後焦點回到同一列。區域變數不再命名為 `t`。孔、長孔、加工鑽孔與外形或其他開口的壁厚小於 `OPENING_TOUCH`（0.01 mm）時一律擋下（`slots.107`／`slots.108`）；設計切割時這類孔與長孔歸入移除部分。板件資訊、圖層、治具組只計實際會切出的圓孔（`cutHoles`）。驗證：28 片板件對每個孔做相切切割，1038 塊全部封閉。
- 2026-12-15 待改善清單第二輪（重構，畫面與輸出不變）：
  - `state.js` 的 `DESIGN_LISTS` 表列出每個設計集合的清單、流水號、選取欄位與專案檔 key；復原／重做、專案檔存取、`clearPendingDesign()` 都走這張表，新增集合只改一處。標籤膠囊統一為 `drawPill()`，規定框尺寸為 `FRAME_W`／`FRAME_H`。板件外形→路徑的轉換依輸出目標（Canvas、THREE、DXF、排版）各留一份，孔的過濾規則已統一為 `cutHoles()`。
  - `S.machines` 改名 `S.marks`（專案檔 key 仍為 `machines`）；`inst.sx` 移除，舊檔開啟時直接併入外形、孔心與長孔座標。
  - locale 值改為純文字，HTML 與元素 id 移回程式；`check.py` 擋下含標籤的 locale 值。
  - 各模組的 DOM 綁定集中到 `initXxx()`，由 `app.js` 依序呼叫並各自 try/catch，單一模組失敗不影響其他；`check.py` 檢查 JS 引用的元素 id 都存在。
  - Three.js 改為 ES module：版本與 SRI 雜湊寫在 `index.html` 的 import map，`loadThree()` 於背景載入，需要時 `await needThree()`，載入失敗會提示並可重試。CDN 變慢不再拖住整個 app 啟動。
  - 驗證：與前一版逐步比對三語面板 432 份內容一致、畫布只差量測標籤文字 0.5 px；28 片板件正反面 STL 位元組相同。
- 2026-12-15 物件（組件，`js/objects.js`）：`S.objects` 存 `{id,name}`，板件以 `inst.objId` 隸屬其中一個（`null` 為未分組）。同一物件的板件在 `S.instances` 中相鄰，物件在圖層順序中是一個整塊；沒有板件的物件由 `fixSelection()` 移除。選取項目是一片板（`sel()`）或一個物件（`selObj()`），不會同時存在，選取一律經 `selectPlate()`／`selectObject()`。平移、±90° 旋轉、左右鏡射時整組套用同一個位移（只取整一次），對齊的孔不會因反覆操作而偏移。移動／圖層工具點到物件內的板件會選取整個物件，雙擊才選單片；切換到設計、開孔工具時改選物件最上層的可見板件。設計切割分成多塊時自動組成物件，或留在原物件。治具組零件的 `obj` 欄位記錄擷取時的位置，可整組還原；ZIP 內每個物件一個資料夾。專案檔 schema 版本不變，舊檔沒有 `objects` 時視為全部未分組。
- 2026-12-15 待改善清單第三輪：
  - 物件可旋轉任意角度：物件多存一個 `rot`（`{id,name,rot}`，舊檔沒有時為 0），面板新增角度欄位，±90° 與鏡射同步更新。`turnObject()` 先剛體旋轉，再把外框中心移回原位，所以不必另存旋轉中心，轉回原角度就回到原位。位置不再取整到 0.01 mm，只去除浮點雜訊（1e-6）。角度一律經 `normDeg()` 存成 0–360，以 `fmtDeg()` 顯示（最多兩位小數；單片板的角度欄原本只顯示整數）。治具組零件以 `obj.objRot` 記錄物件角度。
  - Three.js 0.160.0 → 0.187.0。cdnjs 的 `three.module.min.js` 會載入未壓縮的 `three.core.js`，所以 import map 把該網址對應到 `three.core.min.js`，兩個檔都列入 `integrity`；任一雜湊不符都會擋下並提示。28 片正反面 STL 的三角形數與體積和 0.160 相同（三角形切法不同，檔案位元組會變），3D 畫面平均差 0.13/255。
  - 修正翻面板件的 STL：`ExtrudeGeometry` 只在外形為逆時針時才調整孔的方向，翻面後外形變順時針，所有孔壁的面因此朝內（0.160 也一樣）。現在 `shapeForSTL()` 先把外形轉成逆時針；`validateSTLGeometry()` 要求每條邊正反向各用一次，能擋下面朝內的實體（原本只數邊的使用次數，看不出來）。
  - 修正少數合併開口後 STL 無法匯出（隨機測試 7,174 個中有 4 個，兩版 Three.js 都有）：三個頂點共線時 earcut 會產生零面積三角形，直接刪除會留下縫。`solidTriangles()` 改為把長邊另一側的三角形從中間頂點切開。隨機切割與開孔共 16,655 個實體全部封閉且方向正確。
- 2026-12-15 物件「上下翻面」（`flipObject()`）：左右鏡射後把每片的 Z 以物件高度中心對調（計入各片厚度），並反轉物件內的圖層順序；最低 Z 不變，翻兩次回到原狀。「左右鏡射」維持只改平面、不改上下層。
- 2026-12-15 物件的「層」（`stackLevels()`、`swapLevels()`、`stepPlateLevel()`）：層不另外儲存，由板件的 Z 推得，底面或頂面齊平的板件屬於同一層。物件面板的箭頭把整層與相鄰層對調；單片板面板的按鈕只移動該片：相鄰層放得下就併入，放不下則越過擋住它的板件（原本獨占一層時等於對調，否則自成一層）。每次移動都從物件最低 Z 起重新疊放，層與層之間的空隙（墊片）留在原本的位置，圖層順序同步改為高度順序。圖層清單的 ↑↓ 維持只改繪製順序、不改 Z。
- 2026-12-15 底盤參考（`js/chassis.js`）：匯入底盤 JSON，底色與輪胎畫在板件下方，外框與孔位畫在板件上方；拖曳板件與尺規會吸附圓孔中心與長孔兩端（沿用「孔位磁吸」開關）。`S.chassis` 是檢視輔助，不在 `DESIGN_LISTS`：只存 `localStorage['open-jig-studio-chassis']`，不進專案檔、復原、DXF、STL，因為底盤資料的授權由使用者自行負責，寫進專案檔會隨分享散布。Repo 不得放入底盤資料。資料沒有孔徑時只畫十字，不假設尺寸；3D 檢視不顯示（沒有高度資料）。檔案由 `sanitizeChassis()` 檢查，任何欄位不合格就整份拒絕；從瀏覽器讀回時走同一個檢查。開啟專案與拖放以 `isChassisData()` 分辨檔案種類。
- 2026-12-16 輔助線曲線（`js/curves.js`）：新增貝茲曲線（`kind:'curve'`）、三點圓弧（`kind:'arc'`）、折線圓角（`poly` 的 `radius`）與鋼筆。
  - 所有輔助線都經 `linePath()` 轉成短線段（與真實曲線的誤差 ≤ 0.02 mm），切割、2D、3D、DXF、STL 共用同一條路徑；DXF 的曲線因此是連續短線段。兩端沿真實切線（`endDirs()`）延伸，不用第一段弦的方向。
  - 貝茲節點存成 `nodes[i]={corner,in,out}`，控制桿是相對節點的位移，`null` 表示自動計算（平滑節點取相鄰兩點方向，尖角節點指向相鄰點），所以平移、鏡像只需處理 `pts`。拖曳與微調改為整條線套用相同位移（`shiftAuxPts()`），逐點取整會改變圓弧半徑。
  - 曲線、圓弧、圓角折線延伸後自交（例如超過半圓的圓弧）時沒有明確兩側：`designCut()` 回傳 `invalid`，面板提示並停用切割。尖角折線維持舊的半平面交集。
  - 曲線與圓弧沒有單一位置與角度，面板隱藏這兩欄；基準孔距離為最短距離，微調時反覆平移到符合為止，曲線繞著孔而無法達到時提示。
  - 折線「加節點」改為插在選取節點之後（未選取時插在最長線段中間），原本是加在尾端。
  - 鋼筆草稿 `S.penDraft` 不屬於設計，完成時才寫入 `S.auxLines` 並佔一步復原；放開時才加點，雙指縮放不會多出節點。繪製中復原鍵為退回一點（`hooks.undoDraft`）。
  - 驗證：28 片板件隨機曲線切割 1500 組，扣除自交後 906 組、1198 塊全部可匯出封閉 STL，兩側面積相加等於原板；直線與尖角折線 600 組與前一版結果完全相同。
- 2026-12-16 2D 疊放改依 Z：原本 2D 繪製、點選與爆炸圖照 `S.instances` 的順序，和每片的 Z 不一致時，Z 較高的板會被較低的蓋住，看起來像 +Z 朝螢幕內，爆炸圖拉開時板件也會互相穿過。現在 +Z 一律朝螢幕外：`layerBlocks()` 依 Z 排序（物件以最低的板為準），`drawOrder()` 給出全部板件由低到高的順序，供 2D 繪製、`hitTest()`、3D 使用；`S.instances` 的順序只決定 Z 相同（差距小於 0.01 mm）的板件先後。
  - 圖層清單的 ↑↓ 只能對調 Z 相同的相鄰項目，其他情況停用（取代 2026-12-15「只改繪製順序、不改 Z」的作法）；要改高度用板件的 Z，或物件內的上下移一層。
  - 爆炸圖以 `explodeSteps()` 計算位移：下方有幾種不同的 Z 就拉開幾份，Z 相同的板一起移動。不用 `stackLevels()`，因為它把頂面齊平的板也算同一層，疊在一起的兩片可能拉不開。
  - 從板件庫加入的板放在所有板件的最高處之上，否則會被 Z 較高的板蓋住。專案檔格式與既有 Z 值不變。
- 2026-12-16 工具切換回饋：選中的工具改為實心主色；點工具時對應區塊滑入、標題閃一下（`announceTool()`，「圖層」會捲到清單），畫布上的 `#toolHint` 常駐顯示目前工具與下一步（`renderToolHint()`）。
  - 動畫只由點擊觸發，`setTool()` 本身不播，開啟專案檔時畫面不會閃；系統設定減少動態效果時全部略過。動畫用 Web Animations API，不留 class，重複點同一個工具也會重播。
  - 提示依切割模式、開孔／刪除、挖空點選與是否已選板件改變；鋼筆繪製中由鋼筆列取代。新增工具或模式時要在 `toolHintText()` 補上提示。
- 2026-12-16 版次與「關於」視窗（`js/about.js`、`js/version.js`）：頂欄品牌旁的按鈕顯示版次，開啟的視窗列出版次（連到 GitHub tag）、原始碼、作者、聯絡方式與授權。寬度 1280 px 以下只顯示圖示，1020 px 以下縮小品牌字距，頂欄不會因此提早換行；副標題改為 1680 px 以下隱藏。
  - 版次存在原始碼裡，不在執行時查 GitHub API，也不在建置時注入：網站版、單檔版與自行部署的副本都顯示同一個值，離線也能用。
  - 免責聲明與「關於」共用 `state.js` 的 `openModal()`／`closeModal()`；`S.discOpen` 改為 `S.modalOpen`（值為開啟中的遮罩元素）。
- 2026-12-16 底盤 JSON 格式說明（`js/chassis-format.js`）：「底盤參考」的按鈕開啟視窗，列出座標圖、欄位表與可複製／下載的範例，讓使用者能自己製作底盤檔。
  - 數值上下限集中在 `chassis.js` 的 `CHASSIS_LIMITS`，匯入檢查與欄位表讀同一份；新增或修改欄位時，兩個檔都要改。
  - 座標圖直接畫範例資料，所以圖與範例一致。範例的外形與孔位經過簡化與改動，不是真實底盤的尺寸；「Repo 不得放入底盤資料」維持不變。
  - 可隨時關閉的視窗用 `state.js` 的 `bindModal()` 接線（開啟鈕、關閉鈕、Esc、點遮罩）。
- 2026-12-16 底盤匯入錯誤訊息：原本所有問題都顯示同一句，手寫檔案的人找不到錯在哪。現在指出欄位、第幾項與檔案裡的值（例如「holes 第 4 項 › x 是 412，須在 -300 到 300 mm 之間」），JSON 語法錯誤則指出行號。訊息留在「底盤參考」面板直到下次匯入，提示框同時顯示 6 秒；匯入失敗時保留原本載入的底盤。
  - `sanitizeChassis()` 以 `chassisFail(key, params)` 拋出語系 key 與參數，顯示時才翻譯，切換語言會跟著變。`params[0]` 是值在檔案裡的路徑，其中的數字是從 1 起算的項次。
  - 行號由 `jsonErrorLine()` 自行掃描：`JSON.parse` 的錯誤訊息各瀏覽器不同，也常常沒有位置。
  - `isChassisData()` 改為只要有 `outline` 或 `holes` 就視為底盤檔，拖放缺欄位的底盤檔時才不會被當成專案檔。
  - 驗證：隨機改壞的底盤資料 6 萬筆，接受與拒絕的結果和前一版完全相同；隨機改壞的 JSON 約 4 萬筆，凡是 V8 有給行號的，差距都在 1 行內。
- 2026-12-16 板件顏色（`js/plate-colors.js`）：`inst.color` 存 `PLATE_COLORS` 的 key（`null` 為配色主題的預設色），會寫進專案檔，所以 key 不可改名。色票避開畫布上有意義的顏色（選取的藍、切除的紅、底盤的青綠）。未切割的碳板把顏色疊在編織紋上，治具用實色，兩者仍分得出來。不自動配色；STL／DXF 不受影響。
- 2026-12-16 複製加工到其他板件（`js/plate-items.js`）：疊放的板件要對齊時，原本只能在每片板上各畫一次。現在選取的板件會在圖層列下方列出切割線、孔、開口，選好後移到目標板件即預覽，點一下套用。
  - 孔與開口直接讀幾何，舊專案也能用。切割線在套用切割時記到 `inst.cuts`（只留仍構成外形的線，`boundingCuts()`），只供複製，不能用來還原切割。沒有紀錄的板件可在畫布上點外形的直邊當切割線；曲線邊不行，因為外形只剩折點。
  - 「同位置」以世界座標換算，旋轉與翻面都會處理；「依板件中心」直接沿用板件座標。對稱線的軸不在目標板件的 x=0 時，軸記在 `line.axis = {x, y, rot}`；設計中的輔助線一律以 x=0 為軸，沒有這個欄位。
  - `planCopy()` 只計算不修改，預覽與套用共用同一份結果。每個項目是 `add`／`same`（已有相同的）／`bad`（放不下），放不下的略過並說明原因。每片目標板件是一個復原步驟。
  - 游標：移動與圖層工具下，按在孔、開口、直邊上放開是選取，移動超過 4 px 才是拖曳板件。複製中點一下套用、拖曳是平移畫面，來源板件變半透明且不擋點選，因為目標常在正下方。觸控沒有懸停，第一下預覽、第二下套用。
  - 反向保留（複製列的「⇄ 切換保留側」）：保留切割線原本會切掉的部分，給兩片要互補的板件用。多條線整體反向（`designCut(inst, lines, true)`：板件減去保留區），不逐條翻 `removeSign`，否則各切一端的兩條線沒有共同的保留區，整片會被切光。只剩中空外框時擋下。
  - 套用後仍可切換：`S.paste.last` 記住最後一片目標板件與它的復原快照，`flipCopy()` 從快照重算，仍是一個復原步驟。只在快照還在復原堆疊頂端（之後沒有其他編輯或復原）且複製模式未結束時有效，因為切掉的部分不留在板件上。
  - 已知限制：整體反向後若成品有內凹的轉角（例如兩條垂直線反向後的 L 形），紀錄中的線再一起正向複製只會得到轉角的交集，不是 L 形；預覽看得到，單條複製不受影響。
  - 不做：鏡像貼上、在圖層間拖曳項目、從紀錄還原或刪除切割。
  - 驗證：28 片板隨機切割、旋轉、翻面後互相複製 1352 次（含反向保留與套用後切換），產生的 1241 個成品 STL 都是封閉實體，「同位置」的孔誤差小於 0.000001 mm。
- 2026-12-16 修正：自由切割拖曳時的虛線沒有畫出來（`drawToolPreview()` 把翻譯函式 `t` 當成方向向量，座標是 NaN）；切割後導輪會跳到別的孔（導輪以索引引用孔，切掉前面的孔後沒有重新對應），改由 `moveRollers()` 跟著孔走，孔被切掉時一併移除。

## 待改善

目前沒有已知的待處理項目。升級 Three.js 時：改 `index.html` import map 的版本與兩個檔的雜湊，確認 `three.module.min.js` 載入的 core 檔名，再重跑 STL 封閉檢查（28 片正反面）。
