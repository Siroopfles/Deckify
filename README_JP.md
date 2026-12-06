<p align="center">
  <img src="assets/logo.png" width="128" alt="Deckify Logo">
</p>

<h1 align="center">Deckify <code>v0.8.0-beta.3</code></h1>

<p align="center">Steam Deck / SteamOS 向けの Spotify 音楽マネージャープラグイン。<a href="https://github.com/SteamDeckHomebrew/decky-loader">Decky Loader</a> 上で動作します。</p>

<p align="center"><a href="README.md">English</a> | <a href="README_ZH.md">中文</a> | 日本語</p>

## 機能

- **100% ネイティブ SteamOS UI & CSS Loader テーマ対応** — `@decky/ui` によるネイティブ構築、`--deckify-*` セマンティック CSS トークン、CSS Loader 互換性、WCAG 準拠のアルバムアート動的アクセント、ゲームパッド・タッチ・マウス操作に対応
- **60fps 仮想スクロールナビゲーション** — `@tanstack/react-virtual` による高速な仮想リスト、D-Pad フォーカスピン留め、L2/R2 トリガージャンプ、タブ遅延マウントに対応
- **9言語 UI ローカライズ** — `useTranslation()` により SteamOS 言語自動検出および手動切り替え（英語、オランダ語、ドイツ語、フランス語、スペイン語、日本語、簡体字中国語、韓国語、ポルトガル語）に対応
- **フルスクリーンモーダル** — サイドバーナビゲーション（再生中、プレイリスト、お気に入り、最近再生、アーティスト、アルバム、ポッドキャスト、検索、キュー、設定）と `ActionLegendBar` 操作ヒント
- **コンパクトなクイックアクセスパネル** — Decky の QAM パネルから再生操作、シークバー、音量、デバイス切り替えを素早く操作
- **マルチソース同期歌詞** — 5段階フォールバック（Spotify CDP, LRCLIB, NetEase, Musixmatch, Lyrics.ovh）によるリアルタイムスクロール＆クリックシーク対応歌詞
- **ゲーム内オーバーレイ & ショートカット** — クラッシュ分離されたフローティング HUD（`pointer-events: none`）と `STEAM + D-Pad` ショートカット
- **高度なオーディオ & ゲームダッキング** — PipeWire 出力先選択、EQ プリセット（Flat, Bass Boost, Vocal, Gaming）、ビットパーフェクト 44.1/48kHz、ゲーム別自動ダッキング
- **Spotify Connect & ヘッドレスクライアント** — 内蔵 `librespot` デーモンまたはヘッドレス公式クライアントによるシームレスな再生
- **OAuth (PKCE)** — QR コードによる安全な Spotify ログイン、外部サーバー不要

## スクリーンショット

| クイックアクセスパネル | 再生コントロール |
|:--:|:--:|
| ![Plugin Panel](assets/deckyInit.jpg) | ![Now Playing](assets/deckypanel.jpg) |

| QR コードログイン | ダッシュボードライブラリ |
|:--:|:--:|
| ![QR Login](assets/deckyQRcode.jpg) | ![Library](assets/dashboard-library.jpg) |

| Web ダッシュボード |
|:--:|
| ![Dashboard](assets/dashboard.jpg) |

## インストール / 更新

SteamOS 3.5+ に [Decky Loader](https://github.com/SteamDeckHomebrew/decky-loader) がインストールされていること、および Spotify Premium アカウント（Spotify Connect エンジンに必須）が必要です。

```bash
curl -fsSL https://raw.githubusercontent.com/Siroopfles/Deckify/main/install.sh | sh
```

同じコマンドで既存のインストールを[最新リリース](https://github.com/Siroopfles/Deckify/releases/latest)に更新できます。設定とログイン情報は保持されます。

## アンインストール

再インストール用に設定とデータを保持してプラグインを削除します：

```bash
curl -fsSL https://raw.githubusercontent.com/Siroopfles/Deckify/main/uninstall.sh | sh
```

ログイン情報、設定、キャッシュ、証明書、ログ（旧バージョンの保存先を含む）も削除する場合は、`--purge` を追加してください：

```bash
curl -fsSL https://raw.githubusercontent.com/Siroopfles/Deckify/main/uninstall.sh | sh -s -- --purge
```

プラグインを削除済みの場合も、`--purge` でローカルの Deckify データを削除できます。どちらのモードも、アンインストール時に Decky Loader を一時停止して再起動します。

## デバイス名

Deckify の **Settings → Device name** に Spotify Connect の表示名を入力し、**Save** を選択してください。Spotify Connect サービスが実行中の場合は、**Restart Now** で変更を適用します。空欄で保存すると、システムのホスト名を使用します。

## Spotify アカウント設定

各ユーザーは [developer.spotify.com](https://developer.spotify.com) で Spotify App を登録する必要があります：

1. 以下の設定で新しいアプリを作成：
   - **App name:** `Deckify`
   - **App description:** `Deckify`
   - **Redirect URI:** Deckify の Spotify ログイン画面に表示される URI をそのまま登録してください（ホスト名が小文字の `steamdeck` なら `https://steamdeck.local:39281/callback`）
   - **Web API** にチェック

   ![Create App](assets/createApp.png)

2. **Client ID** をコピーし、プラグインの Spotify ログインフローで入力
3. QR コードをスキャンする際、ブラウザが証明書のセキュリティ警告を表示する場合があります。これは正常です（ローカル HTTPS の自己署名証明書）。そのまま続行してください。
4. Redirect URI はホスト名の大文字・小文字も含めて完全に一致する必要があります。ホスト名を変更していない場合も、ログイン画面に表示される URI を使用してください。

## 開発

### 前提条件

- Node.js 20.19+（20.x、CI と同じ）、22.13+（22.x）、または 24+
- pnpm v9
- Python 3.11+（バックエンドテスト用）

### ビルド

```bash
pnpm i
pnpm run build    # ネイティブプラグインバンドルをビルド (dist/index.js)
```

### チェック

```bash
python3 -m unittest discover -s tests -v
pnpm run typecheck
pnpm run lint
pnpm test
pnpm run check:bundle
pnpm run check:docs
```

アンインストールのテストでは特権コマンドをモック化しているため、インストール済みのプラグインやデータは削除されません。

### Steam Deck へのデプロイ

```bash
./deploy.sh               # .vscode/settings.json のデフォルト設定を使用
./deploy.sh --build        # デプロイ前にビルド
./deploy.sh deck@10.0.0.5  # デプロイ先を指定
```

## 謝辞

- [librespot](https://github.com/librespot-org/librespot) (MIT) — オープンソース Spotify クライアントライブラリ
- [Decky Loader](https://github.com/SteamDeckHomebrew/decky-loader) — Steam Deck プラグインフレームワーク
- [@decky/ui](https://github.com/SteamDeckHomebrew/decky-frontend-lib) — Steam ネイティブ React コンポーネント

## ライセンス

GPL-3.0
