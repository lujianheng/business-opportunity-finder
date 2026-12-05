# Implementation Plan: 划词商机发现插件（Business Opportunity Finder）

**Branch**: `001-business-opportunity-finder` | **Date**: 2026-12-05 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `/specs/001-business-opportunity-finder/spec.md`

## Summary

在 Chrome/Edge 桌面版上实现"划词→召唤→商机分析"的浏览器扩展：内容脚本负责划词检测与页面内浮层卡片 UI（Shadow DOM 样式隔离）；Service Worker 负责右键菜单、调用用户自配的 OpenAI 兼容大模型接口（BYOK，超时/中止/错误映射）、分析与历史记录管理；设置与历史（≤50 条）存 `chrome.storage.local`。纯 JavaScript + Manifest V3，无构建步骤。

## Technical Context

**Language/Version**: JavaScript（ES2022，ES Modules）；Manifest V3；无框架、无构建工具链

**Primary Dependencies**: Chrome/Edge Extension APIs（静态 content scripts、contextMenus、storage、tabs）；直接 `fetch` 调用 OpenAI 兼容 Chat Completions 接口（不引入任何 SDK）

**Storage**: `chrome.storage.local`（设置 <1KB + 历史环形缓冲 ≤50 条，远低于 10MB 配额）

**Testing**: 以 [quickstart.md](./quickstart.md) 手动验证场景为主（加载 unpacked 扩展逐场景核对 FR/SC）；LLM 响应容错解析逻辑可选配独立 Node 单测

**Target Platform**: Chrome 114+ / Edge 114+ 桌面版（Windows/macOS），Manifest V3

**Project Type**: browser-extension（Manifest V3，单扩展项目）

**Performance Goals**: 触发分析→结果展示 p90 ≤ 10s（主要受模型服务速度制约，见 SC-001）；划词后入口按钮出现 ≤ 150ms；卡片打开/复制/取消等本地交互 ≤ 100ms

**Constraints**: MV3 CSP 禁止远程代码（只 fetch JSON 数据，绝不加载/eval 远程脚本）；API 密钥仅存本机 `chrome.storage.local`、不上传到任何第三方；仅用户主动触发时发送选中文本（附页面标题与 URL 作上下文）；单请求超时 15s（AbortController）；同一时刻至多 1 个进行中分析，新分析自动中止旧请求；历史仅保留最近 50 条自动淘汰

**Scale/Scope**: 单用户本机扩展；约 10 个源文件、~1000 行以内；界面语言简体中文（硬编码）

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

宪法尚未批准（`.specify/memory/constitution.md` 仍为模板占位，无任何已批准原则）→ 无项目级治理约束需要强制。

**GATE 结果：通过（无适用约束）。** Phase 1 设计后复查：单一扩展项目、单一语言、无多余技术栈，未引入任何需要宪法豁免的复杂度。✅

## Project Structure

### Documentation (this feature)

```text
specs/001-business-opportunity-finder/
├── plan.md              # This file (/speckit-plan command output)
├── research.md          # Phase 0 output (/speckit-plan command)
├── data-model.md        # Phase 1 output (/speckit-plan command)
├── quickstart.md        # Phase 1 output (/speckit-plan command)
├── checklists/
│   └── requirements.md  # Spec quality checklist (/speckit-specify command)
├── contracts/           # Phase 1 output (/speckit-plan command)
└── tasks.md             # Phase 2 output (/speckit-tasks command - NOT created by /speckit-plan)
```

### Source Code (repository root)

```text
extension/
├── manifest.json            # MV3 清单：权限、内容脚本、Service Worker、options 页
├── background.js            # Service Worker：右键菜单、消息路由、LLM 请求（超时/中止/错误映射）、历史读写
├── content/
│   ├── content.js           # 划词检测（mouseup + selectionchange 防抖）、浮层入口按钮定位、消息收发
│   └── overlay.js           # 浮层卡片 UI（Shadow DOM 隔离）：加载/结果/无机会/错误/过短提示、复制、取消
├── options/
│   ├── options.html         # 设置页：服务商预设、接口地址、模型名、API 密钥、连接测试
│   └── options.js
├── popup/
│   ├── popup.html           # 工具栏弹窗：历史面板（≤50 条倒序）、清除全部（带确认）、设置入口
│   ├── popup.js
│   └── popup.css
└── assets/
    └── icons/               # 16/32/48/128 png 图标
```

**Structure Decision**: 单一扩展项目（无前后端之分、无 monorepo）。三种 UI 载体各归其位：`content/`（页面内浮层）、`popup/`（工具栏历史面板）、`options/`（设置页）；所有特权操作（跨域 LLM 请求、右键菜单、历史写入）集中在 `background.js` Service Worker，内容脚本保持无特权纯 UI。无构建工具链，浏览器"加载已解压"即可运行。

## Complexity Tracking

> 宪法检查无违规，本节留空。

| Violation | Why Needed | Simpler Alternative Rejected Because |
|-----------|------------|-------------------------------------|
| （无） | — | — |
