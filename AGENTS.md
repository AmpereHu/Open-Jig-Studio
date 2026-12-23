# Open Jig Studio 開發指引

適用於整個儲存庫。先讀 [CLAUDE.md](CLAUDE.md) 的維護者規範與本次改動相關的架構段落。以下是日常工作摘要，細節以該文件為準。設計決策、已知問題與部署步驟見 [開發紀錄](docs/DEVELOPMENT.md)。

## 開發與驗證

本專案是碳纖維板治具設計工具，採原生 ES modules，無 npm 建置流程。從根目錄執行下列指令。

- 開發時用 `python3 server.py --no-open`，在瀏覽器開啟 http://localhost:8000。模組版不能直接用 file:// 開啟。
- 修改板件時只編輯 `data/plates.json`，再跑 `python3 tools/build_plates.py`。保留字串 id，片數變動時同步更新 `EXPECTED_PLATES`。
- 修改 JS、CSS 或 HTML 後跑 `python3 tools/build_single_file.py`，將重建的 `dist/index.html` 一併納入變更。
- 推送前必跑 `python3 tools/check.py`（需 Node.js），並掃描第三方治具產品名稱。功能改動另用瀏覽器驗證受影響的操作，對照模組版與單檔版。介面改動也要檢查窄螢幕與觸控操作。

## 程式與打包

- 精確運算的後端在 `backend/`（選用、獨立部署），見 [backend/README.md](backend/README.md)；套件只裝在該資料夾。
- 網頁在 `frontend/`；本文件的 `index.html`、`js/…`、`css/…`、`assets/…` 都相對於它。`data/`、`tools/`、`docs/`、`dist/` 與 `server.py` 在 repo 根目錄。
- 可變狀態放在 `js/state.js` 的 `S`。用 `hooks` 處理反向呼叫。DOM 綁定放在各模組的 `initXxx()`，由 `js/app.js` 依序初始化。避免在頂層讀取或呼叫循環依賴模組的 const。
- 新模組依依賴順序加入 `tools/build_single_file.py` 的 `MODULE_ORDER`。import 限單行，export 直接用於具名宣告。打包後所有模組共用作用域，頂層名稱不得重複。修改 HTML 入口標記時檢查打包腳本的正規表示式。
- 新增執行期檔案時檢查 `tools/build_site.py` 的白名單。Three.js 網址與 SRI 集中在 import map，使用前先 `await needThree()` 並處理 null。
- 新增設計集合時同步更新 `DESIGN_LISTS` 和 `sanitizeImportedDesign()`，保留既有專案檔 key。未經 `refresh()` 的設計變更要呼叫 `queueDraft()`。驗證復原、重做、存檔與還原。
- 選取與分組使用 `js/objects.js` 的函式，整組變換不可逐片取整。畫布上會修改設計的點擊使用 `pressTap()`，避免雙指縮放時誤觸。
- 套用設計與 STL 匯出共用 `bakeOpenings()`。用 `drillHoles()` 展開孔組，改孔或開口後以 `drilledHoles()` 同步導引孔。修改幾何時核對 3D 預覽、單件與整組匯出。

## 介面與文件

- 使用者可見文字同步更新 `js/locales/` 下的 zh-TW、en、ja，保持 key 和佔位符一致。翻譯值限純文字。靜態文字用獨立元素的 `data-i18n`，動態文字用 `t()`，標點用 `punct.*`。保留存檔的群組原值。
- 斷點同步修改 `css/app.css` 和 `js/state.js`。hover 樣式包在 `@media (hover:hover)`。視窗使用 `openModal()` 和 `closeModal()`。
- README 以繁中為主，英文與日文版結構保持一致。修改免責聲明時同步三語 README 與翻譯，條款實質變動時遞增 `CONSENT_VERSION`。

## 公開內容與發版

- 保持空白設計起始，不加入預置示範、導覽、治具組或第三方治具產品名稱、尺寸、預設與模擬。
- 不提交內部筆記、來源 DXF 與檔名、STEP 與轉出資料、底盤包、打包設定或 `chassis/` 下的檔案。底盤範例使用虛構尺寸。維護者明確要求上線後才上傳 R2。
- 一般推送不加 tag。只有使用者明確要求發版才走 CLAUDE.md 的發版流程。每個 tag 都需先讓使用者確認英文 Release Note，依序包含 Changed、Fixed、Improved，空段寫 None，草稿放在儲存庫外。
- 發版用 `python3 tools/set_version.py vYYYY.MM.DD-HHMM` 同步版本並重建單檔。確認版本與 tag 一致，將 main 與附註 tag 一起原子推送，再建立 GitHub Release。事後補 tag 不會觸發部署。
