# Implementation Plan: 个人画像与针对性商机推荐

**Branch**: `002-personal-profile-targeting` | **Date**: 2026-12-05 | **Spec**: [spec.md](./spec.md)

## Summary

在 001 的 BYOK 分析链路上扩展：设置页新增"个人信息"区（5 个选填字段，存 `chrome.storage.local` 键 `profile`）；`handleAnalyze` 读取画像并注入提示词（全空则不注入）；商机对象新增**可选** `match` 字段（匹配点），浮层卡片/复制/历史详情四处同步展示；模型不返回 match 时自然退化，保证向后兼容。

## Technical Context

沿用 001（见 `specs/001-business-opportunity-finder/plan.md`）：MV3、vanilla JS、OpenAI 兼容 fetch、Shadow DOM。新增仅：

**Storage**: `chrome.storage.local` 新键 `profile`（Profile 实体，5 字段各 ≤200 字符）

**Prompt**: system prompt 增加画像上下文段与 match 字段输出要求；画像空时该段整体省略

**Contract deltas**（对 001 contracts 的增补，见各文件"002 增补"标注）：
- `llm-api.md`：user prompt 可含【用户背景】段；opportunity 增加 optional `match`
- `copy-format.md`：单条/完整格式增加可选"匹配："行
- `data-model.md`：新增 Profile 实体

## Constitution Check

001 宪法仍未批准 → 无约束。设计无新增复杂度（一个存储键 + 提示词段 + 一个可选字段）。✅

## Project Structure

无新文件；改动：`lib/constants.js`、`options/options.html`、`options/options.js`、`background.js`、`lib/copy-format.js`、`content/overlay.js`、`popup/popup.js`、`tests/*`、`README.md`。

## Complexity Tracking

（无违规）
