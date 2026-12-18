# Tasks: 支持 Firefox 与 Safari（跨浏览器）

**Prerequisites**: 001–005 已实现（`extension/` 现有代码）；本功能的 [spec.md](./spec.md)、[plan.md](./plan.md)、[research.md](./research.md)

**Tests**: 沿用项目做法——Node 测试，不依赖浏览器。本功能特有的"事件页"运行方式由新增的 `tests/cross-browser.test.mjs` 模拟（没有 `importScripts` 的环境里加载后台脚本）。

## Phase 1: 清单与后台（两种运行环境）

- [X] T001 [US1] 测试先行：新增 `tests/cross-browser.test.mjs`，先写清单断言——同时声明两种后台写法、Chrome/Edge/Firefox/Safari 的最低版本、Firefox 扩展标识
- [X] T002 [US1] [US2] `extension/manifest.json`：`background` 同时声明 `service_worker` 与 `scripts`；新增 `minimum_chrome_version`、`browser_specific_settings`
- [X] T003 [US1] [US2] `extension/background.js`：公共库加载分支——有 `importScripts`（Service Worker）才调用，事件页靠清单的脚本顺序
- [X] T004 [US2] `extension/background.js`：存储读写改为回调式助手 `storageGet` / `storageSet`；`chrome.tabs.sendMessage` 改为回调形式并吞掉 `lastError`
- [X] T005 [US2] `tests/smoke.test.mjs`、`tests/test-connection.test.mjs`、`tests/options-page.test.mjs`：存储假对象支持回调形式（`options-page` 的假对象只保留回调形式，谁再用 `.then()` 读存储谁就会报错）
- [X] T006 [US2] `tests/wiring.test.mjs`：后台条目增加按 `background.scripts` 组成的事件页入口（含孤儿脚本检查）
- [X] T007 [US1] [US2] `extension/background.js` + `extension/lib/constants.js`：请求进行期间保活（`LIMITS.KEEPALIVE_MS`），结束后停止
- [X] T008 [US1] [US2] `extension/background.js`：右键菜单——事件页在顶层注册，Service Worker 保持 `onInstalled`
- [X] T009 [US1] [US2] `tests/cross-browser.test.mjs`：事件页模式下后台能加载、注册监听与菜单、走通一次分析；Service Worker 模式下菜单仍走 `onInstalled`；保活定时器随请求启停

## Phase 2: 页面与内容脚本

- [X] T010 [US1] 测试先行：`tests/cross-browser.test.mjs` 增加剪贴板兜底的用例（`copyToClipboard`）
- [X] T011 [US1] `extension/lib/copy-format.js` 新增 `copyToClipboard(text, doc)`；`extension/content/content.js` 的 `copyText` 改用它，"打开设置"消息补上回调并吞掉 `lastError`
- [X] T012 [US1] `extension/options/options.js`：存储读写改为回调式助手；"后台无响应"提示改为与浏览器无关的说法（文案移入 `TEXTS.backgroundNoResponse`；顺带补上"读取 / 写入存储失败"的可见提示，`TEXTS.storageWriteFailed`）
- [X] T013 [US1] 测试先行：`tests/popup.test.mjs`、`tests/history-view.test.mjs`、`tests/options-page.test.mjs` 改为"两次点击确认清除"（并把 `confirm` 桩改成"一调用就抛错"，防止回退）
- [X] T014 [US1] `extension/lib/history-view.js`、`extension/lib/history.css`、`extension/lib/constants.js`：清除历史改为"再点一次确认"（`TEXTS.clearArmed`、`LIMITS.CLEAR_ARMED_MS`、`.skh-clear-armed`），不再调用原生 `confirm()`；删除已无用的 `TEXTS.clearConfirm`

## Phase 3: 打包、文档与验证

- [X] T015 [US4] `tools/pack-extension.mjs`：`manifestRefs` 覆盖 `background.scripts`；安装说明增加 Firefox 与 Safari 两段
- [X] T016 [US4] `tests/pack.test.mjs`：清单新字段、安装说明与 README 的 Firefox / Safari 内容检查
- [X] T017 [US3] [US4] `README.md`：Firefox 安装步骤、Safari（Mac）说明、常见问题、兼容性（顺带更新 `specs/001-.../quickstart.md` 的最低版本与清除步骤）
- [X] T018 [US4] 重新打包，更新 `release/`
- [X] T019 [US1] `specs/001-business-opportunity-finder/spec.md`：范围说明加一句 006 的更新
- [X] T020 [US1] [US2] 验证：9 个套件全部通过；`web-ext lint` 0 个错误。**真机加载检查没有做**——本机没有安装 Firefox（注册表 `App Paths\firefox.exe`、常见安装目录、PATH 均未找到）；Firefox 真机与 Safari 的验证状态记在 spec.md 的"验证状态"一节

---

## 变更记录

- 2026-12-18：按用户要求创建——让扩展支持 Firefox 与 Safari。用户在计划阶段选定：Safari 做到"代码兼容 + Mac 上的打包步骤"（开发环境是 Windows，无法打包和测试，不声称实测通过）；Firefox 自己使用、临时加载，不提交 Mozilla 签名。
- 2026-12-18：全部任务完成。实现中与计划一致，没有发现需要推翻的假设；以下是计划之外的小改动：设置页在读取 / 写入存储失败时给出可见提示（原来会静默）；`options-page` 套件的存储假对象改为只支持回调形式；清除了不再使用的 `TEXTS.clearConfirm`。验证结果：9 个套件共 297 项检查全部通过；`web-ext lint` 0 个错误、2 个预期内的警告；本机没有 Firefox，真机检查跳过。实现期间另外核实了 Firefox 的"访问网站"权限在临时加载时的授予方式（research.md D10），并在文档里补了手动授权的排查办法；复制兜底改为"没有异步接口时同步执行"，更可靠。改动留在本地，没有提交或推送。
- 2026-12-18（仓库整理，按用户要求参考 youtube-digest 的布局）：扩展的全部文件从 `extension/` 移到仓库根目录（`manifest.json`、`background.js`、`lib/`、`content/`、`options/`、`popup/`，图标从 `assets/icons/` 改到 `icons/`），这样别人从 GitHub 下载整个项目后，直接对项目文件夹"加载已解压的扩展程序"即可。配套改动：打包工具改为按允许清单打包，并拆成 `scripts/check-release.mjs`（发布检查：文件清单、引用、语法、疑似密钥）和 `scripts/package-extension.mjs`；新增 `package.json`（`npm test` / `npm run check` / `npm run package`）、`tests/run-all.mjs`、`LICENSE`（MIT）、`PRIVACY.md`、`SECURITY.md`；`release/` 不再提交。README 按参考项目的结构重写。本功能及更早的规格文档里写作 `extension/xxx` 的路径，现在都对应仓库根目录的 `xxx`。
