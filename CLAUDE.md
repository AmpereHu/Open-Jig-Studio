# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## 專案概要

Open Jig Studio：碳纖維板治具設計工具（輔助線定義切割邊界 → 彈簧槽/挖空 → 匯出 STL 3D 列印）。**純靜態網頁**：原生 ES modules、無 `package.json`、無 npm、無建置工具鏈、無測試框架、無 linter。Three.js 0.187.0 是 CDN 上的 ES module（`three.module.min.js` 加 `three.core.min.js`）：網址與 SRI 雜湊只寫在 `index.html` 的 import map，由 `view3d.js` 的 `loadThree()` 動態 `import('three')` 後掛到 `window.THREE`。用到 `THREE` 的使用者操作先 `await needThree()`（失敗回傳 null）。

README 為繁中主版，`README_EN.md`、`README_JA.md` 須保持結構一致；`docs/DEVELOPMENT.md` 有決策紀錄與「待改善」清單（已知但尚未處理的問題）。Repo 預計公開：不要提交內部筆記、第三方名稱或來源 DXF 檔名。

## 常用指令

```bash
python3 server.py                     # 開發伺服器 http://localhost:8000（標準函式庫，no-cache 標頭）
python3 server.py --port 5173 --no-open --host 0.0.0.0
python3 tools/check.py                # 推送前必跑：JS 語法、語系 key 一致且存在、板件同步、打包安全、dist 是否最新（需 node）
python3 tools/build_plates.py         # data/plates.json → js/data/plates.js（--check 只比對）
python3 tools/build_single_file.py    # 打包單檔 dist/index.html（可雙擊開啟）；dist/ 有 commit，改 JS/CSS/HTML 後要重建
python3 tools/set_version.py <tag>    # 發版前寫入 js/version.js 的版次並重建 dist/（--check <tag> 只比對）
python3 tools/build_site.py           # 白名單複製到 public/，供 Cloudflare 部署（npx wrangler deploy -c frontend/wrangler.jsonc，在 repo 根目錄執行）
node tools/chassis-cad.mjs me ma ms   # 內建底盤的 STEP 寫到 chassis/cad/ 供後端使用（不可 commit），印出上傳指令但不執行
backend/.venv/bin/python backend/container/app.py --local   # 後端 http://localhost:8787（環境建立見 backend/README.md）
backend/.venv/bin/python -m unittest discover -s backend/tests -t backend/tests   # 後端測試；Worker：npm --prefix backend test
python3 -m unittest discover -s mcp/tests -t mcp/tests   # MCP 程式的測試；實際瀏覽器的流程在私有庫 chassis/tests/mcp-web.mjs
python3 tools/make_icons.py           # 由 assets/icon.svg 產生 PNG（需 Pillow，非執行必要）
```

模組版不能用 `file://` 開（模組 CORS），一律走 `server.py`。沒有自動化測試；`tools/check.py` 是唯一的自動檢查，其餘靠啟動 server 在瀏覽器操作，並確認單檔版行為一致。首次載入會跳同意視窗；測試時可 `localStorage.setItem('open-jig-studio-consent','4')` 略過（值為 `js/disclaimer.js` 的 `CONSENT_VERSION`）。

## 架構重點

**後端**（`backend/`，選用、獨立部署，說明見 `backend/README.md`）：`worker/handle.js`（來源、大小、限流、選容器、從 R2 補底盤；不依賴 Cloudflare，node 可測）→ 容器 `container/app.py`（HTTP）→ `engine.py`（子行程、逾時）→ `chassis.py`（STEP 轉 Manifold、切片）→ `cut.py`（切穿）或 `pocket.py`（`mode:"pocket"`，凹槽治具的各層輪廓），都是純 2D 幾何。要求的欄位只在 `check.py` 檢查；上限同時寫在 `handle.js`。座標是未翻面的底盤座標，STEP 的擺放由前端 `frameMatrix()` 決定，Python 不重算。`CrossSection` 只填逆時針輪廓，外形一律經 `section()`。前端由 `js/cad-client.js`（不碰 DOM）呼叫，「精確／預覽」與按鈕在 `clear3d.js`（狀態 `exact`，不存檔；`cutNow('apply'|'line')`）：`cadReady()` 沒有回應時不顯示；送出前經 `cadRequest()` 換回未翻面的底盤座標；匯入的底盤以 `S.chassisBase.cad`（`{sha256, frame, over}`）識別，STEP 原文只在記憶體（`chassisStepBytes()`），未經 `uploadAgreed()` 不可送出任何內容，上傳的一律是 `plainStep()` 清過檔頭的版本。兩種來源的外形圈 `src.face` 為 `'clear'`／`'cad'`，一律用 `fitsChassis(line)` 判斷。npm 與 Python 套件只在 `backend/`，根目錄與 `frontend/` 不可有。測試不可用真實底盤資料；真實底盤的檢查在私有庫 `chassis/tests/cad-check.py`。

網頁在 `frontend/`；本文件的 `index.html`、`js/…`、`css/…`、`assets/…` 都相對於它。`data/`、`tools/`、`docs/`、`dist/` 與 `server.py` 在 repo 根目錄。

**共用狀態**：所有可變狀態集中在 `js/state.js` 的 `S` 物件，各模組以 `S.xxx` 讀寫（不要 export 可變 `let`，避免循環 import 的 live-binding 問題）。`hooks.refresh` / `hooks.localeChange` 為晚綁定回呼（由 `app.js` 註冊），讓 `state.js` 不必反向 import。

**循環 import**：feature 模組彼此互相 import，靠 function 宣告 hoisting 與「模組頂層求值時不呼叫他模組的 const 箭頭函式、不讀他模組的 const 物件」維持安全。新增頂層程式碼時遵守這條。`js/app.js` 是進入點，import 全部模組後依序呼叫各模組的 `initXxx()`。DOM 綁定一律寫在自己模組的 init 函式，不寫在模組頂層；`check.py` 會檢查 JS 引用的元素 id 都存在。

**新增設計集合**：在 `state.js` 的 `DESIGN_LISTS` 表加一列（復原/重做、專案檔存檔、`clearPendingDesign()` 都走這張表），並在 `exporters.js` 的 `sanitizeImportedDesign()` 加上開檔清理（回傳 state key；舊版 design JSON 會自動轉換）。專案檔 key 不可改名（例如 `S.marks` 存成 `machines`）。

**版面**（`js/layout.js`）：分頁用 `.tabs` 標記加 `bindTabs()`，從程式切換用 `showTab('#tabX')`；彈出選單用 `bindMenu()`，選單內會開視窗的項目加 `data-menu-close`。`.panel-foot` 固定在右側面板底部，顯示哪一組按鈕由 `syncPanelFoot()` 依工具決定。面板由 `refresh()` 重畫，要保持展開的摺疊區用 `foldHTML(id, …)`（狀態在 `S.openFolds`）。說明文字每區只留一句，其餘放進 `.help` 的「?」。「圖層」不是工具：清單常駐，平板以 `panel.dataset.view` 切換，手機是整頁。窄螢幕（≤1020px）畫布上方有固定的頂列 `#canvasHead`：板件列（`#pickBtn` 顯示 `libPickId()` 的板件、`#pickAdd` 加入，`renderPickRow()`）與尺寸列（`#sizeVals`，由 `updateSizeCheck()` 一併產生；磁吸開關 `#snapChip` 與畫布設定的 `#snapToggle` 一律經 `setSnap()`），高度在 CSS 變數 `--head-h`。`#libPanel` 一次一個檢視（`data-view` 由 `showTab()` 寫入），窄螢幕不顯示分頁：開關一律用 `openLibrary(view)`／`toggleLibrary(view)`，板件檢視是蓋住畫布的下拉（卡片只挑選 `S.libPick`，不存檔），專案與底盤佔面板位置（頂欄 `#chassisBtn`、⋯ 的「專案…」）。底部鍵由 `layout.js` 的 `NAV` 表對應工具與設計分頁，窄螢幕隱藏 `#designTabs`；切換設計分頁一律經 `showTab()`，亮哪個鍵由 `syncNav()` 的 `navKey()` 決定；治具組、尺規與動態在 ⋯。手機的底部鍵只切換工具，點已亮的鍵不做任何事；橫拿時底部列改為左側直列。平板的面板佔用版面而不覆蓋畫布，最多佔工作區的一半（`main` 的格線列高），開啟後由 `revealSelection()` 把選取的板移進可見範圍，進入設計時用 `fitSelection()`。斷點同時寫在 `css/app.css` 與 `state.js` 的 `NARROW`／`PANEL_BESIDE`／`COMPACT`，要一起改。手機（`COMPACT`）的畫布要留給板件：不加常駐的浮動元件，板上的項目標籤用 `drawItemPill()`（手機只畫編號，拖曳時才顯示讀數）。有項目清單的面板（`.item-pane`）增減項目後要呼叫 `syncItemPane()`（從新增頁加入時會返回畫布）；改選取的開口用 `pickOpening(kind, id)`。板件與物件面板的 X／Y／Z／旋轉是「−／＋ 步進器 + 拉桿」欄位（`canvas2d.js` 的 `sliderFieldHTML()`／`bindSliderField()`）：拖曳中只重畫 2D，放開才 `refresh()`（重畫面板會中斷拖曳），`set(v, first)` 的 `first` 標出一步復原的開始；值在別處改變（畫布拖曳）用 `syncSliderField()`；旋轉顯示為 −180～180（`signedDeg()`），存檔仍是 0–360。`:hover` 樣式一律包在 `@media (hover:hover)`。

**手機頁面**（`js/pages.js`，只在 `COMPACT`）：板件、圖層、專案、底盤、治具組、新增（`add`）是整頁，詳細設定（`detail`）是分割頁，3D 檢視（`view3d`）與匯出（`export`）是以原本的遮罩當頁面，堆疊是 `S.pages`（不存檔），用 `openPage(name)`（不是手機時傳回 false，改走面板）、`closePage()`、`closeAllPages()`；從版面程式開頁一律經 `openLibrary(view)` 或底部鍵。開頁時把原元素移進 `.page-body`，關頁移回，所以樣式不可只寫在 `.panel` 底下。自動返回用 `pageDone(name)`：該頁在最上層才關，非同步載入完成時使用者可能已離開。瀏覽紀錄跟著 `S.pages` 走，不要在別處呼叫 `history`。被頁面蓋住的元素有 `data-covered`，`closeModal()` 靠它保留 `inert`。詳細設定頁不搬元素：`body[data-detail]` 把畫布變成預覽（仍可操作）、`#editPanel` 變成設定，隱藏哪些東西只寫在 CSS；開關時的縮放由 `previewView()` 保存與還原，選取的項目消失時由 `renderToolBar(true)` 返回。3D 與匯出開啟期間遮罩有 class `as-page`，手機樣式只看它、不看斷點；`openPage(name, enter)` 的 `enter()` 在滑動前執行並傳回離開時要做的事；判斷「其他遮罩開著」用 `.overlay.open:not(.as-page)`，匯出是否開著用 `exportOpen()`（手機上 `S.modalOpen` 不是它）；`closePanels()` 不會關掉 3D 頁。不要在視窗變成 `COMPACT` 時關面板：平板的鍵盤會讓高度暫時變矮。

**手機工具列**（`js/tool-bar.js`，只在 `COMPACT`）：畫布下方固定一列，內容全由 `barState()` 依目前工具與選取決定（名稱、讀數、−／＋、主要動作或「結束」），按鈕只轉呼叫面板上既有的控制項，不另寫邏輯；改變工具、模式或選取而不經過 `refresh()` 的地方要呼叫 `renderToolBar()`。−／＋ 的步距是輔助線 0.5 mm、外形圈內縮 0.1 mm。鋼筆、挖空、複製的操作列在手機由 `placeBars()` 移進工具列。

**畫布點擊**：會改變設計的點擊用 `pressTap(x, y, act)`，放開時才執行；不要在 pointerdown 直接動作，否則雙指縮放會誤觸。

**AI 操作（MCP）**（`mcp/`，只用 Python 標準函式庫，說明見 README）：`mcp/server.py`（stdio 協定、讀寫檔）→ `mcp/bridge.py`（只綁 127.0.0.1 的網頁、token、SSE 與回收結果）→ `js/agent-link.js`（連線與狀態列）→ `js/agent-tools.js`（`AGENT_TOOLS`，工具本體）。工具要同時改 `mcp/tools.json`（說明與 schema）與 `AGENT_TOOLS`（參數檢查），`check.py` 比對名稱，`mcp-web.mjs` 比對參數與範圍。會改設計的工具設 `edit:true`，由 `oneStep()` 包成一步復原，丟出錯誤（`agentFail(code, 英文訊息)`）時設計與復原紀錄都還原；需要改動後才知道的回覆傳回函式。工具只呼叫 app 現有函式，不另寫幾何。未同意免責聲明時一律拒絕，不可加入代為同意、執行任意程式碼、讀任意檔案或上傳的工具。`agent-tools.js` 頂層會讀他模組的常數，只能由 `agent-link.js` 引用。stdout 只能輸出 MCP 訊息。

**設計暫存**（`js/draft.js`）：`refresh()` 會排程寫入 `localStorage['open-jig-studio-draft']`，內容同專案檔（`designData()`、`settingsData()`）；開檔與還原共用 `loadDesign()`。不經過 `refresh()` 的狀態改變要自己呼叫 `queueDraft()`。

**套用設計**：`#applyDesign` 是唯一的套用鈕，有輔助線時呼叫 `applyDesignCut()`，沒有時呼叫 `applyOpenings()`；彈簧槽、挖空、鑽孔都由 `bakeOpenings()` 烘入，STL 匯出也走同一個函式。按鈕文字與可否按下由 `renderDesignFoot()` 決定，新增開口種類時要算進 `pendingOpenings()` 與 `openingStatuses()`。開孔只有「鑽孔」一個入口：一個項目可以是對稱或陣列的一組孔，一律用 `drillHoles(m)` 展開，不要直接讀 `m.x`／`m.y` 當成唯一的孔。刪除既有孔是設計工具的模式，用 `setHoleDeleting()` 開關。鑽孔工具烘入、沒有併入開口的孔記在 `inst.drilled`（`[x,y,r]`，值與 `inst.holes` 相同，存進專案檔），固定結構把它們做成導引孔；底盤螺絲孔多第四個數（底盤孔半徑），複製或平移時要保留；改動孔或開口的地方（刪孔、切割、分塊、再烘入開口）用 `drilledHoles()` 重新過濾，不要只改 `inst.holes`。

**3D 量測**（`js/measure3d.js`，吸附與距離在 `js/measure-snap.js`，不碰 DOM）：工具名 `measure`，狀態是 `S.gl.measure`（不存檔、不進復原），不可改變設計或選取；`build3D()` 重建場景時一律清除。視線會穿過孔，所以孔由 `holeSpot()` 以孔口平面判斷，不看網格命中點；只吸附 `EdgesGeometry` 的特徵邊（以幾何為 key 快取）。治具上變成螺帽槽的孔只有中心、沒有直徑。兩孔的中心距取俯視距離。量測時 `applyExplode()` 把底盤與板件合回原位；`syncMove3D()` 以 `#glMeasure` 取代 `#glMove`。

**彈簧動態**（計算在 `js/motion.js`、數值在 `js/spring-specs.js`，都不碰 DOM）：`S.motions` 是會動的板或物件（`kind`：`turn` 旋轉、`slide` 滑動、`tilt` 上下擺動；行程、阻尼油），`S.coils` 是彈簧（`motion` 是推動它的動態 id，null 為未指定；一組的彈簧用 `coilsOf(m, S.coils)`），轉軸與彈簧記在板件座標；程式裡彈簧叫 `coil`，`spring*` 是彈簧槽。`coil.rise` 是中心比所在板件中心高多少 mm（只在不是 0 時才存；只影響 3D 位置與導輪干涉，不影響受力；翻面時變號）。`coil.moving` 是跟著動的一端（`a`／`b`），或 `both`（兩片板都有彈簧窗，往哪邊動都壓縮，放在開口內時的預設）；目前是哪一端一律問 `coilWay()`。上下擺動繞水平軸（`pivot` 的 `x`、`y`、`rise` 與 `dir`），值以會動的一側往上為正；壓它的彈簧要直立（`coil.stand`＝`'up'`／`'down'`，平放時不存），彈簧兩端與高度一律問 `coilSpan()`，種類改變後由 `poseCoils()` 改成直立或平放。角度或 mm 看 `model.angle`，不要用 `model.turn`。`sim.tilts` 為真時點與方向都是三維（`linkedPoint()`、`linkedWay()`、`wayOf()`），為假時必須維持原算式（結果逐位相同）。模擬中的位移只在 `S.gl.motion`，不改變設計，`build3D()` 一律清除。`refresh()` 先呼叫 `settleMotions()` 移除板件已不在的動態與彈簧（動態不在了，彈簧改為未指定），刪除板件的地方不必另外處理。彈簧數值是 `S.springTable`（有動態或彈簧時存進專案檔），使用者改過的部分是 `S.springMine`（存在瀏覽器，只存差異），兩者都在復原快照裡；改內建值只動 `spring-specs.js`，並標明哪些是實測。面板 `js/motion-panel.js`（2D 與 3D 共用，欄位 id 相同，所以只有看得見的那一邊有內容，由 `renderMotion2D()` 切換）、規格視窗 `js/spring-dialog.js`、3D 工具 `js/motion3d.js`、2D 工具 `js/motion2d.js`（工具名 `motion`；等待點選的是 `S.motionAsk`，一律用 `askMotion()` 改）；彈簧的選取、放置、拖曳、複製與欄位在 `js/coils.js`，2D 與 3D 共用：讀選取用 `selCoil()`、改選取用 `selectCoil()`（會一併選所在的板件），放彈簧一律經 `putCoil()`；複製板件的地方要呼叫 `copyCoilsTo()`。

**彈簧舌片**（計算 `js/tongues.js`，不碰 DOM、不讀寫 `S`；按鈕與欄位在 `js/coils.js`）：`planTongues()` 找出彈簧兩端旁的板邊並算出舌片（兩端都有板邊的每一層板，兩端都長；沒有這種板層時才兩端各一片），直接併入板件外形或開口（`growPlate()`），移除時用 `shavePlate()`；兩者都以 `recordStep()` 的 `kind:'tongue'` 記錄。`coil.tongue`＝`{w, l, auto, was, at:[{uid, end, add}]}`，`add` 是該板實際多出的材料（板件座標），重新計算與移除都靠它；`was` 是當時的彈簧、行程與板件相對位置，不同時面板提示重新計算，不會自動改板件。複製彈簧或板件用 `plainCoil()` 去掉 `tongue`，複製群組時改寫 `uid`。凹槽治具不可加。

**鎖螺絲與連動**（資料 `js/screws.js`、計算 `js/linkage.js`，都不碰 DOM、不讀寫 `S`；3D 工具與 2D 記號 `js/screws3d.js`，工具名 `screw`）：`S.screws` 是 `{id, kind:'fixed'|'axle', head:'top'|'bottom', holes:[{uid,x,y}]}`（板件座標；`head` 只影響顯示；`len` 是使用者指定的長度，自動時不存）。長度、露出多少與是否太短一律問 `screwLong()`（規格是 `SCREW_LONG`，只列 TAMIYA 有賣的；以碳板的 `thick` 計算，不看治具厚度），畫面與導輪干涉的露出長度用 `screwTip()`。3D 是否顯示是設定 `S.glScrews`，由 `paintScrews()` 切換網格的 `visible`（螺絲工具一律顯示），改它用 `showScrews()`，位置與是否對齊一律問 `screwAt()`（未對齊為 null，不作用）。孔用 `cutHoles()` 判斷，長孔不算。誰跟著誰動一律經 `linksNow()`（`linkages()`）：`body` 是與對象成為一體的板件，`parent` 是帶著它走的動態，`problem:'locked'` 時不能試動；抓板件用 `motionOf()`（含螺絲相連的），判斷對象自己有沒有動態用 `ownMotion()`。試動的狀態是 `S.gl.motion.sim`（`startLink()`），各組的值在 `sim.q`，世界座標用 `linkedPoint()`；只有一組時走 `moveOn()`，結果與沒有螺絲時相同。`refresh()` 由 `settleScrews()` 移除失去孔或板件的螺絲。3D 網格 `kind:'screw'` 每顆兩個（本體、螺帽，`order` 不同），`uid` 都是最上面那片板。

**可回頭修改的差集**（`js/diff.js`）：由 3D「差集」的「套用」寫入 `inst.diff`＝`{from, cut, params, place, steps}`：`from` 是差集前的板件，`steps` 是之後做的加工（輸入，不是結果）；重新套用由 `runDiff()` 從 `from` 重做全部，有放不下的就不改板件並列出。**任何會改變板件外形、孔或開口的新功能都必須呼叫 `recordStep()`**（七個現有入口：設計切割、開口、匯出烘入、基準線切割、複製、刪孔／開口、彈簧舌片），漏記時 `diffIntact()` 會停用重新套用。換掉幾何用 `replacePlate()`（導輪與基準孔依位置重新對應）。切成多塊後各塊 `diff` 為 null。`cutPlate()`、`cutByPlanes()`、`jigPieces()`、`bakeInto()`、`planCopy()` 不讀寫 `S`，按鈕與重做共用，不可在裡面加入對 `S` 的依賴。差集工具的外形與孔一律經 `clearPlate(inst)`（有 `diff` 時是差集前的），障礙物經 `cutterParts()`；讀檔由 `cleanDiff()` 檢查，不合格只丟棄 `diff`。

**裝入路徑**：板件在底盤下面時由下往上裝入，在上面時相反（`clear3d.js` 的 `wayIn()`）。`S.clear.path`（存成 `diff.params.path`，預設關閉）打開時，障礙物的切片往裝入的一側沒有界限（`clearSlab()` 的 `path`，後端要求的 `path` 相同，底盤翻面時 `cadRequest()` 對調）；關閉時 `shape.stuck` 標出裝不進去的格子，只用來提示。沒勾選的組件不算擋路。

**對位與外形圈**：對位到底盤的計算在 `js/chassis-align.js`（不碰 DOM），面板在 `js/align-panel.js`（狀態 `S.align`，不存檔）；移動一律用 `alignPlates()`：整個物件套同一個剛體變換，只有單片板件可以翻面。外形圈是輔助線 `kind:'loop'`：`base` 是底盤外形換到板件座標並簡化後的點，`pts` 是內縮 `inset` 後的逆時針圈（`removeSign` 1 保留圈內），由 `offsetLoop()` 產生、`loopCut()` 切割；不要當成折線逐點編輯，移動底盤後要刪除重加。外形圈可改取上／下表面的剖面（`S.loopFace`，設定 `loopFace`）：高度由 `js/chassis-cut.js` 的 `faceHeights()` 依板下底盤孔算出（一律用 `S.chassisBase` 的孔與 `holeZ`：`cutChassis()` 篩孔時不篩 `holeZ`），`sectionAt()` 取剖面（兩道水平切割加 `cutChassis()`），挑圈與全高投影共用 `js/guide-lines.js` 的 `pickLoopRing()`；剖面預覽只在輔助線分頁、面列看得見、且該面與高度還沒有外形圈時畫（`loopPreviewHeight()`）；沒有孔的底盤取模型的上下緣；`line.src` 只供顯示。畫線與拖曳的吸附走 `snapGuide()`（板孔 → `chassisSnap()` → 0.5 mm 格點）。

**匯出 STL**（`js/stl-export.js`）：頂欄與設計面板開同一個 `#exportOverlay`（一律經 `openExport()`：桌面與平板是視窗，手機是頁面），勾選狀態在 `S.exportPick`（uid 的 Set）。單件下載 `.stl`，多件用 `zipPaths()`／`zipStoreBlob()` 打包；任何一件失敗就全部不下載，原因寫進 `S.exportErrors`。輸出厚度一律用 `stlThickness(inst)`（「沿用板厚」時各片用自己的 `inst.thick`）；板厚可選值是 `PLATE_THICKS`，讀檔時經 `plateThick()`。匯出只有 STL 與 `.jig.json`，沒有 DXF、排版與 2D 截圖（維護者決定移除）。治具的固定結構（原有邊緣圍牆、M2 螺帽槽、鑽孔導引）在 `js/jig-hold.js`（不碰 DOM），三角網格的整理與檢查在 `js/stl-mesh.js`：開關與間隙是 `#jigHold`／`#jigGap`，一律經 `holdGap(inst)` 取得（不是治具或關閉時為 null），傳給 `makeSTLBlob(obj, thick, gap)`；3D 預覽與匯出視窗共用 `holdPlan()` 的快取。哪些邊要圍牆由切割線紀錄加上與原板的比對（`uncutPlate()`，舌片的邊靠它）決定，所以傳給 `holdPlan()` 的物件要有 `srcId`。樣板治具（`inst.template` 為 1 或 −1，朝底盤的一面）在 `js/jig-template.js`，沒有固定結構，`holdGap()` 為 null。凹槽治具（`inst.pocket`＝`{layers, face}`，板件座標、z 由床面 0 往上，`face` 是朝底盤的板面）在 `js/jig-pocket.js`：厚度是自己的（`stlThickness()` 傳回它），`holdGap()` 為 null，網格以 `validateSTLGeometry()` 的 `open` 判斷而不是 `closed`（兩塊材料可以只碰一條邊）；是不是凹槽治具一律問 `isPocket(inst)`。面板與計算在 `js/pocket3d.js`（狀態 `S.pocket`，不存檔；設定存在 `inst.pocket.params`，計算時的位置在 `place`），由 `syncClear3D()` 呼叫，`pocketPane3D()` 為真時差集自己的面板關閉；後端的回應經 `cadPocket()` 與 `pocketHere()` 換成板件座標。`pocketStale(inst)` 為真時不可匯出或放進治具組。外形不可改變：新增會切割外形的入口要先擋 `isPocket()`，孔與開口可以改。讀檔由 `cleanPocket()` 檢查，不合格時整件不載入（`loadDesign()` 傳回提示文字）。`shapeForSTL()`／`makeSTLBlob()` 在 `js/stl-solid.js`（不碰 DOM，node 檢查也載入）。治具組（`js/jig-set.js`）的件存下 STL 需要的一切：`pieceFields()` 的 `outline`、`holes`、`slots`、`cuts`、`drilled`、`isJig`、`flip`、`carbon`（碳板厚度，即圍牆高度），`thick` 是列印厚度；件的 STL 一律經 `pieceSTLs()`（用 `holdGap()`，任何一件失敗就不打包），與單獨匯出同一片逐位元組相同。

**過彎模擬**（數值 `js/corner-specs.js`、賽道 `js/corner-track.js`、計算 `js/corner-sim.js`，都不碰 DOM、不讀寫 `S`；由設計組成車子與條件檢查 `js/corner-car.js`；視窗與平面圖 `js/corner-panel.js`；3D 畫面 `js/corner-3d.js`，有自己的場景，零件一律由 `view3d.js` 的 `carMeshes()` 產生、以 `poseCarried()` 擺放）：輸入值是 `S.corner`（存進專案檔 `corner`，在復原快照裡），導輪的接觸面是 `r.face`／`r.bounce`／`r.drag`／`r.slide`／`r.thrust`（前傾角，正值是前緣較低；只存非預設值），一律經 `faceOf(r)`、`gripOf(tire)`、`reboundOf(tire)` 讀取、`cleanCorner()`／`cleanFace()` 檢查。前後軸重量、重心高度與車速沒有預設值（`null` 是還沒填），不可補上預設。能不能模擬只由 `cornerSetup()` 決定：`missing` 列出缺少的條件，有任何一項時 `car` 為 null。計算是 3D 剛體加彈簧關節：速度與力沿車身座標（`V`＝移動 3、轉動 3、各關節），由 `cornerPose()` 換到賽道上；力的單位是 g·mm/s²（1 N = 1e6）。一次算 `CORNER_CASES` 的 27 種，第一種是填入值，也是播放的那一次；頁面用 `startCar()` 分段算，`runCorner()` 一次算完（檢查用）。選單的係數是估計值，畫面與文件都要標明，結果不可寫成保證。賽道是 `S.track`，**不屬於設計**：不進專案檔、草稿與復原，存在 `localStorage['open-jig-studio-track']` 與獨立的 `.track.json`（`format:'jig-track'`、`schemaVersion`）；改它一律用 `setTrack()`，讀檔一律經 `readTrackFile()`，不合格就整份拒絕並說明，不可默默略過或補預設。幾何由 `layTrack()` 產生：`frame(s, f)` 是該處的方向（T 前、R 右、U 上）與變化率，`find(x, y, z, s, f)` 換成里程 `s`、橫向 `n`（往右為正）、離地 `h`，一定要帶大約的里程 `s`，否則立體交叉時會認錯層；`yaw`、`turned` 往左為正，內外側由各彎的 `dir` 換算。`slant`（斜面彎）是一個路段、三段 `legs`（引道的 `side` 為 true，不標編號），彎的路面必須留在同一平面；首尾相接的賽道 `ring` 為 true。新增路段種類或欄位時要升 `TRACK_SCHEMA`，並保留讀舊版的方式。賽道範本不可標成官方賽道的實際尺寸。改計算後要重跑靜止載重、自由落下、爬坡、傾斜彎、步長減半與左右對稱的檢查。

**避震底盤與配重**（彈簧 `js/chassis-flex.js`，不碰 DOM、不讀寫 `S`；分段與重量 `js/flex-car.js`；設定與配重圖 `js/flex-panel.js`，由 `corner-panel.js` 引用）：輸入是 `S.corner.flex`（`{on, front, rear, split, seats}`）與 `S.corner.ballast`（`[{g, along, right, high, on?}]`，車子座標：`along` 從兩軸中間往前、`right` 往右、`high` 離地，加在量好的軸重之上），一律經 `cleanFlex()`／`cleanBallast()`。模擬裡每一段是一個上下滑動的關節（`car.flex`，排在各動態之前），值是該段相對中段往上移動的 mm，0 是彈簧頂住的位置（即設計畫的樣子）；接觸點、零件與動態都帶 `sec`（0 前段、1 後段、−1 中段），`cornerPose().at()` 也要傳入。分段只從全車扣出重量，總重、重心與慣量不變；行程 0 時結果必須與一整塊相同，`flex.on` 為 false 時必須與加入前逐位相同。板件屬於哪一段一律問 `flexFacts()`（以 `linksNow()` 相連的算一組，`seats` 是使用者指定的），全車重量與重心用 `carLoads()`，不要直接加 `front`／`rear`。沒有秤的段重是估計值，畫面要標明。並排比較的對照組在 `cornerRun.plains`。3D 只有過彎模擬的畫面分段移動（`intoSections()`），主要的 3D 檢視不顯示避震。

**賽道編輯器**（計算 `js/track-parts.js`，不碰 DOM、不讀寫 `S`；3D 畫面 `js/track-stage.js`；視窗、鍵盤與賽道檔 `js/track-editor.js`）：從 ⋯ 或過彎模擬的「編輯賽道…」開啟，一律經 `openTrackEditor()`。賽道仍是一串依序相接的路段，加入零件用 `TRACK_PIECES`（插在選取的路段後面），不存座標；改賽道一律用 `setTrack(track, at)`，它同時負責檢查、編輯器自己的復原（`editing.undo`，與設計的復原無關）、存檔與通知過彎模擬（`trackChanged()`）。說明賽道狀況用 `trackReport()`，兩個視窗共用。`closeTrack()` 找出接回起點的路段，找不到時傳回 null，不可接出重疊的賽道；`trackMeets()` 以全部車道的寬度檢查重疊與淨空。`track.lanes` 只影響畫面、占地與重疊檢查，模擬只跑中央車道；`sway`（蛇行）在 `layTrack()` 展開成三個小彎但只算一個彎，`lane`（變換車道）當成直線；同方向、同半徑、同內傾角且相接的彎合併成一個彎統計。新增零件時一併更新 `trayIcon`、`partFields()`、`pieceOf()`、`countPieces()` 與語系 `track.piece.*`。

**煞車**（形狀、數值與受力 `js/brake-shape.js`，不碰 DOM、不讀寫 `S`；2D 與面板 `js/brakes.js`；3D 網格與工具 `js/brakes3d.js`，工具名 `brake`）：`S.brakes` 是貼在板件底面（世界座標 −z 側，翻面後仍在底面）的海綿，`{id, uid, x, y, deg, w, l, sponge, thick, lift, cut, groove, press, grip, firm, gain}`，板件座標，沒做的加工與估計值不存。`front`／`back` 是煞車自己的 ±y，畫面一律經 `seenAs()` 換成車子的前後。位置一律問 `brakePlace()`，形狀 `brakeGrid()`，受力表 `brakeCells()`，讀檔與改值都經 `cleanBrake()`。只在模擬、清單與尺寸檢查出現，不影響切割與 STL。切割後由 `brakesToPieces()` 改掛到所在的那塊；複製板件的地方要呼叫 `copyBrakesTo()`；`refresh()` 由 `settleBrakes()` 移除失去板件的煞車。沒有煞車時 `corner-sim.js` 的結果必須與加入煞車前逐位相同。地面高度用 `carGround()`，不看輪胎是否顯示。並排比較的「拿掉煞車」與保留的結果在 `cornerRun.plains`／`kept`，不存檔。

**清單與組裝說明**（計算 `js/build-plan.js`，不碰 DOM、不讀寫 `S`；視窗與圖 `js/build-guide.js`）：`partPlan(inst)` 以外形與板件庫原板比對出要切的邊、孔與開口（座標是原板的），`sharePlates()` 判斷哪些零件出自同一塊板，`buildOrder()` 推算組裝步驟。只讀設計，不可改變它。隱藏的板件與凹槽治具不列入。PDF 走 `print()`，`css/app.css` 的 `@media print` 只印 `#guideOverlay`；說明書固定用淺色，不跟主題。新增會裝在車上的東西時要加進清單與步驟。

**物件（組件）與選取**（`js/objects.js`）：`S.objects` + `inst.objId`（`null` 為未分組）。選取項目是一片板（`sel()`）或一個物件（`selObj()`），`sel()` 在選取物件時為 null；改選取一律用 `selectPlate()`／`selectObject()`，不要直接寫 `S.selectedUid`。上下關係由 Z 決定（+Z 朝螢幕外），`S.instances` 的順序只決定 Z 相同的板件先後：要由低到高走訪用 `drawOrder()`，不要直接依 `S.instances` 判斷誰在上面。同一物件的板件在 `S.instances` 必須相鄰：加入板件用 `insertPlate()`、分組用 `assignPlates()`／`createObject()`、刪除用 `removePlates()`。整組變換用 `shiftPlates()`／`turnObject()`／`mirrorObject()`：每片套用完全相同的位移，不可逐片取整，否則對齊的孔會偏移。

**群組**（`js/groups.js`）：`S.groups` 是 `{id,name,rot}`，成員是物件（`obj.grpId`）或不屬於物件的單片板（`inst.grpId`）；板件的群組一律問 `grpOf(inst)`，不要直接讀 `grpId`（`inst.group` 是「前／後／側」，無關）。選取有三種且互斥：`sel()`、`selObj()`、`selGroup()`，要目前選到的所有板件用 `pickedPlates()`、名稱用 `pickedName()`；點選落在哪一層由 `tapPick()` 決定，2D 與 3D 共用。`turnObject()`／`mirrorObject()`／`flipObject()` 與物件面板同時用於群組。鏡射板件的地方要呼叫 `mirrorTurns()`（旋轉行程對調）。圖層的巢狀順序用 `layerTree()`，同一群組的板件在 `S.instances` 相鄰。複製由 `duplicateGroup()` 處理：新增會附在板件上的設計集合時要一併加入複製與上限檢查。

**3D 導輪**（`js/rollers3d.js`）：`S.rollers` 的 `side:'bottom'` 與 `lift`（墊高 mm）只在不是預設時才存；網格 `kind:'roller'`，`uid` 是所在板件，試動時跟著走；顯示與否是設定 `S.glRollers`。

**導輪干涉與驗車盒**：計算在 `js/fit-check.js`（不碰 DOM、不讀寫 `S`；`ROLLER` 的尺寸與 `BOX_HIGH`、`ROLLER_LIFT` 也在這裡），收集目前的設計、快取與設定面板在 `js/roller-fit.js`。導輪碰到什麼一律問 `rollerHits(r)`／`fitNow()`：結果保留到 `refresh()` 或 `placeAt()` 為止，不經過這兩者改了設計要呼叫 `forgetFit()`。改導輪高度一律用 `placeAt(r, {side, lift})`；新放或換孔的導輪呼叫 `settleRoller(r)` 自動避開，其他情況只提示。全車的寬、長、高與超出哪一面用 `sizeNow()`（有輪胎時 `base` 是地面，否則是最低點，`grounded` 為 false）。2D 與 3D 共用 `rollerSetHTML()`／`bindRollerSet()`；3D 工具名是 `roller`，立體框由 `drawBox3D()` 在每次重建時畫，顯示與否是設定 `S.glBox`。新增會占空間的東西時，`sizeNow()` 與 `fitAll()` 的 `world` 都要加。

**板件顏色與加工項目**：`inst.color` 是 `js/plate-colors.js` 的 `PLATE_COLORS` key（存進專案檔，不可改名）；畫板件的地方用 `plateFill(inst)`，`null` 時才用主題色。`inst.cuts` 是已套用的切割線紀錄，只供複製；切割板件一律經 `splitIntoJigs()`（會記錄切割線、重新對應導輪的孔索引）。紀錄中的對稱線可能帶 `line.axis`（對稱軸不在 x=0），要用 `cutPaths()`／`moveLine()` 處理，不要自己把 x 取負號。反向保留用 `designCut()` 的 `reverse` 參數，不要逐條翻 `removeSign`。選取與複製狀態是 `S.pick`／`S.paste`（`js/plate-items.js`），`refresh()` 會先呼叫 `syncPick()` 清掉失效的選取。

**板件實例內嵌幾何**：`makeInstance()` 會深拷貝板件的 outline/holes/slots/curves 到實例，`.jig.json` 專案檔存的是拷貝後幾何，不是板件 id 參照。改板件資料不會影響既有專案檔。

**單檔打包的限制**（`tools/build_single_file.py`，以下各點 `check.py` 都會檢查）：以行為單位刪除 `import` 行、去掉行首 `export`，再依 `MODULE_ORDER` 串接成同一個 `<script>` 作用域。因此：
- 新增模組必須加入 `MODULE_ORDER`（順序有意義：data → locales → state → i18n → disclaimer → features → app）。
- `import` 必須單行；只能用 `export function/const/let/var/class` 形式，不可用 `export { }`、`export default`、多行 import。
- 所有模組的頂層識別字在打包後共用作用域，**跨檔名稱不可重複**。
- JS 內不可出現 `</script`，CSS 內不可出現 `</style`。
- `index.html` 中兩個 stylesheet `<link>` 與 `<script type="module" src="js/app.js">` 的寫法被 regex 比對，改動時一併更新打包腳本。

**免責聲明與同意視窗**（`js/disclaimer.js`）：同一個 `#discOverlay` 兩種模式。一般模式可關閉；閘門模式（首次進入或 `CONSENT_VERSION` 改版）隱藏關閉鈕、停用 Esc/遮罩點擊，需勾選後按同意，結果存 `localStorage['open-jig-studio-consent']`。視窗開關一律走 `state.js` 的 `openModal()`／`closeModal()`（可隨時關閉的視窗用 `bindModal()` 接線，例如 `js/about.js`）：開啟期間其餘 body 子元素設 `inert`，`S.modalOpen` 為開啟中的遮罩元素，此時全域快捷鍵與拖放開檔都會被忽略。免責聲明條款實質變更時要遞增 `CONSENT_VERSION`。由 `app.js` init 最後呼叫 `initConsentGate()`。

**底盤資料**：使用者只能匯入 STEP 或選內建底盤，沒有可手寫的底盤檔（底盤 JSON 匯入與格式說明已移除，不要加回）。STEP、內建底盤與 localStorage 都轉成同一份內部格式，經 `js/chassis-data.js` 的 `sanitizeChassis()` 檢查，上下限在 `CHASSIS_LIMITS`（不碰 DOM，node 與打包工具也能載入）；檢查不合格用 `chassisFail('chassisError.x', params)` 指出欄位，不要直接 `throw`。輪胎只由輪軸產生，底盤資料沒有 `tires`。STEP 由 `js/chassis-step.js` 轉成這個格式後再檢查：該檔不碰 DOM，錯誤以 `{key, params}` 拋出；讀檔入口共用 `openedAsStep(txt, name)`（底盤選檔只收 STEP，專案檔的開檔與拖放也經它判斷）。匯入結果是 `S.chassisBase`（`{data, parts, depth, holeZ, slotZ, axles, pack}`，底盤座標；`parts` 是各組件的網格，格式見 `js/chassis-mesh.js`，只有 STEP 才有，不屬於 `data`；`axles` 是輪軸，內建底盤與找得到輪軸的 STEP 才有），不可直接改：切割 `S.chassisCuts` 改變後呼叫 `cutChassisBase()`，位置 `S.chassisPos` 改變後呼叫 `placeChassis()`，兩者都會重算世界座標的 `S.chassis`。STEP 檔與轉出的資料同樣不可 commit。

**內建底盤**（`js/chassis-pack.js`，不碰 DOM，node 也能載入）：維護者以 `node tools/chassis-pack.mjs chassis/packs/<id>.json` 把各組件的 STEP 依參考檔的框架打包成加密的 `.ojc`（只有三角網格與 2D 資料），並更新同目錄的 `index.json`；`.ojc`、STEP 與打包設定不可 commit（`check.py` 會擋 `.ojc`／`.step`／`.stp` 與 `chassis/` 下的任何檔案）。app 的來源由 `packBaseUrl()` 決定：正式站（`openjigstudio.com`、`www`）讀 R2 的 `https://data.openjigstudio.com/chassis/`，本機 server 讀 `/chassis/packs/`，其他來源沒有內建底盤。上傳到 R2 只用 `node tools/chassis-release.mjs <id> …` 印出的指令，或維護者的本機發佈工具（用同一支的 `--json`）（正式站的 `index.json` 只列出參數中的底盤，`.ojc` 以加上雜湊的檔名上傳），步驟見 `docs/DEVELOPMENT.md`「內建底盤」；要等維護者說要上線才上傳。`server.py` 在 `chassis/` 下只提供 `packs/` 的 `.ojc` 與 `index.json`，也不提供隱藏檔。讀取一律經 `readPack()` 的檢查，錯誤以 `{key}`（`chassisError.pack*`）拋出。內建底盤的 `S.chassisBase.pack` 不為 null；`storeChassis()` 只存 id、版次、是否顯示、位置、切割、隱藏的組件、是否翻面與輪胎設定，重新整理後由 `openPack()` 重新載入，不存網格與孔位。localStorage 的模型編碼是 `modelToStore()`／`modelFromStore()`，只給使用者匯入的單件模型用。組件的顯示／隱藏是 `S.chassisHidden`（只影響 3D），2D 面板與 3D 面板共用 `chassisPartsHTML()`／`bindChassisParts()`。輪胎（`js/chassis-tires.js`，不碰 DOM）只用在有輪軸的底盤：設定是 `S.chassisTires`（`tireSettings()` 檢查，隨底盤存進 localStorage）；位置由各端的輪距（左右輪胎中心距）決定，不看軸長，預設值是輪軸的 `tread`（內建底盤打包設定的 `axles.tread`），一律經 `axleTreads()` 取得（沒有時為 `TIRE_TREAD`）傳給 `tireSettings()`，換底盤用 `tireTreads()` 重設，輪距加胎寬不超過 `TIRE_WIDE`；2D 由 `placeChassis()` 產生、不受切割影響，翻面時輪軸經 `turnAxlesOver()`；前輪設定套在哪一端由 `tireFacing(pack, rot)` 決定（內建底盤依自己的車頭，STEP 依轉向後朝 +y 的一端），呼叫 `tirePlaces()` 都要帶上；兩個面板共用 `chassisTiresHTML()`／`bindChassisTires()`。

**底盤 2D 細節**（`js/chassis-relief.js`，不碰 DOM）：`chassisRelief(part)` 回傳俯視高度色階與高度突變線，`js/chassis.js` 以 `S.chassisPart` 為 key 在閒置時算好快取在 `S.reliefCache`，以一個 `DOMMatrix` 畫在板件下方；開關 `S.chassisDetail` 隨底盤存進 localStorage。描格子邊界一律用 `chassis-step.js` 的 `gridRings()`。

**3D 檢視**（`js/view3d.js`、`js/move3d.js`）：`refresh()` 會經 `sync3D()` 重建已開啟的場景；拖曳中只移動網格，放開才 `refresh()`。要能點選的網格在 `userData` 放 `kind` 與 `uid`（底盤是 `kind:'chassis'` 與組件 id `part`）。3D 的選取狀態是 `S.gl.pick`（`'plates'` 沿用 2D 選取，或 `'chassis'`）。只在有變動時才繪圖：不經過 `build3D()`、`updateCam()`、`setMark()`、`applyExplode()` 而改變場景的程式（位置、顏色、可見、幾何）要呼叫 `draw3D()`，只有鏡頭或標記改變時用 `draw3D(false)`（不重算陰影）。雙指、右鍵與 Shift 拖曳的平移經 `moveView()`，連點兩下空白處經 `showWhole()` 回到全景。每個視角都由 `frameView()` 依 `coveredPart()` 取景（等角用 `frameTurned()`），`cam.dist===cam.framed` 表示使用者還沒轉動、平移或縮放，此時面板改變會重新取景；自己改 `cam.target` 時要把 `cam.framed` 設為 null。選取面板是否展開用 `propsOpen()`／`openProps()`，不要直接讀寫 `S.glProps`：手機每次開啟都先收合（`S.gl.props`，不存檔），有設定的工具才展開。直拿手機時 `#glDock` 是貼底的一整塊（工具列在上、面板在下），收合時面板變成工具列右端的一個鍵；復原與重做在頁首（`[data-do]`）。有設定的工具（`hasSettings()`）使用中時 `#glDock` 有 class `using`：直拿手機以它的面板取代工具列，收合時只留面板頭與 `.note.must`／`.note.bad`；工具自己的面板要放 `[data-gl-fold]` 收合鍵（`syncFolds()`，只在手機作用），動態面板開啟時先收合。手機取景只看零件（`cornersOfAll()`、`frameSquare()`），不含規定框。`S.gl.pan` 是單指平移（`#glPan`），`#glWhole` 回到全景，連點兩下零件放大（`showPart()`）。使用中的工具是 `S.gl.tool`（`js/tools3d.js`，不存檔）：一律用 `tool3D()` 讀、`setTool3D()` 改，面板顯示哪一頁由 `cuttingPane3D()`、`outlinePane3D()`、`clearOn()` 依它推導，不要另存旗標；只有「移動」工具的拖曳會移動板件；選取改變後由 `settleTool()` 結束不適用的工具；Esc 與手機返回鍵經 `stepBack3D()`（選單 → 物件清單 → 工具 → 離開）。物件清單（`js/tree3d.js`）只由 `S` 產生（`treeRows()`），展開狀態是 `S.treeOpen`；點選加工列只標示位置（`S.gl.treeItem`、`markFeature()`）。面板遮住多少由 `measureCover()` 量測並快取，`centreView(true)` 才重新量測並移動畫面：在 3D 點選不移動畫面（手機例外），切換視角、工具、面板或從清單選取時才移動。工具列與面板包在 `#glDock`，直拿手機由版面疊放。視角在 `GL_VIEWS`，正視用正投影鏡頭；`S.gl.camera` 會隨視角更換，要用時再取。底盤每件的 `userData` 另有 `baseX`、`baseY` 與 `shift`（依底盤旋轉後的爆炸方向）：`applyExplode()` 以 `base + shift × 滑桿值` 擺放，拖曳時要一併改 `baseX`／`baseY`；板件抬高的格數是 1 加上往上拉開最多的組件。輪胎網格也是 `kind:'chassis'`，另有 `tire:true`，`part` 是輪軸所屬的組件：跟著它爆炸，預覽切割時略過；地面取到輪胎底部。設定切割時底盤不爆炸（`applyExplode()`）。「避開底盤」（介面上是「差集」工具）在 `js/clear3d.js`（狀態 `S.clear`，不存檔；計算在 `js/chassis-clear.js`，不碰 DOM）：產生的外形圈 `src.face` 是 `'clear'`（精確切割為 `'cad'`），形狀內的洞在 `line.voids`，一律經 `loopVoids(line)` 取得。底盤螺絲孔 `S.chassisDrills` 是底盤座標，位置經 `drillSpots(d)`；它產生的鑽孔項目帶 `drill`／`chassis`，在別處改動 mark 時呼叫 `unlinkDrill(m)`。「底盤外形」工具的面板與高度拉桿在 `js/outline3d.js`（`outlinePane3D()`）：外形圈狀態與 2D 共用，只呼叫 `guide-lines.js` 的函式，不另存一份。顯示什麼由 `S.glShow` 決定（`'jig'` 列印的治具，`'cut'` 切割後的碳板；存在設定 `glShow`）：板件的厚度、材質與固定結構一律經 `stl-solid.js` 的 `glSolid()`／`glDepth()`，`'cut'` 不呼叫 `holdPlan()`。

**部署**：目標為 Cloudflare Workers Static Assets，只發佈 `public/`。`tools/build_site.py` 以白名單（`FILES`/`DIRS`）複製執行期檔案，新增執行時需要的檔案或目錄要加進白名單；`public/` 已 gitignore。可安裝到主畫面靠 `frontend/manifest.webmanifest`（圖示由 `tools/make_icons.py` 產生），沒有 service worker，不要為了離線自行加入。

**發版流程**（維護者指示）：push `main` 會觸發 Cloudflare Workers Builds，`tools/deploy_if_tagged.sh` 只在該 commit 有 `v*` tag 時部署到正式站。
- 一般功能：commit／merge 到 `main` 後 `git push origin main`，不加 tag，不會上線。
- 發版：先跑 `python3 tools/set_version.py vYYYY.MM.DD-HHMM`（tag 與 `js/version.js` 不一致時部署會中止），commit／merge 到 `main`，`git tag -a vYYYY.MM.DD-HHMM -m "說明"`，再 `git push --atomic origin main <tag>`，最後 `gh release create <tag> --verify-tag --title <tag> --notes-file <說明檔>`。tag 必須和 commit 一起推，事後補 tag 不會觸發部署。只有使用者說要發版時才加 tag。
- **每個推上 GitHub 的 tag 都要有 Release Note**：依 `git log <上一版 tag>..<tag>` 整理，以英文撰寫，固定三段 `Changed`（變更）、`Fixed`（修正）、`Improved`（優化），沒有的寫 `None`；寫使用者看得懂的結果，不貼 commit 標題。加 tag 前先寫好給使用者確認，說明檔放 repo 外。範本在 `docs/DEVELOPMENT.md`「部署」。

**其他**：ZIP 匯出是 `jig-set.js` 自寫的 store-only zip（`crc32`/`zipStoreBlob`），無第三方函式庫。Three.js 載入失敗時 3D 預覽與 STL 匯出以 toast 提示，其餘功能照常。

## 板件資料

- `data/plates.json` 為唯一正本（28 片，id `1`–`27`，`20` 拆為 `20A`/`20B`；欄位 `id, outline, slots, curves, holes[x,y,r], w, h, area`，單位 mm、置中於原點）。id 是字串且被專案檔 `srcId` 引用，不可重新編號。
- `js/data/plates.js` 由 `tools/build_plates.py` 產生（去掉 app 不用的 `area`），**不要手改**；`check.py` 會擋不同步。片數變動時同步改 `check.py` 的 `EXPECTED_PLATES`。
- `tools/parse_dxf.py` → `extract.py` → `normalize.py` 為 DXF 解析流程，需在 `tools/` 下執行、讀取原始 DXF / `plates_raw.json`（不在 repo，`*.dxf` 已 gitignore）。

## i18n

- 使用者可見字串全部在 `js/locales/{zh-TW,en,ja}.js`，新增字串時**三個檔同步加 key**（key 與 `{0}` 佔位符一致）。`js/locales/index.js` 為 registry，語言選單與免責聲明分頁由此自動產生；fallback：該語系 → zh-TW → key。啟動語系：使用者選過的（`localStorage['open-jig-studio-locale']`）→ `localeForBrowser()` 依瀏覽器語言判斷（不存）→ 英文。
- 靜態 HTML 用 `data-i18n="key"`（textContent）、`data-i18n-attr="title:key;aria-label:key"`；動態渲染一律 `t(key, {0: v})`。含子元素的容器不可加 `data-i18n`（會被 textContent 覆寫），文字要包在獨立 `<span>`。
- 群組值 `前/後/側/其他` 是存進專案檔的資料值，不翻譯，顯示時經 `groupLabelKey()` 對照 `group.*`。
- `check.py` 會驗證三檔 key 一致，以及 `t('k')`、`tIn(x,'k')`、`data-i18n`、`data-i18n-attr` 引用的 key 都存在（動態拼接的 key 如 `'theme.'+name` 不在檢查範圍）。另外可 grep 非 locale 檔案是否殘留 CJK 字串。
- 程式中組字串的標點一律用 `punct.*`（`listJoin(items)`、`t('punct.open')`/`close`/`comma`/`colon`/`period`/`clauseSep`/`sep`（項目之間的 ・，英文為 ·）），不要硬寫全形標點。locale 值一律純文字，不可含 HTML 標籤或元素 id（標記寫在程式，可用 `noteHTML()`／`statHTML()`）；`data-i18n` 元素不可含子元素，`check.py` 都會擋。
- 用詞固定，新增字串時沿用：日文「ねじ、スナップ、書き出す、計測、治具、アセンブリ（物件）、スプリングスロット」，英文「assembly（物件）」。
- 免責聲明內文（`disclaimer.*`）與同意視窗文字（`consent.*`）跟隨視窗內的語言分頁，以 `tIn(discLang, …)` 渲染，不用 `data-i18n`。

## 內容與權利限制（維護者指示）

- Repo 內**不得**放入任何第三方治具產品的名稱、預設、尺寸或模擬（含銀色治具貼合模擬、第三方加工步驟模擬）；推送前以第三方產品名稱關鍵字掃描。
- 不放預置示範專案/導覽/預置治具組，工具以空白設計區起始。
- 授權 GPL-3.0，允許商業使用；不另加「個人、非商業」限制，維護者只以請求方式希望商用者告知並保留出處（不是授權條件）。板件數據來自 @gomiaru 公開的 DXF 並經同意再散布；與 TAMIYA 無關，產出成品不得冒充 TAMIYA 原廠產品販售。修改免責聲明時同步更新 README 三語版與 `disclaimer.*` locale key。
