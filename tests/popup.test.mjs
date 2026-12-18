/*
 * 历史面板（工具栏弹窗）行为测试：用极简假 DOM 加载真实的 popup.js 与共享历史视图，
 * 验证弹窗的接线——打开即拉取历史并渲染、清除（点两次确认）、跳转设置、读取失败时的可见提示，
 * 以及页面按正确顺序加载了共享视图与样式。条目版式本身见 tests/history-view.test.mjs。
 * 运行：node tests/popup.test.mjs （仓库根）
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

/* ---------- 极简假 DOM ---------- */

class FakeElement {
  constructor(tag) {
    this.tagName = tag;
    this.children = [];
    this.className = "";
    this._text = "";
    this.hidden = false;
    this.disabled = false;
    this.title = "";
    this.open = false;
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
  addEventListener(type, fn) {
    (this._l[type] = this._l[type] || []).push(fn);
  }
  click() {
    (this._l.click || []).forEach((fn) => fn({ preventDefault() {} }));
  }
}
const textAll = (el) => el._text + el.children.map(textAll).join("");
const hasClass = (el, className) => el.className.split(/\s+/).indexOf(className) !== -1;
function allByClass(el, className, out = []) {
  if (hasClass(el, className)) out.push(el);
  el.children.forEach((c) => allByClass(c, className, out));
  return out;
}
/** 沿子节点下标取节点，返回其全部文字（含后代；越界返回空串，失败信息可读而不是抛错） */
const partText = (node, path) => {
  let cur = node;
  for (const i of path) cur = cur && cur.children ? cur.children[i] : null;
  return cur ? textAll(cur) : "";
};
// 记录是一个 <details>：[标题区 summary → [主块[事件行, 标题, 状态行], 箭头], 商机分区]
const metaOf = (rec) => partText(rec, [0, 0, 0]);
const titleOf = (rec) => partText(rec, [0, 0, 1]);
const statusOf = (rec) => partText(rec, [0, 0, 2, 1]);
const countOf = (rec) => partText(rec, [0, 0, 2, 2]);
const sectionOf = (rec) => partText(rec, [1]);

// 006：清除按钮在页面里自带文字；第一次点击后换成确认提示，清除后要恢复成它。
// 必须在加载脚本之前就放好，视图是在挂载时记下这句话的
const CLEAR_LABEL = read("popup/popup.html").match(/<button[^>]*id="clear-btn"[^>]*>([^<]*)<\/button>/)[1];

const els = {
  list: new FakeElement("main"),
  empty: new FakeElement("div"),
  "clear-btn": new FakeElement("button"),
  "settings-link": new FakeElement("a"),
};
els["clear-btn"].className = "skh-clear";
els["clear-btn"].textContent = CLEAR_LABEL;
globalThis.window = globalThis;
globalThis.document = {
  getElementById: (id) => els[id] || null,
  createElement: (tag) => new FakeElement(tag),
};
// 006：清除不再依赖浏览器原生确认框；万一又用上了，这里会直接抛错
globalThis.confirm = () => {
  throw new Error("popup / history view must not call confirm() (006)");
};

const SUCCESS = {
  id: "r2",
  triggeredAt: "2026-12-05T11:00:00",
  textExcerpt: "多地出台育儿补贴政策",
  pageTitle: "新闻页",
  pageUrl: "https://example.test/b",
  status: "success",
  opportunities: [
    {
      description: "补贴申领代办",
      rationale: "政策细则复杂",
      monetization: "按次收费",
      audience: "新手父母",
      match: "匹配点",
      difficulty: 4,
      difficulty_reason: "需要资金",
      preparations: ["准备甲", "准备乙"],
      prerequisites: ["条件丙"],
    },
  ],
  reason: "",
};
const NOOP = {
  id: "r1",
  triggeredAt: "2026-12-05T10:00:00",
  textExcerpt: "娱乐八卦",
  pageTitle: "",
  pageUrl: "https://example.test/a",
  status: "no_opportunity",
  opportunities: [],
  reason: "只是明星八卦",
  errorReason: "",
};

const MESSAGES = [];
let opened = 0;
let transportError = false;
globalThis.chrome = {
  runtime: {
    lastError: undefined,
    openOptionsPage: () => {
      opened += 1;
    },
    sendMessage: (msg, cb) => {
      MESSAGES.push(msg.type);
      if (transportError) {
        chrome.runtime.lastError = { message: "background unavailable" };
        cb(undefined);
        return;
      }
      if (msg.type === "speckit-get-history") cb({ records: [SUCCESS, NOOP] });
      else if (msg.type === "speckit-clear-history") cb({ ok: true });
    },
  },
};

eval(read("lib/constants.js"));
eval(read("lib/copy-format.js"));
eval(read("lib/history-view.js"));
eval(read("popup/popup.js"));
const T = globalThis.SPECKIT.TEXTS;

/* ---------- 渲染 ---------- */

check("popup asks for the history on open", MESSAGES.indexOf("speckit-get-history") !== -1, MESSAGES.join(","));
check(
  "popup renders one card per record, newest first, titled with the selected text",
  els.list.children.length === 2 && titleOf(els.list.children[0]) === SUCCESS.textExcerpt && titleOf(els.list.children[1]) === NOOP.textExcerpt,
  "count=" + els.list.children.length
);
check("popup hides the empty state when there are records", els.empty.hidden === true);

const first = els.list.children[0];
const second = els.list.children[1];
check(
  "popup: every record is collapsed by default — the 商机 zone only appears after a click",
  [first, second].every((r) => r.tagName.toUpperCase() === "DETAILS" && r.open === false && r.children.length === 2 && r.children[1].className === "skh-sec"),
  [first, second].map((r) => r.tagName + "/" + r.children.map((c) => c.className).join("+")).join(" ; ")
);
check(
  "popup: status reads 有机会 / 无机会 on the line right below the title",
  statusOf(first) === "有机会" && statusOf(second) === "无机会",
  statusOf(first) + " / " + statusOf(second)
);
check("popup: the 有机会 line carries the opportunity count", countOf(first) === "· 1 " + T.opportunitiesCount && countOf(second) === "", JSON.stringify(countOf(first)));
check(
  "popup: nothing above the title carries a status word (no leading badge)",
  !/有机会|无机会|失败|成功/.test(metaOf(first) + titleOf(first) + metaOf(second) + titleOf(second)),
  metaOf(first) + " | " + titleOf(first)
);
check("popup: the word 成功 is gone from the panel", textAll(els.list).indexOf("成功") === -1);
check(
  "popup: every card is labelled with the 事件 and 商机 zones",
  /事件/.test(metaOf(first)) && /商机/.test(sectionOf(first)) && /事件/.test(metaOf(second)) && /商机/.test(sectionOf(second))
);

const firstText = textAll(first);
const tagTexts = allByClass(first, "skh-tag").map((t) => t.textContent);
check(
  "popup: the opportunity's detail lines and lists are present (003 fields)",
  ["需要资金", "匹配点", "准备甲", "准备乙", "条件丙"].every((s) => firstText.indexOf(s) !== -1) &&
    ["难度说明", "依据", "变现", "人群", "匹配", "提前准备", "需满足的条件"].every((s) => tagTexts.indexOf(s) !== -1),
  firstText
);
const scores = allByClass(first, "skh-score").map((s) => s.textContent);
check(
  "popup: difficulty is a bare number with the 难度 column header shown once",
  scores.join(",") === "4" && allByClass(first, "skh-cols").length === 1 && partText(first, [1, 0, 1]) === T.difficultyLabel,
  scores.join(",")
);
check(
  "popup: a no-opportunity record shows its reason in the 商机 zone and no rows",
  textAll(second).indexOf(NOOP.reason) !== -1 && allByClass(second, "skh-opp").length === 0,
  textAll(second)
);

/* ---------- 清除（006：点两次确认，不用浏览器原生确认框） ---------- */

check("popup.html: the clear button carries its label and the shared style", CLEAR_LABEL.trim().length > 0 && /id="clear-btn" class="skh-clear"/.test(read("popup/popup.html")), CLEAR_LABEL);
els["clear-btn"].click();
check(
  "popup: the first click only arms the clear button — no clear message yet",
  MESSAGES.indexOf("speckit-clear-history") === -1 && els.list.children.length === 2 && els["clear-btn"].textContent === T.clearArmed && hasClass(els["clear-btn"], "skh-clear-armed"),
  MESSAGES.join(",") + " | " + els["clear-btn"].textContent + " | " + els["clear-btn"].className
);
els["clear-btn"].click();
check("popup: the second click sends the clear-history message", MESSAGES.indexOf("speckit-clear-history") !== -1, MESSAGES.join(","));
check(
  "popup: clearing history empties the list and shows the empty state",
  els.list.children.length === 0 && els.empty.hidden === false && els.empty.textContent === T.historyEmpty,
  JSON.stringify({ hidden: els.empty.hidden, text: els.empty.textContent })
);
check("popup: the clear button is disabled once the history is empty", els["clear-btn"].disabled === true);
check(
  "popup: the clear button is back to its own label without the armed style",
  els["clear-btn"].textContent === CLEAR_LABEL && !hasClass(els["clear-btn"], "skh-clear-armed"),
  els["clear-btn"].textContent + " | " + els["clear-btn"].className
);

/* ---------- 设置入口 ---------- */

els["settings-link"].click();
check("popup: the settings link opens the options page", opened === 1, "opened=" + opened);

/* ---------- 读取失败 ---------- */

transportError = true;
eval(read("popup/popup.js"));
check(
  "popup: when the history cannot be read the panel shows the failure notice (not blank, not 暂无分析记录)",
  els.empty.hidden === false && els.empty.textContent === T.historyLoadFailed && /\S/.test(T.historyLoadFailed) && T.historyLoadFailed !== T.historyEmpty,
  JSON.stringify({ hidden: els.empty.hidden, text: els.empty.textContent })
);
check("popup: the failure notice is styled as a failure", els.empty.className === "skh-empty skh-empty-failed", els.empty.className);

/* ---------- 静态：页面接线 ---------- */

const html = read("popup/popup.html");
const srcs = [...html.matchAll(/<script\s+src="([^"]+)"/g)].map((m) => m[1]);
check(
  "popup.html loads the shared history view after its dependencies and before popup.js",
  JSON.stringify(srcs) === JSON.stringify(["../lib/constants.js", "../lib/copy-format.js", "../lib/history-view.js", "popup.js"]),
  srcs.join(" , ")
);
check("popup.html links the shared history stylesheet", /<link rel="stylesheet" href="\.\.\/lib\/history\.css"/.test(html));
check("popup.html has the three hook points the view mounts on", /id="list"/.test(html) && /id="empty"/.test(html) && /id="clear-btn"/.test(html));
check("popup.js delegates the list to the shared view", /S\.historyView\.mount\(/.test(read("popup/popup.js")));
check("popup.css no longer carries the old badge/record styles", !/\.badge|\.rec-|\.opp|\.diff|button\.danger/.test(read("popup/popup.css")));
check("popup.html carries none of the old badge/record classes", !/class="[^"]*\b(badge|rec-text|rec-summary|rec-head|opp|diff)\b/.test(html), html);

if (failed > 0) {
  console.log(failed + " popup check(s) FAILED");
  process.exit(1);
}
console.log("all popup tests passed");
