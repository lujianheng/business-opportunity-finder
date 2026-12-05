# Tasks: 机会难度评估、准备事项与折叠展示

**Prerequisites**: `specs/001-…/`、`specs/002-…/` 全部设计文档 + 本特性 [spec.md](./spec.md)、[plan.md](./plan.md)

**Tests**: 沿用项目做法——以假 DOM / 消息桩编写 Node 测试，真实浏览器手感由 [quickstart](../001-business-opportunity-finder/quickstart.md) 人工确认。

## Phase 1: 契约与常量（Foundational）

- [x] T001 更新 001 契约：`contracts/llm-api.md`（响应新增四字段及校验规则、system prompt 要点、`max_tokens` 4000、分析超时 90s）、`contracts/copy-format.md`（新增行）、`data-model.md`（Opportunity 增补字段），标注"003 增补"
- [x] T002 `extension/lib/constants.js`：`LIMITS.MAX_TOKENS = 4000`、`LIMITS.ANALYSIS_TIMEOUT_MS = 90000`；TEXTS 增加排序/难度/准备/条件/加载提示文案；`SPECKIT.difficultyText`、`SPECKIT.difficultyLevel` 供卡片与历史面板共用

## Phase 2: 后台（US1）

- [x] T003 `extension/background.js`：system prompt 列全字段（含 JSON 形状）并要求精炼；`validateModelJson` 归一化新增字段（宽松降级）；`callLLM` 改为 options 对象并支持独立超时，分析路径使用新的输出预算与超时

## Phase 3: 卡片（US1 展示 / US2 折叠 / US3 排序）

- [x] T004 [US2] `extension/content/overlay.js` + 样式：每条商机改为 `<details>/<summary>`，默认折叠；标题行 = 展开箭头 + 难度徽标 + 标题
- [x] T005 [US1] `extension/content/overlay.js`：详情区依次为难度说明、依据、变现、人群、匹配（如有）、提前准备列表、需满足的条件列表、复制按钮；空小节不显示；加载状态显示预计等待提示
- [x] T006 [US3] `extension/content/overlay.js`：排序工具栏（默认 / 低→高 / 高→低），稳定排序、未知最后、只移动节点不重建；`toggle` 后重新做视口收敛（FR-010）；卡片 `max-height` 改为 `min(560px, calc(100vh - 16px))`

## Phase 4: 复制与历史（US1）

- [x] T007 `extension/lib/copy-format.js`：单条/完整格式加入难度（含说明）、提前准备、需满足的条件
- [x] T008 `extension/popup/popup.js` + `popup.css`：历史详情每条商机显示难度徽标与新增内容，旧记录显示"难度未知"

## Phase 5: 验证与文档

- [x] T009 测试：`tests/smoke.test.mjs`（难度/列表归一化）、`tests/test-connection.test.mjs`（提示词含新字段、输出预算、分析超时、字段透传）、`tests/overlay.test.mjs`（折叠结构、难度徽标、详情内容、排序、空小节、展开后视口收敛、加载提示）、新增 `tests/popup.test.mjs`（历史面板渲染不报错且含新增内容）
- [x] T010 文档：001 `spec.md`（FR-002/FR-003、超时边界、SC-001 的"003 修订"）、`research.md` D5、`quickstart.md` 新增场景 10、`README.md`

## 变更记录

- 2026-12-05（用户看过首版后的反馈，界面精简）：T004–T006 按修订后的 spec 重做——每行标题后只跟**数字**难度分（去掉重复的"难度"二字），"难度"作为列表上方右对齐的**列标题**只出现一次；三个排序按钮换成列标题上的**单个图标开关**（默认从低到高 ↓，点击变从高到低 ↑，再点切回，不再保留"默认/模型顺序"）；展开后的关键词改为带底色的标签（amber 难度说明 / blue 分析要点 / green 行动清单）。历史面板的难度标记同步移到题目后方。`constants.js` 去掉三个排序文案，新增图标与悬停提示文案及 `SPECKIT.difficultyScore`。
