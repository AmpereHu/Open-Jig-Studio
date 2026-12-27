# Open Jig Studio

繁體中文 | [English](README_EN.md) | [日本語](README_JA.md)

<p align="center"><img src="frontend/assets/icon.svg" width="128" alt="Open Jig Studio icon"></p>

碳纖維治具設計工具。

治具實體不存在：先在軟體裡用輔助線於碳纖維板上定義切割邊界、開彈簧槽，切出成品後輸出 STL，3D 列印出來就是專屬治具。

## 截圖

![編輯畫面：在碳纖維板上拉輔助線（粉紅區為移除區）並開對稱梯形彈簧槽](docs/images/editor-zh-TW.jpg)

![3D 檢視：沿輔助線切割並併入彈簧槽後的治具，含圍牆與螺帽槽；左側為物件清單，下方為工具列](docs/images/view3d-zh-TW.jpg)

## 功能

- 28 片碳纖維板件庫（外形、孔位、長孔），板厚可選 1.5 / 2 / 3 mm；板件與物件的 X、Y、Z 與旋轉角度可拖曳拉桿、按 −／＋ 或直接輸入數值調整
- 輔助線治具設計：直線、折線（可加圓角）、貝茲曲線、圓弧、鋼筆逐點繪製、中心對稱鏡像、孔位基準、0.1 mm 微調；折線與曲線可只切除它圍出的區域，切割後分成多塊時各成一個治具；「＋ 底盤外形」一鍵把底盤外形轉成外形圈（內縮可調）當作切割線（可選全高投影，或依板下底盤孔取上／下表面的剖面，高度可改並先預覽；上／下表面需要有 3D 模型的底盤，即 STEP 或內建底盤），手畫輔助線也會吸附底盤孔位與外形
- 彈簧槽：矩形、梯形、圓角長槽，支援對稱雙槽
- 鑽孔：自訂孔徑、X／Y 陣列、左右對稱，拖曳或輸入座標定位，套用前可再調整；與既有孔重疊會合併成一個開口，也可點選刪除既有孔／長孔；「底盤孔」清單列出底盤有、板上沒有的圓孔，勾選後加入鑽孔，拖曳鑽孔時吸附到底盤孔
- 物件（組件）：把多片板件組成一組，整組移動、旋轉（任意角度）、鏡射、上下翻面、複製，整層或單片往上／往下一層時自動重算 Z 高度，圖層以樹狀顯示；切割後分成多塊時自動成組
- 板件顏色：每片板或整個物件可選 8 種顏色，套用到 2D 與 3D，方便分辨切割後的各塊（不影響 STL）
- 複製加工到其他板件：在圖層清單或畫布上點選切割線、孔、開口，移到目標板件即預覽、點一下套用；預設保持同位置，疊放的板件不論旋轉或翻面都會對齊，放不下的項目會略過並說明原因；切割線可改為保留另一側，套用前後都能切換
- 導輪測試：Ø8/9/12/13/17/19 導輪放上螺絲孔試裝，超出 105×165 規定框，或碰到板件、螺絲、彈簧、其他導輪與底盤時會警告（測試用，不列入切割與 STL）
- 尺規量測：三點量長度與夾角（吸附孔心/板角/板中心），多組量測清單
- 底盤參考：選擇內建底盤（正式站）或匯入底盤的 STEP 模型，把外形、輪胎與孔位疊在畫布上對照，板孔與尺規會吸附到底盤孔位；資料存在瀏覽器（使用「精確切割」或「做成凹槽治具」時除外，見免責聲明），不寫進專案檔或 STL；「對位到底盤」依孔位找出板件的位置（或手動各選兩個孔），整個物件一起移動；有 3D 模型的底盤在 2D 以高度色階與高度突變線顯示細節（可關閉）
- Three.js 3D 預覽（實際板厚擠出、孔與槽挖空），可在 3D 中選取並移動、旋轉板件、物件與 STEP 底盤，以拉桿調整高度、把板材貼齊底盤上／下表面，並直接取底盤外形切割板材；右上角的座標軸導覽球（Blender 風格）可切換前、後、左、右、上、下六個正視（無透視），拖曳則轉動視角；「切割成果／治具」切換顯示切割後的碳板或列印的治具（含固定結構）
- 3D 檢視的 CAD 式介面：物件清單列出底盤組件、輪胎、螺絲孔、切割平面、物件、板件與各自的切割、開口、孔，可點選、顯示或隱藏，並與畫面上的選取同步；下方工具列有選取、移動、平面切割、差集、底盤外形與量測，按「移動」後才能拖曳板件；手機也可用
- 避開底盤（3D 檢視的「差集」工具）：框選底盤的凹槽，把板件切成閃開肋條與凸起、能嵌進凹槽的形狀（間隙與最小寬度可調）；可規劃底盤上新增的螺絲孔，並匯出樣板治具，用同一件治具描切碳板、導引底盤鑽孔；「精確切割」由伺服器以 STEP 實體計算同一形狀（選用，需連線）。勾選要避開的組件後按一次「套用」即切好；之後可從物件清單改間隙、範圍或組件再重新套用，後來做的鑽孔與切割會自動重做，放不下的會列出，也可移除差集。板件在裝入途中會被底盤擋住時會標示出來，可勾選「讓開裝入路徑」改成能直直裝入的形狀
- 凹槽治具（「差集 → 切割」的「做成凹槽治具」，需連線）：依底盤的高低起伏做出凹槽、不切穿的列印件，可直直裝上底盤定位、導引鑽孔。先看保留多少體積、切穿多少面積再加入；之後可改厚度、間隙、層高或組件重新計算。移動過或底盤改變後會標「需要更新」，更新或放回原位才能匯出。外形不能再切割，孔可以增減；背面平放列印，不需要支撐。舊版會把專案檔中的凹槽治具當成一般治具開啟，請勿用舊版匯出
- 3D 量測：點圓孔看直徑，點兩點看距離與 X、Y、Z 差，兩個孔則顯示中心距；自動吸附到孔中心、端點與邊，只暫時顯示、不存檔
- 彈簧動態：指定會動的板件（旋轉、滑動或上下擺動）、行程、彈簧與阻尼油，在 3D 拖曳後放手看它回彈；轉軸與彈簧在 2D 或 3D 都能設定。彈簧像板件一樣可以選取、拖曳、複製、刪除，也列在圖層裡，可以先放彈簧再設定動態。上下擺動用在會讓開的煞車座或導輪座：點出轉軸位置，並放直立的彈簧，過彎模擬會一起計算。內建 6 種彈簧與 2 種阻尼油的數值多為估算，可自行修改或新增；不判定碰撞，也不影響切割與 STL
- 過彎模擬：依目前的底盤、導輪、彈簧動態與輪胎設定，在 3D 畫面播放整車通過賽道的過程（跟在車後、側面、整個賽道或平面圖），包含側傾、抬頭、騰空、落地與飛出車道，列出各導輪受力、彈簧壓縮量、最大離地高度，以及每個彎出彎後的車頭角度與車速。賽道用「賽道編輯器」編排，存在獨立的賽道檔 `.track.json`，不存進專案檔。前後軸重量、重心高度和車速要自己填；輪胎材質與導輪接觸面用選單，也可填入實測值（附換算工具），另可調馬達推力、輪胎反彈與導輪前傾角。條件不足時列出缺什麼，不會開始。選單的係數與賽道範本的尺寸是估計值，結果以 27 種情況的範圍表示，只適合比較設定，不能保證實車不飛出。
- 煞車：在 2D 或 3D 把海綿貼到板件底面，設定種類、尺寸、位置與墊片，以及三種加工：角度切割、溝槽切割、熱壓。顯示離地高度與會碰到的路段，並可依賽道建議切割角度。煞車一併算進過彎模擬：列出每片在哪一段拖行多長、減少多少車速、受力分佈，並自動與「拿掉煞車」並排比較，也可保留一次結果與下一次比較。摩擦係數取自一位玩家的量測，硬度與溝槽的影響是估算，都可改成自己量的值
- 避震底盤與配重：在過彎模擬把底盤設為前後段分開避震（中段切開、前後段各自上下滑動的改裝），設定兩段的行程（0–6 mm）、彈簧種類、數量、剪短、預壓與阻尼油，自動與「不避震」並排比較，包含著地後再彈起的高度。配重可在俯視圖上拖曳，即時顯示前後軸重量與重心。沒有秤過的段重以估算值代入並標明。
- 底盤切開與組裝：在 3D 把底盤切開並保留兩邊（可直切、斜切、斜面、水平或兩刀夾成 V 形），指定每一塊裝在前段、中段、後段或不要，擺上滑動軸與彈簧，試著上移，找出會先碰到中段或板件的地方；過彎模擬以這些塊分段。不計鋸片厚度，碰到中段只提示，不會自動縮短行程
- 賽道編輯器：在 3D 畫面編排賽道。點零件就接在選取的路段後面，方向自動對齊；零件有直線（整片、½、¼）、45° 左右彎、上下坡、斜面彎、蛇行、變換車道與連續起伏，每段可再改長度、角度、半徑、升降、內傾角與顏色。隨時顯示總長、占地、高低差、立體交叉的淨空、需要的零件，以及首尾是否閉合；可自動接回起點，有自己的復原與重做，也可用鍵盤操作。畫面有 1、3 或 5 線道，最多 120 段、60 m，可從範本或空白開始，賽道存成 `.track.json`，可直接用於過彎模擬。除了 TAMIYA 公布的車道寬、牆高、斜坡落差與引道角度，零件尺寸是估計值；變換車道在模擬中當成直線。
- 彈簧舌片：選一顆彈簧，兩端的板邊自動長出伸進彈簧的舌片，防止彈簧掉出；寬與長可以調整，上下兩層板都有板邊時兩層都長
- 鎖螺絲：在 3D 點板件上的孔鎖上螺絲，對齊的孔會一起穿過，分「鎖緊」與「轉軸」，螺絲頭可在上或在下；長度依所夾的厚度自動選 TAMIYA 有賣的規格（2 mm 螺絲 5–40 mm），也可自行指定，並列出各長度需要幾顆；可在「顯示」中隱藏。鎖在一起的板件會跟著動，例如滑板帶著兩側的擺臂橫移；拖曳任何一片，各組依彈簧力道同時反應。螺絲只供試動，不影響切割與 STL
- 群組：把多個物件與單片板組成一組，點一下選整組，一起移動、旋轉、鏡射、翻面或複製；雙擊進入單一物件，再雙擊選單片板。複製時螺絲、彈簧、導輪與動態一起帶走
- 3D 檢視顯示導輪：可設定裝在板件上面或下面、墊高多少，試動時跟著板件走；也可以關閉顯示
- 導輪高度：放上時自動避開干涉；之後若碰到東西，會提示可提高或降低多少，也能在 3D 用拉桿或上下拖曳調整。有動態時，行程兩端也會檢查
- 驗車盒：3D 畫出 105×165×50 mm 的立體框，超出的面變紅；尺寸檢查包含全高。有底盤時從輪胎底部算起，沒有時從最低的零件算起
- STEP 底盤平面切割：水平、前後、左右三種平面，可斜切；2D 的外形與孔位同步更新，原始模型保留
- 匯出 binary STL（mm）：在匯出視窗勾選物件或板件，單件存成 STL，多件打包成 ZIP；厚度可沿用板厚或指定 2–5 mm；治具可加固定結構：沿碳板原有邊緣的圍牆（切割邊不加）與底面的 M2 螺帽槽，補鑽的孔做成鑽孔導引（孔徑加 0.1 mm）
- 清單與組裝說明：自動列出要用哪幾塊板件（附簡圖，標出各零件在板上的位置）、螺絲與配件數量、每件的切割圖（治具位置、切割線、參考尺寸），兩片以上時再推算由下往上的組裝步驟並附立體圖；依目前語言顯示，經瀏覽器的列印存成 PDF
- 多語系介面，首次開啟依瀏覽器語言顯示（繁體中文 / English / 日本語，架構可擴充其他語系，見下方「新增介面語系」）
- 多件治具組管理與整組 ZIP 匯出（物件保留相對位置，各自一個資料夾；每件與單獨匯出的 STL 相同，含固定結構）、.jig.json 專案檔、6 種配色主題
- 設計自動暫存在瀏覽器，重新整理或重開後還原（只保留一份，長期保存請儲存專案檔）
- 可安裝到手機主畫面：iPhone 在 Safari 按「分享 → 加入主畫面」，Android 在 Chrome 選「安裝應用程式」，開啟時沒有瀏覽器工具列。仍需網路；iPhone 的主畫面版與 Safari 各自儲存，原本的設計請先存成專案檔再開啟
- 快捷鍵：Ctrl／⌘+S 儲存專案、Ctrl／⌘+Z 復原、Ctrl／⌘+Shift+Z 重做；「移動」工具下以方向鍵微調 0.5 mm
- 首次進入需閱讀免責聲明，並勾選已了解授權、第三方權利與風險（條款改版時會重新詢問）

治具只為手作加工而設計：碳板放進治具，原有邊緣由圍牆定位，M2 螺絲鎖進底面的螺帽；補鑽的孔從治具底面沿導引孔往上鑽；切割邊維持設計的形狀，讓鋸子與銼刀沿著治具邊緣加工。本工具不以 CNC 加工為目標。

## 資料

`data/plates.json`：28 片板件的外形多邊形、孔位（`[x, y, r]`，多數 Ø2 mm）、長孔與尺寸，單位 mm，座標已置中於原點。`tools/` 為 DXF 解析與正規化腳本。

`data/plates.json` 是唯一正本，app 實際載入的 `frontend/js/data/plates.js` 由它產生：修改 JSON 後執行 `python3 tools/build_plates.py`（會驗證欄位、id 不重複）。板件 id 會被專案檔引用，請勿重新編號。

repo 不含底盤資料。正式站的「底盤」分頁另有維護者自行量測建立的內建底盤（陸續上線，只能在本工具中使用）；其他底盤請自行匯入有權使用的 STEP 模型（`.step`／`.stp`），app 會轉成俯視外形與螺絲孔。

STEP 檔（`.step`／`.stp`，實體模型）會轉成俯視外形、直徑 1–4 mm 的垂直螺絲孔、長孔與軸距；外形誤差約 0.1 mm。找得到輪軸時會依規則以參數顯示輪胎（輪距即左右輪胎中心的距離，預設 64 mm；直徑 22–35 mm、寬 8–26 mm；輪距加胎寬不超過 105 mm；前後可分開設定），找不到時不顯示輪胎。檔案不會說明哪一端是車頭，方向不對時用「轉 90°」「翻面」調整。前輪設定套用在轉向後朝板面前方（+y）的一端。3D 檢視會顯示底盤模型，可開關、移動、旋轉，並用最多 8 個平面切割。轉換在瀏覽器內完成，匯入時不會上傳；只有使用「精確切割」或「做成凹槽治具」並同意後，才會送到伺服器計算。

## 專案結構

```
frontend/index.html          入口頁面（版面骨架，靜態文字以 data-i18n 標記）
server.py           本機測試伺服器（Python 標準函式庫，免安裝相依套件）
requirements.txt    無第三方相依套件（pip install 為 no-op）
frontend/manifest.webmanifest 安裝到主畫面時的名稱、圖示與顏色
frontend/assets/             App icon（icon.svg 原始檔；PNG 以 tools/make_icons.py 產生）
frontend/css/themes.css      配色主題變數（霧藍灰預設、深林墨綠、暮紫灰、暖灰紙面、霧白青灰、黑橘經典）
frontend/css/app.css         版面與元件樣式
frontend/js/app.js           進入點：主題切換、快捷鍵、初始化
frontend/js/layout.js        版面：分頁、彈出選單、面板底部按鈕、窄螢幕的板件下拉與底部列
frontend/js/state.js         共用狀態 S、幾何輔助、復原/重做、板件實例
frontend/js/canvas2d.js      板件庫、2D 畫布、指標互動、選取面板
frontend/js/objects.js       物件（組件）：分組、整組變換、圖層樹
frontend/js/plate-colors.js  板件顏色：色票與圖層色點
frontend/js/plate-items.js   加工項目（切割線/孔/開口）：圖層清單、選取、複製到其他板件
frontend/js/guide-lines.js   輔助線治具設計（切割工具、刪除孔、基準線、設計預覽）
frontend/js/fit-tools.js     導輪測試（放上螺絲孔試裝）、尺規量測（長度/角度）
frontend/js/chassis.js       底盤參考圖層：匯入 STEP、繪製、孔位吸附
frontend/js/chassis-step.js  STEP 模型轉底盤資料：解析、俯視外形、孔位、軸距
frontend/js/chassis-mesh.js  底盤 3D 模型：STEP 的面轉三角網格、儲存
frontend/js/chassis-cut.js   底盤的平面切割與剖面：網格與俯視外形
frontend/js/chassis-saw.js   底盤切開後的各塊、裝在哪一段、上滑時會碰到哪裡（不碰 DOM）
frontend/js/chassis-relief.js 2D 底盤細節：俯視的高度色階與高度突變線（不碰 DOM）
frontend/js/chassis-clear.js 底盤凹槽中可用的形狀、凹槽底高度、底盤鑽孔路徑（不碰 DOM）
frontend/js/chassis-align.js 對位到底盤：比對孔位、兩孔擬合、板上缺的底盤孔（不碰 DOM）
frontend/js/align-panel.js   對位到底盤的面板：候選位置、手動選孔、預覽
frontend/js/chassis-data.js  底盤資料的上下限與檢查（不碰 DOM）
frontend/js/chassis-pack.js  內建底盤：讀取與檢查加密的 .ojc、資料來源
frontend/js/chassis-tires.js  輪胎：設定檢查與位置（不碰 DOM）
frontend/js/slots.js         彈簧槽、多邊形挖空、鑽孔、倒角標註
frontend/js/jig-set.js       多件治具組管理、整組 ZIP 匯出
frontend/js/build-guide.js   清單與組裝說明（計算在 build-plan.js）
frontend/js/geometry.js      多邊形交集/重疊幾何
frontend/js/curves.js        輔助線曲線幾何（貝茲、圓弧、圓角）
frontend/js/stl-mesh.js      STL 三角網格：整理、封閉檢查、寫出
frontend/js/jig-hold.js      治具固定結構：原有邊緣圍牆、M2 螺帽槽、鑽孔導引、分層網格
frontend/js/jig-template.js  樣板治具：與碳板同形的平板、底盤鑽孔導引、碳板定位孔（不碰 DOM）
frontend/js/stl-solid.js     STL 實體產生與檢查、治具組的件、3D 檢視顯示的實體（不碰 DOM）
frontend/js/exporters.js     匯出設定（厚度、固定結構）、.jig.json 專案檔
frontend/js/draft.js         設計自動暫存在瀏覽器、重新開啟時還原
frontend/js/stl-export.js    匯出 STL 視窗：選取物件與板件、厚度、ZIP
frontend/js/move3d.js        3D 檢視中的選取、移動、旋轉與底盤切割面板
frontend/js/outline3d.js     3D 檢視中的高度拉桿、貼齊底盤與底盤外形切割面板
frontend/js/cad-client.js    精確切割：向後端要求計算、座標換算、上傳前清除 STEP 檔頭（不碰 DOM）
frontend/js/clear3d.js       3D 檢視中的「避開底盤」面板與底盤螺絲孔
frontend/js/tools3d.js       3D 檢視的工具列
frontend/js/tree3d.js        3D 檢視的物件清單
frontend/js/diff.js          可回頭修改的差集：記錄與重做
frontend/js/pocket3d.js      凹槽治具的面板；jig-pocket.js 為各層與網格
frontend/js/measure-snap.js  3D 量測的吸附與距離計算（不碰 DOM）
frontend/js/measure3d.js     3D 檢視的量測工具
frontend/js/motion.js        彈簧動態的計算（不碰 DOM）
frontend/js/tongues.js       彈簧舌片的計算（不碰 DOM）
frontend/js/spring-specs.js  內建的彈簧與阻尼油數值（不碰 DOM）
frontend/js/coils.js         板件上的彈簧：選取、拖曳、複製與欄位（2D 與 3D 共用）
frontend/js/motion-panel.js  彈簧動態的設定面板（2D 與 3D 共用）
frontend/js/corner-specs.js   過彎模擬的輸入值、選單係數與上下限（不碰 DOM）
frontend/js/corner-track.js   賽道的格式、檢查與幾何（不碰 DOM）
frontend/js/corner-sim.js     過彎模擬的計算（不碰 DOM）
frontend/js/corner-car.js     由目前的設計組成模擬用的車，並列出缺少的條件
frontend/js/corner-3d.js      過彎模擬的 3D 畫面
frontend/js/corner-panel.js   過彎模擬的視窗、平面圖與結果
frontend/js/chassis-flex.js   底盤避震彈簧的行程與受力（不碰 DOM）
frontend/js/flex-car.js       把車分成前、中、後三段，並加上配重
frontend/js/assembly3d.js     切開後組裝的面板、滑動軸與彈簧、試著上移
frontend/js/flex-panel.js     避震底盤與配重的設定、配重圖
frontend/js/brake-shape.js    煞車的規格、加工後的形狀、受力與接觸路段（不碰 DOM）
frontend/js/brakes.js         煞車工具：2D 畫面與設定
frontend/js/brakes3d.js       煞車的 3D 形狀與 3D 工具
frontend/js/track-parts.js    賽道零件、零件數量、占地與淨空、自動接回起點（不碰 DOM）
frontend/js/track-stage.js    賽道編輯器的 3D 畫面
frontend/js/track-editor.js   賽道編輯器：零件列、設定、復原與賽道檔
frontend/js/motion2d.js      2D 畫布的動態工具
frontend/js/motion3d.js      3D 檢視的動態工具與播放
frontend/js/screws.js       螺絲：對齊的孔與讀檔檢查（不碰 DOM）
frontend/js/linkage.js      以螺絲相連的板件與連動模擬（不碰 DOM）
frontend/js/screws3d.js     3D 檢視的螺絲工具
frontend/js/groups.js       群組：成員、選取、複製與面板
frontend/js/rollers3d.js    3D 檢視的導輪
frontend/js/roller-fit.js   導輪干涉與全車尺寸：收集目前的設計、導輪設定面板
frontend/js/fit-check.js    導輪干涉與可用高度的計算
frontend/js/spring-dialog.js 彈簧規格視窗
frontend/js/gizmo.js         3D 檢視的座標軸導覽球
frontend/js/view3d.js        Three.js 3D 預覽（CDN 載入）
frontend/js/agent-tools.js   AI 可用的工具：檢查參數、呼叫 app 的函式
frontend/js/agent-link.js    與本機 MCP 程式的連線、狀態與中斷鈕
frontend/js/i18n.js          i18n runtime：t(key, params)、setLocale、data-i18n 套用
frontend/js/disclaimer.js    免責聲明視窗與首次進入同意視窗
frontend/js/about.js         「關於」視窗：版次、GitHub 連結、作者與聯絡方式
frontend/js/version.js       目前版次（Git tag，由 tools/set_version.py 寫入）
frontend/js/locales/         語系檔：zh-TW.js、en.js、ja.js 與 index.js registry
frontend/js/data/plates.js   28 片板件資料（由 tools/build_plates.py 從 data/plates.json 產生，勿手改）
tools/build_plates.py       data/plates.json → frontend/js/data/plates.js
tools/build_single_file.py  打包單檔 dist/index.html
tools/build_site.py         整理 Cloudflare 部署用 public/（白名單複製）
tools/set_version.py        發版前寫入版次（frontend/js/version.js）並重建 dist/
tools/deploy_if_tagged.sh   正式站的 Workers Builds 部署指令（commit 有 v* tag 且與 frontend/js/version.js 一致才部署）
tools/check.py              推送前檢查（JS 語法、語系 key、板件同步、打包、dist 是否最新）
frontend/wrangler.jsonc      Cloudflare Workers Static Assets 設定
backend/            精確運算的後端（選用）：CadQuery 容器與 Cloudflare Worker，見 backend/README.md
mcp/                給 AI 用的本機 MCP 程式：server.py（協定與檔案）、bridge.py（網頁與連線）、tools.json（工具定義）
docs/images/        README 截圖（三語）
README.md           繁體中文說明（本檔）
README_EN.md        English README
README_JA.md        日本語 README
```

## 新增介面語系

所有使用者可見字串都抽離在 `frontend/js/locales/`，新增一個語系（例如日文）只需兩步：

1. 複製 `frontend/js/locales/zh-TW.js` 為 `frontend/js/locales/ja.js`，翻譯每個 value；key 與 `{0}`、`{1}` 佔位符必須原樣保留。
2. 在 `frontend/js/locales/index.js` import 該檔，並在 `LOCALES` 陣列加一筆 `{ code: 'ja', label: '日本語', htmlLang: 'ja', messages: ja }`。

頂欄「⋯」選單的語言清單與免責聲明分頁會自動依 registry 產生，不需改其他程式。缺漏的 key 會依序 fallback 到繁體中文、再 fallback 到 key 本身。key 命名慣例：`<模組>.<序號>`（如 `guide.041`）或語意 key（如 `theme.slate`、`group.front`）；動態字串以 `t('key', {0: 值})` 插值，靜態 HTML 以 `data-i18n="key"` / `data-i18n-attr="title:key"` 標記。文件語系比照辦理：新增 `README_JA.md` 並在各 README 頂部語言列加連結。

## 本機測試

專案自帶 Python web server，只用標準函式庫，不需安裝任何相依套件（Python 3 即可）：

```bash
pip install -r requirements.txt   # 無第三方相依套件，此步驟為 no-op，可省略
python3 server.py                 # 啟動並自動開啟瀏覽器
```

開啟 `http://localhost:8000` 即可測試模組版。其他選項：`python3 server.py --port 5173`（自訂 port）、`--no-open`（不自動開瀏覽器）、`--host 0.0.0.0`（區網裝置連入）。停止按 Ctrl+C。開發時回應帶 no-cache 標頭，改完重新整理即是最新版。

## 用 AI 操作（MCP）

可以讓支援 MCP 的 AI 工具（Claude Code、Claude Desktop、Codex 等）直接操作 Open Jig Studio：選板、畫輔助線、開孔、檢查尺寸與導輪、匯出 STL。AI 在瀏覽器開著的頁面上工作，每一步都看得到，也都能復原。需要 Python 3.9 以上，不必安裝其他套件，也不需要先啟動 `server.py`。

下載整個專案後，把以下程式加進 AI 工具（路徑換成你的位置）：

```bash
claude mcp add open-jig-studio -- python3 /路徑/Open-Jig-Studio/mcp/server.py   # Claude Code
codex mcp add open-jig-studio -- python3 /路徑/Open-Jig-Studio/mcp/server.py    # Codex
```

Claude Desktop 等以設定檔加入的工具：

```json
{ "mcpServers": { "open-jig-studio": { "command": "python3", "args": ["/路徑/Open-Jig-Studio/mcp/server.py"] } } }
```

接著對 AI 說，例如：「用 Open Jig Studio 加入 15 號板，左右兩端各切掉 8 mm，檢查尺寸後匯出 STL。」第一次使用時瀏覽器會自動開啟，請先閱讀並同意免責聲明，AI 才能開始。頁面上的「AI 已連線」旁可以隨時中斷。

- 專案與 STL 存到使用者資料夾的 `Open Jig Studio`（以 `--out` 更改），不會覆蓋既有檔案。其他選項：`--port`、`--no-open`。
- 只有這台電腦連得到，設計內容不會送到我們的伺服器；AI 讀到的內容由你使用的 AI 服務處理。
- 這個頁面與 openjigstudio.com 的暫存互不相通，既有設計請先存成 `.jig.json` 再請 AI 開啟。內建底盤不包含在內，可以在頁面匯入 STEP。
- 目前不能由 AI 操作：差集、凹槽治具、底盤對位、鎖螺絲、彈簧動態、煞車、過彎模擬與組裝說明。

## 部署教學

Open Jig Studio 的網頁是純靜態的（無建置工具鏈，不需要後端即可使用；精確運算為選用的後端，見 [backend/README.md](backend/README.md)），原始碼為原生 ES modules。注意：模組版**不能**直接雙擊 `index.html` 開啟（瀏覽器會擋 `file://` 的模組載入 CORS），需要本機伺服器或靜態託管；想雙擊開啟請用打包好的單檔版（方法一）。

**方法一：單檔版雙擊開啟（最簡單）**
執行 `python3 tools/build_single_file.py` 產生 `dist/index.html`（CSS 與 JS 全部內嵌，含語系檔），用瀏覽器開啟該檔案即可。3D 預覽與 STL 匯出需要 WebGL 與網路連線（Three.js 由 CDN 載入）；CDN 連不上時會跳出提示，其餘功能不受影響。

**方法二：本機伺服器（模組版，推薦開發用）**
在 repo 目錄執行 `python3 server.py`（專案自帶，標準函式庫免安裝），瀏覽器會自動開啟 `http://localhost:8000`；詳見上方「本機測試」。

**方法三：GitHub Pages**
repo → Settings → Pages → Source 選 `main` 分支根目錄，儲存後等待部署完成，即可由 `https://<帳號>.github.io/<repo>/` 開啟。公開 repo 可免費使用 GitHub Pages；注意這會把整個 repo 根目錄當成網站發佈。

**方法四：Cloudflare（Workers Static Assets）**
執行 `python3 tools/build_site.py`，只把 `frontend/` 內執行所需的 `index.html`、`css/`、`js/`、`assets/` 複製到 `public/`（`tools/`、`docs/` 等不會部署到網站），再執行 `npx wrangler deploy -c frontend/wrangler.jsonc`（設定見 `frontend/wrangler.jsonc`）。部署自己的副本時，先把其中的 `routes` 與 `workers_dev` 移除（改用 `*.workers.dev` 網址），或把 `pattern` 換成自己的網域。若用 Cloudflare 連結 GitHub 自動部署（Workers Builds），build command 填 `python3 tools/build_site.py`、deploy command 填 `npx wrangler deploy -c frontend/wrangler.jsonc`。

**方法五：其他靜態託管**
把 `python3 tools/build_site.py` 產生的 `public/`（或打包好的 `dist/index.html`）上傳到 Netlify、Vercel 等靜態託管服務即可。

**推送前檢查**：`python3 tools/check.py`（需 Node.js 做語法檢查）；改過 JS/CSS/HTML 後先執行 `python3 tools/build_single_file.py` 更新 `dist/`。

> ℹ️ 授權：本軟體以 GPL-3.0 授權（見 [LICENSE](LICENSE)）；板件數據經原作者 [@gomiaru](https://x.com/gomiaru) 同意收錄與公開再散布（見下方免責聲明）。

## 免責聲明

本工具為非官方個人工具，與 TAMIYA 無關，未經 TAMIYA 背書或授權。碳纖維板件的設計與相關商標屬 TAMIYA 所有；使用本工具產出的治具或切割成品，不得冒充 TAMIYA 原廠產品販售，亦不得以任何方式使人誤認為與 TAMIYA 有關聯。

本軟體以 GNU General Public License v3.0（GPL-3.0）授權，詳見 [LICENSE](LICENSE)。依 GPL-3.0，你可以自由使用、修改與再散布本軟體，包括商業用途；再散布時須依 GPL-3.0 提供原始碼並保留授權聲明。本段說明不限制 GPL-3.0 賦予的任何權利。

板件形狀數據源自 X 網友 [@gomiaru](https://x.com/gomiaru) 公開分享的 DXF 檔案，經解析與重構後使用，並經原作者同意收錄與公開再散布。若 TAMIYA 或其他權利人提出異議，維護者可能依要求移除 DXF 相關數據。原 DXF 無文字標籤，作者提醒數據可能有誤；實際切割前請自行實測孔位與尺寸。

正式站的內建底盤由維護者依自行購買的實物，以卡尺量測與拍照後自行建模；部分孔位的相對距離參考上述 DXF，經原作者同意使用。底盤的原始設計屬 TAMIYA 所有。內建底盤數據不在本 repo，僅供在 Open Jig Studio 中使用，不得擷取、轉檔或再散布；數據為推估值，切割前請以實物核對。

「精確切割」與「做成凹槽治具」會把板件外形、底盤切割設定與計算設定（位置、範圍、間隙、厚度等）送到 Open Jig Studio 的伺服器（Cloudflare）計算。使用自行匯入的底盤時，另需上傳該 STEP 檔，上傳前會先徵求同意，並移除檔頭中的檔名與作者。檔案只用於計算，不公開、不長期保存，伺服器閒置後清除。請勿上傳你無權使用或需要保密的檔案。計算結果仍可能有誤，切割前請以實物核對。

本軟體依「現狀」提供，不附任何明示或默示擔保。使用者應自行評估切割與 3D 列印作業的安全性，並對使用結果負責；作者不對因數據誤差或使用本工具造成的損失負責。

維護者的請求（非授權條件）：本工具是個人興趣作品，若你將它用於商業場合，歡迎告知維護者並保留出處連結；這是請求，不是 GPL-3.0 以外的附加條件。
