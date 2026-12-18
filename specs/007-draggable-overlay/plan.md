# Implementation Plan: 浮层可拖动——选区旁的按钮与结果卡片

**Branch**: `007-draggable-overlay` | **Date**: 2026-12-18 | **Spec**: [spec.md](./spec.md)
**Input**: Design artifacts from `/speckit-plan` — this is a small UI change; the design is contained in this document.

## Summary

把 `content/overlay.js` 里原本只挂在结果卡片标题栏上的拖动逻辑，抽成一个通用的 `makeDraggable(el, opts)`，同时用于结果卡片（整个卡片表面）和选区旁的"分析商机"按钮。拖过的位置仍然只在当时有效，不新增任何存储或设置。

## Technical Context

**Language/Version**: 原生 JavaScript（经典脚本），无构建步骤
**Primary Dependencies**: 无新增；沿用 Pointer Events（`pointerdown` / `pointermove` / `pointerup` / `setPointerCapture`）
**Storage**: 不涉及
**Testing**: `tests/overlay.test.mjs`（真实 `overlay.js` + 极简假 DOM，事件冒泡、指针捕获有记录）
**Target Platform**: Chrome 121+ / Edge 121+ / Firefox 121+ / Safari 17+（桌面）
**Constraints**: 不改变卡片"关闭后重新贴着选区"的既有行为（001 FR-011）；不新增文案以外的常量

## Constitution Check

- 规范驱动：本功能有独立的 `specs/007-draggable-overlay/`（spec / plan / tasks）✅
- 测试先行：先补 `overlay.test.mjs` 的断言，看到失败，再实现 ✅
- 无构建、无第三方依赖 ✅
- 界面从简：不新增按钮或工具栏，只让已有元素可以拖，并给小按钮加一条悬停提示 ✅

## Project Structure

### Documentation (this feature)

```text
specs/007-draggable-overlay/
├── spec.md
├── plan.md
└── tasks.md
```

### Source (in place)

```text
content/overlay.js     makeDraggable 泛化；卡片与小按钮接入；滚动条判定
lib/constants.js       TEXTS.entryHint（小按钮的悬停提示）
tests/overlay.test.mjs 新增拖动断言；原有断言改为针对卡片
```

## 设计决定

### D1: 一个通用的 `makeDraggable(el, opts)`

- 001 的拖动逻辑绑定在标题栏上（监听、指针捕获、移动监听都挂在 `head`）。改为挂在被拖的元素本身：卡片与小按钮各调用一次。
- `opts.skip(e)`：按下点是否不能当拖动起点；`opts.onDragged()`：第一次真正移动后回调（卡片用它置 `cardMoved`，按钮用它标记"这次按压是拖动"）。
- 3 像素阈值、指针捕获、"左键已松开即结束"的兜底原样保留。

### D2: 卡片的"不能拖"判定

- 从按下点向上走到卡片本身，途中有 `button`、`summary`、`a`、`input`、`textarea`、`select` 就不拖——这些元素有自己的点击行为。
- 内容区（`.sk-body`）的滚动条上不拖：指针落在 `clientWidth` / `clientHeight` 之外（滚动条占据的位置）时视为滚动操作。
- 不把正文设为 `touch-action: none`，保留触摸滚动；标题栏原有的 `touch-action: none` 保留。

### D3: 按钮拖动后的点击抑制

- 浏览器在一次"按下—移动—抬起"之后会补发 `click`（取消 `pointerdown` 的默认行为不会取消 `click`）。按钮记一个 `entryDragged` 标记：拖动过就吞掉紧随其后的那一次 `click`，之后的点击照常。

### D4: 位置不记忆

- 不引入存储。按钮的位置在选区变化时由 `placeFixed` 重新计算（原有行为）；卡片的 `cardMoved` 在 `closeCard()` 时复位（原有行为）。

## 风险与未验证项

- 假 DOM 验证的是判定逻辑与坐标计算；真实浏览器里的指针事件派发、页面自身脚本对指针事件的干扰、拖动手感，假 DOM 测不出来。指针事件派发已在 ZCode 内置浏览器（Chromium 内核）里确认，见 `tasks.md`；页面脚本干扰、Firefox / Safari、触摸屏仍未验证。
