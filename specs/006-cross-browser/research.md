# Phase 0 Research: 支持 Firefox 与 Safari

本文档记录 plan.md Technical Context 中各项技术决定的依据。带【已查证】的条目来自官方文档（2026-12-18 查阅）；带【假设】的条目无法在开发环境里验证，已如实告知用户。

## D1: 一份清单同时声明两种后台写法

- **Decision**：`background` 里同时写 `service_worker: "background.js"` 与 `scripts: ["lib/constants.js", "lib/copy-format.js", "background.js"]`，不拆成多份代码或清单。
- **Rationale**：【已查证】MDN "manifest.json/background" 的 Cross-browser Manifest V3 background scripts 一节明确给出这种写法：支持 Service Worker 的浏览器用 `service_worker`，其余用 `scripts`；Firefox 不支持 `background.service_worker`，Safari 在两者都存在时默认用 `scripts`。Chrome 121 起才会忽略 MV3 清单里的 `scripts`，更早的版本拒绝加载；Firefox 121 起才会在清单含 `service_worker` 时照常启动事件页。
- **Alternatives considered**：为 Firefox 另建一份清单（需要构建步骤，违背"无构建"的现状）；改用 MV2（Chrome 已不支持）。

## D2: 接口调用统一用 chrome.* 的回调形式

- **Decision**：所有浏览器接口调用都用 `chrome.*` 的回调形式；存储读写封装为 `storageGet` / `storageSet`，对外仍返回 Promise。不引入 webextension-polyfill。
- **Rationale**：【已查证】回调形式在 Chrome、Edge、Firefox、Safari 里都可用。不带回调时的 Promise 返回值在 Firefox / Safari 的 `chrome.*` 下不保证存在，所以原先直接 `.then()` 的存储调用需要改写。
- **Alternatives considered**：全面改用 `browser.*`（Firefox 的 `browser.*` 不接受回调参数，现有大量回调式调用要全部重写）；引入 webextension-polyfill（新增第三方依赖与构建步骤）。

## D3: 请求期间的保活

- **Decision**：分析 / 测试连接进行期间，每 20 秒调用一次 `chrome.runtime.getPlatformInfo`，结束后停止。
- **Rationale**：【已查证】Firefox 的事件页空闲约 30 秒就会被回收（首选项 `extensions.background.idle.timeout`；Bugzilla 1851373 记录了进行中的任务因此被中断），而一次分析最长需要 90 秒。调用扩展接口会重置空闲计时。【假设】这一保活方式在真实 Firefox 里的效果没有在开发环境验证过；保活失效时内容脚本会通过 `lastError` 显示可重试的错误卡片，不会永远停在"加载中"。
- **Alternatives considered**：`alarms`（需要新增权限，最小间隔 1 分钟，赶不上 30 秒的空闲时限）；不处理（接受分析中途失败）。

## D4: 右键菜单的注册时机

- **Decision**：Service Worker 保持原样（`runtime.onInstalled` 里注册）；事件页每次启动时在顶层注册。
- **Rationale**：Chrome / Edge 的现有行为不改，避免每次后台被唤醒都重建菜单。事件页会被反复加载，浏览器重启之后也需要重新注册，所以必须在顶层做。【假设】Firefox ≥ 106 与 Safari 在 `onInstalled` 里注册的菜单是否能跨浏览器重启保留，没有查到明确结论；顶层注册不依赖这一点。
- **Alternatives considered**：全部改成顶层注册（会改变 Chrome / Edge 的行为）。

## D5: 复制的兜底方式

- **Decision**：`navigator.clipboard.writeText` 不可用时**同步**用隐藏的 `textarea` + `document.execCommand("copy")` 兜底；可用但被拒绝时再兜底一次。
- **Rationale**：http 页面属于非安全环境，没有 Clipboard API；`execCommand` 已标记为弃用，但四种浏览器都支持，且只在点击事件的处理过程中使用——复制命令要求"用户刚操作过"，所以没有异步接口时必须在点击事件的原调用栈里同步兜底，不能等到 Promise 回调里再做。兜底过程中会保存并恢复页面选区，用户划选的文字不会因此失去高亮。
- **Alternatives considered**：只在 https 页面提供复制（功能倒退）；无论有没有异步接口都先等 Promise 再兜底（可能错过"用户刚操作过"的有效期）。

## D6: 清除历史改为"再点一次确认"

- **Decision**：不再使用原生 `confirm()`；第一次点击把按钮置为待确认状态（4 秒后自动恢复），再点一次才清除。
- **Rationale**：【假设】原生确认框在 Firefox / Safari 的工具栏弹窗里能否正常工作，无法在开发环境验证。改成页内确认后四种浏览器行为一致，也避免弹窗因失焦而关闭。
- **Alternatives considered**：保留 `confirm()`（存在"点了没反应"的风险）。

## D7: 扩展标识与最低版本

- **Decision**：`browser_specific_settings.gecko.id = "business-opportunity-finder@lujianheng"`，`strict_min_version = "121.0"`；`safari.strict_min_version = "17.0"`；`minimum_chrome_version = "121"`。不加 `data_collection_permissions`。
- **Rationale**：【已查证】Firefox 的扩展标识须符合邮箱样式（`^[a-zA-Z0-9-._]*@[a-zA-Z0-9-._]+$`，不超过 80 个字符），Chrome 会忽略 `browser_specific_settings`。Firefox 的最低版本取决于 D1。`data_collection_permissions` 只在向 addons.mozilla.org 提交签名时才是必需的，而用户选择的是"自己使用、临时加载"；它属于需要本人确认的声明，本次不替用户填写。【假设】Safari 17 是未经实测的保守取值。
- **Alternatives considered**：使用 GUID 作为扩展标识（不便记忆）；把最低版本定得更高（没有依据）。

## D8: Safari 的边界

- **Decision**：代码与清单符合 Safari 的要求，文档写清在 Mac 上的打包步骤；不生成 Xcode 工程，不声称实测通过。
- **Rationale**：【已查证】苹果官方文档：Safari web extension 以 macOS / iOS 应用的扩展形式提供，"Use Xcode to package your extension for testing and distribution, and join the Apple Developer Program to distribute Safari web extensions"，Xcode 自带转换用的命令行工具。开发环境是 Windows，无法打包或测试。
- **Alternatives considered**：手工编写 Xcode 工程（极易出错且无法验证）；本次不做 Safari（用户选择要做代码兼容）。

## D9: 验证手段

- **Decision**：9 个自动化套件 + Mozilla 官方校验工具（`web-ext lint`）；本机装有 Firefox 时再做一次真机加载检查。
- **Rationale**：开发环境是 Windows，Safari 无法验证；Firefox 在本机标准安装路径下未发现，真机检查视实际情况而定。`web-ext lint` 使用的是 Mozilla 审核扩展时所用的同一套规则（addons-linter），能在不启动浏览器的情况下发现清单与用法上的不兼容。
- **结果（2026-12-18）**：9 个套件全部通过；`web-ext lint` 0 个错误、2 个预期内的警告（`MISSING_DATA_COLLECTION_PERMISSIONS`——只有提交 Mozilla 签名才需要，按 D7 不填；`BACKGROUND_SERVICE_WORKER_IGNORED`——Firefox 会忽略 `service_worker` 改用 `background.scripts`，印证了 D1）。**真机检查没有做**：注册表 `App Paths\firefox.exe`、常见安装目录、PATH 均未找到 Firefox。
- **Alternatives considered**：仅靠自动化测试（覆盖不到浏览器对清单的解析规则）。

## D10: Firefox 会不会在临时加载时给"访问网站"的权限（实现期间补充）

- **Decision**：不改清单；在安装说明与常见问题里写明"网页上不出现入口时，到 about:addons 的权限选项卡里勾选访问网站的权限"。
- **Rationale**：【已查证，Firefox 源码 `toolkit/components/extensions/Extension.sys.mjs`】Firefox 对 MV3 扩展启用了"来源控制"（origin controls）：清单里的 `host_permissions` 不再默认算作必需权限，只在扩展以"安装"为启动原因时按条件授予——`manifest.granted_host_permissions`、企业策略，或首选项 `extensions.originControls.grantByDefault` 为真。【已查证，`modules/libpref/init/all.js`】该首选项当前默认为 `true`（发布渠道配置 `browser/app/profile/firefox.js` 没有覆盖它）。【假设】临时加载同样算"安装"、用户实际使用的 Firefox 版本与上述源码一致，且 Mozilla 以后不会把这个默认值改成"需要用户手动允许"——一旦改变，内容脚本不会注入，页面上就没有入口，所以文档里保留了手动授权的排查办法。另外【已实测】DeepSeek 接口对跨域预检请求返回了允许的响应头，所以即使没有网站访问权限，后台调用模型接口也不受影响。
- **Alternatives considered**：在清单里加 `granted_host_permissions`（Chrome 的企业 / 组件扩展专用键，用途不符）；改成运行时用 `permissions.request` 向用户申请（增加一次点击，目前没有证据表明需要）。
