# Open Jig Studio

[繁體中文](README.md) | [English](README_EN.md) | 日本語

<p align="center"><img src="assets/icon.svg" width="128" alt="Open Jig Studio icon"></p>

カーボンプレート用治具の設計ツールです。

治具はまだ存在しません。ソフトウェア上でカーボンプレートに補助線を引いて切断境界を定義し、スプリングスロットを開け、完成品を STL で出力して 3D プリントすれば、専用の治具になります。

## スクリーンショット

![編集画面：カーボンプレートに補助線を引き（ピンクは除去エリア）、対称の台形スプリングスロットを配置](docs/images/editor-ja.jpg)

![3D 表示：補助線に沿ってカットし、スプリングスロットを統合した治具を印刷厚さ 3 mm で押し出し](docs/images/view3d-ja.jpg)

## 機能

- カーボンプレート 28 種のライブラリ（外形・穴・長穴）、板厚 1.5 / 2 / 3 mm を選択可能
- 補助線による治具設計：直線、折れ線（角丸可）、ベジェ曲線、円弧、ペンによる点ごとの曲線描画、中心対称ミラー、基準穴、0.1 mm 微調整。折れ線や曲線で囲んだ領域だけを除去でき、切断後に複数の部品に分かれた場合はそれぞれが別の治具になる
- スプリングスロット：矩形、台形、角丸長穴、対称ツインスロット対応
- 穴あけ：任意の穴径、X／Y 配列、左右対称に対応し、ドラッグまたは座標入力で配置、適用前なら調整可能。既存の穴と重なる穴は 1 つの開口に結合。既存の穴／長穴はクリックで削除
- アセンブリ：複数のプレートを 1 つにまとめ、移動・回転（任意角度）・ミラー・裏返し・複製を一括で行える。段ごと、またはプレート 1 枚だけを上下の段へ移すと Z の高さは自動で計算される。レイヤーはツリー表示、切断後に複数の部品に分かれた場合は自動でまとめる
- プレートの色：プレート 1 枚またはアセンブリ全体に 8 色から設定でき、2D と 3D に反映。切断後の部品を見分けやすい（STL には影響しない）
- 加工を他のプレートへコピー：レイヤー一覧またはキャンバスでカット線・穴・開口を選び、対象プレートに重ねるとプレビュー、クリックで適用。標準では同じ位置に入るため、重ねたプレートは回転や裏返しがあっても揃う。配置できない項目は理由を示して省く。カット線は残す側を反対にでき、適用の前後どちらでも切り替えられる
- ローラー試着：Ø8/9/12/13/17/19 ローラーをネジ穴に置いて試着、105×165 規定枠を超える場合や互いに重なる場合は警告（試着用で、切断と STL には含まれません）
- 定規測定：3 点で長さと角度を測定（穴中心／板の角／板中心にスナップ）、複数測定リスト
- シャーシ参照：シャーシの JSON または STEP モデルを読み込み、外形・タイヤ・穴位置をキャンバスに重ねて確認できる。プレートの穴と定規はシャーシの穴にスナップする。データはブラウザーにのみ保存され、プロジェクトファイルや STL には書き込まれない
- Three.js による 3D プレビュー（実際の板厚で押し出し、穴とスロットをくり抜き）。プレート・アセンブリ・STEP のシャーシを 3D 上で選び、移動・回転できる。右上の座標軸ギズモ（Blender 風）で正面・背面・左側・右側・上面・下面の 6 つの正投影を切り替え、ドラッグで視点を回転できる
- STEP シャーシの平面切断：水平・前後・左右の 3 種類で、斜めの切断も可能。2D の外形と穴位置も更新され、元のモデルは残る
- binary STL（mm）の出力：出力ウィンドウでアセンブリやプレートを選択。1 点なら STL、複数なら ZIP で保存。厚さはプレートの板厚のまま、または 2–5 mm を指定
- 多言語インターフェース。初回はブラウザーの言語に合わせて表示（繁體中文 / English / 日本語、他の言語も追加可能なアーキテクチャ。下記「インターフェース言語の追加」を参照）
- 複数治具セットの管理と一括 ZIP 出力（アセンブリは相対位置を保持し、それぞれ 1 フォルダー）、.jig.json プロジェクトファイル、6 種のカラーテーマ
- 設計はブラウザに自動で一時保存され、再読み込み後に復元（1 件のみ。長期保存はプロジェクトファイルで）
- ショートカット：Ctrl／⌘+S でプロジェクトを保存、Ctrl／⌘+Z で元に戻す、Ctrl／⌘+Shift+Z でやり直す。「移動」ツールでは矢印キーで 0.5 mm ずつ微調整
- 初回アクセス時に免責事項を読み、「個人・非商用の利用に限る」への同意にチェックが必要（条件改定時は再確認）

次の段階：固定 PIN、固定穴、固定部品の追加。

## データ

`data/plates.json`：28 種のプレートの外形ポリゴン、穴（`[x, y, r]`、多くは Ø2 mm）、長穴と寸法。単位は mm、座標は原点中心に正規化済み。`tools/` は DXF の解析と正規化スクリプトです。

`data/plates.json` が唯一の正本で、アプリが読み込む `js/data/plates.js` はそこから生成されます。JSON を編集したら `python3 tools/build_plates.py` を実行してください（フィールドと id の重複を検証します）。プレート id はプロジェクトファイルから参照されるため、番号を振り直さないでください。

本ツールにシャーシのデータは含まれない。利用する権利のあるファイルを読み込むこと。シャーシ JSON の必須項目は `{units:"mm", outline:[[x,y]…], holes:[[x,y]…]}`、任意項目は `id`, `holeRadius`, `slots`, `slotDrawnRadius`, `wheelbase`, `tires`, `source`。原点はシャーシ中心、前方が +y。形式の詳細とダウンロードできるサンプルは、アプリ左側の「シャーシ」タブにある「JSON 形式の説明」を参照。

STEP ファイル（`.step`／`.stp`、ソリッドモデル）は、上から見た外形、直径 1～4 mm の垂直なネジ穴、長穴、ホイールベースに変換される。外形の誤差は約 0.1 mm で、タイヤは変換されない。どちらが前かはファイルに書かれていないため、向きが違う場合は「90° 回転」「裏返す」で調整する。3D 表示ではシャーシのモデルを表示し、表示の切り替え、移動、回転、最大 8 枚の平面による切断ができる。変換はブラウザー内で行われ、ファイルはアップロードされない。

## プロジェクト構成

```
index.html          エントリーページ（レイアウト骨格、静的テキストは data-i18n でマーク）
server.py           ローカルテスト用サーバー（Python 標準ライブラリ、依存パッケージ不要）
requirements.txt    サードパーティ依存なし（pip install は no-op）
assets/             App icon（icon.svg 原本；PNG は tools/make_icons.py で生成）
css/themes.css      カラーテーマ変数（霧藍灰デフォルト、深林墨綠、暮紫灰、暖灰紙面、霧白青灰、黑橘經典）
css/app.css         レイアウトとコンポーネントのスタイル
js/app.js           エントリーポイント：テーマ切替、ショートカット、初期化
js/layout.js        レイアウト：タブ、ポップアップメニュー、パネル下部のボタン、スマートフォンの下部バー
js/state.js         共通状態 S、幾何ヘルパー、元に戻す/やり直す、プレートインスタンス
js/canvas2d.js      プレートライブラリ、2D キャンバス、ポインター操作、選択パネル
js/objects.js       アセンブリ：グループ化、一括変換、レイヤーツリー
js/plate-colors.js  プレートの色：色見本とレイヤー一覧の色ドット
js/plate-items.js   加工項目（カット線/穴/開口）：レイヤー一覧、選択、他のプレートへのコピー
js/guide-lines.js   補助線による治具設計（切断ツール、穴の削除、基準線、設計プレビュー）
js/fit-tools.js     ローラー試着（ネジ穴に置いて試着）、定規測定（長さ/角度）
js/chassis.js       シャーシ参照レイヤー：JSON 読み込み、描画、穴へのスナップ
js/chassis-step.js  STEP モデルからシャーシデータへの変換：解析、上面の外形、穴位置、ホイールベース
js/chassis-mesh.js  シャーシの 3D モデル：STEP の面の三角形化と保存
js/chassis-cut.js   シャーシの平面切断：メッシュと上面の外形
js/chassis-format.js  シャーシ JSON 形式の説明ダイアログ：座標図、項目表、サンプル
js/slots.js         スプリングスロット、多角形くり抜き、穴あけ、面取り注記
js/jig-set.js       複数治具セットの管理、一括 ZIP 出力
js/geometry.js      多角形の交差/重なり幾何
js/curves.js        補助線の曲線幾何（ベジェ、円弧、角丸）
js/exporters.js     STL 立体の生成と検査、.jig.json プロジェクトファイル
js/draft.js         設計をブラウザに一時保存し、次に開いたときに復元
js/stl-export.js    STL 出力ウィンドウ：アセンブリとプレートの選択、厚さ、ZIP
js/move3d.js        3D 表示での選択・移動・回転とシャーシ切断パネル
js/gizmo.js         3D 表示の座標軸ギズモ
js/view3d.js        Three.js 3D プレビュー（CDN 読み込み）
js/i18n.js          i18n runtime：t(key, params)、setLocale、data-i18n 適用
js/disclaimer.js    免責事項ダイアログと初回アクセス時の同意ダイアログ（非商用利用）
js/about.js         「Open Jig Studio について」ダイアログ：バージョン、GitHub リンク、作者と連絡先
js/version.js       現在のバージョン（Git タグ、tools/set_version.py が書き込み）
js/locales/         言語ファイル：zh-TW.js、en.js、ja.js と index.js registry
js/data/plates.js   28 種のプレートデータ（tools/build_plates.py が data/plates.json から生成、直接編集しない）
tools/build_plates.py       data/plates.json → js/data/plates.js
tools/build_single_file.py  単一ファイル dist/index.html へのパッケージ
tools/build_site.py         Cloudflare デプロイ用 public/ の作成（許可リスト方式でコピー）
tools/set_version.py        リリース前にバージョン（js/version.js）を書き込み、dist/ を再作成
tools/deploy_if_tagged.sh   公式サイトの Workers Builds 用デプロイコマンド（v* タグ付きで、タグが js/version.js と一致する commit のみデプロイ）
tools/check.py              プッシュ前チェック（JS 構文、言語キー、プレート同期、バンドル、dist の鮮度）
wrangler.jsonc      Cloudflare Workers Static Assets 設定
docs/images/        README 用スクリーンショット（言語別）
README.md           繁體中文 README
README_EN.md        English README
README_JA.md        日本語 README（本ファイル）
```

## インターフェース言語の追加

ユーザーに見える文字列はすべて `js/locales/` に抽出されています。新しい言語（例：日本語）の追加は 2 ステップだけです。

1. `js/locales/zh-TW.js` を `js/locales/ja.js` にコピーし、各 value を翻訳します。key と `{0}`、`{1}` プレースホルダーはそのまま保持してください。
2. `js/locales/index.js` でそのファイルを import し、`LOCALES` 配列に `{ code: 'ja', label: '日本語', htmlLang: 'ja', messages: ja }` を 1 件追加します。

上部バー「⋯」メニューの言語一覧と免責事項タブは registry から自動生成されるため、他のコードを変更する必要はありません。不足している key は繁體中文、次に key 自体へフォールバックします。key の命名規則：`<モジュール>.<連番>`（例：`guide.041`）または意味のある key（例：`theme.slate`、`group.front`）。動的文字列は `t('key', {0: 値})` で補間し、静的 HTML は `data-i18n="key"` / `data-i18n-attr="title:key"` でマークします。ドキュメントの言語も同様に、`README_JA.md` を追加して各 README 上部の言語リンクに加えてください。

## ローカルテスト

プロジェクトには Python web server が同梱されており、標準ライブラリのみを使用します。依存パッケージのインストールは不要です（Python 3 で動作）。

```bash
pip install -r requirements.txt   # サードパーティ依存なし。このステップは no-op で、省略可能
python3 server.py                 # 起動してブラウザを自動で開く
```

`http://localhost:8000` を開くとモジュール版をテストできます。その他のオプション：`python3 server.py --port 5173`（ポート指定）、`--no-open`（ブラウザを自動で開かない）、`--host 0.0.0.0`（LAN 内デバイスから接続）。停止は Ctrl+C。開発時はレスポンスに no-cache ヘッダーが付くため、再読み込みで最新版が表示されます。

## デプロイ方法

Open Jig Studio は純粋な静的ウェブページです（バックエンドなし、ビルドツールチェーンなし）。ソースはネイティブ ES modules です。注意：モジュール版は `index.html` をダブルクリックしても開けません（ブラウザが `file://` のモジュール読み込みを CORS でブロックします）。ローカルサーバーまたは静的ホスティングが必要です。ダブルクリックで開きたい場合は、パッケージ済みの単一ファイル版（方法 1）を使ってください。

**方法 1：単一ファイル版をダブルクリック（最も簡単）**
`python3 tools/build_single_file.py` を実行して `dist/index.html` を生成し（CSS と JS はすべて埋め込み、言語ファイルも含む）、そのファイルをブラウザで開きます。3D プレビューと STL 出力には WebGL とネットワーク接続が必要です（Three.js は CDN から読み込み）。CDN に接続できない場合は通知が表示され、他の機能には影響しません。

**方法 2：ローカルサーバー（モジュール版、開発に推奨）**
リポジトリのディレクトリで `python3 server.py` を実行します（プロジェクト同梱、標準ライブラリのみでインストール不要）。ブラウザが自動で `http://localhost:8000` を開きます。詳しくは上記「ローカルテスト」を参照してください。

**方法 3：GitHub Pages**
リポジトリ → Settings → Pages → Source に `main` ブランチのルートを選択して保存し、デプロイ完了を待つと `https://<アカウント>.github.io/<repo>/` で開けます。公開リポジトリでは GitHub Pages を無料で使えます。リポジトリのルート全体がサイトとして公開される点に注意してください。

**方法 4：Cloudflare（Workers Static Assets）**
`python3 tools/build_site.py` を実行すると、実行に必要な `index.html`、`css/`、`js/`、`assets/` だけが `public/` にコピーされます（`tools/`、`docs/` などはサイトにデプロイされません）。その後 `npx wrangler deploy` を実行します（設定は `wrangler.jsonc`）。自分用のコピーをデプロイする場合は、先に `routes` と `workers_dev` を削除する（`*.workers.dev` のアドレスになります）か、`pattern` を自分のドメインに変更してください。GitHub 連携の自動デプロイ（Workers Builds）では、build command に `python3 tools/build_site.py`、deploy command に `npx wrangler deploy` を指定します。

**方法 5：その他の静的ホスティング**
`python3 tools/build_site.py` で作成した `public/`（またはパッケージ済みの `dist/index.html`）を Netlify、Vercel などにアップロードします。

**プッシュ前チェック**：`python3 tools/check.py`（構文チェックに Node.js が必要）。JS/CSS/HTML を変更したら、先に `python3 tools/build_single_file.py` で `dist/` を更新してください。

> ℹ️ ライセンス：本ソフトウェアは GPL-3.0 でライセンスされています（[LICENSE](LICENSE) を参照）。プレートデータは原作者 [@gomiaru](https://x.com/gomiaru) の許可を得て収録・公開再配布しています（下記免責事項を参照）。

## 免責事項

本ツールは非公式の個人ツールであり、TAMIYA とは関係がなく、TAMIYA による承認や許可を受けたものではありません。カーボンプレートの設計と商標は TAMIYA に帰属します。

本ソフトウェアは GNU General Public License v3.0（GPL-3.0）でライセンスされています。詳しくは [LICENSE](LICENSE) をご覧ください。プレート形状データは、X ユーザー [@gomiaru](https://x.com/gomiaru) が公開共有した DXF ファイルを解析・再構成したもので、原作者の許可を得て収録・公開再配布しています。TAMIYA または他の権利者から異議が申し立てられた場合、要請に応じて DXF 関連データを削除する場合があります。元の DXF にはテキストラベルがなく、作者はデータに誤りがある可能性を注意しています。実際に切断する前に、穴位置と寸法を必ず実測してください。

本ツールは個人の非商業利用のみを目的としています。ユーザーは切断と 3D プリント作業の安全性を自ら評価し、結果に責任を負います。作者は、データの誤差や本ツールの使用によって生じた損失について責任を負いません。本ツールの出力を純正メーカー製品と偽って販売しないでください。
