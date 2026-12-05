# Contract: 扩展内部消息协议

**Feature**: `001-business-opportunity-finder` | **Date**: 2026-12-05

`content.js` / `popup` / `options` 与 `background.js`（Service Worker）之间的 `chrome.runtime.sendMessage` 消息契约。所有消息 `type` 字段以 `speckit-` 为前缀；每条消息含 `id`（分析用 `analysisId`，其余为随机串）。结构定义见 [data-model.md](../data-model.md)。

## content.js → background

### speckit-trigger-analyze（右键菜单触发，background → content）

```json
{ "type": "speckit-trigger-analyze", "id": "..." }
```

- 方向特殊：由 background（`chrome.contextMenus` onClicked）发给当前标签页的 content script。
- 语义：content 读取页面当前选区文本并走与入口按钮相同的分析流程；无有效选区时忽略。
- 响应：无。

### speckit-analyze（触发分析）

```json
{ "type": "speckit-analyze", "id": "analysisId", "text": "选中原文", "pageTitle": "...", "pageUrl": "..." }
```

- 响应（同一 sendMessage 的 reply，终态一次性返回）：

```json
{ "type": "speckit-analysis-result", "id": "analysisId", "status": "success", "opportunities": [ {"description":"...","rationale":"...","monetization":"...","audience":"..."} ] }
{ "type": "speckit-analysis-result", "id": "analysisId", "status": "no_opportunity", "reason": "..." }
{ "type": "speckit-analysis-result", "id": "analysisId", "status": "failed", "message": "中文错误", "canRetry": true, "canOpenSettings": true }
```

- 语义：新 `speckit-analyze` 到达时自动 abort 旧请求（旧 `id` 无响应返回，content 按"被新分析取代"处理）；收到 `failed` 且 `canRetry=true` 时卡片展示重试按钮（FR-009）。

### speckit-abort（取消分析）

```json
{ "type": "speckit-abort", "id": "analysisId" }
```

- 响应：`{ "type": "speckit-abort-ack", "id": "analysisId" }`；被取消的分析不写历史、`speckit-analyze` 无终态响应。

### speckit-get-settings（配置预检查，content → background）

```json
{ "type": "speckit-get-settings", "id": "..." }
```

- 语义：触发分析前检查配置是否就绪（FR-010，避免未配置时进入 loading）。
- 响应：`{ "type": "speckit-settings", "id": "...", "settings": { "baseUrl": "...", "apiKey": "...", "model": "..." } | null }`（未配置时为 `null`）。

### speckit-open-options（打开设置页，content → background）

```json
{ "type": "speckit-open-options", "id": "..." }
```

- 语义：卡片"打开设置"入口，background 调用 `chrome.runtime.openOptionsPage()`。
- 响应：`{ "type": "speckit-options-opened", "id": "...", "ok": true }`。

## popup / options → background（004：设置页同样读取与清除历史）

### speckit-get-history

```json
{ "type": "speckit-get-history", "id": "..." }
```

- 响应：`{ "type": "speckit-history", "id": "...", "records": [AnalysisRecord...] }`（倒序，≤50 条）

### speckit-clear-history

```json
{ "type": "speckit-clear-history", "id": "..." }
```

- 响应：`{ "type": "speckit-history-cleared", "id": "...", "ok": true }`

## options → background

### speckit-test-connection（测试连接）

```json
{ "type": "speckit-test-connection", "id": "...", "settings": { "baseUrl": "...", "apiKey": "...", "model": "..." } }
```

- 语义：用表单当前值（未保存也可测）按 [llm-api.md](./llm-api.md) 连接测试规则发起最小请求。
- 响应：`{ "type": "speckit-test-result", "id": "...", "ok": true|false, "message": "中文结果" }`
