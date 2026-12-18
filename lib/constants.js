/*
 * 划词商机宝 - 共享常量（T003）
 * 文案集中管理（research.md D7，为未来 _locales 迁移预留）；
 * 数值常量为 data-model.md / contracts/ 契约值的唯一实现来源。
 * 经典脚本，挂载于 window（页面侧）或 self（Service Worker）的 SPECKIT 命名空间。
 */
(function (global) {
  "use strict";
  var SPECKIT = (global.SPECKIT = global.SPECKIT || {});

  SPECKIT.STORAGE_KEYS = { SETTINGS: "settings", HISTORY: "history", PROFILE: "profile" };

  /** 消息类型常量，与 contracts/messages.md 一一对应 */
  SPECKIT.MSG = {
    ANALYZE: "speckit-analyze",
    ANALYSIS_RESULT: "speckit-analysis-result",
    ABORT: "speckit-abort",
    ABORT_ACK: "speckit-abort-ack",
    GET_SETTINGS: "speckit-get-settings",
    SETTINGS: "speckit-settings",
    OPEN_OPTIONS: "speckit-open-options",
    OPTIONS_OPENED: "speckit-options-opened",
    GET_HISTORY: "speckit-get-history",
    HISTORY: "speckit-history",
    CLEAR_HISTORY: "speckit-clear-history",
    HISTORY_CLEARED: "speckit-history-cleared",
    TEST_CONNECTION: "speckit-test-connection",
    TEST_RESULT: "speckit-test-result",
    TRIGGER_ANALYZE: "speckit-trigger-analyze",
  };

  /** 契约数值（来源标注） */
  SPECKIT.LIMITS = {
    TEXT_MAX: 6000, // data-model.md SelectionContext.text 截断
    HISTORY_MAX: 50, // data-model.md AnalysisRecord 保留策略
    EXCERPT_MAX: 120, // contracts/copy-format.md 摘录长度
    SHORT_TEXT_MIN: 10, // spec.md Edge Case 文字过短阈值
    TIMEOUT_MS: 15000, // contracts/llm-api.md 连接测试超时
    DEBOUNCE_MS: 150, // research.md D4 划词防抖
    MAX_OPPORTUNITIES: 5, // contracts/llm-api.md 校验规则
    TEST_MAX_TOKENS: 8, // contracts/llm-api.md 连接测试
    PROFILE_MAX: 4000, // 002 FR-006：个人信息文本上限（简历/自我介绍，2026-12-05 修订为单文本框）
    MAX_TOKENS: 4000, // 003：分析输出预算（商机字段变多，1500 不足以容纳 5 条完整 JSON）
    ANALYSIS_TIMEOUT_MS: 90000, // 003：分析超时（内容变长后 15s 不足）
    HISTORY_WATCHDOG_MS: 5000, // 004：读取历史无响应时显示失败提示的等待上限
    KEEPALIVE_MS: 20000, // 006：请求进行期间调用扩展接口的间隔（Firefox/Safari 的事件页空闲约 30 秒会被回收）
    CLEAR_ARMED_MS: 4000, // 006：清除历史的"再点一次确认"状态保持多久
  };

  /** 002：早期版本个人信息的 5 个字段（仅用于把存量数据转换成文本，见 spec 002 Edge Cases） */
  SPECKIT.LEGACY_PROFILE_LABELS = [
    ["career", "职业/行业"],
    ["skills", "技能特长"],
    ["resources", "可投入资源"],
    ["interests", "兴趣方向"],
    ["notes", "补充说明"],
  ];

  /** 003：难度展示（卡片与历史面板共用）。level：0 未知 / 1 容易（0–1）/ 2 中等（2–3）/ 3 较难（4–5），仅决定徽标颜色 */
  SPECKIT.difficultyText = function (d) {
    if (d === null || d === undefined) return SPECKIT.TEXTS.difficultyUnknown;
    return SPECKIT.TEXTS.difficultyLabel + " " + d + "/5";
  };
  /** 003 修订：结果卡片里"难度"由列标题统一说明，每行只显示数字；未知显示"—" */
  SPECKIT.difficultyScore = function (d) {
    if (d === null || d === undefined) return SPECKIT.TEXTS.difficultyUnknownMark;
    return String(d);
  };
  SPECKIT.difficultyLevel = function (d) {
    if (d === null || d === undefined) return 0;
    return d <= 1 ? 1 : d <= 3 ? 2 : 3;
  };

  /** 服务商预设（research.md D1）；keyUrl 为该服务商 API 密钥获取页（002 后增补） */
  SPECKIT.DEFAULT_PRESET = "deepseek";
  SPECKIT.PRESETS = {
    openai: { label: "OpenAI", baseUrl: "https://api.openai.com/v1", model: "gpt-4o-mini", keyUrl: "https://platform.openai.com/api-keys" },
    deepseek: { label: "DeepSeek", baseUrl: "https://api.deepseek.com", model: "deepseek-chat", keyUrl: "https://platform.deepseek.com/api_keys" },
    zhipu: { label: "智谱 GLM", baseUrl: "https://open.bigmodel.cn/api/paas/v4", model: "glm-4-flash", keyUrl: "https://open.bigmodel.cn/usercenter/apikeys" },
    moonshot: { label: "Moonshot Kimi", baseUrl: "https://api.moonshot.cn/v1", model: "moonshot-v1-8k", keyUrl: "https://platform.moonshot.cn/console/api-keys" },
    custom: { label: "自定义", baseUrl: "", model: "", keyUrl: "" },
  };

  /** 全部简体中文 UI 文案 */
  SPECKIT.TEXTS = {
    appName: "划词商机宝",
    entryButton: "分析商机",
    contextMenu: "分析商机",
    loading: "正在分析选中文本中的商业机会…",
    loadingHint: "需要生成的内容较多，通常要等几十秒，最长约 1 分半。",
    cancel: "取消",
    close: "关闭",
    dragHint: "按住拖动",
    entryHint: "点一下开始分析；按住可以拖动", // 007：选区旁"分析商机"按钮的悬停提示
    copyItem: "复制",
    copyAll: "复制全部分析",
    copied: "已复制",
    copyFailed: "复制失败，请重试",
    tooShortTitle: "文字过短",
    tooShortHint: "选中的文字少于 10 个字符，可能不足以分析。",
    forceAnalyze: "仍然分析",
    truncationNote: "仅分析前 6000 字。",
    noOpportunityTitle: "未发现明显商业机会",
    errorTitle: "失败提示",
    retry: "重试",
    openSettings: "打开设置",
    unconfiguredTitle: "完成配置后即可分析",
    unconfiguredHint: "请先在设置中填写接口地址、模型名和访问凭据。",
    cardTitle: "商机分析",
    labels: { description: "机会", rationale: "依据", monetization: "变现", audience: "人群" },
    historyTitle: "分析历史",
    historyEmpty: "暂无分析记录",
    clearAll: "清除全部历史",
    clearArmed: "再点一次确认清除", // 006：清除历史的第一次点击后，按钮改为这句话；不再依赖浏览器原生确认框
    // 004：历史条目的状态行（位于标题下方）；"成功"改为"有机会"
    statusSuccess: "有机会",
    statusNoOpportunity: "无机会",
    statusFailed: "失败",
    opportunitiesCount: "条商机",
    // 004：历史条目的分区标签、原因标签与读取失败提示
    historyEventLabel: "事件",
    historyOppLabel: "商机",
    historyReasonLabel: "理由",
    historyErrorLabel: "原因",
    historyLoadFailed: "读取分析历史失败，请重新打开此页；仍失败请在扩展管理页重新加载本插件。",
    goToSettings: "打开设置页",
    settingsTitle: "设置 - 划词商机宝",
    // 005：设置页标题下方的关于信息（名称 + 版本 + 作者，取自扩展清单）
    authorLabel: "作者",
    presetLabel: "服务商预设",
    baseUrlLabel: "接口地址（OpenAI 兼容 baseUrl）",
    modelLabel: "模型名",
    accessKeyLabel: "API 密钥（仅保存在本机，不会上传）",
    keyLinkLabel: "获取 API 密钥 ↗",
    testConnection: "测试连接",
    testing: "测试中…",
    save: "保存",
    saved: "已保存",
    savedFailed: "保存失败：",
    testOk: "连接成功",
    loadFailed: "读取配置失败，请重试。",
    // 006：设置页的两种失败提示。不写具体浏览器的管理页地址（Chrome / Edge / Firefox / Safari 各不相同）
    storageWriteFailed: "写入浏览器存储失败，请重试。",
    backgroundNoResponse: "后台无响应：请在浏览器的扩展管理页重新加载本插件后重试；仍失败请把本页控制台（F12）报错发给开发者。",
    // 结果横幅兜底文案：带结果类型却缺少文字时显示，避免静默无反馈
    statusFallbackOk: "操作成功",
    statusFallbackErr: "操作失败",
    hintBaseUrlRequired: "接口地址必须以 https:// 开头（本地调试可使用 http://localhost 或 http://127.0.0.1）。",
    hintModelRequired: "请填写模型名。",
    hintAccessRequired: "请填写服务商提供的接入凭据。",
    // 002：个人信息（单个文本框，界面文案写在 options.html）
    matchLabel: "匹配",
    // 003：难度、准备事项与排序
    difficultyLabel: "难度",
    difficultyUnknown: "难度未知",
    difficultyUnknownValue: "未知",
    difficultyUnknownMark: "—",
    difficultyReasonLabel: "难度说明",
    preparationsLabel: "提前准备",
    prerequisitesLabel: "需满足的条件",
    sortIconAscending: "↓",
    sortIconDescending: "↑",
    sortAscendingTitle: "难度从低到高，点击改为从高到低",
    sortDescendingTitle: "难度从高到低，点击改为从低到高",
  };
})(typeof window !== "undefined" ? window : self);
