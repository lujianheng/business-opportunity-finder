/*
 * 历史视图测试（004）：用极简假 DOM 加载真实的 lib/history-view.js，验证
 *  1) 条目版式：事件（标题）→ 状态行 → 商机分区；标题前没有状态徽标，不出现"成功"
 *  2) 商机折叠行（标题 + 难度数字、"难度"列标题、展开后的关键词标签）与旧记录兼容
 *  3) mount()：拉取、清除、存储变化自动刷新、空状态与读取失败提示
 * 运行：node tests/history-view.test.mjs （仓库根）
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
    (this._l.click || []).forEach((fn) => fn({}));
  }
}
const textAll = (el) => (el._text || "") + (el.children || []).map(textAll).join("");
const hasClass = (el, className) => (el.className || "").split(/\s+/).indexOf(className) !== -1;
function allByClass(el, className, out = []) {
  if (hasClass(el, className)) out.push(el);
  (el.children || []).forEach((c) => allByClass(c, className, out));
  return out;
}
const classList = (el) => (el.children || []).map((c) => c.className);
/** 关键词标签 → "文字/底色" */
const tagsOf = (el) => allByClass(el, "skh-tag").map((t) => t.textContent + "/" + t.className.split("skh-tag-")[1]);

globalThis.window = globalThis;
globalThis.document = { createElement: (tag) => new FakeElement(tag) };

eval(read("lib/constants.js"));
eval(read("lib/copy-format.js"));
eval(read("lib/history-view.js"));
const S = globalThis.SPECKIT;
const T = S.TEXTS;
const render = S.historyView.renderRecord;

/* ---------- 样本记录（contracts/data-model.md 的 AnalysisRecord） ---------- */

const MODERN = {
  id: "r2",
  triggeredAt: "2026-12-05T11:00:00",
  textExcerpt: "多地出台育儿补贴政策",
  pageTitle: "新闻页",
  pageUrl: "https://example.test/news",
  status: "success",
  opportunities: [
    {
      description: "补贴申领代办",
      rationale: "政策细则复杂",
      monetization: "按次收费",
      audience: "新手父母",
      match: "有政务办事经验",
      difficulty: 2,
      difficulty_reason: "流程简单",
      preparations: ["了解政策", "找合作机构"],
      prerequisites: ["本地人脉"],
    },
    { description: "母婴社群团购", rationale: "人群集中", monetization: "佣金", audience: "宝妈", match: "", difficulty: 4, difficulty_reason: "需要供应链", preparations: [], prerequisites: [] },
  ],
  reason: "",
};
const LEGACY = {
  id: "r1",
  triggeredAt: "2026-12-05T10:00:00",
  textExcerpt: "旧记录",
  pageTitle: "p",
  pageUrl: "https://example.test/old",
  status: "success",
  opportunities: [{ description: "旧商机", rationale: "旧依据", monetization: "旧变现", audience: "旧人群", match: "" }],
  reason: "",
};
const NOOP = {
  id: "r3",
  triggeredAt: "2026-12-05T12:00:00",
  textExcerpt: "娱乐八卦",
  pageTitle: "",
  pageUrl: "",
  status: "no_opportunity",
  opportunities: [],
  reason: "内容为娱乐八卦，没有商业价值",
  errorReason: "",
};
const FAILED = {
  id: "r4",
  triggeredAt: "not-a-date",
  textExcerpt: "任意文字",
  pageTitle: "",
  pageUrl: "",
  status: "failed",
  opportunities: [],
  reason: "",
  errorReason: "网络错误，请检查网络连接",
};
const STATUS_WORDS = /有机会|无机会|失败|成功/;

/* ---------- US2：条目版式 = 事件（标题）→ 状态行 → 商机 ---------- */

const rec = render(MODERN);
check(
  "record: a collapsed <details> made of exactly two parts — the header and the opportunity section",
  rec.tagName.toUpperCase() === "DETAILS" &&
    rec.className === "skh-record" &&
    rec.open === false &&
    classList(rec).join("|") === "skh-rec-head|skh-sec",
  rec.tagName + " :: " + classList(rec).join(" | ")
);
const recHead = rec.children[0];
const main = recHead.children[0];
check(
  "header = clickable summary holding the main block (event meta, title, status) plus a chevron",
  recHead.tagName.toUpperCase() === "SUMMARY" &&
    classList(recHead).join("|") === "skh-head-main|skh-chev" &&
    recHead.children[1].textContent === "▸" &&
    classList(main).join("|") === "skh-meta|skh-title|skh-status skh-status-ok",
  classList(recHead).join(" | ") + " :: " + classList(main).join(" | ")
);

const meta = main.children[0];
check(
  "event label on the first line, time at the far right",
  classList(meta).join("|") === "skh-zone|skh-time" && meta.children[0].textContent === T.historyEventLabel && meta.children[1].textContent === "2026-12-05 11:00",
  classList(meta).join(" | ") + " :: " + textAll(meta)
);
const title = main.children[1];
check("title is the text the user had selected", title.textContent === MODERN.textExcerpt && title.title === MODERN.textExcerpt, title.textContent);

const status = main.children[2];
check("status line sits directly below the title", main.children.indexOf(status) === main.children.indexOf(title) + 1);
check(
  "status line = dot + 有机会 + count",
  classList(status).join("|") === "skh-dot skh-dot-ok|skh-status-text|skh-count" &&
    status.children[1].textContent === "有机会" &&
    status.children[2].textContent === "· 2 " + T.opportunitiesCount,
  status.children.map((c) => c.className + ":" + c.textContent).join(" | ")
);
const aboveTitle = textAll(meta) + textAll(title);
check("nothing above the title carries a status word (no leading badge)", !STATUS_WORDS.test(aboveTitle), aboveTitle);
check("'成功' never appears in a record and the wording is 有机会", textAll(rec).indexOf("成功") === -1 && T.statusSuccess === "有机会");
check(
  "hovering a record shows the source page; hovering the title the full excerpt",
  rec.title === "新闻页\nhttps://example.test/news" && title.title === MODERN.textExcerpt,
  JSON.stringify(rec.title)
);

// 商机分区是 <details> 的第二部分：记录未展开时整块都不显示
const section = rec.children[1];
const head = section.children[0];
check(
  "opportunity section: labelled 商机 with 难度 as the column header on the right",
  classList(head).join("|") === "skh-zone|skh-cols" && head.children[0].textContent === T.historyOppLabel && head.children[1].textContent === T.difficultyLabel,
  classList(head).join(" | ")
);
check("难度 appears exactly once in the visible list structure (the column header)", allByClass(rec, "skh-cols").length === 1);

/* ---------- US3：商机折叠行与详情 ---------- */

const rows = section.children.slice(1);
check(
  "one collapsed row per opportunity, in stored order",
  rows.length === 2 &&
    rows.every((r) => r.tagName.toUpperCase() === "DETAILS" && r.className === "skh-opp" && r.open === false) &&
    rows.map((r) => r.children[0].children[1].textContent).join("|") === "补贴申领代办|母婴社群团购",
  rows.map((r) => r.tagName + ":" + textAll(r.children[0])).join(" | ")
);
const firstRow = rows[0].children[0];
check(
  "row = arrow + title + bare difficulty number",
  classList(firstRow).join("|") === "skh-chev|skh-opp-title|skh-score skh-score-2" && textAll(firstRow) === "▸补贴申领代办2",
  classList(firstRow).join(" | ") + " :: " + textAll(firstRow)
);
check("second row's difficulty colour level matches its score", rows[1].children[0].children[2].className === "skh-score skh-score-3");
check(
  "expanded details: tinted keyword tags in reading order",
  tagsOf(rows[0].children[1]).join(" ; ") === "难度说明/amber ; 依据/blue ; 变现/blue ; 人群/blue ; 匹配/blue ; 提前准备/green ; 需满足的条件/green",
  tagsOf(rows[0].children[1]).join(" ; ")
);
const items = allByClass(rows[0].children[1], "skh-items").map((ul) => ul.children.map((li) => li.textContent).join("|"));
check("preparations and prerequisites render as lists", items.join(" ; ") === "了解政策|找合作机构 ; 本地人脉", items.join(" ; "));
check(
  "empty sections are omitted (no empty match / preparations / prerequisites)",
  tagsOf(rows[1].children[1]).join(" ; ") === "难度说明/amber ; 依据/blue ; 变现/blue ; 人群/blue",
  tagsOf(rows[1].children[1]).join(" ; ")
);

/* ---------- 旧记录与另外两种状态 ---------- */

const legacy = render(LEGACY);
const legacyScore = legacy.children[1].children[1].children[0].children[2];
check(
  "legacy record (no new fields): difficulty shows — with the 未知 tooltip, no new sections, no undefined",
  legacyScore.textContent === T.difficultyUnknownMark &&
    legacyScore.title === T.difficultyUnknown &&
    legacyScore.className === "skh-score skh-score-0" &&
    tagsOf(legacy).join(" ; ") === "依据/blue ; 变现/blue ; 人群/blue" &&
    textAll(legacy).indexOf("undefined") === -1,
  legacyScore.textContent + " / " + tagsOf(legacy).join(" ; ")
);

const noop = render(NOOP);
const noopStatus = noop.children[0].children[0].children[2];
const noopSec = noop.children[1];
check(
  "no-opportunity record: 无机会 below the title, without a count",
  noopStatus.className === "skh-status skh-status-none" && classList(noopStatus).join("|") === "skh-dot skh-dot-none|skh-status-text" && noopStatus.children[1].textContent === "无机会",
  classList(noopStatus).join(" | ")
);
check(
  "no-opportunity record: the reason is shown inside the (collapsed) opportunity section, no 难度 column",
  noop.open === false && noopSec.children.length === 2 && tagsOf(noopSec).join(";") === "理由/amber" && textAll(noopSec).indexOf(NOOP.reason) !== -1 && allByClass(noop, "skh-cols").length === 0,
  tagsOf(noopSec).join(";")
);

const failedRec = render(FAILED);
check(
  "failed record: 失败 below the title and the error reason in the (collapsed) section",
  failedRec.open === false &&
    failedRec.children[0].children[0].children[2].children[1].textContent === T.statusFailed &&
    tagsOf(failedRec.children[1]).join(";") === "原因/red" &&
    textAll(failedRec.children[1]).indexOf(FAILED.errorReason) !== -1,
  tagsOf(failedRec.children[1]).join(";")
);
check("a time that cannot be parsed leaves the time slot empty", failedRec.children[0].children[0].children[0].children[1].textContent === "");

const odd = render(Object.assign({}, MODERN, { opportunities: [] }));
check(
  "success record without opportunities: count 0, no rows and no column header",
  odd.children[0].children[0].children[2].children[2].textContent === "· 0 " + T.opportunitiesCount && odd.children[1].children.length === 1
);
check(
  "success record whose opportunities field is not an array does not throw",
  (() => {
    try {
      return render(Object.assign({}, MODERN, { opportunities: null })).children[1].children.length === 1;
    } catch (e) {
      return false;
    }
  })()
);

const markup = render(Object.assign({}, MODERN, { textExcerpt: "<b>加粗</b>", pageTitle: "<i>页</i>" }));
check(
  "record content is rendered as plain text (markup is kept verbatim, the view never parses HTML)",
  markup.children[0].children[0].children[1].textContent === "<b>加粗</b>" && markup.children[0].children[0].children[1].children.length === 0 && !/innerHTML|insertAdjacentHTML|outerHTML|document\.write/.test(read("lib/history-view.js"))
);

/* ---------- 样式：层级与隔断 ---------- */

const css = read("lib/history.css");
const rule = (selector) => {
  const m = new RegExp("(^|\\n)" + selector.replace(".", "\\.") + "\\s*\\{([^}]*)\\}").exec(css);
  return m ? m[2] : "";
};
const prop = (selector, name) => {
  const m = new RegExp("(?:^|[;\\s])" + name + ":\\s*([^;]+);").exec(rule(selector));
  return m ? m[1].trim() : "";
};
const NEEDED = [
  "skh-records", "skh-record", "skh-rec-head", "skh-head-main", "skh-meta", "skh-zone", "skh-time", "skh-title", "skh-status", "skh-dot", "skh-count",
  "skh-status-ok", "skh-status-none", "skh-status-failed", "skh-dot-ok", "skh-dot-none", "skh-dot-failed",
  "skh-sec", "skh-sec-head", "skh-cols", "skh-opp", "skh-chev", "skh-opp-title", "skh-score",
  "skh-score-0", "skh-score-1", "skh-score-2", "skh-score-3", "skh-opp-body", "skh-line", "skh-line-text",
  "skh-tag", "skh-tag-blue", "skh-tag-amber", "skh-tag-green", "skh-tag-red", "skh-items",
  "skh-empty", "skh-empty-failed", "skh-clear", "skh-clear-armed",
];
const noRule = NEEDED.filter((c) => !new RegExp("\\." + c + "[\\s.:,{]").test(css));
check("styles exist for every part of the history view", noRule.length === 0, noRule.join(", "));
check(
  "the armed clear button visibly differs from its resting state: solid red, white text, its own hover (006)",
  prop(".skh-clear.skh-clear-armed", "background") === "#b91c1c" &&
    prop(".skh-clear.skh-clear-armed", "color") === "#fff" &&
    /\.skh-clear\.skh-clear-armed:hover\s*\{[^}]*background:\s*#991b1b/.test(css),
  rule(".skh-clear.skh-clear-armed").replace(/\s+/g, " ")
);
check(
  "title is visibly heavier and larger than the status line and body text",
  prop(".skh-title", "font-size") === "14px" &&
    prop(".skh-title", "font-weight") === "600" &&
    prop(".skh-status", "font-size") === "12px" &&
    prop(".skh-line-text", "font-size") === "12px" &&
    prop(".skh-time", "font-size") === "11px",
  [prop(".skh-title", "font-size"), prop(".skh-title", "font-weight"), prop(".skh-status", "font-size"), prop(".skh-line-text", "font-size")].join("/")
);
check(
  "the opportunity section is set apart by spacing, a tint and a border",
  prop(".skh-sec", "margin") === "0 12px 12px" && prop(".skh-sec", "background") === "#f9fafb" && /^1px solid/.test(prop(".skh-sec", "border")),
  rule(".skh-sec").replace(/\s+/g, " ")
);
check(
  "the record header is the click target: pointer cursor, hover tint, and the chevron turns once open",
  /cursor:\s*pointer/.test(rule(".skh-rec-head")) &&
    /background:\s*#f9fafb/.test(rule(".skh-rec-head:hover")) &&
    /\.skh-record\[open\] > \.skh-rec-head \.skh-chev\s*\{\s*transform:\s*rotate\(90deg\)/.test(css)
);
check("zone labels (事件 / 商机) have their own accent style, distinct from the keyword tags", /border-left:\s*3px solid/.test(rule(".skh-zone")) && !/background/.test(rule(".skh-zone")));
check("the title is clamped to two lines", /-webkit-line-clamp:\s*2/.test(rule(".skh-title")));

/* ---------- mount()：拉取 / 清除 / 自动刷新 / 失败提示 ---------- */

/** 页面里清除按钮自带的文字（popup.html / options.html）；006 之后第一次点击会把它换成确认提示 */
const CLEAR_LABEL = "清除全部历史";

/** 装一套页面元素与 chrome 桩；resp 为空表示后台永不回音 */
function setup(resp, opts) {
  const sent = [];
  const listeners = [];
  const els = { list: new FakeElement("main"), empty: new FakeElement("div"), clear: new FakeElement("button") };
  els.empty.textContent = T.historyEmpty;
  els.clear.className = "skh-clear";
  els.clear.textContent = CLEAR_LABEL;
  globalThis.chrome = {
    runtime: {
      lastError: undefined,
      sendMessage: (msg, cb) => {
        sent.push(msg.type);
        if (resp) resp(msg, cb);
      },
    },
    storage: { onChanged: { addListener: (fn) => listeners.push(fn) } },
  };
  // 006：清除不再依赖浏览器原生确认框；万一又用上了，这里会直接抛错
  globalThis.confirm = () => {
    throw new Error("history view must not call confirm() (006)");
  };
  S.historyView.mount(els, Object.assign({ watchdogMs: 40 }, opts));
  return { els, sent, listeners };
}
const isArmed = (btn) => /\bskh-clear-armed\b/.test(btn.className);
const notice = (els) => els.empty.hidden + "|" + els.empty.className + "|" + els.empty.textContent;

{
  const a = setup((msg, cb) => {
    if (msg.type === S.MSG.CLEAR_HISTORY) cb({ ok: true });
    else cb({ records: [MODERN, NOOP] });
  });
  check("mount asks for the history once on attach", a.sent.join(",") === "speckit-get-history", a.sent.join(","));
  check(
    "mount renders the records newest first into the list",
    a.els.list.children.length === 2 && a.els.list.children[0].children[0].children[0].children[1].textContent === MODERN.textExcerpt
  );
  check("mount hides the empty state and enables the clear button while there are records", a.els.empty.hidden === true && a.els.clear.disabled === false, notice(a.els));

  a.els.clear.click();
  check(
    "mount: the first click only arms the clear button — nothing is sent and the list is untouched",
    a.sent.length === 1 && a.els.list.children.length === 2 && a.els.clear.textContent === T.clearArmed && isArmed(a.els.clear),
    a.sent.join(",") + " | " + a.els.clear.textContent + " | " + a.els.clear.className
  );
  a.els.clear.click();
  check("mount: the second click sends the clear message and empties the list", a.sent.join(",") === "speckit-get-history,speckit-clear-history" && a.els.list.children.length === 0, a.sent.join(","));
  check(
    "mount: after clearing the button is back to its own label without the armed style",
    a.els.clear.textContent === CLEAR_LABEL && !isArmed(a.els.clear),
    a.els.clear.textContent + " | " + a.els.clear.className
  );
  check("mount: after clearing the empty state is visible with the standard text", a.els.empty.hidden === false && a.els.empty.textContent === T.historyEmpty && a.els.empty.className === "skh-empty", notice(a.els));
  check("mount: the clear button is disabled while the history is empty", a.els.clear.disabled === true);

  const onChange = a.listeners[0];
  onChange({ [S.STORAGE_KEYS.HISTORY]: { newValue: [NOOP] } }, "local");
  check("mount: a history change in storage re-renders the page", a.els.list.children.length === 1 && a.els.empty.hidden === true && a.els.clear.disabled === false);
  onChange({ [S.STORAGE_KEYS.HISTORY]: { newValue: [] } }, "local");
  check("mount: history cleared from the other entry empties this page too", a.els.list.children.length === 0 && a.els.empty.hidden === false && a.els.empty.textContent === T.historyEmpty);
  onChange({ settings: { newValue: {} } }, "local");
  onChange({ [S.STORAGE_KEYS.HISTORY]: { newValue: [MODERN] } }, "sync");
  check("mount: changes to other keys or other storage areas are ignored", a.els.list.children.length === 0);
}

{
  const a = setup((msg, cb) => cb({ records: [] }));
  check("mount: an empty history shows 暂无分析记录", a.els.list.children.length === 0 && a.els.empty.hidden === false && a.els.empty.textContent === T.historyEmpty, notice(a.els));
}

{
  const a = setup((msg, cb) => {
    chrome.runtime.lastError = { message: "background unavailable" };
    cb(undefined);
  });
  check(
    "mount: a transport error shows the visible failure notice, not 暂无分析记录",
    a.els.empty.hidden === false && a.els.empty.textContent === T.historyLoadFailed && T.historyLoadFailed !== T.historyEmpty && /\S/.test(T.historyLoadFailed),
    notice(a.els)
  );
  check("mount: the failure notice is styled as a failure", a.els.empty.className === "skh-empty skh-empty-failed" && a.els.clear.disabled === true, a.els.empty.className);
}
for (const [label, payload] of [
  ["no response object", null],
  ["a response without records", {}],
  ["a response whose records field is not an array", { records: "oops" }],
]) {
  const a = setup((msg, cb) => cb(payload));
  check("mount: " + label + " shows the failure notice", a.els.empty.hidden === false && a.els.empty.textContent === T.historyLoadFailed, notice(a.els));
}
{
  const a = setup(null);
  await wait(100);
  check("mount: when the background never answers, the watchdog shows the failure notice", a.els.empty.hidden === false && a.els.empty.textContent === T.historyLoadFailed, notice(a.els));
  // 迟到的正常响应应覆盖失败提示
  const a2 = setup((msg, cb) => setTimeout(() => cb({ records: [MODERN] }), 70));
  await wait(140);
  check("mount: a late valid answer replaces the watchdog notice with the records", a2.els.list.children.length === 1 && a2.els.empty.hidden === true, notice(a2.els));
}
{
  const a = setup((msg, cb) => cb({ records: [MODERN] }));
  check("mount: a clear that is not acknowledged keeps the list and restores the button", (() => {
    chrome.runtime.sendMessage = (msg, cb) => cb({ ok: false });
    a.els.clear.click();
    a.els.clear.click();
    return a.els.list.children.length === 1 && a.els.clear.textContent === CLEAR_LABEL && !isArmed(a.els.clear);
  })());
}
{
  // 006：确认状态过一段时间自动取消，避免很久之后的一次误点把历史清掉
  const a = setup((msg, cb) => cb({ records: [MODERN] }), { armedMs: 40 });
  a.els.clear.click();
  check("mount: the button is armed after the first click", isArmed(a.els.clear) && a.els.clear.textContent === T.clearArmed, a.els.clear.className);
  await wait(110);
  check(
    "mount: the armed state cancels itself after the time-out",
    !isArmed(a.els.clear) && a.els.clear.textContent === CLEAR_LABEL && a.sent.join(",") === "speckit-get-history",
    a.els.clear.className + " | " + a.els.clear.textContent + " | " + a.sent.join(",")
  );
  a.els.clear.click();
  check(
    "mount: after the time-out the next click arms again instead of clearing",
    isArmed(a.els.clear) && a.sent.join(",") === "speckit-get-history",
    a.els.clear.className + " | " + a.sent.join(",")
  );
}
{
  // 另一入口已经把历史清空：本页的确认状态没有意义了，应当撤下并禁用按钮
  const a = setup((msg, cb) => cb({ records: [MODERN] }));
  a.els.clear.click();
  a.listeners[0]({ [S.STORAGE_KEYS.HISTORY]: { newValue: [] } }, "local");
  check(
    "mount: history emptied from the other entry drops the armed state",
    !isArmed(a.els.clear) && a.els.clear.textContent === CLEAR_LABEL && a.els.clear.disabled === true,
    a.els.clear.className + " | " + a.els.clear.textContent
  );
}
{
  const els = { list: new FakeElement("main"), empty: new FakeElement("div"), clear: new FakeElement("button") };
  globalThis.chrome = { runtime: { sendMessage: () => { throw new Error("extension context invalidated"); } } };
  S.historyView.mount(els, { watchdogMs: 40 });
  check(
    "mount: a throwing transport (and a missing storage API) shows the failure notice instead of a blank page",
    els.empty.hidden === false && els.empty.textContent === T.historyLoadFailed && els.list.children.length === 0,
    notice(els)
  );
}

if (failed > 0) {
  console.log(failed + " history-view check(s) FAILED");
  process.exit(1);
}
console.log("all history-view tests passed");
