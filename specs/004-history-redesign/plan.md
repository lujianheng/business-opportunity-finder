# Implementation Plan: 设置页分析历史与历史条目版式重做

**Branch**: `004-history-redesign` | **Date**: 2026-12-05 | **Spec**: [spec.md](./spec.md)

## Summary

把历史列表的渲染从弹窗抽成共享模块 `lib/history-view.js`（样式 `lib/history.css`），工具栏弹窗与设置页共用。条目 = "事件"标签与时间 → 标题（当时选中的文字）→ 状态行（有机会 · N 条商机 / 无机会 / 失败）→ 带底色的"商机"分区（每条商机为默认折叠的一行：标题 + 难度数字，列标题"难度"，展开后是带底色的关键词标签）。`mount()` 统一负责拉取、清除、存储变化自动刷新与读取失败提示。设置页新增"分析历史"区域接入同一模块。

## Technical Context

沿用 001–003（MV3、vanilla JS、无构建）。本次要点：

- **共享视图**：`SPECKIT.historyView`（`renderRecord` / `mount`），全部用 `textContent` 渲染，不解析 HTML
- **数据通路不变**：设置页与弹窗一样通过后台消息读/清历史（`speckit-get-history` / `speckit-clear-history`），后台仍是历史唯一的写入方（research.md D8）
- **自动同步**：监听 `chrome.storage.onChanged` 的 `history` 键，变化即重绘
- **读取失败可见**：`lastError` / 无响应或响应异常 / 5 秒无回音（看门狗 `LIMITS.HISTORY_WATCHDOG_MS`）→ 显示失败提示，不显示"暂无分析记录"；迟到的正常响应仍会覆盖提示
- **折叠**：原生 `<details>/<summary>`，默认不展开；历史里不提供排序（保持分析时的顺序）
- **样式隔离**：类名前缀 `skh-`；设置页的全局 `button` 样式由类选择器覆盖；视图自带字号，不依赖页面默认值（设置页默认 16px、弹窗 13px）

## Constitution Check

宪法未批准 → 无约束。未引入新依赖、新权限或新的数据写入方；新增 2 个文件（`lib/history-view.js`、`lib/history.css`）。✅

## Project Structure

新增：`lib/history-view.js`、`lib/history.css`、`tests/history-view.test.mjs`、`specs/004-history-redesign/`
修改：`lib/constants.js`、`popup/popup.{html,js,css}`、`options/options.{html,js}`、`tests/{popup,options-page,wiring}.test.mjs`、001 规范/契约/quickstart、`README.md`

## Complexity Tracking

（无违规）
