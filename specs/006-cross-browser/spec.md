# Feature Specification: 支持 Firefox 与 Safari（Cross-Browser Support）

**Feature Branch**: `006-cross-browser`

**Created**: 2026-12-18

**Status**: Implemented（2026-12-18）——自动化验证全部通过；Firefox 真机与 Safari 未实测，见文末"验证状态"

**Input**: User description: "我想让这一个工具，支持 Firefox、Safari"

## Clarifications

### Session 2026-12-18

（计划阶段向用户确认过的选择）

- **Safari**：Safari 扩展只能在 Mac 上用苹果的 Xcode 打包和测试，而开发环境是 Windows。本次做到"代码符合 Safari 的要求 + 文档写清在 Mac 上的打包步骤"，**不声称已在 Safari 上实测通过**
- **Firefox**：用户自己使用，采用"临时加载"的方式；不提交 Mozilla 签名、不上架商店
- **一份代码适配四个浏览器**：不拆成多份代码或多份清单
- **验证**：自动化测试 + Mozilla 官方校验工具；本机装有 Firefox 时再做一次真机加载检查

## User Scenarios & Testing *(mandatory)*

### User Story 1 - 在 Firefox 中使用 (Priority: P1)

Firefox 用户把扩展临时加载进浏览器后，可以完整使用已有功能：选中文字出现"分析商机"入口、浮层卡片展示结果、右键菜单"分析商机"、设置页（密钥、个人背景、测试连接）、历史回看、复制。

**Why this priority**: 用户明确要求支持 Firefox，这是本次最核心的交付。

**Independent Test**: 在 Firefox 的调试页加载扩展后，任意网页选中文字 → 分析 → 出结果；设置页可保存并能看到历史。

**Acceptance Scenarios**:

1. **Given** 已按说明临时加载扩展，**When** 用户打开任意普通网页并选中一段文字，**Then** 选区旁出现"分析商机"入口
2. **Given** 已配置密钥，**When** 触发分析，**Then** 卡片先显示加载状态，并在最长约 90 秒内给出结果
3. **Given** 分析进行超过 30 秒，**When** 用户继续等待，**Then** 分析照常完成，不会中途出现"扩展上下文已失效"之类的错误
4. **Given** 网页上有选中的文字，**When** 右键选"分析商机"，**Then** 开始分析
5. **Given** 用户点击"复制"，**When** 页面环境或浏览器不支持常规的复制方式，**Then** 仍能复制成功；实在失败时按钮明确显示"复制失败"
6. **Given** 用户想清除历史，**When** 第一次点"清除"，**Then** 按钮变为"再点一次确认清除"，此时放弃不会删除任何内容；再点一次才真正清除
7. **Given** 用户重启了 Firefox，**When** 再次打开浏览器，**Then** 扩展不再加载（未签名扩展的规则），说明文档已写明需要重新加载

---

### User Story 2 - Chrome / Edge 行为不变 (Priority: P1)

已经装好扩展的 Chrome / Edge 用户换成更新后的版本，所有功能与之前一致：分析、右键菜单、设置、历史、复制。

**Why this priority**: 跨浏览器改造不能破坏现有用户。

**Independent Test**: 现有的全部自动化测试继续通过；在 Chrome/Edge 上按原步骤加载后功能正常。

**Acceptance Scenarios**:

1. **Given** Chrome 或 Edge 版本不低于 121，**When** 用户按原步骤加载更新后的扩展，**Then** 各项功能与更新前一致
2. **Given** 用户重启了浏览器，**When** 再次在网页上右键，**Then** "分析商机"菜单仍在
3. **Given** Chrome 或 Edge 版本低于 121，**When** 用户加载扩展，**Then** 浏览器拒绝；说明文档写明最低版本为 121

---

### User Story 3 - Safari：代码兼容与打包指引 (Priority: P2)

Safari（macOS）扩展必须用苹果的 Xcode 打包。本次让同一份代码符合 Safari 的要求，并在文档里写清在 Mac 上打包与启用的步骤；实际效果留待在 Mac 上验证。

**Why this priority**: 用户要求支持 Safari，但开发环境无法打包和测试，所以交付到"能按步骤在 Mac 上转换"的程度。

**Independent Test**: 扩展清单包含 Safari 的版本声明；文档有完整的 Mac 操作步骤；代码不含 Safari 不支持的用法。

**Acceptance Scenarios**:

1. **Given** 用户在 Mac 上按文档步骤操作，**When** 执行苹果提供的转换命令，**Then** 得到一个可运行的 Xcode 工程
2. **Given** 该工程在 Xcode 中运行，**When** 用户在 Safari 的设置里启用扩展并允许访问网站，**Then** 扩展出现在 Safari 中
3. **Given** 读者查看兼容性说明，**When** 看到 Safari 一栏，**Then** 明确写着"需在 Mac 上打包，尚未实测"

---

### User Story 4 - 安装说明覆盖各个浏览器 (Priority: P2)

README 与随安装包附带的安装说明，为每个浏览器分别写明安装步骤，并说明各自最常见的安装问题。

**Why this priority**: 用户此前在另一台电脑上因为选错文件夹而安装失败，说明安装指引必须清楚。

**Independent Test**: 只看文档就能分别在 Chrome、Edge、Firefox 完成安装，并知道 Safari 该怎么做。

**Acceptance Scenarios**:

1. **Given** README 的"安装"部分，**When** 读者查看，**Then** Chrome、Edge、Firefox 各有独立的步骤，Safari 有单独的说明
2. **Given** 用户在 Firefox 加载扩展后重启浏览器，发现扩展不见了，**When** 查看常见问题，**Then** 能找到原因与处理办法
3. **Given** 读者查看"兼容性"，**When** 看到各浏览器的支持状态，**Then** 能看到各自的最低版本，以及哪些经过实测、哪些没有

---

### Edge Cases

- 后台在请求进行到一半时被回收（保活措施失效）：页面显示可重试的错误卡片，不会永远停在"加载中"
- 不支持常规复制方式的页面：改用兜底方式；兜底也失败时按钮显示"复制失败"，不影响其余功能
- Chrome / Edge 版本低于 121：浏览器拒绝加载，文档写明原因
- Firefox 临时加载后重启浏览器：扩展消失，属于浏览器对未签名扩展的规则
- Safari 里没有给扩展授予网站访问权限：页面上不出现入口，文档说明需要到 Safari 设置里允许
- 用户点了"清除"后改变主意：4 秒内不再操作，按钮自动恢复，不会误删历史

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: 扩展清单 MUST 同时声明 Chrome/Edge 与 Firefox/Safari 各自需要的后台脚本写法，由浏览器各取所需；MUST NOT 为此拆成多份代码或多份清单
- **FR-002**: 后台脚本 MUST 在两种后台运行方式下都能加载公共代码并注册全部监听
- **FR-003**: 对浏览器功能的调用 MUST 采用四种浏览器都支持的形式；MUST NOT 依赖只在部分浏览器可用的返回方式
- **FR-004**: 分析与测试连接进行期间，后台 MUST 采取保活措施，避免因空闲被回收；请求结束后 MUST 停止保活
- **FR-005**: 右键菜单 MUST 在四种浏览器里都存在，浏览器重启之后也 MUST 还在
- **FR-006**: 扩展清单 MUST 声明 Firefox 的固定扩展标识与最低版本 121、Safari 的最低版本 17，以及 Chrome/Edge 的最低版本 121
- **FR-007**: 复制 MUST 在常规方式不可用或失败时改用兜底方式；仍然失败时 MUST 给出可见提示
- **FR-008**: 清除历史 MUST 使用不依赖浏览器原生确认框的确认方式，并且 MUST 可以放弃
- **FR-009**: 设置页里让用户去浏览器里操作某一步的提示文字 MUST 与具体浏览器无关
- **FR-010**: README MUST 为 Chrome、Edge、Firefox 分别给出安装步骤，为 Safari 给出 Mac 上的打包步骤，并如实标明哪些经过实测、哪些没有
- **FR-011**: 随安装包附带的安装说明 MUST 覆盖上述浏览器
- **FR-012**: 打包工具 MUST 校验清单里两种后台写法引用的文件都存在

### Key Entities

不新增数据实体。

## Success Criteria *(mandatory)*

- **SC-001**: Firefox 用户照说明在 1 分钟内完成临时加载，并完成一次完整的"选中文字 → 分析 → 查看与复制结果"（人工确认）
- **SC-002**: 自动化测试覆盖 Chrome/Edge 所用的后台运行方式和 Firefox/Safari 所用的后台运行方式，全部通过
- **SC-003**: Mozilla 官方校验工具对扩展的检查结果为 0 个错误
- **SC-004**: 现有全部自动化测试继续通过，Chrome/Edge 功能不回归
- **SC-005**: 读者在"兼容性"一节 10 秒内能找到四个浏览器的支持状态与最低版本

## Assumptions

- Firefox 的使用方式是"自己使用、临时加载"：不提交 Mozilla 签名。Firefox 正式版重启后临时扩展会消失，这是浏览器规则
- Safari 的实际效果需要在 Mac 上验证；本次交付到"代码符合要求 + 步骤文档"为止
- 最低版本取各浏览器开始支持"同时声明两种后台写法"的版本：Chrome/Edge 121、Firefox 121；Safari 取 17，是未经实测的保守取值
- 移动端（包括 iPhone / iPad 上的 Safari）不在范围内
- 验证阶段需要联网临时下载 Mozilla 的官方校验工具，它不加入项目依赖

## Dependencies

- 001–005 的成品源码（`extension/`）

## 验证状态（2026-12-18，实现完成后如实记录）

| 项目 | 结果 |
|------|------|
| 9 个自动化套件（`node tests/*.test.mjs`） | 全部通过。其中 `cross-browser` 同时模拟了 Chrome/Edge 的后台运行方式与 Firefox/Safari 的事件页运行方式（SC-002、SC-004） |
| Mozilla 官方校验 `web-ext lint` | 0 个错误、2 个预期内的警告（缺"数据收集声明"——只有提交 Mozilla 签名才需要；"Firefox 会忽略 service_worker"——正是同时声明两种后台的原因）（SC-003） |
| Firefox 真机加载检查 | **没有做**：开发机上没有安装 Firefox。SC-001 与 US1 的各条场景需要用户在装有 Firefox 的电脑上人工确认 |
| 保活在真实 Firefox 里的效果（FR-004） | 已实现并有自动化测试；**在真实浏览器里的效果未验证**（research.md D3）。失效时的表现是可重试的错误卡片，不会卡死 |
| Firefox 是否给扩展"访问网站"的权限（US1 场景 1 的前提） | 按 Firefox 源码判断为临时加载时自动授予（research.md D10）；**未在真实 Firefox 上确认**。万一没有授予，README 与安装说明写了手动授权的排查办法 |
| Safari（US3） | **未实测**：只能在 Mac 上用 Xcode 打包，开发环境是 Windows |
| Chrome / Edge 真机运行 | 没有做真机运行，由自动化套件保证不回归 |
