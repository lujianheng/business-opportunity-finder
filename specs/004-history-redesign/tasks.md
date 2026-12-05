# Tasks: 设置页分析历史与历史条目版式重做

**Prerequisites**: `specs/001-…/`（历史数据模型与消息契约）、`specs/003-…/`（难度与折叠展示）+ 本特性 [spec.md](./spec.md)、[plan.md](./plan.md)

**Tests**: 沿用项目做法——以假 DOM / 消息桩编写 Node 测试，真实浏览器观感由 [quickstart](../001-business-opportunity-finder/quickstart.md) 人工确认。

## Phase 1: 契约与常量（Foundational）

- [x] T001 `extension/lib/constants.js`：`statusSuccess` 改为"有机会"；新增 `historyEventLabel`（事件）、`historyOppLabel`（商机）、`historyLoadFailed`；`LIMITS.HISTORY_WATCHDOG_MS`
- [x] T002 [US2] 新增 `extension/lib/history-view.js`：共享历史视图——条目 = "事件"标签与时间 → 标题（`AnalysisRecord.textExcerpt`）→ 状态行（`status` + 商机条数）→ "商机"分区；`mount()` 负责拉取、清除、存储变化自动刷新、读取失败提示（看门狗）
- [x] T003 [US2] [US3] 新增 `extension/lib/history.css`：标题/状态/正文的字号与字重层级、带底色的"商机"分区、折叠商机行与关键词标签（配色与结果卡片一致）、空状态与清除按钮

## Phase 2: 两个入口

- [x] T004 [US1] [US2] `extension/popup/popup.html` + `popup.js` + `popup.css`：改用共享视图（加载 `lib/copy-format.js`、`lib/history-view.js`、`lib/history.css`），删除旧的条目样式
- [x] T005 [US1] `extension/options/options.html` + `options.js`：新增"分析历史"区域（列表、空状态、清除按钮）接入共享视图；构建标记递增

## Phase 3: 商机行详情

- [x] T006 [US3] `extension/lib/history-view.js`：每条商机为默认折叠的一行（标题 + 难度数字，`opportunities[].difficulty`），列标题"难度"只出现一次；展开后为带底色的关键词标签（难度说明 / 依据·变现·人群·匹配 / 提前准备·需满足的条件），空小节不显示；无机会显示 `reason`，失败显示 `errorReason`

## Phase 4: 验证与文档

- [x] T007 测试：新增 `tests/history-view.test.mjs`（条目版式、折叠商机、旧记录、空状态、读取失败提示、自动刷新）；重写 `tests/popup.test.mjs`；扩展 `tests/options-page.test.mjs`（设置页历史 + 经真实后台路由清除）、`tests/wiring.test.mjs`（共享视图的加载顺序）
- [x] T008 文档：001 `spec.md`（US3、FR-006 的 004 修订）、`research.md` D8、`contracts/messages.md`、`quickstart.md`（场景 5、场景 10 第 8 步）、`README.md`
- [x] T009 [US2] [US3] 用户首版反馈：`extension/lib/history-view.js` + `lib/history.css`——整条记录改为默认折叠的 `<details>`，标题区（事件 + 标题 + 状态行）是带展开箭头的可点击 summary，商机分区点击标题区后才展开/收起（分区里的商机行仍各自点击展开）；`extension/options/options.html` 的说明文字同步；测试断言更新

---

## 变更记录

- 2026-12-05（用户看过首版后的反馈）：历史列表里商机占篇幅太多——整条记录改为默认折叠，只显示标题区，点击记录才展开"商机"区域（T009）。
- 2026-12-05：按用户反馈创建——设置页增加分析历史；历史条目去掉标题前的"成功/无机会"徽标，"成功"改为"有机会"并移到标题下方；条目划分为"事件"（选中的文字）与"商机"两段。
- 2026-12-05（实现时采用的解读，未经用户逐条确认）：标题 = 用户当时选中的文字；"无机会""失败"文案不变；无机会/失败的记录在商机区以"理由""原因"标签显示对应文字；历史里的商机不提供排序（保持分析时的顺序）；两处入口互相自动刷新（监听存储变化）；读取历史失败或后台 5 秒无响应时显示可见的失败提示而不是"暂无分析记录"；来源页面只在悬停标题时提示。
