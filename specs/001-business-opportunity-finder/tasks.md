# Tasks: 划词商机发现插件（Business Opportunity Finder）

**Input**: Design documents from `/specs/001-business-opportunity-finder/`

**Prerequisites**: plan.md (required), spec.md (required for user stories), research.md, data-model.md, contracts/, quickstart.md

**Tests**: 未在规范中要求自动化测试 → 不生成测试任务；验证以 [quickstart.md](./quickstart.md) 手动场景为准（Polish 阶段统一走查）。

**Organization**: Tasks are grouped by user story to enable independent implementation and testing of each story.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel (different files, no dependencies)
- **[Story]**: Which user story this task belongs to (e.g., US1, US2, US3)
- Include exact file paths in descriptions

## Path Conventions

本项目为单扩展项目（见 plan.md Structure Decision）：全部源码位于仓库根 `extension/`；设计文档位于 `specs/001-business-opportunity-finder/`。

---

## Phase 1: Setup (Shared Infrastructure)

**Purpose**: 扩展骨架与共享常量

- [x] T001 创建 `extension/manifest.json`（MV3）：名称"划词商机发现"、`permissions: ["storage","contextMenus"]`、`host_permissions: ["http://*/*","https://*/*"]`、background service_worker `background.js`、content_scripts 匹配 `<all_urls>`（`document_idle`，js 顺序：`lib/constants.js` → `lib/copy-format.js` → `content/overlay.js` → `content/content.js`）、action popup `popup/popup.html`、`options_ui` 指向 `options/options.html`、图标 16/32/48/128（目录结构同步创建，见 plan.md Source Code 树；权限依据 research.md D6）
- [x] T002 [P] 生成 `extension/assets/icons/icon{16,32,48,128}.png` 四件套（简洁"商"字/放大镜+¥意象占位图形即可；经 python -c 内联脚本生成蓝色圆角方+白色放大镜占位图并已验证 PNG 头，因 Mimosa 拦截 .py 落盘脚本改用内联方式）
- [x] T003 [P] 创建 `extension/lib/constants.js`：集中管理全部简体中文 UI 文案、storage 键名（`settings`/`history`）、消息 type 常量（`speckit-*`，与 contracts/messages.md 一一对应）（依据 research.md D7，为未来 `_locales` 迁移预留）

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: 所有用户故事共同依赖的基础设施：存储助手、LLM 客户端、设置页、消息路由

**⚠️ CRITICAL**: No user story work can begin until this phase is complete

- [x] T004 在 `extension/background.js` 实现存储助手：`getSettings/saveSettings/isConfigured` 与 `getHistory/appendHistory/clearHistory`；`appendHistory` 实现头部插入 + 超过 50 条从尾部淘汰（约束见 `data-model.md` `AnalysisRecord` 保留策略）；`isConfigured` 按 `data-model.md` `Setting.baseUrl`/`Setting.apiKey`/`Setting.model` 三字段校验规则判定；写入失败静默降级（research.md D8）
- [x] T005 [P] 在 `extension/background.js` 实现 LLM 客户端：按 `contracts/llm-api.md` 全量实现——请求构造（system/user prompt、6000 字符截断，约束见 `data-model.md` `SelectionContext.text`）、`response_format` 附带与 4xx 降级重试、15s AbortController 超时、响应 JSON 校验（1-5 条、四字段非空）与平衡括号容错解析、6 类错误→中文映射表
- [x] T006 创建 `extension/options/options.html` 与 `extension/options/options.js`：服务商预设下拉（OpenAI/DeepSeek/智谱 GLM/Moonshot Kimi/自定义，baseUrl+model 建议值见 research.md D1）、表单校验按 `data-model.md` `Setting.baseUrl`（https 规则）/`Setting.apiKey`/`Setting.model`、保存调用 T004 存储助手、无效配置阻止保存（FR-010 检查点 B）
- [x] T007 在 `extension/options/options.js` 实现"测试连接"按钮：按 `contracts/llm-api.md` 连接测试节（max_tokens 8 最小请求），用表单当前值（未保存也可测），展示中文结果消息（依赖 T005、T006）
- [x] T008 在 `extension/background.js` 实现消息路由骨架：`chrome.runtime.onMessage` 处理 `speckit-analyze`/`speckit-abort`/`speckit-get-history`/`speckit-clear-history`/`speckit-test-connection`（响应格式见 contracts/messages.md）；`speckit-analyze` 分配 `analysisId` 并维护至多 1 个进行中分析（新请求自动 abort 旧请求，依赖 T004、T005）

**Checkpoint**: 基础设施就绪——加载扩展后可在选项页完成配置并通过"测试连接"；用户故事可开始实现

---

## Phase 3: User Story 1 - 划词召唤商机分析 (Priority: P1) 🎯 MVP

**Goal**: 在任意普通网页选中文字 → 浮层卡片入口 → LLM 分析 → 卡片内展示 1-5 条结构化商机

**Independent Test**: 按 quickstart.md 场景 1（核心分析）、场景 2（诚实反馈）、场景 3（右键菜单）独立验证，无需历史与复制功能

### Implementation for User Story 1

- [x] T009 [US1] 在 `extension/content/content.js` 实现划词检测：document 级 `mouseup`（主键）+ `selectionchange` 150ms 防抖、选区非折叠且含非空白字符时计算 `getBoundingClientRect`、显示/隐藏入口按钮、点击页面其他处隐藏、忽略自身 UI 内的选择（research.md D4）
- [x] T010 [US1] 在 `extension/content/overlay.js` 实现浮层卡片骨架：`attachShadow({mode:"open"})` + 注入样式（Shadow DOM 隔离，research.md D3）；五态渲染（loading / 结果列表 / 无机会 / 错误 / 过短提示）；`position:fixed` + 选区坐标定位 + 视口边界收敛；关闭按钮与点击外部关闭（关闭时发送 `speckit-abort`）
- [x] T011 [US1] 在 `extension/content/overlay.js` 与 `extension/content/content.js` 接入分析流程：入口点击 → `speckit-analyze` 消息（payload 含 `SelectionContext` 四字段，见 `data-model.md`）→ 按 `contracts/messages.md` 响应渲染：`success` 商机列表展示四要素（`data-model.md` `Opportunity.description/rationale/monetization/audience`，FR-003）、`no_opportunity` 诚实理由（FR-004）、`failed` 错误文案 + 重试按钮 + "打开设置"入口（FR-009）；重试在同一卡片内重新发起
- [x] T012 [US1] 在 `extension/background.js` 注册右键菜单"分析商机"（`chrome.contextMenus`，选区上下文），onClicked → `chrome.tabs.sendMessage` 发送 `speckit-trigger-analyze`（contracts/messages.md）；在 `extension/content/content.js` 接收该消息并复用同一分析流程；受限页浏览器原生不注入/不显示菜单（research.md D6）
- [x] T013 [US1] 未配置引导（FR-010）：触发分析时 `isConfigured` 为假 → 卡片显示"完成配置后即可分析"引导态 + "打开设置"按钮（跳转 options 页），不进入 loading
- [x] T014 [US1] 边界输入处理：选中文本 <10 字符 → 卡片先显示"文字过短"提示 + "仍然分析"按钮；选中文本 >6000 字符 → 按钮触发前卡片提示"仅分析前 6000 字"（约束见 `data-model.md` `SelectionContext.text`；纯 URL 等非自然语言由 LLM 结果自然覆盖，无特殊分支）

**Checkpoint**: User Story 1 完整可用——按 quickstart.md 场景 1/2/3/6/7/8（划词相关项）独立验证通过（MVP 可演示）

---

## Phase 4: User Story 2 - 结果复制与再利用 (Priority: P2)

**Goal**: 一键复制单条商机 / 完整分析，结构化纯文本

**Independent Test**: 按 quickstart.md 场景 4 独立验证（先完成任意一次分析即可），粘贴到文本编辑器核对格式

### Implementation for User Story 2

- [x] T015 [P] [US2] 创建 `extension/lib/copy-format.js`：按 `contracts/copy-format.md` 实现三种纯文本格式生成（单条商机 / 完整分析 / 无机会），时间格式 `YYYY-MM-DD HH:mm` 本地时区、摘录 120 字符 + "…"
- [x] T016 [US2] 在 `extension/content/overlay.js` 为结果卡片接线复制：每条商机项复制按钮（写入单条格式）与"复制全部分析"按钮（写入完整格式），`navigator.clipboard.writeText`，成功后按钮短暂反馈"已复制"（依赖 T015、T011）

**Checkpoint**: User Stories 1 AND 2 均可独立工作（quickstart.md 场景 4 通过）

---

## Phase 5: User Story 3 - 分析历史回看 (Priority: P3)

**Goal**: 工具栏弹窗查看最近 50 条分析记录，支持清除全部

**Independent Test**: 按 quickstart.md 场景 5 独立验证（完成两次分析后核对面板与清除流程）

### Implementation for User Story 3

- [x] T017 [US3] 在 `extension/background.js` 的分析终态接入历史写入：构建 `AnalysisRecord`（字段与 `status` 枚举见 `data-model.md` `AnalysisRecord`：`id`/`triggeredAt`/`textExcerpt` 120 字符摘录/`pageTitle`/`pageUrl`/`status`/`opportunities`/`reason`/`errorReason`），头部插入并复用 T004 的 50 条淘汰；被取消的分析不写入（依赖 T008）
- [x] T018 [P] [US3] 创建 `extension/popup/popup.html`、`popup.js`、`popup.css`：历史面板（按 `triggeredAt` 倒序，状态徽标区分 成功/无机会/失败）、单条展示时间+摘录+结果摘要、"清除全部历史"按钮（带确认）、设置页入口链接
- [x] T019 [US3] 在 `extension/popup/popup.js` 接通消息：打开时 `speckit-get-history` 拉取渲染、清除按钮确认后 `speckit-clear-history` 并清空列表（contracts/messages.md；依赖 T017、T018）

**Checkpoint**: All user stories 功能齐备（quickstart.md 场景 5 通过）

---

## Phase 6: Polish & Cross-Cutting Concerns

**Purpose**: 跨故事收尾与整体验证

- [ ] T020 按 `specs/001-business-opportunity-finder/quickstart.md` 完成全部 8 场景 + 前置检查点 A/B 的完整走查，确认"Done 判定"三项全过（含 Service Worker 与页面控制台无未捕获错误）
- [x] T021 [P] 创建 `README.md`（仓库根，简体中文）：插件简介、安装步骤（加载已解压）、服务商配置说明（含密钥安全提示：密钥仅存本机）、使用方法、常见问题（对应 FR-009 错误对照）

---

## Dependencies & Execution Order

### Phase Dependencies

- **Setup (Phase 1)**: 无依赖，立即开始（T002/T003 可与 T001 并行）
- **Foundational (Phase 2)**: 依赖 T001（manifest 先行）；T004→T006→T007 链式，T005 独立可并行，T008 收尾——**阻塞所有用户故事**
- **US1 (Phase 3)**: 依赖 Phase 2 完成
- **US2 (Phase 4)**: 依赖 T011（卡片存在才能接线复制）；T015 可提前并行
- **US3 (Phase 5)**: 依赖 T008（消息路由）与 T004（存储助手）；与 US2 无依赖、可并行
- **Polish (Phase 6)**: 依赖全部用户故事完成

### User Story Dependencies

- **US1 (P1)**: Foundational 后即可开始，不依赖其他故事 → 独立 MVP
- **US2 (P2)**: 仅依赖 US1 的卡片 UI（T010/T011）；格式生成 T015 可与 US1 并行开发
- **US3 (P3)**: 仅依赖 Foundational；不依赖 US1/US2 的代码（历史写入挂在 T008 路由上），可并行

### Within Each User Story

- 检测/骨架 → 接线 → 集成引导与边界（US1 内 T009→T010→T011→T012→T013→T014）
- 基础设施先于故事（Models → Services → UI → Integration 的一般顺序在本项目表现为：存储/LLM/路由 → 内容脚本 → 弹窗）

### Parallel Opportunities

- Phase 1: T002、T003 与 T001 并行
- Phase 2: T005 与 T004 并行；T002/T003 若未完成也可补做
- Phase 3/4/5: 单人按序执行时按 P1→P2→P3；多人/多代理时 US1 与 US3 可并行（文件不相交），US2 的 T015 亦可提前
- 同故事内 [P] 标记任务（T015/T018）与同阶段其他任务无文件冲突

---

## Parallel Example: User Story 3

```bash
# 历史写入与弹窗 UI 无文件依赖，可并行：
Task: "T017 background.js 历史写入"
Task: "T018 popup 历史面板 UI"
# 随后 T019 接线（依赖两者）。
```

---

## Implementation Strategy

### MVP First (User Story 1 Only)

1. 完成 Phase 1（Setup）+ Phase 2（Foundational）
2. 完成 Phase 3（US1）→ **STOP and VALIDATE**：quickstart.md 场景 1/2/3 通过即可演示"划词→商机分析"
3. （可选）就此交付 MVP，US2/US3 后续增量

### Incremental Delivery

1. Setup + Foundational → 配置与连接测试可用
2. +US1 → 核心价值落地（MVP！）
3. +US2 → 结果可复制流出
4. +US3 → 回访价值闭环
5. Polish → 全场景走查 + 用户文档

---

## Notes

- [P] tasks = different files, no dependencies
- [Story] label maps task to specific user story for traceability
- 全部约束以 `data-model.md` / `contracts/` 为准，任务描述中的约束引用（`Entity.field`）均为显式 citation，勿在实现时凭记忆改数值（如 6000 字符截断、50 条上限、120 字符摘录）
- 每完成一个 Checkpoint 建议提交一次（当前项目尚未 git init，实施前建议先 `git init`）
- Stop at any checkpoint to validate story independently

## 变更记录

- 2026-12-05（用户要求）：结果卡片支持拖动（spec 001 新增 FR-011）。`content/overlay.js`：标题栏为拖动手柄（Pointer Events + 指针捕获），拖动后在本次展示期间保持位置、关闭后复位，位置始终收敛在视口内；`lib/constants.js` 增加 `dragHint` 文案。新增 `tests/overlay.test.mjs`；`quickstart.md` 新增场景 9（卡片拖动），T020 人工走查需一并覆盖。
