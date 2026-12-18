/*
 * 浮层卡片行为测试：用极简假 DOM 加载真实的 content/overlay.js，验证卡片的初始定位、
 * 拖动（007：整张卡片上没有按钮的地方都能拖）、视口边界收敛、拖动后保持位置、关闭后复位，
 * 以及选区旁"分析商机"按钮的拖动与点击抑制（007）。
 * 运行：node tests/overlay.test.mjs （仓库根）
 * 说明：这里验证的是卡片的定位/拖动逻辑；真实浏览器里的指针事件派发与拖动手感需人工确认。
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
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
    this.parentNode = null;
    this.style = {};
    this.className = "";
    this.type = "";
    this._text = "";
    this._l = {};
    this._captured = new Set();
    this.offsetWidth = 0;
    this.offsetHeight = 0;
  }
  get firstChild() {
    return this.children[0] || null;
  }
  get isConnected() {
    let n = this;
    while (n.parentNode) n = n.parentNode;
    return n === document.body || n === document.documentElement;
  }
  get textContent() {
    return this._text;
  }
  set textContent(v) {
    this._text = String(v);
    this.children = [];
  }
  appendChild(c) {
    if (c.parentNode) c.parentNode.removeChild(c);
    c.parentNode = this;
    this.children.push(c);
    return c;
  }
  removeChild(c) {
    const i = this.children.indexOf(c);
    if (i !== -1) {
      this.children.splice(i, 1);
      c.parentNode = null;
    }
    return c;
  }
  addEventListener(type, fn) {
    (this._l[type] = this._l[type] || []).push(fn);
  }
  removeEventListener(type, fn) {
    const a = this._l[type] || [];
    const i = a.indexOf(fn);
    if (i !== -1) a.splice(i, 1);
  }
  setAttribute(k, v) {
    this[k] = v;
  }
  attachShadow() {
    this._shadow = new FakeElement("#shadow-root");
    return this._shadow;
  }
  getBoundingClientRect() {
    return {
      left: parseFloat(this.style.left) || 0,
      top: parseFloat(this.style.top) || 0,
      right: 0,
      bottom: 0,
      width: this.offsetWidth,
      height: this.offsetHeight,
    };
  }
  setPointerCapture(id) {
    this._captured.add(id);
  }
  hasPointerCapture(id) {
    return this._captured.has(id);
  }
  releasePointerCapture(id) {
    this._captured.delete(id);
  }

  /** 派发事件：先触发自身监听，再冒泡到祖先 */
  fire(type, props) {
    const ev = Object.assign(
      {
        type,
        target: this,
        button: 0,
        buttons: 1,
        pointerId: 1,
        clientX: 0,
        clientY: 0,
        defaultPrevented: false,
        preventDefault() {
          this.defaultPrevented = true;
        },
        stopPropagation() {},
      },
      props
    );
    this._emit(type, ev);
    return ev;
  }
  _emit(type, ev) {
    for (const fn of (this._l[type] || []).slice()) fn(ev);
    if (this.parentNode) this.parentNode._emit(type, ev);
  }

  /** 按类名查找后代（含自身） */
  find(className) {
    if (this.className && this.className.split(/\s+/).indexOf(className) !== -1) return this;
    for (const c of this.children) {
      const r = c.find(className);
      if (r) return r;
    }
    return null;
  }
}

globalThis.window = globalThis;
globalThis.innerWidth = 1280;
globalThis.innerHeight = 720;
globalThis.document = {
  body: new FakeElement("body"),
  documentElement: new FakeElement("html"),
  createElement: (tag) => new FakeElement(tag),
  createTextNode: (text) => {
    const t = new FakeElement("#text");
    t._text = text;
    return t;
  },
};

eval(read("lib/constants.js"));
eval(read("content/overlay.js"));
const overlay = globalThis.SpeckitOverlay;
const T = globalThis.SPECKIT.TEXTS;

/* ---------- 辅助 ---------- */

const SEL = { left: 100, top: 180, right: 300, bottom: 200 }; // 选中文本的矩形
const shadow = () => document.body.children[0]._shadow;
const card = () => shadow().find("sk-card");
const head = () => card().find("sk-head");
const entry = () => shadow().find("sk-entry");
const pos = () => ({ left: parseFloat(card().style.left), top: parseFloat(card().style.top) });
const same = (p, left, top) => p.left === left && p.top === top;

/** 模拟一次拖动：在标题栏按下，逐段移动，最后抬起 */
function drag(fromX, fromY, toX, toY, steps) {
  const n = steps || 1;
  head().fire("pointerdown", { clientX: fromX, clientY: fromY, buttons: 1 });
  for (let i = 1; i <= n; i++) {
    head().fire("pointermove", {
      clientX: fromX + ((toX - fromX) * i) / n,
      clientY: fromY + ((toY - fromY) * i) / n,
      buttons: 1,
    });
  }
  head().fire("pointerup", { clientX: toX, clientY: toY, buttons: 0 });
}

/* ---------- 初始定位 ---------- */

overlay.showEntryAt(SEL); // 触发创建宿主与卡片
card().offsetWidth = 360;
card().offsetHeight = 300;

overlay.showLoading(SEL, null);
check("initial: card is anchored just below-right of the selection", same(pos(), 310, 210), JSON.stringify(pos()));
check("initial: header advertises itself as the drag handle", head().title === T.dragHint, String(head().title));

/* ---------- 拖动 ---------- */

// 007：拖动逻辑挂在卡片本身（整张卡片都是拖动面），所以指针捕获与移动监听都在卡片上
head().fire("pointerdown", { clientX: 315, clientY: 215, buttons: 1 });
check("drag: pointer is captured while dragging (keeps working outside the header)", card().hasPointerCapture(1));
head().fire("pointerup", { clientX: 315, clientY: 215, buttons: 0 });
check("drag: capture released and listeners removed on drop", !card().hasPointerCapture(1) && (card()._l.pointermove || []).length === 0);

drag(315, 215, 815, 515, 4);
check(
  "drag: card follows the pointer and is clamped to the viewport (top would overflow)",
  same(pos(), 810, 412),
  JSON.stringify(pos())
);

card().offsetHeight = 440;
overlay.showResults(SEL, { opportunities: [{ description: "d", rationale: "r", monetization: "m", audience: "a", match: "" }] });
check(
  "after drag: re-render keeps the dragged x, top re-clamped because the card got taller",
  same(pos(), 810, 272),
  JSON.stringify(pos())
);

card().offsetHeight = 120;
overlay.showLoading(SEL, null);
check(
  "after drag: re-render with a smaller card keeps the user's position (no jump back to the selection)",
  same(pos(), 810, 272),
  JSON.stringify(pos())
);

card().offsetHeight = 300;
overlay.closeCard();
// 新选区在页面右下角：右侧放得下（right + 10），下方放不下 → 翻到选区上方（与选区顶边留 10px）
const NEW_SEL = { left: 600, top: 500, right: 800, bottom: 520 };
overlay.showLoading(NEW_SEL, null);
check(
  "after close: the next analysis is anchored to the new selection again",
  same(pos(), NEW_SEL.right + 10, NEW_SEL.top - 300 - 10),
  JSON.stringify(pos())
);
const afterReopen = pos();

/* ---------- 不应触发拖动的情况 ---------- */

const closeBtn = card().find("sk-close");
const beforeClosePress = pos();
const evClose = closeBtn.fire("pointerdown", { clientX: 1100, clientY: 220, buttons: 1 });
check(
  "close button: pressing it starts no drag and keeps its own default behaviour",
  !evClose.defaultPrevented && !card().hasPointerCapture(1)
);
head().fire("pointermove", { clientX: 500, clientY: 400, buttons: 1 });
head().fire("pointerup", { clientX: 500, clientY: 400, buttons: 0 });
check("close button: card did not move", same(pos(), beforeClosePress.left, beforeClosePress.top), JSON.stringify(pos()));

const evRight = head().fire("pointerdown", { clientX: 820, clientY: 220, button: 2, buttons: 2 });
check("non-primary mouse button is ignored", !evRight.defaultPrevented && !card().hasPointerCapture(1));
head().fire("pointerup", { clientX: 820, clientY: 220, buttons: 0 });

head().fire("pointerdown", { clientX: 820, clientY: 220, buttons: 1 });
head().fire("pointermove", { clientX: 821, clientY: 221, buttons: 1 });
head().fire("pointerup", { clientX: 821, clientY: 221, buttons: 0 });
check("click-sized jitter does not move the card", same(pos(), afterReopen.left, afterReopen.top), JSON.stringify(pos()));
overlay.showLoading(SEL, null);
check(
  "click-sized jitter does not freeze the position (still anchored to the selection on re-render)",
  same(pos(), 310, 210),
  JSON.stringify(pos())
);

/* ---------- 边界与兜底 ---------- */

card().offsetHeight = 900; // 比视口（720）还高
drag(315, 215, 115, -400, 2);
check("oversized card: pinned to the viewport edge instead of escaping off-screen", same(pos(), 110, 8), JSON.stringify(pos()));

card().offsetHeight = 300;
const start = pos(); // (110, 8)
head().fire("pointerdown", { clientX: 120, clientY: 20, buttons: 1 });
head().fire("pointermove", { clientX: 200, clientY: 60, buttons: 1 });
const whileDragging = pos();
const expectedDragged = { left: start.left + (200 - 120), top: start.top + (60 - 20) };
head().fire("pointermove", { clientX: 600, clientY: 300, buttons: 0 }); // 左键已松开但没有 pointerup
head().fire("pointermove", { clientX: 700, clientY: 400, buttons: 0 });
check(
  "missed pointerup: drag ends once the button is released (card stops following the pointer)",
  same(whileDragging, expectedDragged.left, expectedDragged.top) &&
    same(pos(), expectedDragged.left, expectedDragged.top) &&
    (card()._l.pointermove || []).length === 0,
  JSON.stringify({ whileDragging, expectedDragged, after: pos() })
);

/* ---------- 003：折叠展示、难度分、排序、关键词标签 ---------- */

const textAll = (el) => el._text + el.children.map(textAll).join("");
const isTag = (el, name) => el.tagName.toUpperCase() === name; // 假 DOM 的标签名保持传入时的大小写
const items = () => card().find("sk-body").children.filter((c) => isTag(c, "DETAILS"));
const titles = () => items().map((d) => d.find("sk-desc").textContent);
const scores = () => items().map((d) => d.children[0].children[2]);
/** 按类名收集全部后代 */
function findAll(el, className, out) {
  out = out || [];
  if (el.className && el.className.split(/\s+/).indexOf(className) !== -1) out.push(el);
  el.children.forEach((c) => findAll(c, className, out));
  return out;
}
const tagsOf = (el) => findAll(el, "sk-tag").map((t) => t.textContent + "|" + t.className.replace("sk-tag sk-tag-", ""));
const visibleRowsText = () => textAll(card().find("sk-cols")) + items().map((d) => textAll(d.children[0])).join("");

const OPPS = [
  { description: "机会甲", rationale: "依据甲", monetization: "变现甲", audience: "人群甲", match: "匹配甲", difficulty: 3, difficulty_reason: "需要供应链", preparations: ["找货源", "谈物流"], prerequisites: ["有启动资金"] },
  { description: "机会乙", rationale: "依据乙", monetization: "变现乙", audience: "人群乙", match: "", difficulty: 1, difficulty_reason: "门槛低", preparations: [], prerequisites: [] },
  { description: "机会丙", rationale: "依据丙", monetization: "变现丙", audience: "人群丙", match: "", difficulty: null, difficulty_reason: "", preparations: ["丙准备"], prerequisites: ["条件一", "条件二"] },
  { description: "机会丁", rationale: "依据丁", monetization: "变现丁", audience: "人群丁", match: "", difficulty: 5, difficulty_reason: "很难", preparations: ["丁准备"], prerequisites: [] },
  { description: "机会戊", rationale: "依据戊", monetization: "变现戊", audience: "人群戊", match: "", difficulty: 3, difficulty_reason: "", preparations: [], prerequisites: [] },
];
const ASC = ["机会乙", "机会甲", "机会戊", "机会丁", "机会丙"];
const DESC = ["机会丁", "机会甲", "机会戊", "机会乙", "机会丙"];

overlay.closeCard();
card().offsetHeight = 300;

overlay.showLoading(SEL, null);
check(
  "003: loading state tells the user it may take a while",
  !!card().find("sk-loading-hint") && card().find("sk-loading-hint").textContent === T.loadingHint,
  textAll(card())
);

overlay.showResults(SEL, { opportunities: OPPS });
check(
  "003: every opportunity is a native collapsible block and is never opened programmatically (closed by default)",
  items().length === 5 && items().every((d) => isTag(d, "DETAILS") && !("open" in d)),
  JSON.stringify(items().map((d) => d.tagName + ":" + ("open" in d)))
);
check(
  "003: default order is difficulty low -> high (unknown last, equal scores keep their order)",
  JSON.stringify(titles()) === JSON.stringify(ASC),
  JSON.stringify(titles())
);

// 标题行：箭头 + 题目 + 数字分（"难度"二字只在列标题出现一次）
const firstSummary = items()[0].children[0];
check(
  "003: collapsed row = arrow + title + bare score, nothing else",
  isTag(firstSummary, "SUMMARY") &&
    firstSummary.children.length === 3 &&
    firstSummary.children[1].className === "sk-desc" &&
    firstSummary.children[1].textContent === "机会乙" &&
    firstSummary.children[2].className === "sk-score sk-score-1" &&
    firstSummary.children[2].textContent === "1",
  JSON.stringify(firstSummary.children.map((c) => c.tagName + "." + c.className + ":" + c.textContent))
);
check(
  "003: rows show only the number; unknown shows a dash with a tooltip",
  scores().map((s) => s.textContent).join(",") === "1,3,3,5,—" && scores()[4].title === T.difficultyUnknown,
  scores().map((s) => s.textContent).join(",")
);
check(
  "003: score colour level follows the score",
  scores().map((s) => s.className).join(" ; ") ===
    "sk-score sk-score-1 ; sk-score sk-score-2 ; sk-score sk-score-2 ; sk-score sk-score-3 ; sk-score sk-score-0",
  scores().map((s) => s.className).join(" ; ")
);
check(
  "003: the word 难度 appears exactly once in the header and rows (as the column header)",
  visibleRowsText().split("难度").length === 2,
  visibleRowsText()
);

const jia = items()[1]; // 机会甲：字段最全的一条
check(
  "003: details show difficulty reason, original fields, match, preparations and prerequisites",
  ["需要供应链", "依据甲", "变现甲", "人群甲", "匹配甲", "找货源", "谈物流", "有启动资金"].every((s) => textAll(jia).indexOf(s) !== -1),
  textAll(jia)
);
check(
  "003: keywords are tinted tags so the eye can find them (amber = difficulty, blue = analysis, green = action lists)",
  tagsOf(jia).join(" ; ") === "难度说明|amber ; 依据|blue ; 变现|blue ; 人群|blue ; 匹配|blue ; 提前准备|green ; 需满足的条件|green",
  tagsOf(jia).join(" ; ")
);
check("003: tags carry no trailing colon", findAll(jia, "sk-tag").every((t) => !/[：:]$/.test(t.textContent)), tagsOf(jia).join(","));
check(
  "003: the per-item copy button sits inside the details, not in the collapsed row",
  firstSummary.children.every((c) => !isTag(c, "BUTTON")) && !!jia.find("sk-copy")
);
check(
  "003: empty list sections are omitted",
  tagsOf(items()[0]).join(",") === "难度说明|amber,依据|blue,变现|blue,人群|blue",
  tagsOf(items()[0]).join(",")
);
check(
  "003: an empty difficulty reason is omitted too",
  tagsOf(items()[2]).join(",") === "依据|blue,变现|blue,人群|blue",
  tagsOf(items()[2]).join(",")
);

let copiedOp = null;
overlay.setCallbacks({
  onCopyItem: (op) => {
    copiedOp = op;
  },
});
jia.find("sk-copy").fire("click");
check(
  "003: per-item copy hands the full opportunity (with the new fields) to the copy handler",
  !!copiedOp && copiedOp.description === "机会甲" && copiedOp.difficulty === 3 && copiedOp.preparations.length === 2 && copiedOp.prerequisites.length === 1,
  JSON.stringify(copiedOp)
);

const sortBtn = card().find("sk-sort");
check(
  "003: a single sort control in the 难度 column header, starting at low -> high (icon + tooltip)",
  !!sortBtn &&
    findAll(card(), "sk-sort").length === 1 &&
    !card().find("sk-toolbar") &&
    textAll(sortBtn) === "难度" + T.sortIconAscending &&
    sortBtn.title === T.sortAscendingTitle &&
    sortBtn["aria-label"] === T.sortAscendingTitle,
  sortBtn ? textAll(sortBtn) + " / " + sortBtn.title : "no sort button"
);
const nodeBefore = items()[0];
sortBtn.fire("click");
check("003: one click flips to high -> low (unknown still last)", JSON.stringify(titles()) === JSON.stringify(DESC), JSON.stringify(titles()));
check("003: flipping moves the existing nodes instead of rebuilding them", items().indexOf(nodeBefore) === 3);
check(
  "003: icon and tooltip follow the direction",
  card().find("sk-sort-icon").textContent === T.sortIconDescending && sortBtn.title === T.sortDescendingTitle,
  sortBtn.title
);
sortBtn.fire("click");
check(
  "003: a second click flips back to low -> high",
  JSON.stringify(titles()) === JSON.stringify(ASC) && card().find("sk-sort-icon").textContent === T.sortIconAscending,
  JSON.stringify(titles())
);

// 展开/收起改变卡片高度后重新收敛位置：模拟卡片贴近底部时展开使高度增加
overlay.closeCard();
overlay.showResults(SEL, { opportunities: OPPS });
check("003 (setup): results card anchored below-right of the selection", same(pos(), 310, 210), JSON.stringify(pos()));
card().offsetHeight = 700;
items()[0].fire("toggle");
check("003: expanding keeps the card inside the viewport", same(pos(), 310, 720 - 700 - 8), JSON.stringify(pos()));
card().offsetHeight = 300;
items()[0].fire("toggle");
check("003: collapsing does not throw the card off-screen", pos().top >= 8 && pos().top <= 720 - 300 - 8, JSON.stringify(pos()));

/* ---------- 007：整张卡片可拖、选区旁的按钮可拖、位置不记忆 ---------- */

overlay.closeCard();
card().offsetHeight = 300;
overlay.showResults(SEL, { opportunities: OPPS });
check("007 (setup): results card anchored below-right of the selection", same(pos(), 310, 210), JSON.stringify(pos()));

// 从一条商机的详情区（没有按钮的地方）按下：拖动开始，页面文字不会被选中
const bodyPress = items()[1].find("sk-item-body").fire("pointerdown", { clientX: 330, clientY: 260, buttons: 1 });
check(
  "007 card: pressing on the body (not the header) starts a drag and cancels text selection",
  bodyPress.defaultPrevented && card().hasPointerCapture(1),
  JSON.stringify({ prevented: bodyPress.defaultPrevented, captured: card().hasPointerCapture(1) })
);
card().fire("pointermove", { clientX: 430, clientY: 360, buttons: 1 });
card().fire("pointerup", { clientX: 430, clientY: 360, buttons: 0 });
check("007 card: dragging from the body moves the card by the same distance", same(pos(), 410, 310), JSON.stringify(pos()));

// 有自身点击行为的元素不是拖动把手
const beforeControls = pos();
const press = { clientX: 430, clientY: 330, buttons: 1 };
const controlPresses = [
  items()[0].children[0].fire("pointerdown", press), // 折叠标题行
  items()[1].find("sk-copy").fire("pointerdown", press), // 复制按钮
  card().find("sk-sort").fire("pointerdown", press),
  card().find("sk-close").fire("pointerdown", press),
];
check(
  "007 card: buttons and collapsible row headers keep their own behaviour (no drag, default not cancelled)",
  controlPresses.every((e) => !e.defaultPrevented) && !card().hasPointerCapture(1),
  JSON.stringify(controlPresses.map((e) => e.defaultPrevented))
);
card().fire("pointermove", { clientX: 600, clientY: 450, buttons: 1 });
card().fire("pointerup", { clientX: 600, clientY: 450, buttons: 0 });
check("007 card: …and the card does not move", same(pos(), beforeControls.left, beforeControls.top), JSON.stringify(pos()));

// 内容区出现滚动条时：按在滚动条上是在滚动，不是拖卡片
const cardBody = card().find("sk-body");
cardBody.style.left = "410";
cardBody.style.top = "222";
cardBody.clientWidth = 336;
cardBody.clientHeight = 200;
const barPress = cardBody.fire("pointerdown", { clientX: 410 + 336 + 6, clientY: 300, buttons: 1 });
check("007 card: the content area's scrollbar is for scrolling, not for dragging", !barPress.defaultPrevented && !card().hasPointerCapture(1));
const insidePress = cardBody.fire("pointerdown", { clientX: 420, clientY: 300, buttons: 1 });
check(
  "007 card: the same content area, pressed away from the scrollbar, is a drag handle",
  insidePress.defaultPrevented && card().hasPointerCapture(1)
);
card().fire("pointerup", { clientX: 420, clientY: 300, buttons: 0 });
cardBody.style.left = "0";
cardBody.style.top = "0";
cardBody.clientWidth = 0;
cardBody.clientHeight = 0;

// 选区旁的"分析商机"按钮
const entryBtn = entry();
entryBtn.offsetWidth = 90;
entryBtn.offsetHeight = 30;
const entryPos = () => ({ left: parseFloat(entryBtn.style.left), top: parseFloat(entryBtn.style.top) });
overlay.showEntryAt(SEL);
check("007 entry: anchored just below-right of the selection", entryPos().left === 308 && entryPos().top === 206, JSON.stringify(entryPos()));
check("007 entry: hover hint says it can be clicked and dragged", typeof T.entryHint === "string" && entryBtn.title === T.entryHint, String(entryBtn.title));

let entryClicks = 0;
overlay.setCallbacks({
  onEntryClick: () => {
    entryClicks += 1;
  },
});
const entryPress = entryBtn.fire("pointerdown", { clientX: 320, clientY: 215, buttons: 1 });
check("007 entry: pressing it captures the pointer and cancels text selection on the page", entryPress.defaultPrevented && entryBtn.hasPointerCapture(1));
entryBtn.fire("pointermove", { clientX: 321, clientY: 216, buttons: 1 });
entryBtn.fire("pointerup", { clientX: 321, clientY: 216, buttons: 0 });
entryBtn.fire("click");
check(
  "007 entry: a press that barely moved is still a click (analysis starts, the button stays)",
  entryClicks === 1 && entryPos().left === 308 && entryPos().top === 206,
  JSON.stringify({ entryClicks, p: entryPos() })
);

entryBtn.fire("pointerdown", { clientX: 320, clientY: 215, buttons: 1 });
entryBtn.fire("pointermove", { clientX: 420, clientY: 315, buttons: 1 });
check("007 entry: dragging moves the button with the pointer", entryPos().left === 408 && entryPos().top === 306, JSON.stringify(entryPos()));
entryBtn.fire("pointerup", { clientX: 420, clientY: 315, buttons: 0 });
entryBtn.fire("click");
check("007 entry: the click that ends a drag does not start an analysis", entryClicks === 1, "clicks=" + entryClicks);
entryBtn.fire("click");
check("007 entry: the next real click works again", entryClicks === 2, "clicks=" + entryClicks);

entryBtn.fire("pointerdown", { clientX: 450, clientY: 320, buttons: 1 });
entryBtn.fire("pointermove", { clientX: 1900, clientY: 1200, buttons: 1 });
entryBtn.fire("pointerup", { clientX: 1900, clientY: 1200, buttons: 0 });
entryBtn.fire("click");
check(
  "007 entry: the button cannot be dragged out of the viewport",
  entryPos().left === 1280 - 90 - 8 && entryPos().top === 720 - 30 - 8 && entryClicks === 2,
  JSON.stringify({ p: entryPos(), entryClicks })
);

overlay.showEntryAt({ left: 600, top: 500, right: 800, bottom: 520 });
check(
  "007 entry: a new selection re-anchors the button next to it (the dragged spot is not remembered)",
  entryPos().left === 808 && entryPos().top === 526,
  JSON.stringify(entryPos())
);

/* ---------- 样式 ---------- */

const styleText = shadow().children[0].textContent;
const headRule = (/\.sk-head\s*\{[^}]*\}/.exec(styleText) || [""])[0];
check(
  "header style: move cursor and no text selection",
  /cursor:\s*move/.test(headRule) && /user-select:\s*none/.test(headRule),
  headRule
);
check("007 style: the entry button accepts touch drags", /\.sk-entry\s*\{[^}]*touch-action:\s*none/.test(styleText));
check(
  "003: styles exist for collapsible rows, score chips, tinted keyword tags, the sort header and the taller card",
  /\.sk-item\[open\] > summary \.sk-chev/.test(styleText) &&
    /\.sk-score-3\s*\{/.test(styleText) &&
    /\.sk-tag-(blue|amber|green)\s*\{/.test(styleText) &&
    /\.sk-sort-icon\s*\{/.test(styleText) &&
    /\.sk-cols\s*\{[^}]*justify-content:\s*flex-end/.test(styleText) &&
    /max-height:\s*min\(560px, calc\(100vh - 16px\)\)/.test(styleText) &&
    !/sk-diff|sk-toolbar|sk-label/.test(styleText),
  ""
);

if (failed > 0) {
  console.log(failed + " overlay check(s) FAILED");
  process.exit(1);
}
console.log("all overlay tests passed");
