<p align="center">
  <img src="assets/logo.png" width="128" alt="Deckify Logo">
</p>

<h1 align="center">Deckify <code>v0.8.0-beta.5</code></h1>

<p align="center">Steam Deck / SteamOS 上的 Spotify 音乐管理插件，基于 <a href="https://github.com/SteamDeckHomebrew/decky-loader">Decky Loader</a> 构建。</p>

<p align="center"><a href="README.md">English</a> | 中文 | <a href="README_JP.md">日本語</a></p>

## 功能

- **100% 原生 SteamOS UI 与 CSS Loader 主题适配** — 基于 `@decky/ui` 与 `--deckify-*` 语义化 CSS 变量构建，兼容 CSS Loader 主题、支持 WCAG 对比度约束的专辑封面动态强调色，以及手柄、触控与键鼠完整操作
- **60fps 虚拟化列表导航** — 由 `@tanstack/react-virtual` 驱动的虚拟列表，支持十字键焦点锁定、L2/R2 快速跳转及标签页延迟挂载
- **9 种语言界面本地化** — 内置 `useTranslation()` 多语言支持，自动识别 SteamOS 语言并可手动切换（English、Nederlands、Deutsch、Français、Español、日本語、简体中文、한국어、Português (Brasil)）
- **全屏扩展弹窗** — 侧边栏导航（正在播放、歌单、喜欢的音乐、最近播放、艺人、专辑、播客、搜索、播放队列、设置）与 `ActionLegendBar` 按键提示
- **紧凑快捷访问面板** — 在 Decky QAM 面板中提供快捷控制、进度条、音量与设备切换
- **多源同步歌词** — 5 级歌词源（Spotify CDP、LRCLIB、网易云音乐、Musixmatch、Lyrics.ovh）驱动的实时滚动与点击跳转歌词
- **游戏内悬浮窗与手柄组合键** — 崩溃隔离的悬浮 HUD（`pointer-events: none`），支持自定义角落位置与 `STEAM + 十字键` 快捷键
- **高级音频与游戏自动闪避** — PipeWire 输出设备选择、均衡器预设（Flat、Bass Boost、Vocal、Gaming）、44.1/48kHz 源码输出及按游戏自动降音配置
- **Spotify Connect 与无头客户端** — 通过内置 `librespot` 守护进程或官方无头客户端实现无缝播放
- **OAuth (PKCE)** — 通过二维码安全登录 Spotify，无需外部服务器

## 截图

| 快捷访问面板 | 播放控制 |
|:--:|:--:|
| ![Plugin Panel](assets/deckyInit.jpg) | ![Now Playing](assets/deckypanel.jpg) |

| 二维码登录 | 仪表盘曲库 |
|:--:|:--:|
| ![QR Login](assets/deckyQRcode.jpg) | ![Library](assets/dashboard-library.jpg) |

| Web 仪表盘 |
|:--:|
| ![Dashboard](assets/dashboard.jpg) |

## 安装 / 更新

需要在 SteamOS 3.5+ 上预先安装 [Decky Loader](https://github.com/SteamDeckHomebrew/decky-loader)，并拥有 Spotify Premium 账户（Spotify Connect 引擎必需）。

```bash
curl -fsSL https://raw.githubusercontent.com/Siroopfles/Deckify/main/install.sh | sh
```

同一命令也可将现有安装更新至[最新发布版本](https://github.com/Siroopfles/Deckify/releases/latest)，并保留配置和登录信息。

## 卸载

移除插件并保留配置和数据，方便重新安装：

```bash
curl -fsSL https://raw.githubusercontent.com/Siroopfles/Deckify/main/uninstall.sh | sh
```

如需同时删除登录信息、配置、缓存、证书和日志（含旧版存储位置），可选择添加 `--purge`：

```bash
curl -fsSL https://raw.githubusercontent.com/Siroopfles/Deckify/main/uninstall.sh | sh -s -- --purge
```

插件已移除后，仍可使用 `--purge` 清理本机 Deckify 数据。两种卸载模式执行时都会短暂停止并重新启动 Decky Loader。

## 设备名称

在 Deckify 的 **Settings → Device name** 中填写 Spotify Connect 显示名称，点击 **Save** 保存。如果 Spotify Connect 服务正在运行，点击 **Restart Now** 应用更改。留空并保存则使用系统主机名。

## Spotify 账户设置

每位用户需要在 [developer.spotify.com](https://developer.spotify.com) 注册一个 Spotify App：

1. 创建新应用，填写以下信息：
   - **App name:** `Deckify`
   - **App description:** `Deckify`
   - **Redirect URI：**复制 Deckify Spotify 登录页面显示的完整地址（主机名为小写 `steamdeck` 时，地址为 `https://steamdeck.local:39281/callback`）
   - 勾选 **Web API**

   ![Create App](assets/createApp.png)

2. 复制 **Client ID**，在插件的 Spotify 登录流程中输入
3. 扫描二维码时，浏览器可能会显示证书安全警告——这是正常现象（本地 HTTPS 使用自签名证书），点击继续访问即可
4. Redirect URI 必须完全一致，包括主机名大小写。即使你没有修改主机名，也请以登录页面显示的地址为准。

## 开发

### 环境要求

- Node.js 20.19+（20.x，与 CI 一致）、22.13+（22.x）或 24+
- pnpm v9
- Python 3.11+，用于运行后端测试

### 构建

```bash
pnpm i
pnpm run build    # 构建原生插件包 (dist/index.js)
```

### 检查

```bash
python3 -m unittest discover -s tests -v
pnpm run typecheck
pnpm run lint
pnpm test
pnpm run check:bundle
pnpm run check:docs
```

卸载测试使用模拟的特权命令，不会删除已安装的插件或其数据。

### 部署到 Steam Deck

```bash
./deploy.sh               # 使用 .vscode/settings.json 默认配置
./deploy.sh --build        # 部署前先构建
./deploy.sh deck@10.0.0.5  # 指定目标地址
```

## 致谢

- [librespot](https://github.com/librespot-org/librespot) (MIT) — 开源 Spotify 客户端库
- [Decky Loader](https://github.com/SteamDeckHomebrew/decky-loader) — Steam Deck 插件框架
- [@decky/ui](https://github.com/SteamDeckHomebrew/decky-frontend-lib) — Steam 原生 React 组件库

## 许可证

GPL-3.0
