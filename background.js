/*
 * 划词商机宝 - 后台脚本（T004/T005/T008）
 * 职责：存储助手、LLM 客户端、消息路由、（US1/US3 阶段扩展：右键菜单、历史写入）
 * 运行方式（006）：Chrome / Edge 里是 Service Worker；Firefox / Safari 里是事件页
 * 契约：specs/001-business-opportunity-finder/contracts/{llm-api,messages}.md
 */
"use strict";
// Chrome / Edge 的 Service Worker 用 importScripts 加载公共库；
// Firefox / Safari 的事件页是普通页面，没有 importScripts，公共库由清单 background.scripts 按顺序提前加载
var isServiceWorker = typeof importScripts === "function";
if (isServiceWorker) importScripts("lib/constants.js", "lib/copy-format.js");
var S = self.SPECKIT;

/* ================= 存储助手（T004，data-model.md） ================= */

function genId() {
  // 消息/记录关联 ID（非加密用途）；crypto.randomUUID 在 SW/页面均可用且更规范
  return (
    Date.now() + "-" + (globalThis.crypto && crypto.randomUUID ? crypto.randomUUID() : Math.random().toString(36).slice(2))
  );
}

/**
 * 以回调方式读写本机存储（006）。chrome.* 的回调形式在 Chrome、Edge、Firefox、Safari 里都可用；
 * 不带回调时的 Promise 返回值在 Firefox / Safari 里不保证存在，所以不依赖它。
 * 出错时交给上层处理：读取得到 null，写入得到 false。
 */
function storageGet(keys, onDone) {
  try {
    chrome.storage.local.get(keys, function (items) {
      onDone(chrome.runtime && chrome.runtime.lastError ? null : items);
    });
  } catch (e) {
    onDone(null);
  }
}

function storageSet(items, onDone) {
  try {
    chrome.storage.local.set(items, function () {
      onDone(!(chrome.runtime && chrome.runtime.lastError));
    });
  } catch (e) {
    onDone(false);
  }
}

function getSettings() {
  return new Promise(function (resolve) {
    storageGet(S.STORAGE_KEYS.SETTINGS, function (r) {
      resolve((r && r[S.STORAGE_KEYS.SETTINGS]) || null);
    });
  });
}

/** 002：读取个人画像（可能为 null） */
function getProfile() {
  return new Promise(function (resolve) {
    storageGet(S.STORAGE_KEYS.PROFILE, function (r) {
      resolve((r && r[S.STORAGE_KEYS.PROFILE]) || null);
    });
  });
}

/** data-model.md Setting.baseUrl/apiKey/model 三字段非空即视为已配置 */
function isConfigured(s) {
  return !!(
    s &&
    typeof s.baseUrl === "string" &&
    s.baseUrl.trim() !== "" &&
    typeof s.apiKey === "string" &&
    s.apiKey.trim() !== "" &&
    typeof s.model === "string" &&
    s.model.trim() !== ""
  );
}

function getHistory() {
  return new Promise(function (resolve) {
    storageGet(S.STORAGE_KEYS.HISTORY, function (r) {
      resolve((r && r[S.STORAGE_KEYS.HISTORY]) || []);
    });
  });
}

/** 头部插入 + 超过 50 条从尾部淘汰（data-model.md AnalysisRecord 保留策略）；写入失败静默降级（research.md D8） */
function appendHistory(record) {
  return getHistory()
    .then(function (list) {
      list.unshift(record);
      if (list.length > S.LIMITS.HISTORY_MAX) {
        list = list.slice(0, S.LIMITS.HISTORY_MAX);
      }
      return new Promise(function (resolve) {
        storageSet(setsHistory(list), function () {
          resolve();
        });
      });
    })
    .catch(function () {
      /* 静默降级：存储失败不阻塞分析链路 */
    });
}

function clearHistory() {
  return new Promise(function (resolve) {
    storageSet(setsHistory([]), function () {
      resolve();
    });
  });
}

function setsHistory(list) {
  var o = {};
  o[S.STORAGE_KEYS.HISTORY] = list;
  return o;
}

function setsSettings(settings) {
  var o = {};
  o[S.STORAGE_KEYS.SETTINGS] = settings;
  return o;
}

/* ================= LLM 客户端（T005，contracts/llm-api.md） ================= */

var SYSTEM_PROMPT_RULES =
  "你是一名严谨的商业机会分析师。用户会提供一段网页选中的文字及其来源页面信息（仅作上下文）。" +
  "请找出选中文本中蕴含的 1-5 条真实、具体、可操作的商业机会。要求：\n" +
  "1. 每条机会必须包含以下字段，除 difficulty 为整数、preparations 与 prerequisites 为字符串数组外，其余均为非空字符串，使用简体中文：" +
  "description（机会一句话描述）、rationale（判断依据，必须引用原文中的具体信息）、monetization（潜在变现方式）、audience（目标人群）、" +
  "difficulty（难度，0-5 的整数，0 最容易、5 最难；综合考量资金与资源门槛、所需技能经验、竞争程度、落地周期与风险）、" +
  "difficulty_reason（为什么是这个难度，点出最主要的难易因素）、preparations（要提前准备的东西）、prerequisites（要做这件事需满足的条件）。\n" +
  "2. 各字段保持精炼：每个字段一两句话；preparations 与 prerequisites 各 1-4 条，每条一句话。\n" +
  "3. 如果选中文本确实没有明显商业机会，必须诚实输出 has_opportunity=false 并给出简要理由，严禁编造机会。\n" +
  "4. 只输出一个 JSON 对象，形状示例：" +
  "{\"has_opportunity\": true, \"reason\": \"\", \"opportunities\": [{\"description\": \"...\", \"rationale\": \"...\", " +
  "\"monetization\": \"...\", \"audience\": \"...\", \"difficulty\": 3, \"difficulty_reason\": \"...\", " +
  "\"preparations\": [\"...\"], \"prerequisites\": [\"...\"]}]}";

var SYSTEM_PROMPT_TAIL = "\n不要在 JSON 之外输出任何其他文字。Output valid json only.";

var SYSTEM_PROMPT_PROFILE_RULE =
  "\n5. 【用户背景】是用户提供的个人介绍（可能是简历或一段自我介绍）。请先理解其经历、技能、资源与兴趣，" +
  "优先推荐与其背景匹配、以其自身条件真正做得成的机会，并为每条机会输出 match 字段" +
  "（一句话说明该机会与其背景的匹配点）；若关联确实很弱，在 match 中如实说明，不要牵强附会。" +
  "未提供【用户背景】时 match 一律输出空字符串";

function buildSystemPrompt(hasProfile) {
  // 画像为空时省略第 5 条规则（提示词与 001 版本等价，spec 002 FR-003）
  return SYSTEM_PROMPT_RULES + (hasProfile ? SYSTEM_PROMPT_PROFILE_RULE : "") + SYSTEM_PROMPT_TAIL;
}

/** 002：个人信息 → 提示词中的背景文本。profile 为自由文本（简历/自我介绍）；兼容早期 5 字段对象形式 */
function profileText(profile) {
  if (typeof profile === "string") {
    return profile.trim().slice(0, S.LIMITS.PROFILE_MAX);
  }
  if (profile && typeof profile === "object") {
    // 存量数据：把早期 5 个字段合并成"标签：内容"的多行文本
    var lines = [];
    S.LEGACY_PROFILE_LABELS.forEach(function (pair) {
      var v = profile[pair[0]];
      if (v && String(v).trim() !== "") {
        lines.push(pair[1] + "：" + String(v).trim());
      }
    });
    return lines.join("\n").slice(0, S.LIMITS.PROFILE_MAX);
  }
  return "";
}

/** 背景放在选中文本之前：system + 背景构成稳定前缀，便于服务商复用前缀缓存（每次分析都会携带背景） */
function buildUserPrompt(sel, profile) {
  var text = "";
  var pt = profileText(profile);
  if (pt) {
    text += "【用户背景】\n" + pt + "\n\n";
  }
  text += "【选中文本】\n" + sel.text + "\n\n【来源页面】" + sel.pageTitle + "（" + sel.pageUrl + "）";
  return text + "\n\n请按系统指令分析其中的商业机会，只输出 JSON。";
}

function llmError(code, status) {
  return { code: code, status: status };
}

/* ================= 保活（006） ================= */

/*
 * Firefox / Safari 的事件页空闲约 30 秒就会被回收，而一次分析最长要 90 秒。
 * 调用扩展接口会重置空闲计时：请求进行期间每隔 KEEPALIVE_MS 调用一次不需要额外权限的 getPlatformInfo，请求结束即停。
 * 在 Chrome / Edge 的 Service Worker 里这样做同样无害。
 */
var keepAliveTimer = null;

function startKeepAlive() {
  if (keepAliveTimer) return;
  keepAliveTimer = setInterval(function () {
    try {
      chrome.runtime.getPlatformInfo(function () {
        void chrome.runtime.lastError;
      });
    } catch (e) {
      /* 接口不可用或后台正在关闭：忽略，下一拍再试 */
    }
  }, S.LIMITS.KEEPALIVE_MS);
}

function stopKeepAlive() {
  if (!keepAliveTimer) return;
  clearInterval(keepAliveTimer);
  keepAliveTimer = null;
}

/**
 * 发起一次对话请求。opts：{ messages, signal, maxTokens, timeoutMs, validate, jsonMode }
 *  - validate=false：连接测试，只要求非空文本，不按商机 JSON schema 校验
 *  - jsonMode=false：不带 response_format（连接测试的提示词没有 json 字样）；json 模式遇 4xx 自动去掉重试一次
 *  - timeoutMs 缺省为连接测试超时；分析路径传入更长的 ANALYSIS_TIMEOUT_MS（003）
 */
async function callLLM(settings, opts) {
  var messages = opts.messages;
  var signal = opts.signal;
  var maxTokens = opts.maxTokens;
  var timeoutMs = opts.timeoutMs || S.LIMITS.TIMEOUT_MS;
  var validate = opts.validate !== false;
  var jsonMode = opts.jsonMode !== false;
  var controller = new AbortController();
  if (signal) {
    signal.addEventListener("abort", function () {
      controller.abort(signal.reason);
    });
  }
  var timedOut = false;
  var timer = setTimeout(function () {
    timedOut = true;
    controller.abort("timeout");
  }, timeoutMs);
  startKeepAlive();
  try {
    var resp = await fetchChat(settings, messages, maxTokens, controller.signal, jsonMode);
    if (jsonMode && !resp.ok && resp.status >= 400 && resp.status < 500) {
      // 服务商可能不支持 response_format（或提示词缺 json 字样）：去掉后重试一次（contracts/llm-api.md）
      resp = await fetchChat(settings, messages, maxTokens, controller.signal, false);
    }
    if (!resp.ok) {
      throw llmError("http", resp.status);
    }
    var data = await resp.json();
    var content =
      data && data.choices && data.choices[0] && data.choices[0].message && data.choices[0].message.content;
    if (typeof content !== "string") {
      throw llmError("parse");
    }
    if (!validate) {
      // 连接测试（contracts/llm-api.md）：仅要求可读文本响应，不按商机 JSON schema 校验
      if (content.trim() === "") {
        throw llmError("parse");
      }
      return content;
    }
    return validateModelJson(extractJson(content));
  } catch (e) {
    if (e && e.code) {
      throw e;
    }
    if (e && e.name === "AbortError") {
      if (timedOut) {
        throw llmError("timeout");
      }
      throw llmError("aborted", null, controller.signal.reason);
    }
    throw llmError("network");
  } finally {
    stopKeepAlive();
    clearTimeout(timer);
  }
}

async function fetchChat(settings, messages, maxTokens, signal, useJsonMode) {
  var url = settings.baseUrl.replace(/\/+$/, "") + "/chat/completions";
  var body = {
    model: settings.model,
    messages: messages,
    temperature: 0.4,
    max_tokens: maxTokens,
  };
  if (useJsonMode) {
    body.response_format = { type: "json_object" };
  }
  return fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: "Bearer " + settings.apiKey,
    },
    body: JSON.stringify(body),
    signal: signal,
  });
}

/** 优先直接 JSON.parse；失败则提取首个平衡的 {...} 块再解析（contracts/llm-api.md D2 降级） */
function extractJson(content) {
  var text = String(content).trim();
  try {
    return JSON.parse(text);
  } catch (_) {
    /* fallthrough */
  }
  var start = text.indexOf("{");
  if (start === -1) {
    throw llmError("parse");
  }
  var depth = 0;
  var inString = false;
  var escaped = false;
  for (var i = start; i < text.length; i++) {
    var ch = text[i];
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === "\\") {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }
    if (ch === '"') {
      inString = true;
    } else if (ch === "{") {
      depth++;
    } else if (ch === "}") {
      depth--;
      if (depth === 0) {
        var candidate = text.slice(start, i + 1);
        try {
          return JSON.parse(candidate);
        } catch (_) {
          throw llmError("parse");
        }
      }
    }
  }
  throw llmError("parse");
}

/** 003：难度分归一化 —— 接受数字或数字字符串，四舍五入并限制到 0-5；无法解析返回 null（界面显示"未知"） */
function normalizeDifficulty(v) {
  var n;
  if (typeof v === "number") {
    n = v;
  } else if (typeof v === "string" && v.trim() !== "") {
    n = Number(v);
  } else {
    return null;
  }
  if (!isFinite(n)) return null;
  n = Math.round(n);
  return n < 0 ? 0 : n > 5 ? 5 : n;
}

/** 003：字符串数组归一化 —— 只保留非空字符串并去掉首尾空白；非数组返回 [] */
function normalizeStringList(v) {
  if (!Array.isArray(v)) return [];
  var out = [];
  for (var i = 0; i < v.length; i++) {
    if (typeof v[i] === "string" && v[i].trim() !== "") {
      out.push(v[i].trim());
    }
  }
  return out;
}

/** contracts/llm-api.md 校验规则：true ⇔ 1-5 条四字段非空；false ⇒ reason 非空 */
function validateModelJson(obj) {
  if (!obj || typeof obj !== "object") {
    throw llmError("parse");
  }
  var L = S.LIMITS;
  if (obj.has_opportunity === true) {
    var ops = obj.opportunities;
    if (!Array.isArray(ops) || ops.length < 1 || ops.length > L.MAX_OPPORTUNITIES) {
      throw llmError("parse");
    }
    var normalized = [];
    for (var i = 0; i < ops.length; i++) {
      var op = ops[i] || {};
      var desc = op.description,
        rat = op.rationale,
        mon = op.monetization,
        aud = op.audience;
      if (
        typeof desc !== "string" ||
        desc.trim() === "" ||
        typeof rat !== "string" ||
        rat.trim() === "" ||
        typeof mon !== "string" ||
        mon.trim() === "" ||
        typeof aud !== "string" ||
        aud.trim() === ""
      ) {
        throw llmError("parse");
      }
      normalized.push({
        description: desc.trim(),
        rationale: rat.trim(),
        monetization: mon.trim(),
        audience: aud.trim(),
        // 002：match 为可选字段；非字符串视为缺失并置空，不影响商机有效性
        match: typeof op.match === "string" ? op.match.trim() : "",
        // 003：难度与准备事项为增强字段，缺失或不合格时宽松降级（难度未知 / 空列表），不影响商机有效性
        difficulty: normalizeDifficulty(op.difficulty),
        difficulty_reason: typeof op.difficulty_reason === "string" ? op.difficulty_reason.trim() : "",
        preparations: normalizeStringList(op.preparations),
        prerequisites: normalizeStringList(op.prerequisites),
      });
    }
    return { status: "success", opportunities: normalized };
  }
  if (obj.has_opportunity === false) {
    var reason = obj.reason;
    if (typeof reason !== "string" || reason.trim() === "") {
      throw llmError("parse");
    }
    return { status: "no_opportunity", reason: reason.trim() };
  }
  throw llmError("parse");
}

/* ================= 分析会话与消息路由（T008，contracts/messages.md） ================= */

var current = null; // { id, controller, startedAt } —— 同一时刻至多 1 个进行中分析

/** contracts/llm-api.md 错误映射表 */
function mapErrorMessage(e) {
  switch (e && e.code) {
    case "timeout":
      return "分析超时，请重试";
    case "network":
      return "网络错误，请检查网络连接";
    case "http":
      if (e.status === 401 || e.status === 403) {
        return "访问凭据无效或无权限，请在设置中检查";
      }
      if (e.code === "http" && e.status === 429) {
        return "调用频率超限，请稍后再试";
      }
      return "分析失败（HTTP " + e.status + "）";
    case "parse":
      return "分析服务返回了无法解析的结果，请重试";
    default:
      return "分析失败（" + ((e && e.message) || "未知错误") + "）";
  }
}

/** 构建 AnalysisRecord（data-model.md），由 US3（T017）启用历史写入时使用 */
function buildRecord(msg, result, startedAt) {
  var record = {
    id: msg.id,
    triggeredAt: startedAt,
    textExcerpt: S.copyFormat.excerpt(msg.text),
    pageTitle: msg.pageTitle || "",
    pageUrl: msg.pageUrl || "",
    status: result.status === "success" ? "success" : result.status === "no_opportunity" ? "no_opportunity" : "failed",
    opportunities: result.opportunities || [],
    reason: result.reason || "",
    errorReason: "",
  };
  return record;
}

async function handleAnalyze(msg, sendResponse) {
  var settings = await getSettings();
  if (!isConfigured(settings)) {
    // content 已做预检查，此处为防御分支（不写历史、按失败响应）
    sendResponse({
      type: S.MSG.ANALYSIS_RESULT,
      id: msg.id,
      status: "failed",
      message: "请先完成设置再触发分析。",
      canRetry: false,
      canOpenSettings: true,
    });
    return;
  }
  if (current && current.controller) {
    current.controller.abort("superseded");
  }
  var controller = new AbortController();
  var startedAt = new Date().toISOString();
  current = { id: msg.id, controller: controller, startedAt: startedAt };
  try {
    // 002：读取画像并按需注入提示词（全空画像 = 提示词与 001 等价）
    var profile = await getProfile();
    var hasProfile = profileText(profile) !== "";
    var sel = { text: msg.text, pageTitle: msg.pageTitle, pageUrl: msg.pageUrl };
    var result = await callLLM(settings, {
      messages: [
        { role: "system", content: buildSystemPrompt(hasProfile) },
        { role: "user", content: buildUserPrompt(sel, profile) },
      ],
      signal: controller.signal,
      // 003：商机字段变多，需要更大的输出预算与更长的超时
      maxTokens: S.LIMITS.MAX_TOKENS,
      timeoutMs: S.LIMITS.ANALYSIS_TIMEOUT_MS,
    });
    var record = buildRecord(msg, result, startedAt);
    appendHistory(record).then(function () {
      sendResponse({
        type: S.MSG.ANALYSIS_RESULT,
        id: msg.id,
        status: result.status,
        opportunities: result.opportunities,
        reason: result.reason,
      });
    });
  } catch (e) {
    if (e && e.code === "aborted") {
      // 用户取消 / 被新分析取代：不响应、不写历史
      return;
    }
    // 失败也是分析终态，写入历史（data-model.md AnalysisRecord.status 含 failed）
    var failedRecord = buildRecord(msg, { status: "failed" }, startedAt);
    failedRecord.errorReason = mapErrorMessage(e);
    appendHistory(failedRecord).then(function () {
      sendResponse({
        type: S.MSG.ANALYSIS_RESULT,
        id: msg.id,
        status: "failed",
        message: failedRecord.errorReason,
        canRetry: true,
        canOpenSettings: true,
      });
    });
  } finally {
    if (current && current.id === msg.id) {
      current = null;
    }
  }
}

async function handleTest(msg, sendResponse) {
  var s = msg.settings;
  if (!isConfigured(s)) {
    sendResponse({
      type: S.MSG.TEST_RESULT,
      id: msg.id,
      ok: false,
      message: "请先填写接口地址、模型名和接入凭据。",
    });
    return;
  }
  try {
    // 测试连接：不校验商机结构、不使用 json 模式（提示词无 json 字样，避免 DeepSeek 400 降级绕路），超时 15s
    await callLLM(s, {
      messages: [{ role: "user", content: "ping" }],
      maxTokens: S.LIMITS.TEST_MAX_TOKENS,
      validate: false,
      jsonMode: false,
    });
    sendResponse({ type: S.MSG.TEST_RESULT, id: msg.id, ok: true, message: S.TEXTS.testOk });
  } catch (e) {
    sendResponse({ type: S.MSG.TEST_RESULT, id: msg.id, ok: false, message: mapErrorMessage(e) });
  }
}

chrome.runtime.onMessage.addListener(function (msg, sender, sendResponse) {
  if (!msg || typeof msg.type !== "string" || msg.type.indexOf("speckit-") !== 0) {
    return; // 非本扩展消息，忽略
  }
  switch (msg.type) {
    case S.MSG.ANALYZE:
      handleAnalyze(msg, sendResponse);
      return true; // 异步响应
    case S.MSG.ABORT:
      if (current && current.id === msg.id) {
        current.controller.abort("user");
      }
      sendResponse({ type: S.MSG.ABORT_ACK, id: msg.id});
      return false;
    case S.MSG.GET_SETTINGS:
      getSettings().then(function (s) {
        sendResponse({
          type: S.MSG.SETTINGS,
          id: msg.id,
          settings: isConfigured(s) ? s : null,
        });
      });
      return true;
    case S.MSG.GET_HISTORY:
      getHistory().then(function (list) {
        sendResponse({ type: S.MSG.HISTORY, id: msg.id, records: list });
      });
      return true;
    case S.MSG.CLEAR_HISTORY:
      clearHistory().then(function () {
        sendResponse({ type: S.MSG.HISTORY_CLEARED, id: msg.id, ok: true });
      });
      return true;
    case S.MSG.TEST_CONNECTION:
      handleTest(msg, sendResponse);
      return true;
    case S.MSG.OPEN_OPTIONS:
      chrome.runtime.openOptionsPage();
      sendResponse({ type: S.MSG.OPTIONS_OPENED, id: msg.id, ok: true });
      return false;
  }
  return;
});

/* ================= 右键菜单（T012，US1） ================= */

function registerMenus() {
  chrome.contextMenus.removeAll(function () {
    void chrome.runtime.lastError; // 本来就没有菜单可删时，也照常创建
    chrome.contextMenus.create({
      id: "speckit-analyze-menu",
      title: S.TEXTS.contextMenu,
      contexts: ["selection"],
    });
  });
}

chrome.runtime.onInstalled.addListener(registerMenus);
// Chrome / Edge 的 Service Worker：只在安装、更新时注册（原有行为）。
// Firefox / Safari 的事件页会被反复加载，浏览器重启之后菜单也需要重新注册：所以每次页面启动都注册一遍。
if (!isServiceWorker) registerMenus();

chrome.contextMenus.onClicked.addListener(function (info, tab) {
  if (info.menuItemId !== "speckit-analyze-menu") return;
  if (!tab || typeof tab.id !== "number") return;
  var payload = { type: S.MSG.TRIGGER_ANALYZE, id: genId() };
  // 用回调形式（四种浏览器都支持），不依赖返回值是 Promise
  chrome.tabs.sendMessage(tab.id, payload, function () {
    /* 受限页 / 没有 content script 时会报错：浏览器原生不显示菜单，此处静默 */
    void chrome.runtime.lastError;
  });
});
