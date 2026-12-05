# Tasks: 个人画像与针对性商机推荐

**Prerequisites**: `specs/001-business-opportunity-finder/` 全部设计文档 + 本特性 [spec.md](./spec.md)、[plan.md](./plan.md)

## Phase 1: 契约与常量（Foundational）

- [x] T001 更新 001 契约文档：`data-model.md` 增加 Profile 实体；`contracts/llm-api.md` 增加画像上下文段与 optional `match` 字段及校验规则；`contracts/copy-format.md` 增加可选"匹配："行（标注"002 增补"）
- [x] T002 `extension/lib/constants.js`：`STORAGE_KEYS.PROFILE = "profile"`、`LIMITS.PROFILE_FIELD_MAX = 200`、TEXTS 增加画像区文案（标题/提示/五个字段标签）

## Phase 2: 设置页画像表单（US1）

- [x] T003 `extension/options/options.html`：新增"个人信息"区（4 个单行输入 + 1 个多行 textarea + 隐私提示）
- [x] T004 `extension/options/options.js`：载入/保存 `profile`（与设置同一保存按钮；单字段截断至 200 字符；空值存空串）

## Phase 3: 针对性分析（US2）

- [x] T005 `extension/background.js`：`getProfile` 读取画像；`buildSystemPrompt(profile)` / `buildUserPrompt(selection, profile)` —— 画像非空注入【用户背景】段并要求输出 `match`，全空保持原提示词；`validateModelJson` 透传 optional `match`（存在则必须为字符串，可空）
- [x] T006 `extension/lib/copy-format.js`：`formatSingle`/`formatFull` 在 `op.match` 非空时输出"匹配：…"行
- [x] T007 `extension/content/overlay.js`：商机项渲染 match 非空时显示匹配行；`content.js` 无需改动（match 随 opportunities 透传）
- [x] T008 `extension/popup/popup.js`：历史详情商机项显示匹配行

## Phase 3: 验证与文档

- [x] T009 测试更新：`tests/smoke.test.mjs` 增加 match 透传/缺失用例；`tests/test-connection.test.mjs` 增加画像注入断言（fetch body 含画像字段）与画像为空回归用例
- [x] T010 `README.md`：功能清单与隐私说明补充"个人信息画像"

## 变更记录

- 2026-12-05（用户要求）：个人信息由 5 个字段改为**单个自由文本框**（可粘贴简历或一段自我介绍，≤4000 字符），以纯文本存储。T002–T005 及对应测试已按 spec 修订重做：`LIMITS.PROFILE_MAX = 4000` 取代 `PROFILE_FIELD_MAX`；设置页为一个文本框 + 字数统计 + 框下保存按钮；提示词【用户背景】直接携带该文本并置于选中文本之前；早期 5 字段对象形式的存量数据仍可读取（自动合并为文本）。
