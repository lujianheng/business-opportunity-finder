# Tasks: 更名为"划词商机宝"、作者信息与安装包

**Prerequisites**: `specs/001-…`–`004-…` 的成品源码 + 本特性 [spec.md](./spec.md)、[plan.md](./plan.md)

**Tests**: 沿用项目做法——Node 测试；打包产物另用 Python 的 zipfile 与 OpenSSL 独立复核；真实浏览器里的安装由用户人工确认。

## Phase 1: 名称与作者

- [x] T001 `extension/manifest.json`：`name`、`action.default_title` 改为"划词商机宝"；新增 `"author": "Leo"`
- [x] T002 [US1] [US2] `extension/lib/constants.js`：`appName`、`settingsTitle` 改名；新增 `authorLabel`（"作者"）
- [x] T003 [US1] [US2] `extension/options/options.html` + `options.js`：页面标题与 `<h1>` 改为"设置 - 划词商机宝"；标题下方新增关于信息行（名称 + 版本 + 作者，取自扩展清单，HTML 自带静态兜底）；日志前缀同步改名
- [x] T004 [US1] 各源码文件头注释与 README 标题改名

## Phase 2: 打包工具

- [x] T005 [US3] 新增 `tools/pack-extension.mjs`：遍历 `extension/`（跳过点开头的项）→ 写 ZIP → 首次生成 / 复用 `release/package-key.pem` → 签成 CRX3 → 输出 `release/<名称>-<版本>.{zip,crx}` 与 `release/安装说明.txt` → 读回磁盘自检（验签、`crx_id`、内嵌 ZIP 一致、含 manifest.json、条目 CRC）

## Phase 3: 验证与文档

- [x] T006 测试：新增 `tests/pack.test.mjs`（清单含名称/作者；文件清单排除点开头的项且覆盖清单引用的每个文件；ZIP 写入后读回一致；CRX3 验签、扩展 ID 稳定、篡改可检出；安装说明内容）；扩展 `tests/options-page.test.mjs`（关于信息行）
- [x] T007 [US3] 执行打包，并用 Python zipfile 与 OpenSSL 独立复核产物
- [x] T008 文档：`README.md`（名称、作者、安装包与打包命令）、`.gitignore`（忽略 `release/*.pem`）

---

## 变更记录

- 2026-12-05：按用户要求创建——作品更名为"划词商机宝"，作者 Leo（设置页可见），并制成安装包。
- 2026-12-05：用户在 Edge 里拖入安装包，报 `包无效："CRX_SIGNATURE_VERIFICATION_FAILED"`。原因：打包工具只对 ZIP 签名，而浏览器校验的是 `"CRX3 SignedData\0"` + 签名数据长度 + 签名数据 + ZIP 这整段（见 plan.md「签名覆盖的内容」）。处理：修正 `tools/pack-extension.mjs`，`tests/pack.test.mjs` 补上按 Chromium `crx_verifier.cc` 逐条对齐的回归检查，用同一把私钥重新打包（扩展 ID 不变）。在现在的 Edge 158 与 Chrome 里，"点链接安装"已不被支持（安装包只会被当成普通下载），自动化测试到不了这一步；重新拖入安装的结果仍待用户确认。
