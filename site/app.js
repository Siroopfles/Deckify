(function () {
  "use strict";

  var I18N = {
    en: {
      hero_desc: "A Spotify music manager for Steam Deck, built as a Decky Loader plugin.",
      features: "Features",
      feat_connect: "Steam Deck appears as a Spotify Connect device via librespot. Control it from any Spotify app.",
      feat_playback_t: "Playback Controls",
      feat_playback: "Play, pause, skip, previous, and volume \u2014 all from the Steam Deck Quick Access panel.",
      feat_device_t: "Device Management",
      feat_device: "View connected devices and transfer playback between them.",
      feat_dashboard_t: "Static Project Dashboard",
      feat_dashboard: "Build-time overview of project status, releases, changelog, documentation, and CI badges.",
      feat_oauth: "Secure Spotify login via QR code. No external server required.",
      feat_perf_t: "60fps Virtualized Lists",
      feat_perf: "Smooth @tanstack/react-virtual scrolling with D-pad focus pinning, L2/R2 trigger jumps, and deferred tab mounting.",
      feat_theme_t: "CSS Loader Theming",
      feat_theme: "Semantic --deckify-* tokens compatible with CSS Loader themes and optional WCAG-clamped album-art accents.",
      feat_i18n_t: "9-Language Localization",
      feat_i18n: "Auto-detected or manual UI translation across EN, NL, DE, FR, ES, JA, ZH-CN, KO, and PT-BR.",
      dashboard_title: "Project Dashboard",
      dashboard_desc: "Static build-time snapshot of Deckify status, releases, changelog, documentation, and CI badges. No runtime link to the plugin and no LAN web UI.",
      dash_version_lbl: "Version",
      dash_repo_lbl: "Repository",
      dash_stage_lbl: "Status",
      dash_updated_lbl: "Snapshot",
      dash_releases_title: "Latest Releases",
      dash_changelog_title: "Changelog Summary",
      dash_docs_title: "Documentation",
      dash_source_note: "Build-time data generated from repository metadata (dashboard-data.json). No runtime requests to api.github.com or Deckify plugin endpoints.",
      screenshots: "Screenshots",
      ss_panel: "Quick Access Panel",
      ss_playback: "Playback Controls",
      ss_qr: "QR Code Login",
      ss_library: "Dashboard Library",
      ss_dashboard: "Expanded Library View",
      install: "Install",
      install_desc: "One command, that\u2019s it.",
      uninstall_label: "Uninstall the plugin and keep its settings and data.",
      purge_label: "Optional: also delete local login credentials, settings, cache, certificates, and logs. Separate backups and Spotify account access are not removed.",
      copy: "Copy",
      copied: "Copied!",
      setup_title: "Spotify App Setup",
      setup_desc: "Each user needs their own Spotify App (takes ~2 minutes).",
      setup_appname: "App name",
      setup_step3: "When scanning the QR code, your browser may show a certificate warning \u2014 this is expected (self-signed cert). Proceed to continue."
    },
    zh: {
      hero_desc: "\u4e00\u6b3e\u4e3a Steam Deck \u6253\u9020\u7684 Spotify \u97f3\u4e50\u7ba1\u7406\u5668\uff0c\u57fa\u4e8e Decky Loader \u63d2\u4ef6\u6846\u67b6\u3002",
      features: "\u529f\u80fd\u7279\u6027",
      feat_connect: "Steam Deck \u5c06\u4f5c\u4e3a Spotify Connect \u8bbe\u5907\u51fa\u73b0\uff08\u901a\u8fc7 librespot\uff09\u3002\u53ef\u4ece\u4efb\u4f55 Spotify \u5ba2\u6237\u7aef\u63a7\u5236\u3002",
      feat_playback_t: "\u64ad\u653e\u63a7\u5236",
      feat_playback: "\u64ad\u653e\u3001\u6682\u505c\u3001\u4e0a\u4e00\u9996\u3001\u4e0b\u4e00\u9996\u3001\u97f3\u91cf\u8c03\u8282 \u2014\u2014 \u5168\u90e8\u5728 Quick Access \u9762\u677f\u5b8c\u6210\u3002",
      feat_device_t: "\u8bbe\u5907\u7ba1\u7406",
      feat_device: "\u67e5\u770b\u5df2\u8fde\u63a5\u7684\u8bbe\u5907\uff0c\u5728\u8bbe\u5907\u4e4b\u95f4\u5207\u6362\u64ad\u653e\u3002",
      feat_dashboard_t: "\u9759\u6001\u9879\u76ee\u4eea\u8868\u76d8",
      feat_dashboard: "\u6784\u5efa\u65f6\u751f\u6210\u7684\u9879\u76ee\u72b6\u6001\u3001\u53d1\u5e03\u3001\u66f4\u65b0\u65e5\u5fd7\u3001\u6587\u6863\u4e0e CI \u5fbd\u7ae0\u6982\u89c8\u3002",
      feat_oauth: "\u901a\u8fc7 QR \u7801\u5b89\u5168\u767b\u5f55 Spotify\u3002\u65e0\u9700\u5916\u90e8\u670d\u52a1\u5668\u3002",
      feat_perf_t: "60fps \u865a\u62df\u5316\u5217\u8868",
      feat_perf: "\u57fa\u4e8e @tanstack/react-virtual \u7684\u6d41\u7545\u6eda\u52a8\uff0c\u652f\u6301\u5341\u5b57\u952e\u7126\u70b9\u9501\u5b9a\u3001L2/R2 \u5feb\u901f\u8df3\u8f6c\u4e0e\u6807\u7b7e\u9875\u5ef6\u8fdf\u6302\u8f7d\u3002",
      feat_theme_t: "CSS Loader \u4e3b\u9898\u9002\u914d",
      feat_theme: "\u8bed\u4e49\u5316 --deckify-* \u53d8\u91cf\u517c\u5bb9 CSS Loader \u4e3b\u9898\uff0c\u5e76\u652f\u6301 WCAG \u5bf9\u6bd4\u5ea6\u7ea6\u675f\u7684\u4e13\u8f91\u5c01\u9762\u52a8\u6001\u5f3a\u8c03\u8272\u3002",
      feat_i18n_t: "9 \u79cd\u8bed\u8a00\u672c\u5730\u5316",
      feat_i18n: "\u81ea\u52a8\u8bc6\u522b SteamOS \u8bed\u8a00\u6216\u624b\u52a8\u5207\u6362 EN\u3001NL\u3001DE\u3001FR\u3001ES\u3001JA\u3001ZH-CN\u3001KO\u3001PT-BR\u3002",
      dashboard_title: "\u9879\u76ee\u4eea\u8868\u76d8",
      dashboard_desc: "\u6784\u5efa\u65f6\u751f\u6210\u7684\u9759\u6001\u5feb\u7167\uff0c\u5c55\u793a\u9879\u76ee\u72b6\u6001\u3001\u53d1\u5e03\u3001\u66f4\u65b0\u65e5\u5fd7\u3001\u6587\u6863\u548c CI \u5fbd\u7ae0\u3002\u65e0\u63d2\u4ef6\u8fd0\u884c\u65f6\u8fde\u63a5\uff0c\u65e0\u5c40\u57df\u7f51 Web \u63a7\u5236\u3002",
      dash_version_lbl: "\u7248\u672c",
      dash_repo_lbl: "\u4ed3\u5e93",
      dash_stage_lbl: "\u72b6\u6001",
      dash_updated_lbl: "\u5feb\u7167",
      dash_releases_title: "\u6700\u65b0\u53d1\u5e03",
      dash_changelog_title: "\u66f4\u65b0\u65e5\u5fd7\u6458\u8981",
      dash_docs_title: "\u6587\u6863",
      dash_source_note: "\u6784\u5efa\u65f6\u7531\u4ed3\u5e93\u5143\u6570\u636e\u751f\u6210\uff08dashboard-data.json\uff09\u3002\u4e0d\u5411 api.github.com \u6216 Deckify \u63d2\u4ef6\u53d1\u8d77\u8fd0\u884c\u65f6\u8bf7\u6c42\u3002",
      screenshots: "\u622a\u56fe",
      ss_panel: "Quick Access \u9762\u677f",
      ss_playback: "\u64ad\u653e\u63a7\u5236",
      ss_qr: "QR \u7801\u767b\u5f55",
      ss_library: "\u4eea\u8868\u76d8\u66f2\u5e93",
      ss_dashboard: "\u6269\u5c55\u66f2\u5e93\u89c6\u56fe",
      install: "\u5b89\u88c5",
      install_desc: "\u4e00\u884c\u547d\u4ee4\uff0c\u641e\u5b9a\u3002",
      uninstall_label: "\u5378\u8f7d\u63d2\u4ef6\uff0c\u4fdd\u7559\u914d\u7f6e\u548c\u6570\u636e\u3002",
      purge_label: "\u53ef\u9009\uff1a\u540c\u65f6\u5220\u9664\u672c\u673a\u767b\u5f55\u4fe1\u606f\u3001\u914d\u7f6e\u3001\u7f13\u5b58\u3001\u8bc1\u4e66\u548c\u65e5\u5fd7\uff0c\u4e0d\u5220\u9664\u53e6\u884c\u5236\u4f5c\u7684\u5907\u4efd\u6216\u64a4\u9500 Spotify \u8d26\u6237\u6388\u6743\u3002",
      copy: "\u590d\u5236",
      copied: "\u5df2\u590d\u5236\uff01",
      setup_title: "Spotify \u5e94\u7528\u914d\u7f6e",
      setup_desc: "\u6bcf\u4f4d\u7528\u6237\u9700\u8981\u521b\u5efa\u81ea\u5df1\u7684 Spotify App\uff08\u7ea6 2 \u5206\u949f\uff09\u3002",
      setup_appname: "\u5e94\u7528\u540d\u79f0",
      setup_step3: "\u626b\u63cf QR \u7801\u65f6\uff0c\u6d4f\u89c8\u5668\u53ef\u80fd\u663e\u793a\u8bc1\u4e66\u8b66\u544a \u2014\u2014 \u8fd9\u662f\u6b63\u5e38\u7684\uff08\u81ea\u7b7e\u540d\u8bc1\u4e66\uff09\u3002\u70b9\u51fb\u7ee7\u7eed\u5373\u53ef\u3002"
    },
    ja: {
      hero_desc: "Steam Deck \u5411\u3051 Spotify \u97f3\u697d\u30de\u30cd\u30fc\u30b8\u30e3\u30fc\u3002Decky Loader \u30d7\u30e9\u30b0\u30a4\u30f3\u3068\u3057\u3066\u52d5\u4f5c\u3057\u307e\u3059\u3002",
      features: "\u6a5f\u80fd",
      feat_connect: "Steam Deck \u304c librespot \u7d4c\u7531\u3067 Spotify Connect \u30c7\u30d0\u30a4\u30b9\u3068\u3057\u3066\u8868\u793a\u3055\u308c\u307e\u3059\u3002\u4efb\u610f\u306e Spotify \u30a2\u30d7\u30ea\u304b\u3089\u64cd\u4f5c\u3067\u304d\u307e\u3059\u3002",
      feat_playback_t: "\u518d\u751f\u30b3\u30f3\u30c8\u30ed\u30fc\u30eb",
      feat_playback: "\u518d\u751f\u30fb\u4e00\u6642\u505c\u6b62\u30fb\u30b9\u30ad\u30c3\u30d7\u30fb\u524d\u306e\u66f2\u30fb\u97f3\u91cf\u8abf\u6574 \u2014 \u3059\u3079\u3066 Quick Access \u30d1\u30cd\u30eb\u304b\u3089\u64cd\u4f5c\u3067\u304d\u307e\u3059\u3002",
      feat_device_t: "\u30c7\u30d0\u30a4\u30b9\u7ba1\u7406",
      feat_device: "\u63a5\u7d9a\u4e2d\u306e\u30c7\u30d0\u30a4\u30b9\u3092\u78ba\u8a8d\u3057\u3001\u30c7\u30d0\u30a4\u30b9\u9593\u3067\u518d\u751f\u3092\u5207\u308a\u66ff\u3048\u3089\u308c\u307e\u3059\u3002",
      feat_dashboard_t: "\u9759\u7684\u30d7\u30ed\u30b8\u30a7\u30af\u30c8\u30c0\u30c3\u30b7\u30e5\u30dc\u30fc\u30c9",
      feat_dashboard: "\u30d3\u30eb\u30c9\u6642\u306b\u751f\u6210\u3057\u305f\u72b6\u614b\u30fb\u30ea\u30ea\u30fc\u30b9\u30fb\u5909\u66f4\u5c65\u6b74\u30fb\u30c9\u30ad\u30e5\u30e1\u30f3\u30c8\u30fbCI \u30d0\u30c3\u30b8\u306e\u4e00\u89a7\u3002",
      feat_oauth: "QR \u30b3\u30fc\u30c9\u3067 Spotify \u306b\u5b89\u5168\u306b\u30ed\u30b0\u30a4\u30f3\u3002\u5916\u90e8\u30b5\u30fc\u30d0\u30fc\u4e0d\u8981\u3002",
      feat_perf_t: "60fps \u4eee\u60f3\u30b9\u30af\u30ed\u30fc\u30eb",
      feat_perf: "@tanstack/react-virtual \u306b\u3088\u308b\u9ad8\u901f\u30ea\u30b9\u30c8\u3001D-Pad \u30d5\u30a9\u30fc\u30ab\u30b9\u56fa\u5b9a\u3001L2/R2 \u30b8\u30e3\u30f3\u30d7\u3001\u30bf\u30d6\u9045\u5ef6\u30de\u30a6\u30f3\u30c8\u5bfe\u5fdc\u3002",
      feat_theme_t: "CSS Loader \u30c6\u30fc\u30de\u5bfe\u5fdc",
      feat_theme: "CSS Loader \u4e92\u63db\u306e --deckify-* \u30bb\u30de\u30f3\u30c6\u30a3\u30c3\u30af\u30c8\u30fc\u30af\u30f3\u3068 WCAG \u6e96\u62e0\u306e\u52d5\u7684\u30a2\u30af\u30bb\u30f3\u30c8\u3002",
      feat_i18n_t: "9\u8a00\u8a9e\u30ed\u30fc\u30ab\u30e9\u30a4\u30ba",
      feat_i18n: "SteamOS \u8a00\u8a9e\u81ea\u52d5\u691c\u51fa\u3068\u624b\u52d5\u5207\u66ff\uff08EN / NL / DE / FR / ES / JA / ZH-CN / KO / PT-BR\uff09\u3002",
      dashboard_title: "\u30d7\u30ed\u30b8\u30a7\u30af\u30c8\u30c0\u30c3\u30b7\u30e5\u30dc\u30fc\u30c9",
      dashboard_desc: "\u30d3\u30eb\u30c9\u6642\u306b\u751f\u6210\u3055\u308c\u305f\u9759\u7684\u30b9\u30ca\u30c3\u30d7\u30b7\u30e7\u30c3\u30c8\u3067\u3059\u3002\u30d7\u30e9\u30b0\u30a4\u30f3\u3068\u306e\u5b9f\u884c\u6642\u9023\u643a\u3084 LAN Web UI \u306f\u3042\u308a\u307e\u305b\u3093\u3002",
      dash_version_lbl: "\u30d0\u30fc\u30b8\u30e7\u30f3",
      dash_repo_lbl: "\u30ea\u30dd\u30b8\u30c8\u30ea",
      dash_stage_lbl: "\u30b9\u30c6\u30fc\u30bf\u30b9",
      dash_updated_lbl: "\u30b9\u30ca\u30c3\u30d7\u30b7\u30e7\u30c3\u30c8",
      dash_releases_title: "\u6700\u65b0\u30ea\u30ea\u30fc\u30b9",
      dash_changelog_title: "\u5909\u66f4\u5c65\u6b74\u30b5\u30de\u30ea\u30fc",
      dash_docs_title: "\u30c9\u30ad\u30e5\u30e1\u30f3\u30c8",
      dash_source_note: "\u30ea\u30dd\u30b8\u30c8\u30ea\u306e\u30e1\u30bf\u30c7\u30fc\u30bf\u304b\u3089\u30d3\u30eb\u30c9\u6642\u306b\u751f\u6210\uff08dashboard-data.json\uff09\u3002api.github.com \u3084\u30d7\u30e9\u30b0\u30a4\u30f3\u3078\u306e\u5b9f\u884c\u6642\u30ea\u30af\u30a8\u30b9\u30c8\u306f\u3042\u308a\u307e\u305b\u3093\u3002",
      screenshots: "\u30b9\u30af\u30ea\u30fc\u30f3\u30b7\u30e7\u30c3\u30c8",
      ss_panel: "Quick Access \u30d1\u30cd\u30eb",
      ss_playback: "\u518d\u751f\u30b3\u30f3\u30c8\u30ed\u30fc\u30eb",
      ss_qr: "QR \u30b3\u30fc\u30c9\u30ed\u30b0\u30a4\u30f3",
      ss_library: "\u30c0\u30c3\u30b7\u30e5\u30dc\u30fc\u30c9\u30e9\u30a4\u30d6\u30e9\u30ea",
      ss_dashboard: "\u62e1\u5f35\u30e9\u30a4\u30d6\u30e9\u30ea\u30d3\u30e5\u30fc",
      install: "\u30a4\u30f3\u30b9\u30c8\u30fc\u30eb",
      install_desc: "\u30b3\u30de\u30f3\u30c9\u4e00\u3064\u3067\u5b8c\u4e86\u3002",
      uninstall_label: "\u30d7\u30e9\u30b0\u30a4\u30f3\u3092\u524a\u9664\u3057\u3001\u8a2d\u5b9a\u3068\u30c7\u30fc\u30bf\u3092\u4fdd\u6301\u3057\u307e\u3059\u3002",
      purge_label: "\u4efb\u610f\uff1a\u30ed\u30fc\u30ab\u30eb\u306e\u30ed\u30b0\u30a4\u30f3\u60c5\u5831\u3001\u8a2d\u5b9a\u3001\u30ad\u30e3\u30c3\u30b7\u30e5\u3001\u8a3c\u660e\u66f8\u3001\u30ed\u30b0\u3082\u524a\u9664\u3057\u307e\u3059\u3002\u5225\u9014\u4f5c\u6210\u3057\u305f\u30d0\u30c3\u30af\u30a2\u30c3\u30d7\u3068 Spotify \u5074\u306e\u30a2\u30d7\u30ea\u8a8d\u53ef\u306f\u524a\u9664\u3057\u307e\u305b\u3093\u3002",
      copy: "\u30b3\u30d4\u30fc",
      copied: "\u30b3\u30d4\u30fc\u3057\u307e\u3057\u305f\uff01",
      setup_title: "Spotify \u30a2\u30d7\u30ea\u306e\u8a2d\u5b9a",
      setup_desc: "\u5404\u30e6\u30fc\u30b6\u30fc\u304c\u81ea\u5206\u306e Spotify App \u3092\u4f5c\u6210\u3059\u308b\u5fc5\u8981\u304c\u3042\u308a\u307e\u3059\uff08\u7d04 2 \u5206\uff09\u3002",
      setup_appname: "\u30a2\u30d7\u30ea\u540d",
      setup_step3: "QR \u30b3\u30fc\u30c9\u3092\u30b9\u30ad\u30e3\u30f3\u3059\u308b\u3068\u3001\u30d6\u30e9\u30a6\u30b6\u306b\u8a3c\u660e\u66f8\u306e\u8b66\u544a\u304c\u8868\u793a\u3055\u308c\u308b\u5834\u5408\u304c\u3042\u308a\u307e\u3059 \u2014 \u3053\u308c\u306f\u6b63\u5e38\u3067\u3059\uff08\u81ea\u5df1\u7f72\u540d\u8a3c\u660e\u66f8\uff09\u3002\u7d9a\u884c\u3057\u3066\u304f\u3060\u3055\u3044\u3002"
    }
  };

  // Rich i18n strings built safely with DOM nodes and textContent.
  var I18N_RICH = {
    en: {
      install_prereq: [
        "Requires ",
        { a: "Decky Loader", href: "https://decky.xyz" },
        " on SteamOS 3.5+ and a Spotify Premium account"
      ],
      setup_step1: [
        "Go to ",
        { a: "developer.spotify.com", href: "https://developer.spotify.com" },
        " and create a new app with:"
      ],
      setup_api: [
        "Check ",
        { strong: "Web API", cls: "text-strong" }
      ],
      setup_step2: [
        "Copy the ",
        { strong: "Client ID" },
        " and enter it in the plugin\u2019s Spotify Login flow"
      ],
      setup_step4: [
        "If you changed your Steam Deck\u2019s hostname, replace ",
        { code: "steamdeck", cls: "inline-code" },
        " in the redirect URI accordingly"
      ],
      setup_note: [
        { strong: "Note:" },
        " Spotify development mode limits each Client ID to 5 authorized users. You can add users in your app\u2019s dashboard."
      ]
    },
    zh: {
      install_prereq: [
        "\u9700\u8981\u5728 SteamOS 3.5+ \u4e0a\u5148\u5b89\u88c5 ",
        { a: "Decky Loader", href: "https://decky.xyz" },
        "\uff0c\u5e76\u62e5\u6709 Spotify Premium \u8d26\u6237"
      ],
      setup_step1: [
        "\u524d\u5f80 ",
        { a: "developer.spotify.com", href: "https://developer.spotify.com" },
        " \u521b\u5efa\u4e00\u4e2a\u65b0\u5e94\u7528\uff0c\u586b\u5199\u4ee5\u4e0b\u4fe1\u606f\uff1a"
      ],
      setup_api: [
        "\u52fe\u9009 ",
        { strong: "Web API", cls: "text-strong" }
      ],
      setup_step2: [
        "\u590d\u5236 ",
        { strong: "Client ID" },
        "\uff0c\u5728\u63d2\u4ef6\u7684 Spotify \u767b\u5f55\u6d41\u7a0b\u4e2d\u8f93\u5165"
      ],
      setup_step4: [
        "\u5982\u679c\u4f60\u4fee\u6539\u8fc7 Steam Deck \u7684\u4e3b\u673a\u540d\uff0c\u8bf7\u5c06\u91cd\u5b9a\u5411 URI \u4e2d\u7684 ",
        { code: "steamdeck", cls: "inline-code" },
        " \u66ff\u6362\u4e3a\u5bf9\u5e94\u7684\u4e3b\u673a\u540d"
      ],
      setup_note: [
        { strong: "\u6ce8\u610f\uff1a" },
        "Spotify \u5f00\u53d1\u8005\u6a21\u5f0f\u4e0b\u6bcf\u4e2a Client ID \u6700\u591a\u5141\u8bb8 5 \u4e2a\u6388\u6743\u7528\u6237\u3002\u53ef\u5728\u5e94\u7528\u540e\u53f0\u6dfb\u52a0\u7528\u6237\u3002"
      ]
    },
    ja: {
      install_prereq: [
        "SteamOS 3.5+ \u306b ",
        { a: "Decky Loader", href: "https://decky.xyz" },
        " \u3068 Spotify Premium \u30a2\u30ab\u30a6\u30f3\u30c8\u304c\u5fc5\u8981\u3067\u3059"
      ],
      setup_step1: [
        { a: "developer.spotify.com", href: "https://developer.spotify.com" },
        " \u3067\u65b0\u3057\u3044\u30a2\u30d7\u30ea\u3092\u4f5c\u6210\u3057\u3001\u4ee5\u4e0b\u3092\u5165\u529b\uff1a"
      ],
      setup_api: [
        { strong: "Web API", cls: "text-strong" },
        " \u306b\u30c1\u30a7\u30c3\u30af"
      ],
      setup_step2: [
        { strong: "Client ID" },
        " \u3092\u30b3\u30d4\u30fc\u3057\u3001\u30d7\u30e9\u30b0\u30a4\u30f3\u306e Spotify \u30ed\u30b0\u30a4\u30f3\u753b\u9762\u3067\u5165\u529b\u3057\u3066\u304f\u3060\u3055\u3044"
      ],
      setup_step4: [
        "Steam Deck \u306e\u30db\u30b9\u30c8\u540d\u3092\u5909\u66f4\u3057\u305f\u5834\u5408\u306f\u3001\u30ea\u30c0\u30a4\u30ec\u30af\u30c8 URI \u306e ",
        { code: "steamdeck", cls: "inline-code" },
        " \u3092\u5bfe\u5fdc\u3059\u308b\u30db\u30b9\u30c8\u540d\u306b\u7f6e\u304d\u63db\u3048\u3066\u304f\u3060\u3055\u3044"
      ],
      setup_note: [
        { strong: "\u6ce8\u610f\uff1a" },
        "Spotify \u30c7\u30d9\u30ed\u30c3\u30d1\u30fc\u30e2\u30fc\u30c9\u3067\u306f\u3001\u5404 Client ID \u306b\u3064\u304d\u6700\u5927 5 \u4eba\u306e\u8a8d\u53ef\u30e6\u30fc\u30b6\u30fc\u307e\u3067\u3002\u30a2\u30d7\u30ea\u306e\u30c0\u30c3\u30b7\u30e5\u30dc\u30fc\u30c9\u3067\u30e6\u30fc\u30b6\u30fc\u3092\u8ffd\u52a0\u3067\u304d\u307e\u3059\u3002"
      ]
    }
  };

  function safeHref(url) {
    if (typeof url !== "string") return null;
    return url.indexOf("https://") === 0 ? url : null;
  }

  function makeExternalLink(text, url, className) {
    var href = safeHref(url);
    var el = document.createElement(href ? "a" : "span");
    el.textContent = text;
    if (className) el.className = className;
    if (href) {
      el.setAttribute("href", href);
      el.setAttribute("target", "_blank");
      el.setAttribute("rel", "noopener noreferrer");
    }
    return el;
  }

  function renderRichSegments(target, segments) {
    var frag = document.createDocumentFragment();
    segments.forEach(function (seg) {
      if (typeof seg === "string") {
        frag.appendChild(document.createTextNode(seg));
      } else if (seg && seg.a) {
        frag.appendChild(makeExternalLink(seg.a, seg.href, seg.cls));
      } else if (seg && seg.strong) {
        var strong = document.createElement("strong");
        strong.textContent = seg.strong;
        if (seg.cls) strong.className = seg.cls;
        frag.appendChild(strong);
      } else if (seg && seg.code) {
        var code = document.createElement("code");
        code.textContent = seg.code;
        if (seg.cls) code.className = seg.cls;
        frag.appendChild(code);
      }
    });
    target.replaceChildren(frag);
  }

  function detectLang() {
    var saved = null;
    try {
      saved = localStorage.getItem("lang");
    } catch (_err) {
      saved = null;
    }
    if (saved && I18N[saved]) return saved;
    var nav = navigator.language || "";
    if (nav.indexOf("zh") === 0) return "zh";
    if (nav.indexOf("ja") === 0) return "ja";
    return "en";
  }

  function setLang(lang) {
    try {
      localStorage.setItem("lang", lang);
    } catch (_err) {
      // ignore storage failures
    }
    applyLang(lang);
  }

  function applyLang(lang) {
    var dict = I18N[lang] || I18N.en;
    var richDict = I18N_RICH[lang] || I18N_RICH.en;

    document.querySelectorAll("[data-i18n]").forEach(function (el) {
      var key = el.getAttribute("data-i18n");
      if (key && dict[key] != null) el.textContent = dict[key];
    });

    document.querySelectorAll("[data-i18n-rich]").forEach(function (el) {
      var key = el.getAttribute("data-i18n-rich");
      if (key && richDict[key]) renderRichSegments(el, richDict[key]);
    });

    document.querySelectorAll(".lang-sw button[data-lang]").forEach(function (btn) {
      btn.classList.toggle("active", btn.getAttribute("data-lang") === lang);
    });

    document.documentElement.lang = lang;
  }

  function copyCmd(btn, targetId) {
    var lang = detectLang();
    var dict = I18N[lang] || I18N.en;
    var target = document.getElementById(targetId);
    if (!target || !navigator.clipboard || !navigator.clipboard.writeText) return;
    navigator.clipboard.writeText(target.textContent || "").then(function () {
      btn.textContent = dict.copied;
      setTimeout(function () {
        btn.textContent = dict.copy;
      }, 1500);
    }).catch(function () {});
  }

  function renderDashboard(data) {
    if (!data || typeof data !== "object") return;

    var versionEl = document.getElementById("dash-version");
    if (versionEl && data.version) versionEl.textContent = "v" + String(data.version);

    var repoEl = document.getElementById("dash-repo");
    if (repoEl && data.repo) repoEl.textContent = String(data.repo);

    var stageEl = document.getElementById("dash-stage");
    if (stageEl && data.status && data.status.stage) {
      stageEl.textContent = String(data.status.stage) + " \u00b7 static only";
    }

    var updatedEl = document.getElementById("dash-updated");
    if (updatedEl && data.generated_at) {
      updatedEl.textContent = String(data.generated_at).slice(0, 10);
    }

    var badgesEl = document.getElementById("dashboard-badges");
    if (badgesEl && Array.isArray(data.badges) && data.badges.length > 0) {
      var badgeFrag = document.createDocumentFragment();
      data.badges.forEach(function (badge) {
        var status = badge.status === "ok" || badge.status === "fail" || badge.status === "info"
          ? badge.status
          : "neutral";
        var href = safeHref(badge.url);
        var wrap = document.createElement(href ? "a" : "span");
        wrap.className = "dash-badge dash-badge-" + status;
        if (href) {
          wrap.setAttribute("href", href);
          wrap.setAttribute("target", "_blank");
          wrap.setAttribute("rel", "noopener noreferrer");
        }
        var labelSpan = document.createElement("span");
        labelSpan.className = "dash-badge-label";
        labelSpan.textContent = String(badge.label || "");
        var valSpan = document.createElement("span");
        valSpan.className = "dash-badge-value";
        valSpan.textContent = String(badge.value || "");
        wrap.appendChild(labelSpan);
        wrap.appendChild(valSpan);
        badgeFrag.appendChild(wrap);
      });
      badgesEl.replaceChildren(badgeFrag);
    }

    var releasesEl = document.getElementById("dashboard-releases");
    if (releasesEl && Array.isArray(data.releases) && data.releases.length > 0) {
      var relFrag = document.createDocumentFragment();
      data.releases.forEach(function (rel) {
        var li = document.createElement("li");
        var label = String(rel.name || rel.tag || "");
        li.appendChild(makeExternalLink(label, rel.url));
        if (rel.date) {
          li.appendChild(document.createTextNode(" \u2014 " + String(rel.date)));
        }
        relFrag.appendChild(li);
      });
      releasesEl.replaceChildren(relFrag);
    }

    var changelogEl = document.getElementById("dashboard-changelog");
    if (changelogEl && Array.isArray(data.changelog) && data.changelog.length > 0) {
      var clFrag = document.createDocumentFragment();
      data.changelog.forEach(function (entry) {
        var li = document.createElement("li");
        var strong = document.createElement("strong");
        strong.textContent = String(entry.version || "") + ": ";
        li.appendChild(strong);
        var highlights = Array.isArray(entry.highlights) ? entry.highlights.slice(0, 3) : [];
        li.appendChild(document.createTextNode(highlights.join(" ")));
        clFrag.appendChild(li);
      });
      changelogEl.replaceChildren(clFrag);
    }

    var docsEl = document.getElementById("dashboard-docs");
    if (docsEl && Array.isArray(data.docs) && data.docs.length > 0) {
      var docFrag = document.createDocumentFragment();
      data.docs.forEach(function (doc) {
        var href = safeHref(doc.url);
        var link = document.createElement(href ? "a" : "div");
        link.className = "dash-doc-link";
        if (href) {
          link.setAttribute("href", href);
          link.setAttribute("target", "_blank");
          link.setAttribute("rel", "noopener noreferrer");
        }
        link.appendChild(document.createTextNode(String(doc.label || "")));
        if (doc.description) {
          var desc = document.createElement("span");
          desc.textContent = String(doc.description);
          link.appendChild(desc);
        }
        docFrag.appendChild(link);
      });
      docsEl.replaceChildren(docFrag);
    }
  }

  function loadDashboardData() {
    if (typeof fetch !== "function") return;
    fetch("dashboard-data.json", { credentials: "same-origin" })
      .then(function (resp) {
        if (!resp.ok) throw new Error("HTTP " + resp.status);
        return resp.json();
      })
      .then(renderDashboard)
      .catch(function () {
        // Keep static build-time HTML fallback rendered in index.html.
      });
  }

  function init() {
    document.querySelectorAll(".lang-sw button[data-lang]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        var lang = btn.getAttribute("data-lang");
        if (lang && I18N[lang]) setLang(lang);
      });
    });

    document.querySelectorAll("[data-copy-target]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        var targetId = btn.getAttribute("data-copy-target");
        if (targetId) copyCmd(btn, targetId);
      });
    });

    applyLang(detectLang());
    loadDashboardData();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
