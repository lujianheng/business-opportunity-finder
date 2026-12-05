# Contract: LLM API 调用（OpenAI 兼容）

**Feature**: `001-business-opportunity-finder` | **Date**: 2026-12-05

插件与用户自配大模型服务之间的唯一外部接口。调用方：`background.js`（Service Worker）。协议细节见 [research.md D1/D2](../research.md)。

## 请求

```text
POST {baseUrl}/chat/completions
Headers:
  Content-Type: application/json
  Authorization: Bearer {apiKey}
```

```json
{
  "model": "{settings.model}",
  "messages": [
    { "role": "system", "content": "<见下方 System Prompt>" },
    { "role": "user", "content": "<见下方 User Prompt 模板>" }
  ],
  "temperature": 0.4,
  "max_tokens": 4000,
  "response_format": { "type": "json_object" }
}
```

- `max_tokens`：4000（003 修订：商机字段变多，原 1500 不足以容纳 5 条完整 JSON）。
- `response_format`：优先附带；若服务商返回 4xx（不支持该参数），移除后重试一次。
- 超时（003 修订）：分析 90s、连接测试 15s（AbortController）；同一时刻至多 1 个进行中请求。

### System Prompt（要点，实现时按此组织）

- 角色：商业机会分析师。
- 输入：网页选中文本 + 来源页标题/URL（仅作上下文）。
- 要求：找出选中文本中蕴含的 1-5 条真实可行的商业机会；`rationale` 必须引用原文信息；若确实没有明显机会，必须诚实输出 `has_opportunity=false` 并给出理由，严禁编造；全部使用简体中文；只输出 JSON，并给出完整的 JSON 形状示例。
- 每条机会的字段（003 修订）：`description`/`rationale`/`monetization`/`audience` 四个非空字符串；`difficulty`（0-5 的整数，0 最容易、5 最难；综合考量资金与资源门槛、所需技能经验、竞争程度、落地周期与风险）；`difficulty_reason`（为什么是这个难度，点出最主要的难易因素）；`preparations`（要提前准备的东西，字符串数组）；`prerequisites`（要做这件事需满足的条件，字符串数组）。
- 精炼要求（003）：每个字段一两句话；`preparations` 与 `prerequisites` 各 1-4 条、每条一句话——用于控制响应长度与等待时间。
- 提供【用户背景】时（002）：先理解用户的经历、技能、资源与兴趣，优先推荐与其背景匹配、以其自身条件做得成的机会，并为每条输出 `match`（匹配点）；关联确实很弱时在 `match` 中如实说明，不牵强附会。未提供时 `match` 为空字符串。

### User Prompt 模板

```text
【用户背景】（002 增补：个人信息为空时此段整体省略；置于选中文本之前，使 system + 背景构成稳定前缀，便于服务商复用前缀缓存）
{profile}            ← 用户填写的自由文本（简历或自我介绍），截断至 4000 字符

【选中文本】
{text}

【来源页面】{pageTitle}（{pageUrl}）

请按系统指令分析其中的商业机会，只输出 JSON。
```

- 2026-12-05 修订：个人信息改为单个自由文本框，原样放入【用户背景】，不做字段拆解。早期 5 字段对象形式的存量数据仍可读取：转换为"标签：内容"的多行文本。

- `text` 超过 6000 字符时截断（对应超长 Edge Case）。

## 响应（模型必须返回的 JSON 结构）

```json
{
  "has_opportunity": true,
  "reason": "无机会时的简要理由；有机会时可为空字符串",
  "opportunities": [
    {
      "description": "机会一句话描述",
      "rationale": "判断依据，引用原文信息",
      "monetization": "潜在变现方式",
      "audience": "目标人群",
      "match": "与用户背景的匹配点（002 增补，可选；无画像时为空字符串或省略）",
      "difficulty": 3,
      "difficulty_reason": "为什么是这个难度（003 增补）",
      "preparations": ["要提前准备的东西（003 增补，字符串数组）"],
      "prerequisites": ["需满足的条件（003 增补，字符串数组）"]
    }
  ]
}
```

### 校验规则（解析后强制执行）

1. `has_opportunity=true` ⇔ `opportunities` 为 1-5 条且每条四字段均为非空字符串
2. `has_opportunity=false` ⇒ `opportunities=[]` 且 `reason` 非空
3. 违反规则或 JSON 解析失败 → 按错误处理："分析服务返回了无法解析的结果，请重试"
4. （002 增补）`match`：可选；存在时必须为字符串（允许空串），非字符串视为该字段缺失并丢弃，不影响商机本身有效性
5. （003 增补）新增字段一律**宽松降级**，MUST NOT 导致整次分析失败：`difficulty` 接受数字或数字字符串，四舍五入并限制到 0–5，无法解析记为未知（`null`）；`difficulty_reason` 非字符串置空串；`preparations`/`prerequisites` 非数组或含非字符串项时，丢弃不合法项（结果可为空数组）

## 错误映射（→ 中文 UI 提示，FR-009）

| 条件 | UI 提示 |
|------|---------|
| 超时（分析 90s / 连接测试 15s，003 修订）/ abort 且非用户取消 | 分析超时，请重试 |
| HTTP 401 / 403 | API 密钥无效或无权限，请在设置中检查 |
| HTTP 429 | 调用频率超限，请稍后再试 |
| 网络异常（fetch reject） | 网络错误，请检查网络连接 |
| 校验规则失败 / JSON 解析失败 | 分析服务返回了无法解析的结果，请重试 |
| 其他 HTTP 错误 | 分析失败（{HTTP 状态简述}） |

所有错误均附"重试"与"打开设置"入口。

## 连接测试（选项页"测试连接"按钮）

- 复用同一请求格式，`max_tokens: 8`、提示词为最小问候、不带 `response_format`、超时 15s，验证：HTTP 200 且返回非空文本。
- 返回给选项页：`ok` + 中文结果消息（成功/失败原因复用上方错误映射）。
