# avatar-plaza

2Dオンライン広場。人×動物・恐竜・食べ物のデフォルメキャラ（マスコット風アバター）が集まる、小さな交流スペース。

## 技術構成
- web: Next.js 16 + React 19 + TypeScript（`web/`）
- api: Go 標準ライブラリ + golang.org/x/net/websocket（`api/`）
- db: PostgreSQL 16
- ローカル開発: Docker Compose

各技術の位置づけの比較と、採用しなかった選択肢の整理は [docs/tech-selection.md](docs/tech-selection.md) にあります（後付けの整理で、選んだ理由は作者の記入欄に分けてあります）。

```
ブラウザ ──> web (localhost:3000) ──> api (localhost:8080)    db (PostgreSQL)
   │         Next.js                  Go /healthz, /ws        compose 内部のみ
   └───────── WebSocket /ws ─────────────┘
```

- web はサーバー側から api の `/healthz` を呼び、結果をトップページに表示します。
- 広場は http://localhost:3000/plaza です。クリック／タップした場所へ、自分のアバターが移動します（矢印キーも可）。同じ広場にいる人のアバターも、WebSocket でリアルタイムに表示されます（通信形式: docs/presence-protocol.md）。
- 広場の下の入力欄から発言すると、アバターの頭の上に吹き出しが出ます（チャットの仕様: docs/presence-protocol.md）。
- サンプルキャラは http://localhost:3000/avatars で確認できます（パーツの追加・差し替え: docs/avatar-parts.md）。

## 現状の範囲

実装済み（コードとテストで確認できるもの）:
- 広場の表示と、クリック／タップ・矢印キーでの移動（`web/app/plaza/`、`web/lib/plaza/movement.ts`）
- WebSocket による入退室と位置の同期（`api/hub.go`、`api/presence.go`、`web/lib/plaza/presence*.ts`）
- チャット吹き出し（`web/app/plaza/chat-bubble.tsx`、`web/lib/plaza/chat.ts`）
- SVG パーツ合成のサンプルキャラ3種（人×猫・人×恐竜・人×ケーキ。`web/lib/avatar/`）

未実装・未確定（現時点では動きません。実装の約束でもありません）:
- キャラの最終的な見た目: 未確定です。いまのサンプルキャラは仮で、差し替えられる構造にしてあります。広場での見た目は参加IDから自動で決まり、選ぶ画面はありません（`web/lib/plaza/appearance.ts`）。
- 認証・ユーザー登録: ありません。参加者は入室ごとに番号が振られる匿名の「ゲスト」で、つなぎ直すと番号が変わります。
- db への接続: db は起動のみで、api からは使っていません。発言や位置は保存しません。
- デプロイ・公開URL: リポジトリにデプロイ設定はありません。動かせるのはローカル（下記）だけです。

## 起動手順（Docker Compose）

必要なもの: Docker（Docker Compose v2）

```sh
cp .env.example .env    # 初回のみ。必要に応じて値を変更
docker compose up --build
```

- web: http://localhost:3000 （「api: 接続OK」と表示されれば疎通しています）
- api: http://localhost:8080/healthz （`{"status":"ok"}`）

起動順は healthcheck により db → api → web です。

停止は `docker compose down` です。db のデータは名前付きボリューム `db-data` に残ります。

`.env` の `POSTGRES_*` は db の初回作成時にだけ反映されます。作成後に変える場合は `docker compose down -v` で作り直してください（**db のデータは消えます**）。

## ローカル開発（Docker なし）

必要なもの: Go 1.25 以上、Node.js 22.18 以上

```sh
# ターミナル1: api（ポートは PORT で変更可。既定 8080）
cd api
go run .

# ターミナル2: web
cd web
npm ci
npm run dev
```

api の URL を変える場合は、web 側で `API_URL` を指定します（既定 `http://localhost:8080`）。

WebSocket はブラウザから api へ直接つなぎます。web や api の URL を変える場合は、次の2つも合わせます。

- web: `NEXT_PUBLIC_WS_URL`（既定 `ws://localhost:8080/ws`。ビルド時に埋め込まれるので、変えたら再ビルドが必要）
- api: `ALLOWED_ORIGINS`（接続を許すページの Origin。カンマ区切り。既定 `http://localhost:3000,http://127.0.0.1:3000`）

### チェック

```sh
# web/
npx tsc --noEmit && npm run lint && npm test && npm run build

# api/
go vet ./... && go test ./... && go build -o bin/api .
```

CI（`.github/workflows/ci.yml`）では、これに加えて compose の設定検証と、3サービスの起動・疎通確認を行います。

- テストの置き場所: web は `web/lib/**/*.test.ts`（Node 標準の `node --test`）、api は `api/*_test.go`。
- lint は web の `npm run lint`（ESLint、警告0件で通す設定）と api の `go vet ./...`。
- CI は main への push と pull request で動き、web・api・compose の3ジョブを実行します。結果は GitHub の Actions タブで確認できます。
- 実行結果の数値はこのREADMEには載せていません。上のコマンドで再現してください。

## 開発の進め方と証跡の辿り方
- 計画（フェーズと完了条件）: docs/DEVELOPMENT_PLAN.md
- タスク: GitHub Issues（1 Issue = 1 PR）。変更の内容は各 PR に残ります。
- こだわりメモ（PRごとの設計判断と30秒説明）: docs/craft-notes.md
- 設計の決めた理由: docs/avatar-parts.md（アバター）、docs/presence-protocol.md（通信形式）
- 秘密情報: `.env` は `.gitignore` 済みで、コミットするのは仮値の `.env.example` だけです。
