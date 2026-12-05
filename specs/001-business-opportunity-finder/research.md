# Phase 0 Research: 划词商机发现插件

**Feature**: `001-business-opportunity-finder` | **Date**: 2026-12-05 | **Status**: Complete（所有技术未知项已解决）

本文档解决 plan.md Technical Context 中的全部技术选型问题。各决策均基于 Manifest V3 的成熟稳定模式（2023 年起已成 Chrome/Edge 扩展唯一主流标准），无需前瞻性调研。

## D1: LLM 接入协议 — OpenAI 兼容 Chat Completions（BYOK）

- **Decision**: 统一采用 OpenAI 兼容的 `POST {baseUrl}/chat/completions` 协议，用户在设置中配置三要素：接口地址（baseUrl）、模型名（model）、API 密钥（apiKey）。内置服务商预设仅是 baseUrl + 常用模型名的快捷方式，协议完全一致。
- **Rationale**: OpenAI 兼容协议已是事实标准——国内外主流服务商均原生提供：OpenAI（`https://api.openai.com/v1`）、DeepSeek（`https://api.deepseek.com`）、智谱 GLM（`https://open.bigmodel.cn/api/paas/v4`）、Moonshot Kimi（`https://api.moonshot.cn/v1`），本地 Ollama、各类网关也兼容。一个 `fetch` 实现覆盖全部 BYOK 场景，零 SDK 依赖，完全符合 MV3"禁止远程代码"约束（纯数据请求）。
- **Alternatives considered**:
  - 各厂商官方 SDK：多为 Node 环境 SDK，与 MV3 Service Worker 不兼容或体积巨大 → 否决
  - 仅支持单一厂商：违背 BYOK 初衷（规范 FR-008 要求用户自带密钥、自选服务）→ 否决
  - Anthropic Messages 原生协议：生态覆盖面远小于 OpenAI 兼容协议 → 否决（可通过自定义 baseUrl + 兼容网关间接支持）

## D2: 结构化输出 — JSON 提示 + 容错解析

- **Decision**: system prompt 指定严格的 JSON 输出 schema（见 [contracts/llm-api.md](../contracts/llm-api.md)）；请求体附带 `response_format: {"type": "json_object"}`；若服务商不支持该参数（返回 4xx 或纯文本），降级为容错解析（提取响应文本中首个平衡的 `{...}` JSON 块；再失败则按"错误"处理并给出中文提示）。
- **Rationale**: 保证商机项四要素（描述/依据/变现/人群）结构稳定，直接映射 UI 与复制格式；双层策略兼容支持与不支持 `response_format` 的服务商。
- **Alternatives considered**: function calling / tool use（旧服务商兼容性差，部分兼容网关不支持）→ 否决；markdown 结构解析（脆弱，模型易跑格式）→ 否决。

## D3: 浮层卡片样式隔离 — Shadow DOM

- **Decision**: 入口按钮与结果卡片渲染在 `attachShadow({mode:"open"})` 的宿主元素内，样式表注入 shadow root；定位用 `position: fixed` + 选区 `getBoundingClientRect()` 坐标，并做视口边界收敛（卡片不得溢出视口）。2026-12-05 增补（spec FR-011）：卡片标题栏为拖动手柄，用 Pointer Events + 指针捕获实现拖动（保证指针移出标题栏甚至窗口外仍能收到移动/抬起事件）；拖动后在本次展示期间保持用户放置的位置（重渲染时只按当前尺寸做边界收敛），关闭后复位。
- **Rationale**: 与宿主页面 CSS 完全双向隔离（页面样式不破坏卡片，卡片样式不污染页面），这是页面注入 UI 的标准做法。
- **Alternatives considered**: iframe（重量级、跨文档通信复杂、部分页面 CSP 拦截）→ 否决；class 前缀约定（大概率被页面全局样式污染）→ 否决。

## D4: 划词检测策略

- **Decision**: `document` 级监听 `mouseup`（主键）+ `selectionchange`，150ms 防抖；选区非折叠且含非空白字符时，在选区末端附近显示"分析商机"入口按钮；点击页面其他位置（非按钮/卡片）或选区消失则隐藏。任何长度选区都可触发；选中文本 <10 字符时卡片先显示"文字过短"提示并提供"仍然分析"按钮（对应规范 Edge Case）；忽略发生在自身卡片/按钮内的选择。
- **Rationale**: mouseup+selectionchange 组合是划词类扩展的成熟模式；防抖避免拖拽选择过程中按钮闪烁。
- **Alternatives considered**: 仅 `selectionchange`（拖拽过程中频繁触发，需更长防抖，体验迟钝）→ 否决；双击/三击专用处理（由浏览器原生产生 selection，已覆盖，无需特殊分支）。

## D5: 请求生命周期与错误映射

- **Decision**: Service Worker 内每个分析请求分配 `analysisId` 并持有对应 `AbortController`，超时 15s（003 修订：分析路径改为 90s，连接测试仍为 15s；输出预算 1500 → 4000 tokens）；新分析触发或用户关闭卡片时 abort 旧请求（全局至多 1 个进行中）。错误统一映射为中文提示：超时→"分析超时，请重试"；HTTP 401/403→"API 密钥无效或无权限，请在设置中检查"；HTTP 429→"调用频率超限，请稍后再试"；网络异常→"网络错误，请检查网络连接"；响应解析失败→"分析服务返回了无法解析的结果，请重试"；其余→"分析失败（{简述}）"。所有错误附"重试"与"打开设置"入口（FR-009）。
- **Rationale**: 超时 15s 对应规范 Edge Case；错误映射表让每个失败模式都可测试（对应 quickstart 场景）。
- **Alternatives considered**: 并发多分析（状态管理复杂化，违背"轻量洞察"定位）→ 否决。

## D6: 权限模型

- **Decision**: `permissions: ["storage", "contextMenus"]`；`host_permissions: ["http://*/*", "https://*/*"]`；内容脚本静态声明 `matches: ["<all_urls>"]`、`run_at: document_idle`。
- **Rationale**: `<all_urls>` 内容脚本支撑"所有网页划词"（澄清决策 #2）；host_permissions 覆盖 http/https 页面注入与 Service Worker 向用户自配 baseUrl 发起跨域 fetch（baseUrl 可能在任意域名，无法预先枚举）。浏览器受限页（chrome:// 等）浏览器原生不注入内容脚本、不显示扩展右键菜单，天然满足规范"入口不出现"的要求。
- **Alternatives considered**: `optional_host_permissions` 动态申请（首次配置后再请求，安装提示更温和）→ 记为后续可选优化，v1 不采用（增加首次配置复杂度，违背 5 分钟上手目标 SC-002）。

## D7: 界面语言

- **Decision**: v1 硬编码简体中文文案，不引入 `_locales` 国际化目录。
- **Rationale**: 规范明确默认界面语言简体中文；`_locales` 属于后续版本扩展点，v1 引入只增复杂度。
- **Alternatives considered**: Chrome i18n（`chrome.i18n` + `_locales/`）→ 推迟到需要多语言时迁移，迁移成本低（集中改文案常量）。

## D8: 历史记录读写与淘汰

- **Decision**: 历史以数组存于 `chrome.storage.local` 键 `history`，新记录头部插入，超 50 条时从尾部弹出淘汰（环形缓冲语义）；读写在 Service Worker 中完成（`popup` 与 `content` 均通过消息访问，不直连 storage）；写入失败静默降级（分析结果展示不受影响）。
- **Rationale**: 单一写入方（Service Worker）避免并发写冲突；存储失败不应拖垮核心分析链路。
- **004 增补**: 设置页同样通过这组消息读取/清除历史，不直连 `history` 键（只监听 `storage.onChanged` 用于刷新展示）；两处的条目渲染抽到共享模块 `lib/history-view.js`，单一写入方不变。
- **Alternatives considered**: IndexedDB（50 条文本记录体量过小，杀鸡用牛刀）→ 否决；`chrome.storage.session`（会话结束即失，不符"回看"需求）→ 否决。
