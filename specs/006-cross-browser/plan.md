# Implementation Plan: 支持 Firefox 与 Safari（跨浏览器）

**Branch**: `006-cross-browser` | **Date**: 2026-12-18 | **Spec**: [spec.md](./spec.md)

## Summary

一份代码、一份清单适配 Chrome / Edge / Firefox / Safari：清单同时声明 `background.service_worker`（Chrome/Edge 使用）与 `background.scripts`（Firefox/Safari 的事件页使用）。后台脚本改成在两种环境里都能加载——有 `importScripts` 才调用，否则由清单的脚本顺序加载公共库；浏览器接口调用统一用回调形式；事件页在顶层注册右键菜单；请求期间每 20 秒调用一次扩展接口保活，避免后台在分析完成前被回收。复制增加旧式兜底；清除历史改成"再点一次确认"，不依赖浏览器原生确认框。测试新增第 9 个套件覆盖"事件页模式"，现有套件改为回调式假对象；打包工具校验 `background.scripts`，安装说明与 README 增加 Firefox 与 Safari。

## Technical Context

- **清单**：`background: { service_worker: "background.js", scripts: ["lib/constants.js", "lib/copy-format.js", "background.js"] }`；`minimum_chrome_version: "121"`；`browser_specific_settings.gecko = { id: "business-opportunity-finder@lujianheng", strict_min_version: "121.0" }`、`browser_specific_settings.safari.strict_min_version = "17.0"`。不加 `data_collection_permissions`（只有提交 addons.mozilla.org 签名时才要求，本次不提交）
- **两种后台环境**：Service Worker（Chrome/Edge）是经典 worker 脚本，用 `importScripts` 加载公共库；事件页（Firefox/Safari）是普通页面，没有 `importScripts`，公共库由 `background.scripts` 按顺序提前加载。用 `typeof importScripts === "function"` 区分加载方式，用 `ServiceWorkerGlobalScope` 判定菜单注册时机
- **接口调用形式**：`chrome.*` 的回调形式在四种浏览器里都可用；不带回调时的 Promise 返回值在 Firefox / Safari 的 `chrome.*` 下不保证存在。存储读写封装为 `storageGet(keys, cb)` / `storageSet(items, cb)`（回调内读取 `chrome.runtime.lastError`，失败时交给上层静默降级），对外仍返回 Promise 以沿用现有调用链；`chrome.tabs.sendMessage` 改为回调并吞掉 `lastError`
- **保活**：Firefox 的事件页空闲约 30 秒会被回收（首选项 `extensions.background.idle.timeout`，Bugzilla 1851373），而调用扩展接口会重置空闲计时。请求进行期间 `setInterval` 每 `LIMITS.KEEPALIVE_MS`（20000 毫秒）调用一次 `chrome.runtime.getPlatformInfo`（不需要额外权限），请求结束即 `clearInterval`。在 Service Worker 里同样无害
- **右键菜单**：Service Worker 保持原来的做法（在 `runtime.onInstalled` 里注册，Chrome/Edge 行为不变）；事件页改为每次页面启动时在顶层 `removeAll` + `create`——事件页会被反复加载，浏览器重启之后也需要重新注册
- **复制**：`SPECKIT.copyFormat.copyToClipboard(text, doc)`：`navigator.clipboard.writeText` 可用就优先使用；不可用或被拒绝时改用隐藏的 `textarea` + `document.execCommand("copy")`。http 页面这类非安全环境没有 Clipboard API；`execCommand` 虽已标记为弃用，但四种浏览器都支持
- **清除历史**：第一次点击让按钮进入"待确认"状态（文字改为 `TEXTS.clearArmed`，红色边框），4 秒内不再操作就自动恢复；在待确认状态下再点一次才发送清除消息。原生 `confirm()` 在 Firefox / Safari 的弹窗里能否使用无法在开发环境验证，因此不再依赖它
- **最低版本的由来**：Chrome 121 起才会忽略 MV3 清单里的 `background.scripts`（更早的版本直接拒绝加载）；Firefox 121 起才会在清单同时含 `service_worker` 时照常启动事件页；Safari 17 是未经实测的保守取值
- **Safari 的边界**：Safari 扩展是包在一个 Mac 应用里的，必须在 macOS 上用 Xcode 转换并运行，对外分发还需要加入 Apple Developer Program。本功能只保证代码与清单符合要求，并在文档里写清步骤

## Constitution Check

宪法未批准 → 无约束。未引入运行时第三方依赖、未新增权限；新增 `tests/cross-browser.test.mjs` 与 `specs/006-cross-browser/`。验证阶段临时下载的 Mozilla web-ext 不进入项目依赖。✅

## Project Structure

新增：`tests/cross-browser.test.mjs`、`specs/006-cross-browser/`（spec / plan / research / tasks / checklists）
修改：`extension/manifest.json`、`extension/background.js`、`extension/content/content.js`、`extension/lib/constants.js`、`extension/lib/copy-format.js`、`extension/lib/history-view.js`、`extension/lib/history.css`、`extension/options/options.js`、`tests/smoke.test.mjs`、`tests/test-connection.test.mjs`、`tests/options-page.test.mjs`、`tests/wiring.test.mjs`、`tests/popup.test.mjs`、`tests/history-view.test.mjs`、`tests/pack.test.mjs`、`tools/pack-extension.mjs`、`release/`（重新生成）、`README.md`、`specs/001-business-opportunity-finder/spec.md`（范围说明）

## Complexity Tracking

（无违规）
