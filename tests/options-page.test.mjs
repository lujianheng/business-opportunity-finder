/*
 * 设置页行为测试：在 Node 中用极简假 DOM 加载真实的 options.js，并把它的消息转发给真实的
 * background.js 路由（网络用 fetch 桩替代），验证"点击 → 横幅文字"的完整链路。
 * 运行：node tests/options-page.test.mjs （仓库根）
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("../extension/", import.meta.url));
const read = (relPath) => readFileSync(ROOT + relPath, "utf8");

let failed = 0;
function check(name, cond, extra) {
  if (cond) {
    console.log("PASS", name);
  } else {
    failed++;
    console.log("FAIL", name, extra ? "-> " + extra : "");
  }
}
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
async function waitFor(pred) {
  for (let i = 0; i < 200; i++) {
    if (pred()) return true;
    await wait(10);
  }
  return false;
}

/* ---------- 极简假 DOM（初始属性取自真实 options.html） ---------- */

const html = read("options/options.html");
const toggleLabel = /id="key-toggle"[^>]*>([^<]*)</.exec(html);
const keyType = /id="access-key" type="([^"]+)"/.exec(html);

const els = {};
for (const id of [
  "key-link",
  "access-key",
  "key-toggle",
  "test-btn",
  "save-btn",
  "status",
  "save-btn-2",
  "profile-text",
  "profile-count",
  "about-line",
]) {
  els[id] = {
    id,
    value: "",
    type: id === "access-key" && keyType ? keyType[1] : "text",
    textContent: id === "key-toggle" && toggleLabel ? toggleLabel[1] : "",
    className: "",
    disabled: false,
    style: {},
    href: "",
    _l: {},
    addEventListener(ev, fn) {
      (this._l[ev] = this._l[ev] || []).push(fn);
    },
    click() {
      (this._l.click || []).forEach((fn) => fn({ preventDefault() {} }));
    },
    fire(ev) {
      (this._l[ev] || []).forEach((fn) => fn({}));
    },
  };
}

/* ---------- chrome 桩：存储用内存对象，sendMessage 接到真实 background 路由 ---------- */

const store = {};
let router = null;
globalThis.self = globalThis;
globalThis.window = globalThis;
// 004：分析历史区域由共享视图往里追加记录卡片，这三个元素需要能挂子节点
class FakeNode {
  constructor(tag) {
    this.tagName = tag;
    this.children = [];
    this.className = "";
    this._text = "";
    this.hidden = false;
    this.disabled = false;
    this.title = "";
    this._l = {};
  }
  get textContent() {
    return this._text;
  }
  set textContent(v) {
    this._text = String(v);
    this.children = [];
  }
  appendChild(c) {
    this.children.push(c);
    return c;
  }
  addEventListener(ev, fn) {
    (this._l[ev] = this._l[ev] || []).push(fn);
  }
  click() {
    (this._l.click || []).forEach((fn) => fn({}));
  }
}
for (const id of ["history-list", "history-empty", "history-clear"]) els[id] = new FakeNode(id);
// 006：清除按钮在页面里自带文字；第一次点击后换成确认提示，清除或超时后要恢复成它
const clearLabel = /id="history-clear"[^>]*>([^<]*)</.exec(html);
els["history-clear"].textContent = clearLabel ? clearLabel[1] : "";
const textAll = (el) => el._text + (el.children || []).map(textAll).join("");
globalThis.document = {
  getElementById: (id) => els[id] || null,
  createElement: (tag) => new FakeNode(tag),
};
globalThis.chrome = {
  storage: {
    local: {
      // 006：后台与设置页以回调形式读写存储。这里只提供回调形式——
      // Firefox / Safari 的 chrome.* 不保证返回 Promise，谁用了 .then 谁就会在这里报错
      get: (keys, cb) => {
        const wanted = Array.isArray(keys) ? keys : [keys];
        const out = {};
        for (const k of wanted) {
          if (k in store) out[k] = store[k];
        }
        if (cb) cb(out);
      },
      set: (obj, cb) => {
        Object.assign(store, obj);
        if (cb) cb();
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
    // 005：设置页的关于信息（名称 + 版本 + 作者）从真实的 manifest.json 读取
    getManifest: () => JSON.parse(read("manifest.json")),
    lastError: undefined,
    sendMessage: (msg, cb) => router(msg, {}, cb),
  },
  contextMenus: { removeAll: (cb) => cb && cb(), create: () => {}, onClicked: { addListener: () => {} } },
  tabs: { sendMessage: () => Promise.resolve() },
};
globalThis.importScripts = function () {
  for (let i = 0; i < arguments.length; i++) eval(read(arguments[i]));
};

/* ---------- 加载真实脚本 ---------- */

eval(read("background.js"));
check("background router registered", router !== null);

const SPECKIT = globalThis.SPECKIT;
const P = SPECKIT.PRESETS.deepseek;
const T = SPECKIT.TEXTS;
const manifestVersion = JSON.parse(read("manifest.json")).version;
const fakeKey = ["placeholder", "not", "a", "real", "key"].join("-");

// 预置早期版本（5 字段对象）的个人信息，验证打开设置页时自动合并进单个文本框
store.profile = { career: "跨境电商运营 5 年", skills: "选品", resources: "", interests: "", notes: "" };

// 004：预置一条历史记录，验证设置页显示的是与弹窗相同的历史
store.history = [
  {
    id: "h1",
    triggeredAt: "2026-12-05T09:30:00",
    textExcerpt: "某地放开低空飞行",
    pageTitle: "资讯",
    pageUrl: "https://example.test/low",
    status: "success",
    opportunities: [
      { description: "低空观光预订", rationale: "政策放开", monetization: "佣金", audience: "游客", match: "", difficulty: 3, difficulty_reason: "需要资质", preparations: [], prerequisites: [] },
    ],
    reason: "",
  },
];

const logs = [];
const origLog = console.log;
console.log = (...a) => logs.push(a.join(" "));
// 004：设置页与弹窗共用历史视图，按 options.html 的加载顺序先加载它
eval(read("lib/history-view.js"));
eval(read("options/options.js"));
console.log = origLog;

/* ---------- 静态：横幅元素与样式、产品决策 ---------- */

const htmlBuild = /class="build">([^<]*)</.exec(html);
check(
  "build marker consistent between options.js log and options.html",
  !!htmlBuild && logs.some((l) => l.includes(htmlBuild[1].trim())),
  logs.join(" | ")
);
check("options.html has the #status element", /<div id="status"><\/div>/.test(html));
check(
  "settings page shows name, version and author from the manifest right under the title",
  els["about-line"].textContent === "划词商机宝 v" + manifestVersion + " · " + T.authorLabel + "：Leo" &&
    /<h1>设置 - 划词商机宝<\/h1>\s*<p class="byline" id="about-line">/.test(html),
  els["about-line"].textContent
);
check("options.html shows #status.ok as a visible block", /#status\.ok\s*\{[^}]*display:\s*block/.test(html));
check("options.html shows #status.err as a visible block", /#status\.err\s*\{[^}]*display:\s*block/.test(html));
check(
  "options.html offers no provider/model/base-url selection (DeepSeek only)",
  !/<select|id="preset"|id="model"|id="base-url"/.test(html)
);
check(
  "options.html has exactly one personal-info box and none of the old five field ids",
  (html.match(/<textarea id="profile-text"/g) || []).length === 1 &&
    !/profile-career|profile-skills|profile-resources|profile-interests|profile-notes/.test(html)
);
check(
  "DeepSeek key link is wired to the official page",
  /^https:\/\/platform\.deepseek\.com\//.test(P.keyUrl) && els["key-link"].href === P.keyUrl && els["key-link"].style.display === "inline",
  JSON.stringify({ href: els["key-link"].href, display: els["key-link"].style.display })
);
check(
  "options.html has the history section (heading, list, empty state, clear button)",
  /<h1[^>]*>分析历史<\/h1>/.test(html) && /id="history-list"/.test(html) && /id="history-empty"/.test(html) && /id="history-clear"/.test(html)
);
const optionSrcs = [...html.matchAll(/<script\s+src="([^"]+)"/g)].map((m) => m[1]);
check(
  "options.html loads the shared history view (after its dependencies, before options.js) and its stylesheet",
  JSON.stringify(optionSrcs) === JSON.stringify(["../lib/constants.js", "../lib/copy-format.js", "../lib/history-view.js", "options.js"]) &&
    /<link rel="stylesheet" href="\.\.\/lib\/history\.css"/.test(html),
  optionSrcs.join(" , ")
);

/* ---------- 动态：个人信息是单个文本框 ---------- */

await waitFor(() => els["profile-text"].value !== "");
check(
  "legacy 5-field profile is merged into the single box on load",
  els["profile-text"].value === "职业/行业：跨境电商运营 5 年\n技能特长：选品",
  JSON.stringify(els["profile-text"].value)
);
check(
  "counter reflects the loaded text",
  els["profile-count"].textContent === els["profile-text"].value.length + " / " + SPECKIT.LIMITS.PROFILE_MAX,
  els["profile-count"].textContent
);
check("browser-enforced length limit is set on the box", els["profile-text"].maxLength === SPECKIT.LIMITS.PROFILE_MAX);

/* ---------- 动态：测试连接成功 ---------- */

globalThis.fetch = async () => ({
  ok: true,
  status: 200,
  json: async () => ({ choices: [{ message: { content: "Pong!" } }] }),
});
els["access-key"].value = fakeKey;
els["test-btn"].click();
await waitFor(() => els.status.textContent !== "");
check("success: banner styled as ok", els.status.className === "ok", JSON.stringify({ cls: els.status.className, text: els.status.textContent }));
check("success: banner shows non-empty text", typeof els.status.textContent === "string" && els.status.textContent.trim() !== "");
check("success: banner text equals the testOk message", els.status.textContent === T.testOk, JSON.stringify(els.status.textContent));
check("success: banner text reads as a success message", /成功/.test(els.status.textContent), els.status.textContent);
check("success: test button restored", els["test-btn"].disabled === false && els["test-btn"].textContent === T.testConnection);

/* ---------- 动态：凭据无效 ---------- */

globalThis.fetch = async () => ({ ok: false, status: 401, json: async () => ({}) });
els["test-btn"].click();
check("pending: banner cleared while testing", els.status.textContent === "");
await waitFor(() => els.status.textContent !== "");
check("401: banner styled as error", els.status.className === "err", JSON.stringify({ cls: els.status.className, text: els.status.textContent }));
check("401: banner shows credential message", /凭据无效/.test(els.status.textContent), els.status.textContent);

/* ---------- 动态：保存 ---------- */

els["access-key"].value = "";
els["save-btn"].click();
check("empty key save: error banner", els.status.className === "err", els.status.textContent);
check("empty key save: message has no 'undefined'", !/undefined/.test(els.status.textContent), els.status.textContent);
check("empty key save: nothing persisted", !("settings" in store) && typeof store.profile !== "string");

const resumeText = "做跨境电商运营 5 年，擅长选品和供应链。\n有少量启动资金，对 AI 工具感兴趣。";
els["access-key"].value = fakeKey;
els["profile-text"].value = resumeText;
els["profile-text"].fire("input");
check(
  "counter updates on input",
  els["profile-count"].textContent === resumeText.length + " / " + SPECKIT.LIMITS.PROFILE_MAX,
  els["profile-count"].textContent
);
els["save-btn"].click();
await waitFor(() => typeof store.profile === "string");
check("save: success banner", els.status.className === "ok" && els.status.textContent === T.saved, JSON.stringify({ cls: els.status.className, text: els.status.textContent }));
check(
  "save: settings pinned to DeepSeek",
  !!store.settings && store.settings.baseUrl === P.baseUrl && store.settings.model === P.model && store.settings.apiKey === fakeKey,
  JSON.stringify(store.settings && { baseUrl: store.settings.baseUrl, model: store.settings.model })
);
check("save: personal info persisted as the plain text that was typed", store.profile === resumeText, JSON.stringify(store.profile));

// 文本框下方的保存按钮走同一套保存逻辑；超长内容在保存时兜底截断
const longText = "长".repeat(SPECKIT.LIMITS.PROFILE_MAX + 500);
els["profile-text"].value = longText;
els["save-btn-2"].click();
await waitFor(() => typeof store.profile === "string" && store.profile.length === SPECKIT.LIMITS.PROFILE_MAX);
check(
  "save via the button under the box: over-long text is truncated",
  store.profile === "长".repeat(SPECKIT.LIMITS.PROFILE_MAX) && store.settings.apiKey === fakeKey,
  "len=" + (typeof store.profile === "string" ? store.profile.length : typeof store.profile)
);

/* ---------- 动态：设置页内的分析历史（004） ---------- */

const historyList = els["history-list"];
const historyCard = () => historyList.children[0];
const cardPart = (path) => {
  let cur = historyCard();
  for (const i of path) cur = cur && cur.children ? cur.children[i] : null;
  return cur ? textAll(cur) : "";
};
await waitFor(() => historyList.children.length === 1);
const historyText = textAll(historyList);
check(
  "history in settings: one card per record with the shared 事件 / 商机 layout",
  historyList.children.length === 1 && /事件/.test(cardPart([0, 0, 0])) && /商机/.test(cardPart([1])) && historyText.indexOf("低空观光预订") !== -1,
  historyText
);
check(
  "history in settings: records are collapsed by default (header only; the 商机 zone waits for a click)",
  historyCard().tagName.toUpperCase() === "DETAILS" && !historyCard().open && historyCard().children.length === 2 && historyCard().children[1].className === "skh-sec",
  historyCard().tagName + " :: " + historyCard().children.map((c) => c.className).join("+")
);
check(
  "history in settings: the title is the selected text, 有机会 sits right below it, 成功 is gone",
  cardPart([0, 0, 1]) === "某地放开低空飞行" && cardPart([0, 0, 2, 1]) === "有机会" && cardPart([0, 0, 2, 2]) === "· 1 " + T.opportunitiesCount && historyText.indexOf("成功") === -1,
  [cardPart([0, 0, 1]), cardPart([0, 0, 2, 1]), cardPart([0, 0, 2, 2])].join(" | ")
);
check(
  "history in settings: nothing above the title carries a status word",
  !/有机会|无机会|失败|成功/.test(cardPart([0, 0, 0]) + cardPart([0, 0, 1])),
  cardPart([0, 0, 0]) + " | " + cardPart([0, 0, 1])
);
check("history in settings: empty state hidden and clear enabled while there are records", els["history-empty"].hidden === true && els["history-clear"].disabled === false);

// 006：清除历史改为点两次确认，不再调用浏览器原生确认框
const clearBtn = els["history-clear"];
clearBtn.click();
await wait(30);
check(
  "history in settings: the first click only arms the clear button and leaves the history untouched",
  store.history.length === 1 && historyList.children.length === 1 && clearBtn.textContent === T.clearArmed,
  "stored=" + store.history.length + " | " + clearBtn.textContent
);
clearBtn.click();
await waitFor(() => Array.isArray(store.history) && store.history.length === 0 && historyList.children.length === 0);
check(
  "history in settings: the second click goes through the real background router and empties the stored history",
  store.history.length === 0 && historyList.children.length === 0,
  "stored=" + store.history.length + " cards=" + historyList.children.length
);
check(
  "history in settings: the clear button is back to its own label",
  clearBtn.textContent === (clearLabel ? clearLabel[1] : "") && !/\bskh-clear-armed\b/.test(clearBtn.className),
  clearBtn.textContent + " | " + clearBtn.className
);
check(
  "history in settings: the empty state is shown afterwards and the clear button disabled",
  els["history-empty"].hidden === false && els["history-empty"].textContent === T.historyEmpty && els["history-clear"].disabled === true,
  JSON.stringify({ hidden: els["history-empty"].hidden, text: els["history-empty"].textContent })
);

/* ---------- 动态：密钥眼睛切换 ---------- */

check("eye toggle: hidden by default", els["access-key"].type === "password" && els["key-toggle"].textContent === "显示", JSON.stringify({ type: els["access-key"].type, label: els["key-toggle"].textContent }));
els["key-toggle"].click();
check("eye toggle: reveal", els["access-key"].type === "text" && els["key-toggle"].textContent === "隐藏");
els["key-toggle"].click();
check("eye toggle: hide again", els["access-key"].type === "password" && els["key-toggle"].textContent === "显示");

if (failed > 0) {
  console.log(failed + " options-page check(s) FAILED");
  process.exit(1);
}
console.log("all options-page tests passed");
