# avatar-plaza

2Dオンライン広場。人×動物・恐竜・食べ物のデフォルメキャラ（マスコット風アバター）が集まる、小さな交流スペース。

## 技術構成
- web: Next.js 16 + React 19 + TypeScript（`web/`）
- api: Go 標準ライブラリ + golang.org/x/net/websocket（`api/`）
- db: PostgreSQL 16
- ローカル開発: Docker Compose

```
ブラウザ ──> web (localhost:3000) ──> api (localhost:8080)    db (PostgreSQL)
   │         Next.js                  Go /healthz, /ws        compose 内部のみ
   └───────── WebSocket /ws ─────────────┘
```

- web はサーバー側から api の `/healthz` を呼び、結果をトップページに表示します。
- 広場は http://localhost:3000/plaza です。クリック／タップした場所へ、自分のアバターが移動します（矢印キーも可）。同じ広場にいる人のアバターも、WebSocket でリアルタイムに表示されます（通信形式: docs/presence-protocol.md）。
- サンプルキャラは http://localhost:3000/avatars で確認できます（パーツの追加・差し替え: docs/avatar-parts.md）。
- db は起動のみで、api からの接続はまだ実装していません。
- 起動順は healthcheck により db → api → web です。

## 起動手順（Docker Compose）

必要なもの: Docker（Docker Compose v2）

```sh
cp .env.example .env    # 初回のみ。必要に応じて値を変更
docker compose up --build
```

- web: http://localhost:3000 （「api: 接続OK」と表示されれば疎通しています）
- api: http://localhost:8080/healthz （`{"status":"ok"}`）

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

## 開発の進め方
- 計画: docs/DEVELOPMENT_PLAN.md
- タスク: GitHub Issues（1 Issue = 1 PR）
- こだわりメモ: docs/craft-notes.md
