/*
 * 端到端消息测试：TEST_CONNECTION 路由 → callLLM → sendResponse。
 * 运行：node tests/test-connection.test.mjs （仓库根）
 */
import { readFileSync } from "node:fs";

globalThis.self = globalThis;
globalThis.importScripts = function () {
  const base = new URL("../extension/", import.meta.url);
  for (let i = 0; i < arguments.length; i++) {
    eval(readFileSync(new URL(arguments[i], base), "utf8"));
  }
};

let router = null;
let fetchCalls = [];
const SETTINGS = { baseUrl: "https://api.deepseek.com", apiKey: "sk-test-123", model: "deepseek-chat" };
// 002：可在用例间切换的画像存储
const TEST_PROFILE = "做跨境电商运营 5 年，擅长选品和供应链，有少量启动资金";
const store = { profile: TEST_PROFILE };

globalThis.chrome = {
  storage: {
    local: {
      // 006：后台以回调形式读写存储；假对象同时兼容回调与 Promise 两种用法
      get: (keys, cb) => {
        // 供 handleAnalyze 读取配置与画像（真实环境中用户已保存）
        const wanted = Array.isArray(keys) ? keys : [keys];
        const out = {};
        if (wanted.indexOf("settings") !== -1) out.settings = SETTINGS;
        if (wanted.indexOf("profile") !== -1 && store.profile) out.profile = store.profile;
        if (cb) cb(out);
        return Promise.resolve(out);
      },
      set: (obj, cb) => {
        Object.assign(store, obj || {});
        if (cb) cb();
        return Promise.resolve();
      },
    },
  },
  runtime: {
    onMessage: {
      addListener: (fn) => {
        router = fn;
      },
    },
    onInstalled: { addListener: () => {} },
    openOptionsPage: () => {},
  },
  contextMenus: { removeAll: (cb) => cb && cb(), create: () => {}, onClicked: { addListener: () => {} } },
  tabs: { sendMessage: () => Promise.resolve() },
};

const src = readFileSync(new URL("../extension/background.js", import.meta.url), "utf8");
eval(src);

let failed = 0;
function check(name, cond, extra) {
  if (cond) {
    console.log("PASS", name);
  } else {
    failed++;
    console.log("FAIL", name, extra || "");
  }
}

function wait(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

let debugLog = function () {};

/** DeepSeek 形状的成功响应桩 */
function okResponse(content) {
  return { ok: true, status: 200, json: async () => ({ choices: [{ message: { content } }] }) };
}

/** 取某次请求的 user 提示词 */
function userPromptOf(call) {
  return JSON.parse(call.opts.body).messages.find((m) => m.role === "user").content;
}

async function main() {
  check("router registered", typeof router === "function");

  // 场景 1：正常 200 响应（DeepSeek 形状）
  globalThis.fetch = async function (url, opts) {
    fetchCalls.push({ url, opts });
    return {
      ok: true,
      status: 200,
      json: async () => ({ choices: [{ message: { content: "Hello! I am deepseek-chat." } }] }),
    };
  };
  let resp1 = null;
  const keepOpen1 = router({ type: "speckit-test-connection", id: "t1", settings: SETTINGS }, null, (r) => {
    resp1 = r;
  });
  check("listener returns true (async channel)", keepOpen1 === true, "got " + keepOpen1);
  await wait(80);
  check("test-connection ok:true", !!resp1 && resp1.ok === true, JSON.stringify(resp1));
  check(
    "test-connection success carries visible message text",
    !!resp1 && typeof resp1.message === "string" && resp1.message.trim() !== "",
    JSON.stringify(resp1)
  );
  check(
    "fetch hit deepseek endpoint without json_mode retry (200 first try)",
    fetchCalls.length === 1 && fetchCalls[0].url === "https://api.deepseek.com/chat/completions",
    JSON.stringify(fetchCalls.map((c) => c.url))
  );

  // 场景 2：网络错误
  fetchCalls = [];
  globalThis.fetch = async function () {
    throw new TypeError("Failed to fetch");
  };
  let resp2 = null;
  router({ type: "speckit-test-connection", id: "t2", settings: SETTINGS }, null, (r) => {
    resp2 = r;
  });
  await wait(80);
  check("network error mapped", !!resp2 && resp2.ok === false && /网络错误/.test(resp2.message), JSON.stringify(resp2));

  // 场景 3：401 → 凭据无效
  fetchCalls = [];
  globalThis.fetch = async function () {
    return { ok: false, status: 401, json: async () => ({}) };
  };
  let resp3 = null;
  router({ type: "speckit-test-connection", id: "t3", settings: SETTINGS }, null, (r) => {
    resp3 = r;
  });
  await wait(80);
  check("401 mapped to credential message", !!resp3 && resp3.ok === false && /凭据无效/.test(resp3.message), JSON.stringify(resp3));

  // 场景 4：测试连接不使用 json 模式（无 400 绕路，单次请求）
  fetchCalls = [];
  globalThis.fetch = async function (url, opts) {
    fetchCalls.push({ url, opts });
    return {
      ok: true,
      status: 200,
      json: async () => ({ choices: [{ message: { content: "Pong!" } }] }),
    };
  };
  let resp4 = null;
  router({ type: "speckit-test-connection", id: "t4", settings: SETTINGS }, null, (r) => {
    resp4 = r;
  });
  await wait(80);
  check("test-connection ok:true without json mode", !!resp4 && resp4.ok === true, JSON.stringify(resp4));
  check("test-connection sends single request (no json-mode roundtrip)", fetchCalls.length === 1, "got " + fetchCalls.length);
  const rf4 = fetchCalls.length ? JSON.parse(fetchCalls[0].opts.body).response_format : null;
  check("test-connection body has no response_format", rf4 == null, JSON.stringify(rf4));

  // 场景 5：完整分析路径（含画像注入 + match 透传）
  fetchCalls = [];
  globalThis.fetch = async function (url, opts) {
    fetchCalls.push({ url, opts });
    return {
      ok: true,
      status: 200,
      json: async () => ({
        choices: [
          {
            message: {
              content:
                '{"has_opportunity": true, "reason": "", "opportunities": [{"description": "跨境选品", "rationale": "原文提到欧美需求上升", "monetization": "独立站零售", "audience": "欧美家庭用户", "match": "匹配你的 5 年跨境电商运营经验", "difficulty": 3, "difficulty_reason": "需要供应链", "preparations": ["找货源"], "prerequisites": ["有启动资金"]}]}',
            },
          },
        ],
      }),
    };
  };
  let resp5 = null;
  const keepOpen5 = router(
    { type: "speckit-analyze", id: "a1", text: "测试文本", pageTitle: "t", pageUrl: "https://x.example" },
    null,
    (r) => {
      resp5 = r;
    }
  );
  check("analyze listener returns true", keepOpen5 === true);
  await wait(80);
  check(
    "analyze returns success with 1 opportunity",
    !!resp5 && resp5.status === "success" && resp5.opportunities.length === 1,
    JSON.stringify(resp5)
  );
  check(
    "002: match passthrough",
    !!resp5 && resp5.opportunities[0].match === "匹配你的 5 年跨境电商运营经验",
    JSON.stringify(resp5 && resp5.opportunities && resp5.opportunities[0])
  );
  const op5 = (resp5 && resp5.opportunities && resp5.opportunities[0]) || {};
  check(
    "003: difficulty / reason / preparations / prerequisites pass through to the card",
    op5.difficulty === 3 && op5.difficulty_reason === "需要供应链" && op5.preparations[0] === "找货源" && op5.prerequisites[0] === "有启动资金",
    JSON.stringify(op5)
  );
  const body5 = fetchCalls.length ? JSON.parse(fetchCalls[0].opts.body) : null;
  const user5 = body5 && body5.messages.find((m) => m.role === "user").content;
  const sys5 = body5 && body5.messages.find((m) => m.role === "system").content;
  check("002: profile injected into user prompt", /跨境电商运营 5 年/.test(user5), user5);
  check(
    "002: personal info passed through as free text under 【用户背景】, placed before the selection",
    user5.indexOf("【用户背景】\n" + TEST_PROFILE) !== -1 && user5.indexOf("【用户背景】") < user5.indexOf("【选中文本】"),
    user5
  );
  check("002: profile rule in system prompt", /match/.test(sys5), sys5);
  check(
    "003: system prompt asks for the new fields and shows the JSON shape",
    /difficulty_reason/.test(sys5) && /preparations/.test(sys5) && /prerequisites/.test(sys5) && /"difficulty": 3/.test(sys5),
    sys5
  );
  check(
    "003: analysis request carries the raised output budget",
    !!body5 && body5.max_tokens === globalThis.SPECKIT.LIMITS.MAX_TOKENS && body5.max_tokens >= 3000,
    "max_tokens=" + (body5 && body5.max_tokens)
  );

  // 场景 6：画像为空 → 提示词回归 001 行为，match 归一化为空串
  store.profile = null;
  fetchCalls = [];
  globalThis.fetch = async function (url, opts) {
    fetchCalls.push({ url, opts });
    return {
      ok: true,
      status: 200,
      json: async () => ({
        choices: [
          {
            message: {
              content:
                '{"has_opportunity": true, "reason": "", "opportunities": [{"description": "d", "rationale": "r", "monetization": "m", "audience": "a"}]}',
            },
          },
        ],
      }),
    };
  };
  let resp6 = null;
  router(
    { type: "speckit-analyze", id: "a2", text: "测试文本", pageTitle: "t", pageUrl: "https://x.example" },
    null,
    (r) => {
      resp6 = r;
    }
  );
  await wait(80);
  const body6 = fetchCalls.length ? JSON.parse(fetchCalls[0].opts.body) : null;
  const user6 = body6 && body6.messages.find((m) => m.role === "user").content;
  const sys6 = body6 && body6.messages.find((m) => m.role === "system").content;
  check("002: empty profile -> no profile section", !/【用户背景】/.test(user6), user6);
  check("002: empty profile -> system prompt omits the profile rule", !/个人背景/.test(sys6), sys6);
  check(
    "002: empty profile -> match normalized to empty string",
    !!resp6 && resp6.status === "success" && resp6.opportunities[0].match === "",
    JSON.stringify(resp6 && resp6.opportunities && resp6.opportunities[0])
  );

  // 场景 7：分析路径 json 模式 400 → 降级重试成功（DeepSeek 提示词缺 json 字样时的容错）
  store.profile = TEST_PROFILE;
  fetchCalls = [];
  globalThis.fetch = async function (url, opts) {
    fetchCalls.push({ url, opts });
    const body = JSON.parse(opts.body);
    if (body.response_format) {
      return { ok: false, status: 400, json: async () => ({}) };
    }
    return {
      ok: true,
      status: 200,
      json: async () => ({
        choices: [
          {
            message: {
              content:
                '{"has_opportunity": true, "reason": "", "opportunities": [{"description": "d", "rationale": "r", "monetization": "m", "audience": "a", "match": "m1"}]}',
            },
          },
        ],
      }),
    };
  };
  let resp7 = null;
  router(
    { type: "speckit-analyze", id: "a3", text: "t", pageTitle: "t", pageUrl: "https://x.example" },
    null,
    (r) => {
      resp7 = r;
    }
  );
  await wait(80);
  check("analyze json-mode downgrade succeeds", !!resp7 && resp7.status === "success", JSON.stringify(resp7));
  check("analyze downgrade = two requests", fetchCalls.length === 2, "got " + fetchCalls.length);
  const rf7a = fetchCalls.length === 2 ? JSON.parse(fetchCalls[0].opts.body).response_format : null;
  const rf7b = fetchCalls.length === 2 ? JSON.parse(fetchCalls[1].opts.body).response_format : null;
  check("analyze first request uses response_format", rf7a != null);
  check("analyze retry drops response_format", rf7b == null);

  // 场景 8：配置不完整 → 只响应一次、ok:false、带可见文案，且不发起网络请求
  fetchCalls = [];
  globalThis.fetch = async function () {
    fetchCalls.push({ url: "unexpected" });
    return { ok: true, status: 200, json: async () => ({ choices: [{ message: { content: "x" } }] }) };
  };
  let resp8 = null;
  let resp8Count = 0;
  router(
    { type: "speckit-test-connection", id: "t8", settings: { baseUrl: SETTINGS.baseUrl, model: SETTINGS.model, apiKey: "" } },
    null,
    (r) => {
      resp8Count++;
      resp8 = r;
    }
  );
  await wait(80);
  check(
    "unconfigured test-connection: ok:false with visible message",
    !!resp8 && resp8.ok === false && typeof resp8.message === "string" && resp8.message !== "",
    JSON.stringify(resp8)
  );
  check("unconfigured test-connection: responds exactly once", resp8Count === 1, "got " + resp8Count);
  check("unconfigured test-connection: no network request", fetchCalls.length === 0, "got " + fetchCalls.length);

  // 场景 9：早期 5 字段对象形式的个人信息 → 自动合并为带标签文本后注入
  store.profile = { career: "跨境电商运营 5 年", skills: "选品", resources: "", interests: "", notes: "" };
  fetchCalls = [];
  globalThis.fetch = async function (url, opts) {
    fetchCalls.push({ url, opts });
    return okResponse('{"has_opportunity": false, "reason": "纯八卦"}');
  };
  router({ type: "speckit-analyze", id: "a4", text: "t", pageTitle: "t", pageUrl: "https://x.example" }, null, () => {});
  await wait(80);
  const user9 = fetchCalls.length ? userPromptOf(fetchCalls[0]) : "";
  check(
    "legacy 5-field personal info is merged into 【用户背景】",
    /职业\/行业：跨境电商运营 5 年/.test(user9) && /技能特长：选品/.test(user9) && !/可投入资源：/.test(user9),
    user9
  );

  // 场景 10：超长个人信息 → 注入前截断至 PROFILE_MAX
  const PROFILE_MAX = globalThis.SPECKIT.LIMITS.PROFILE_MAX;
  store.profile = "长".repeat(PROFILE_MAX + 500);
  fetchCalls = [];
  globalThis.fetch = async function (url, opts) {
    fetchCalls.push({ url, opts });
    return okResponse('{"has_opportunity": false, "reason": "纯八卦"}');
  };
  router({ type: "speckit-analyze", id: "a5", text: "t", pageTitle: "t", pageUrl: "https://x.example" }, null, () => {});
  await wait(80);
  const user10 = fetchCalls.length ? userPromptOf(fetchCalls[0]) : "";
  check(
    "over-long personal info is truncated before injection",
    (user10.match(/长/g) || []).length === PROFILE_MAX,
    "count=" + (user10.match(/长/g) || []).length
  );

  // 场景 11：分析路径使用更大的输出预算与更长的超时；连接测试仍为 15s
  /** 记录 run() 触发的异步链路里用到的 setTimeout 时长（wait 自身的 20ms 也会被记下，按值过滤即可） */
  async function withTimeoutCapture(run) {
    const delays = [];
    const realSetTimeout = globalThis.setTimeout;
    globalThis.setTimeout = function (fn, ms) {
      delays.push(ms);
      return realSetTimeout(fn, ms);
    };
    run();
    await wait(20); // 让 await 链走到 callLLM 里的 setTimeout
    globalThis.setTimeout = realSetTimeout;
    return delays;
  }
  const LIMITS = globalThis.SPECKIT.LIMITS;
  store.profile = null;
  fetchCalls = [];
  globalThis.fetch = async function (url, opts) {
    fetchCalls.push({ url, opts });
    return okResponse('{"has_opportunity": false, "reason": "纯八卦"}');
  };
  let resp11 = null;
  const analyzeDelays = await withTimeoutCapture(() => {
    router({ type: "speckit-analyze", id: "a6", text: "t", pageTitle: "t", pageUrl: "https://x.example" }, null, (r) => {
      resp11 = r;
    });
  });
  check("003: analysis still succeeds end to end", !!resp11 && resp11.status === "no_opportunity", JSON.stringify(resp11));
  check(
    "003: analysis uses the longer analysis timeout",
    analyzeDelays.indexOf(LIMITS.ANALYSIS_TIMEOUT_MS) !== -1,
    "delays=" + analyzeDelays.join(",")
  );
  check(
    "003: analysis request sends max_tokens = MAX_TOKENS",
    fetchCalls.length === 1 && JSON.parse(fetchCalls[0].opts.body).max_tokens === LIMITS.MAX_TOKENS,
    "calls=" + fetchCalls.length
  );

  let resp12 = null;
  const testDelays = await withTimeoutCapture(() => {
    router({ type: "speckit-test-connection", id: "t9", settings: SETTINGS }, null, (r) => {
      resp12 = r;
    });
  });
  check("003: connection test still succeeds", !!resp12 && resp12.ok === true, JSON.stringify(resp12));
  check(
    "003: connection test keeps the short timeout (not the analysis one)",
    testDelays.indexOf(LIMITS.TIMEOUT_MS) !== -1 && testDelays.indexOf(LIMITS.ANALYSIS_TIMEOUT_MS) === -1,
    "delays=" + testDelays.join(",")
  );

  if (failed > 0) {
    console.log(failed + " test(s) FAILED");
    process.exit(1);
  }
  console.log("all test-connection tests passed");
}

main();
