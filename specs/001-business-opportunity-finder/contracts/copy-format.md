# Contract: 复制文本格式

**Feature**: `001-business-opportunity-finder` | **Date**: 2026-12-05

复制功能（FR-005）输出到剪贴板的结构化纯文本。粘贴到任意笔记工具保持可读。UI 按 `navigator.clipboard.writeText` 写入。

## 单条商机（卡片内每条商机项的复制按钮）

```text
【商机】{description}
难度：{difficulty}/5（{difficulty_reason}）   ← 003 增补：难度未知时写"难度：未知"；difficulty_reason 为空时不带括号
依据：{rationale}
变现：{monetization}
人群：{audience}
匹配：{match}        ← 002 增补：仅当 match 非空时输出此行，否则整行省略
提前准备：           ← 003 增补：列表为空时整个小节省略
  1. …
需满足的条件：        ← 003 增补：列表为空时整个小节省略
  1. …
```

## 完整分析（"复制全部分析"按钮）

```text
【划词商机分析】
来源：{pageTitle}（{pageUrl}）
时间：{YYYY-MM-DD HH:mm}
原文摘录：{textExcerpt}

1. {description}
   难度：{difficulty}/5（{difficulty_reason}）   ← 003 增补，规则同单条
   依据：{rationale}
   变现：{monetization}
   人群：{audience}
   匹配：{match}     ← 002 增补：仅当 match 非空时输出此行
   提前准备：        ← 003 增补：列表为空时整个小节省略
     1. …
   需满足的条件：     ← 003 增补：列表为空时整个小节省略
     1. …

2. {description}
   ...
```

- 序号连续（1-5）；商机项之间空一行。
- （003）提前准备 / 需满足的条件：每个列表项单独一行，缩进两个空格并从 1 编号。

## 无机会结果

```text
【划词商机分析】未发现明显商业机会
理由：{reason}
来源：{pageTitle}（{pageUrl}）
```

## 规则

- 全部为纯文本（无 Markdown 语法符号），换行符 `\n`。
- `{textExcerpt}` 与历史记录中的摘录一致（前 120 字符 + "…"）。
- 时间格式 `YYYY-MM-DD HH:mm`（本地时区）。
