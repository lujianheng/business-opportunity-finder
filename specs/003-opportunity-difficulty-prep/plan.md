# Implementation Plan: 机会难度评估、准备事项与折叠展示

**Branch**: `003-opportunity-difficulty-prep` | **Date**: 2026-12-05 | **Spec**: [spec.md](./spec.md)

## Summary

在 001/002 的链路上扩展：提示词要求每条商机额外输出 `difficulty`（0–5）、`difficulty_reason`、`preparations[]`、`prerequisites[]`；后台归一化（宽松降级，不因新增字段失败）；结果卡片把每条商机改为原生 `<details>/<summary>` 折叠项（标题行 = 难度徽标 + 标题），加排序工具栏；复制格式与历史面板同步显示。为容纳变长的响应，分析输出预算 1500 → 4000 tokens、超时 15s → 90s。

## Technical Context

沿用 001/002（MV3、vanilla JS、Shadow DOM、OpenAI 兼容 fetch）。本次要点：

- **Prompt**：system prompt 列全字段并给出 JSON 形状；要求字段精炼（每字段一两句话、列表各 1–4 条）
- **Normalization**：`normalizeDifficulty`（数字/数字字符串 → 四舍五入并钳位 0–5，否则 null）、`normalizeStringList`；新增字段宽松，原四字段保持严格
- **callLLM**：改为 options 对象 `{ messages, signal, maxTokens, timeoutMs, validate, jsonMode }`；顺带移除引用已不存在常量的默认分支
- **Card**：`<details>` 默认折叠（原生键盘可达）；排序只移动已有节点（保留展开状态）；`toggle` 后重新做视口收敛；卡片 `max-height: min(560px, calc(100vh - 16px))`
- **Storage**：`AnalysisRecord.opportunities` 原样带新增字段，无需迁移

## Constitution Check

宪法未批准 → 无约束。未引入新依赖、新文件或新权限。✅

## Project Structure

无新文件；改动：`lib/constants.js`、`background.js`、`content/overlay.js`、`lib/copy-format.js`、`popup/popup.js`、`popup/popup.css`、`tests/*`、001 契约与文档。

## Complexity Tracking

（无违规）
