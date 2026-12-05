# Phase 1 Data Model: 划词商机发现插件

**Feature**: `001-business-opportunity-finder` | **Date**: 2026-12-05

运行时数据模型。全部持久化于 `chrome.storage.local`（由 Service Worker 独占读写，见 [research.md D8](./research.md)）；UI 层内存对象与消息负载结构与此对齐。

## 实体

### Profile（个人画像）— storage 键：`profile`（002 增补；2026-12-05 修订为自由文本）

| 字段 | 类型 | 校验规则 | 说明 |
|------|------|----------|------|
| *（整体即字符串）* | string | ≤4000 字符，选填 | 用户在单个文本框填写的自由文本：简历文字或一段自我介绍；不做结构化解析 |

- 约束：空字符串或缺失 = 未提供画像（分析行为与 001 等价）；仅存本机；仅在用户主动分析时发送。
- 存量兼容：早期版本存的是 `{career, skills, resources, interests, notes}` 对象，读取时自动合并为"标签：内容"的多行文本；用户再次保存后即变为字符串。
- Opportunity 实体增补可选字段：`match`（string，可空）——匹配点说明；画像存在时应非空，画像不存在时为空。

### Setting（设置）— storage 键：`settings`

| 字段 | 类型 | 校验规则 | 说明 |
|------|------|----------|------|
| `baseUrl` | string | 必填；必须是 `https://` 开头（允许 `http://` 仅用于本地调试地址如 Ollama）；保存时去除尾部 `/` | OpenAI 兼容接口基地址，如 `https://open.bigmodel.cn/api/paas/v4` |
| `apiKey` | string | 必填；非空白 | 用户自备 API 密钥，仅存本机 |
| `model` | string | 必填；非空白 | 模型名，如 `glm-4-flash`、`deepseek-chat` |

- 约束：三字段均有效才算"已配置"（FR-010 判定依据）；无其他配置项。
- 默认值：`settings` 缺失 = 未配置；选项页预设服务商仅预填 `baseUrl`/`model` 建议值，`apiKey` 永远留空由用户输入。

### SelectionContext（选中文本）— 仅存在于消息中，不持久化

| 字段 | 类型 | 说明 |
|------|------|------|
| `text` | string | 选中的原文（超长截断至 6000 字符，仅用于发送；卡片提示"仅分析了前 N 字"） |
| `pageTitle` | string | `document.title` |
| `pageUrl` | string | 页面 URL（仅作为上下文，历史中同存） |
| `selectedAt` | ISO 8601 string | 触发分析的时间 |

### Opportunity（商机项）— 内嵌于 AnalysisRecord，不独立存储

| 字段 | 类型 | 校验规则 |
|------|------|----------|
| `description` | string | 非空；机会一句话描述 |
| `rationale` | string | 非空；判断依据（应引用原文信息） |
| `monetization` | string | 非空；潜在变现方式 |
| `audience` | string | 非空；目标人群 |
| `difficulty` | number \| null | 003 增补：0–5 的整数（5 最难）；无法解析为 null（未知） |
| `difficulty_reason` | string | 003 增补：难度说明，可空 |
| `preparations` | string[] | 003 增补：提前准备，可为空数组 |
| `prerequisites` | string[] | 003 增补：需满足的条件，可为空数组 |

- 约束：单条分析结果含 1-5 条（FR-003）；语言为简体中文（FR-007）。

### AnalysisRecord（分析记录）— storage 键：`history`（数组）

| 字段 | 类型 | 校验/说明 |
|------|------|----------|
| `id` | string | 唯一；触发时生成（`timestamp-random` 形式） |
| `triggeredAt` | ISO 8601 string | 触发时间；列表按此倒序 |
| `textExcerpt` | string | 选中文本摘录（前 120 字符 + 省略号） |
| `pageTitle` / `pageUrl` | string | 来源页面 |
| `status` | enum | `success`（有商机）/ `no_opportunity`（诚实无机会）/ `failed`（分析失败） |
| `opportunities` | Opportunity[] | 仅 `success` 时非空（1-5 条） |
| `reason` | string | `no_opportunity` 时的简要理由 |
| `errorReason` | string | `failed` 时的中文错误简述 |

- **保留策略**（FR-006 + 澄清 #3）：新记录头部插入；数组长度 >50 时从尾部淘汰最旧；一键清除 = 清空 `history`。
- **取消的分析不产生记录**（用户主动取消 ≠ 失败）。

## 状态转移

### 分析会话（页面内，非持久）

```text
idle ──点击入口──► loading ──成功──► success（展示商机列表）
                     │──has_opportunity=false──► no_opportunity（展示理由）
                     │──错误/超时/解析失败──► failed（中文错误 + 重试 + 设置入口）
                     │──用户关闭卡片/新分析──► (中止请求，回到 idle)
success/no_opportunity/failed ──重试──► loading（同一卡片内重新开始）
选中文本<10字符 ──点击入口──► short-text（"仍然分析"→loading）
```

### AnalysisRecord 生命周期

```text
创建于分析终态（success / no_opportunity / failed）时 → 头部插入 history
→ 淘汰：长度>50 时移除最旧 → 终结：清除全部 或 被淘汰
```

## 存储布局

```text
chrome.storage.local:
├── settings: { baseUrl, apiKey, model }        # <1KB
└── history:  AnalysisRecord[]                  # ≤50 条，头部最新
```

- 配额：两者合计远低于 `chrome.storage.local` 默认 10MB 上限。
- 写入策略：每次分析终态后单次写入 `history`；失败静默降级（不阻塞结果展示，见 research D8）。
