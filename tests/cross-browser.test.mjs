/*
 * 跨浏览器测试（006）：同一份代码要同时工作在 Chrome / Edge（后台是 Service Worker）与 Firefox / Safari（后台是事件页）里。
 *  1) 清单：同时声明两种后台写法、各浏览器的最低版本、Firefox 的扩展标识
 *  2) 事件页模式（没有 importScripts）：后台能加载公共库、注册监听与右键菜单、完整走通一次分析
 *  3) Service Worker 模式（有 importScripts）：右键菜单仍只在 onInstalled 里注册
 *  4) 保活：请求进行期间启动、结束后停止
 *  5) 复制：常规剪贴板接口不可用或失败时走兜底
 *  6) 内容脚本与历史视图：不依赖只有部分浏览器才有的行为
 * 运行：node tests/cross-browser.test.mjs （仓库根）
 */
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import vm from "node:vm";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const EXT = join(ROOT, "extension");
const read = (p) => readFileSync(join(EXT, p), "utf8");
const LIBS = ["lib/constants.js", "lib/copy-format.js"];

let failed = 0;
function check(name, cond, extra) {
  if (cond) {
    console.log("PASS", name);
  } else {
    failed++;
    console.log("FAIL", name, extra ? "-> " + extra : "");
  }
}

/** 建一个独立的全局环境：每个场景有自己的 chrome、计时器等，互不干扰，也不污染本测试文件的全局变量 */
function newWorld(globals) {
  const sandbox = Object.assign({ console: { log() {}, info() {}, warn() {}, error() {} }, setTimeout, clearTimeout }, globals);
  sandbox.self = sandbox;
  vm.createContext(sandbox);
  return {
    sandbox,
    run(file) {
      vm.runInContext(read(file), sandbox, { filename: file });
    },
  };
}

/* ---------- 1. 清单 ---------- */

const manifest = JSON.parse(read("manifest.json"));
const background = manifest.background || {};
const gecko = ((manifest.browser_specific_settings || {}).gecko) || {};
const safari = ((manifest.browser_specific_settings || {}).safari) || {};
const imported = [...read("background.js").matchAll(/importScripts\(([^)]*)\)/g)].flatMap((m) => [...m[1].matchAll(/["']([^"']+)["']/g)].map((x) => x[1]));

check(
  "manifest: background declares both the service worker (Chrome/Edge) and the event-page scripts (Firefox/Safari)",
  background.service_worker === "background.js" && Array.isArray(background.scripts) && background.scripts.length === 3,
  JSON.stringify(background)
);
check(
  "manifest: the event-page script list is the libraries the service worker imports, followed by the service worker itself",
  Array.isArray(background.scripts) && imported.length === 2 && background.scripts.join("|") === imported.concat(background.service_worker).join("|"),
  "scripts=" + JSON.stringify(background.scripts) + " importScripts=" + JSON.stringify(imported)
);
check(
  "manifest: every file referenced by either background form exists on disk",
  [background.service_worker].concat(background.scripts || []).every((f) => typeof f === "string" && existsSync(join(EXT, f)))
);
check(
  "manifest: Chrome/Edge minimum is 121, the first version that tolerates background.scripts in a Manifest V3 extension",
  manifest.minimum_chrome_version === "121",
  "minimum_chrome_version=" + manifest.minimum_chrome_version
);
check(
  "manifest: Firefox add-on id is set (email-shaped, 80 characters at most) and the minimum version is 121",
  /^[A-Za-z0-9-._]*@[A-Za-z0-9-._]+$/.test(gecko.id || "") && gecko.id.length <= 80 && gecko.strict_min_version === "121.0",
  "gecko=" + JSON.stringify(gecko)
);
check("manifest: Safari minimum version is declared", safari.strict_min_version === "17.0", "safari=" + JSON.stringify(safari));
check(
  "manifest: no data-collection declaration is made on the user's behalf (only an addons.mozilla.org submission needs one)",
  gecko.data_collection_permissions === undefined
);

/* ---------- 2–4. 后台：事件页模式 / Service Worker 模式 / 保活 ---------- */

const LLM_OK_CONTENT = JSON.stringify({
  has_opportunity: true,
  opportunities: [{ description: "给小卖家做选品咨询", rationale: "需求在增长", monetization: "按次收费", audience: "中小卖家" }],
});

/**
 * 只以回调形式工作的 chrome 假对象（像 Firefox / Safari 那样不返回 Promise），并记下后台做过的每一个动作。
 * 后台脚本只有完全改用回调形式，才能在这样的假对象上跑通。
 */
function fakeChrome() {
  const store = { settings: { baseUrl: "https://api.deepseek.com", apiKey: "sk-test-123", model: "deepseek-chat" } };
  const calls = { router: null, installed: [], menuClick: null, menus: [], removeAll: 0, platformInfo: 0, tabs: [], opened: 0 };
  const chrome = {
    storage: {
      local: {
        get(keys, cb) {
          const wanted = Array.isArray(keys) ? keys : [keys];
          const out = {};
          for (const k of wanted) if (k in store) out[k] = store[k];
          if (cb) cb(out);
        },
        set(items, cb) {
          Object.assign(store, items);
          if (cb) cb();
        },
      },
    },
    runtime: {
      lastError: undefined,
      onMessage: {
        addListener(fn) {
          calls.router = fn;
        },
      },
      onInstalled: {
        addListener(fn) {
          calls.installed.push(fn);
        },
      },
      openOptionsPage() {
        calls.opened += 1;
      },
      getPlatformInfo(cb) {
        calls.platformInfo += 1;
        cb({ os: "test" });
      },
    },
    contextMenus: {
      removeAll(cb) {
        calls.removeAll += 1;
        if (cb) cb();
      },
      create(props) {
        calls.menus.push(props);
      },
      onClicked: {
        addListener(fn) {
          calls.menuClick = fn;
        },
      },
    },
    tabs: {
      sendMessage(tabId, msg, cb) {
        calls.tabs.push({ tabId, msg, callback: typeof cb === "function" });
        if (cb) cb();
      },
    },
  };
  return { chrome, store, calls };
}

/**
 * 在一个独立的全局环境里加载后台脚本，模拟一种后台运行方式，并记下它用到的计时器。
 * mode = "event-page"：没有 importScripts，公共库先由"清单"加载（Firefox / Safari）
 * mode = "service-worker"：有 importScripts，后台脚本自己加载公共库（Chrome / Edge）
 */
function loadBackground(mode, chrome, fetch) {
  const timers = { intervals: [], cleared: [] };
  const world = newWorld({
    chrome,
    fetch,
    AbortController,
    setInterval(fn, ms) {
      const t = { fn, ms };
      timers.intervals.push(t);
      return t;
    },
    clearInterval(t) {
      timers.cleared.push(t);
    },
  });
  if (mode === "service-worker") {
    world.sandbox.importScripts = (...files) => files.forEach((f) => world.run(f));
    world.run("background.js");
  } else {
    world.sandbox.window = world.sandbox; // 事件页是普通页面：window 与 self 是同一个全局对象
    LIBS.forEach((f) => world.run(f));
    world.run("background.js");
  }
  return { sandbox: world.sandbox, timers };
}

const okFetch = () => async () => ({ ok: true, status: 200, json: async () => ({ choices: [{ message: { content: LLM_OK_CONTENT } }] }) });
const tick = () => new Promise((r) => setTimeout(r, 0));

/** 发一条消息给后台，返回它最终的响应 */
function send(calls, msg) {
  return new Promise((resolve) => {
    calls.router(msg, {}, resolve);
  });
}

const analyze = (calls, id) =>
  send(calls, { type: "speckit-analyze", id, text: "某行业的一条新闻标题", pageTitle: "页面标题", pageUrl: "https://example.com/a" });

/* --- 事件页（Firefox / Safari） --- */

const page = fakeChrome();
let releaseFetch = () => {};
let holdNextRequest = true;
const pageBg = loadBackground("event-page", page.chrome, () => {
  const ok = { ok: true, status: 200, json: async () => ({ choices: [{ message: { content: LLM_OK_CONTENT } }] }) };
  if (!holdNextRequest) return Promise.resolve(ok); // 只有第一次请求悬着，用来观察请求进行期间的保活
  holdNextRequest = false;
  return new Promise((resolve) => {
    releaseFetch = () => resolve(ok);
  });
});

check(
  "event page: the background loads without importScripts, on top of the libraries loaded by the manifest",
  typeof page.calls.router === "function" && typeof pageBg.sandbox.SPECKIT.copyFormat.formatFull === "function"
);
check(
  "event page: the context menu is registered whenever the page starts, so it exists again after a browser restart",
  page.calls.removeAll === 1 && page.calls.menus.length === 1 && page.calls.menus[0].id === "speckit-analyze-menu" && page.calls.menus[0].contexts.join() === "selection",
  JSON.stringify(page.calls.menus)
);

const inFlight = analyze(page.calls, "a1");
await tick();
check(
  "event page: while a request is in flight a keep-alive tick is scheduled every 20 seconds",
  pageBg.timers.intervals.length === 1 && pageBg.timers.intervals[0].ms === 20000 && pageBg.timers.cleared.length === 0
);
page.calls.platformInfo = 0;
pageBg.timers.intervals[0].fn();
check("event page: a keep-alive tick calls an extension API (which resets the idle timer)", page.calls.platformInfo === 1);
releaseFetch();
const pageResult = await inFlight;
check(
  "event page: an analysis round trip completes through callback-style storage and is written to history",
  pageResult.status === "success" && pageResult.opportunities.length === 1 && Array.isArray(page.store.history) && page.store.history[0].status === "success",
  JSON.stringify(pageResult)
);
check("event page: the keep-alive is stopped once the request is over", pageBg.timers.cleared.length === 1 && pageBg.timers.cleared[0] === pageBg.timers.intervals[0]);

const pageSettings = await send(page.calls, { type: "speckit-get-settings", id: "s1" });
const pageHistory = await send(page.calls, { type: "speckit-get-history", id: "h1" });
const pageOpened = await send(page.calls, { type: "speckit-open-options", id: "o1" });
const pageTest = await send(page.calls, { type: "speckit-test-connection", id: "t1", settings: page.store.settings });
check(
  "event page: settings, history, open-options and connection-test messages are all answered",
  !!pageSettings.settings && pageHistory.records.length === 1 && pageOpened.ok === true && page.calls.opened === 1 && pageTest.ok === true && pageTest.message === "连接成功",
  JSON.stringify([pageSettings, pageHistory, pageOpened, pageTest])
);
const pageCleared = await send(page.calls, { type: "speckit-clear-history", id: "c1" });
check("event page: clearing history empties it", pageCleared.ok === true && page.store.history.length === 0);

page.calls.menuClick({ menuItemId: "speckit-analyze-menu" }, { id: 7 });
check(
  "event page: a context-menu click reaches the tab through a callback-style message",
  page.calls.tabs.length === 1 && page.calls.tabs[0].tabId === 7 && page.calls.tabs[0].msg.type === "speckit-trigger-analyze" && page.calls.tabs[0].callback === true
);

const broken = fakeChrome();
broken.chrome.storage.local.get = (keys, cb) => {
  broken.chrome.runtime.lastError = { message: "Storage is broken" };
  cb(undefined);
  broken.chrome.runtime.lastError = undefined;
};
loadBackground("event-page", broken.chrome, okFetch());
const brokenSettings = await send(broken.calls, { type: "speckit-get-settings", id: "x1" });
check("event page: a failing storage read degrades to 'not configured' instead of leaving the message unanswered", brokenSettings.settings === null);

const failing = fakeChrome();
const failingBg = loadBackground("event-page", failing.chrome, async () => {
  throw new Error("network down");
});
const failingResult = await analyze(failing.calls, "a3");
check(
  "event page: a failed request is reported as a retryable failure and the keep-alive is stopped",
  failingResult.status === "failed" && failingResult.canRetry === true && failingBg.timers.intervals.length === 1 && failingBg.timers.cleared.length === 1,
  JSON.stringify(failingResult)
);

/* --- Service Worker（Chrome / Edge）：原有行为不变 --- */

const sw = fakeChrome();
const swBg = loadBackground("service-worker", sw.chrome, okFetch());
check(
  "service worker: libraries are loaded through importScripts, as before",
  typeof sw.calls.router === "function" && typeof swBg.sandbox.SPECKIT.copyFormat.formatFull === "function"
);
check(
  "service worker: the context menu is not re-registered on every start-up, only on install/update (unchanged Chrome/Edge behaviour)",
  sw.calls.removeAll === 0 && sw.calls.menus.length === 0 && sw.calls.installed.length === 1
);
sw.calls.installed[0]();
check("service worker: on install the menu is registered", sw.calls.menus.length === 1 && sw.calls.menus[0].id === "speckit-analyze-menu");
const swResult = await analyze(sw.calls, "a2");
check(
  "service worker: an analysis round trip still completes and is written to history",
  swResult.status === "success" && sw.store.history.length === 1 && swBg.timers.intervals.length === 1 && swBg.timers.cleared.length === 1,
  JSON.stringify(swResult)
);

/* ---------- 5. 复制的兜底 ---------- */

/** 把公共库加载到一个带 navigator / document 假对象的环境里，返回复制模块 */
function loadCopy(navigator, doc) {
  const world = newWorld({ navigator, document: doc });
  LIBS.forEach((f) => world.run(f));
  return world.sandbox.SPECKIT.copyFormat;
}

/** document 假对象：记下创建过的元素；execResult 是 execCommand 的返回值 */
function fakeDocument(execResult) {
  const created = [];
  const doc = {
    command: null,
    body: { appended: [], appendChild(el) {
      this.appended.push(el);
    } },
    createElement(tag) {
      const el = { tag, value: "", style: {}, attrs: {}, selected: false, focused: false, removed: false };
      el.setAttribute = (k, v) => {
        el.attrs[k] = v;
      };
      el.focus = () => {
        el.focused = true;
      };
      el.select = () => {
        el.selected = true;
      };
      el.remove = () => {
        el.removed = true;
        const at = doc.body.appended.indexOf(el);
        if (at !== -1) doc.body.appended.splice(at, 1);
      };
      created.push(el);
      return el;
    },
    execCommand(name) {
      doc.command = name;
      return execResult;
    },
  };
  return { doc, created };
}

const clipWrites = [];
const viaClipboard = loadCopy({ clipboard: { writeText: async (t) => clipWrites.push(t) } }, fakeDocument(true).doc);
check(
  "copy: uses the async clipboard when it is available",
  (await viaClipboard.copyToClipboard("内容 A", undefined)) === true && clipWrites.join() === "内容 A"
);

const noClipboard = fakeDocument(true);
const viaFallback = loadCopy({}, noClipboard.doc);
const fallbackOk = await viaFallback.copyToClipboard("内容 B", noClipboard.doc);
const fallbackBox = noClipboard.created[0];
check(
  "copy: without navigator.clipboard (plain-http pages) it falls back to a temporary textarea + execCommand('copy')",
  fallbackOk === true &&
    !!fallbackBox &&
    fallbackBox.tag === "textarea" &&
    fallbackBox.value === "内容 B" &&
    fallbackBox.selected === true &&
    fallbackBox.focused === true &&
    noClipboard.doc.command === "copy" &&
    fallbackBox.removed === true &&
    noClipboard.doc.body.appended.length === 0,
  JSON.stringify({ ok: fallbackOk, box: fallbackBox && [fallbackBox.tag, fallbackBox.value, fallbackBox.selected, fallbackBox.removed], command: noClipboard.doc.command })
);

const rejected = fakeDocument(true);
const viaRejected = loadCopy({ clipboard: { writeText: async () => {
  throw new Error("NotAllowedError");
} } }, rejected.doc);
check(
  "copy: when the async clipboard rejects (as Firefox/Safari may do) it falls back the same way",
  (await viaRejected.copyToClipboard("内容 C", rejected.doc)) === true && rejected.created[0].value === "内容 C" && rejected.doc.command === "copy"
);

const bothFail = fakeDocument(false);
const viaBothFail = loadCopy({ clipboard: { writeText: () => Promise.reject(new Error("no")) } }, bothFail.doc);
check("copy: when both ways fail it reports failure instead of throwing", (await viaBothFail.copyToClipboard("内容 D", bothFail.doc)) === false);

{
  // 复制命令只在"用户刚操作过"的调用栈里可靠，所以没有异步接口时必须同步兜底，不能等到下一个微任务
  const probe = fakeDocument(true);
  const cf = loadCopy({}, probe.doc);
  const pending = cf.copyToClipboard("内容 F", probe.doc);
  check(
    "copy: without the async clipboard the fallback runs synchronously, before the returned promise settles",
    probe.doc.command === "copy" && !!pending && typeof pending.then === "function" && (await pending) === true
  );
}

const nonPromise = fakeDocument(true);
const viaNonPromise = loadCopy({ clipboard: { writeText: () => undefined } }, nonPromise.doc);
check(
  "copy: an API that returns nothing usable is treated like a failure and answered by the fallback",
  (await viaNonPromise.copyToClipboard("内容 G", nonPromise.doc)) === true && nonPromise.doc.command === "copy"
);

const throwing = fakeDocument(true);
throwing.doc.execCommand = () => {
  throw new Error("unsupported");
};
const viaThrowing = loadCopy({}, throwing.doc);
check("copy: an exception inside the fallback is reported as failure", (await viaThrowing.copyToClipboard("内容 E", throwing.doc)) === false);

/* ---------- 6. 内容脚本与历史视图：不依赖只有部分浏览器才有的行为 ---------- */

/** 加载内容脚本（浮层用替身代替），返回它注册给浮层的回调 */
function loadContentScript(chrome) {
  const callbacks = {};
  const world = newWorld({
    chrome,
    document: { title: "页面标题", addEventListener() {} },
    location: { href: "https://example.com/page" },
    getSelection: () => null,
    navigator: {},
  });
  world.sandbox.window = world.sandbox;
  world.sandbox.SpeckitOverlay = {
    setCallbacks(cb) {
      Object.assign(callbacks, cb);
    },
    containsNode: () => false,
    containsEventTarget: () => false,
    isCardOpen: () => false,
  };
  LIBS.concat(["content/content.js"]).forEach((f) => world.run(f));
  return callbacks;
}

const contentSent = [];
const contentChrome = {
  runtime: {
    lastError: undefined,
    onMessage: { addListener() {} },
    sendMessage(msg, cb) {
      contentSent.push({ msg, hasCallback: typeof cb === "function", cb });
    },
  },
};
const contentCallbacks = loadContentScript(contentChrome);
contentCallbacks.onOpenSettings();
check(
  "content script: 'open settings' passes a callback, so an error is swallowed in every browser",
  contentSent.length === 1 && contentSent[0].msg.type === "speckit-open-options" && contentSent[0].hasCallback === true
);
contentChrome.runtime.lastError = { message: "Could not establish connection. Receiving end does not exist." };
let contentThrew = false;
try {
  contentSent[0].cb();
} catch (e) {
  contentThrew = true;
}
contentChrome.runtime.lastError = undefined;
check("content script: that callback reads lastError instead of throwing when the background is gone", contentThrew === false);

const contentSource = read("content/content.js");
check(
  "content script: copying goes through the shared helper (which has the fallback), never straight to navigator.clipboard",
  /SPECKIT\.copyFormat\.copyToClipboard\(/.test(contentSource) && !/navigator\.clipboard/.test(contentSource)
);

/** 去掉注释后的源码：检查"有没有调用某个东西"时不应该被注释里的说明文字干扰 */
const stripComments = (src) => src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
const historySource = read("lib/history-view.js");
check(
  "history view: clearing no longer depends on the browser's native confirm() dialog",
  !/\bconfirm\s*\(/.test(stripComments(historySource)) && /clearArmed/.test(historySource)
);

const optionsSource = read("options/options.js");
check(
  "options page: storage goes through the callback helpers, and no message names one browser's management page",
  !/storage\.local\.(?:get|set)\([^)]*\)\s*\.then/.test(optionsSource) &&
    /storageGet\(/.test(optionsSource) &&
    /storageSet\(/.test(optionsSource) &&
    !/chrome:\/\/|edge:\/\//.test(optionsSource) &&
    /T\.backgroundNoResponse/.test(optionsSource)
);

const consts = newWorld({});
consts.run("lib/constants.js");
check(
  "constants: the two-click confirm has its own text and time-out, and the keep-alive interval is defined",
  typeof consts.sandbox.SPECKIT.TEXTS.clearArmed === "string" &&
    consts.sandbox.SPECKIT.LIMITS.CLEAR_ARMED_MS === 4000 &&
    consts.sandbox.SPECKIT.LIMITS.KEEPALIVE_MS === 20000
);

if (failed > 0) {
  console.log(failed + " cross-browser check(s) FAILED");
  process.exit(1);
}
console.log("all cross-browser tests passed");
