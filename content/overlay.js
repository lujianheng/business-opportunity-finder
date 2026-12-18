/*
 * 划词商机宝 - 浮层 UI（T010）
 * 入口按钮 + 浮层卡片，Shadow DOM 样式隔离（research.md D3）。
 * 行为（划词检测、消息流程）在 content/content.js，通过下方公开 API 调用。
 * 拖动（007）：选区旁的入口按钮和整张结果卡片都能按住拖动，位置只在当时有效、不记忆。
 * 依赖：lib/constants.js
 */
(function () {
  "use strict";
  var S = window.SPECKIT;
  var T = S.TEXTS;

  var HOST_ID = "speckit-biz-overlay-host";
  var MAX_Z = "2147483647";

  var host = null;
  var shadow = null;
  var entryBtn = null;
  var card = null;
  var cardBody = null; // 卡片的内容区（可滚动），用来判断按下点是否在滚动条上
  var cardMoved = false; // 用户拖动过卡片：本次展示期间保持其放置的位置，关闭后复位（spec 001 FR-011）
  var entryDragged = false; // 007：入口按钮这次按压是否拖动过——拖动过，紧随其后的那次点击就不算点击
  var callbacks = {
    onEntryClick: null,
    onClose: null,
    onCancel: null,
    onRetry: null,
    onOpenSettings: null,
    onCopyItem: null,
    onCopyAll: null,
    onCopyNoop: null,
    onForceAnalyze: null,
  };

  function ensureHost() {
    if (host && host.isConnected) return;
    host = document.createElement("div");
    host.id = HOST_ID;
    host.style.cssText = "position:absolute;top:0;left:0;width:0;height:0;z-index:" + MAX_Z + ";";
    shadow = host.attachShadow({ mode: "open" });
    var style = document.createElement("style");
    style.textContent = CSS_TEXT;
    shadow.appendChild(style);
    (document.body || document.documentElement).appendChild(host);
    buildEntry();
    buildCard();
  }

  var CSS_TEXT = [
    ":host { all: initial; }",
    "* { box-sizing: border-box; font-family: -apple-system, 'Segoe UI', 'Microsoft YaHei', sans-serif; }",
    ".sk-entry {",
    "  position: fixed; z-index: " + MAX_Z + ";",
    "  padding: 5px 12px; border-radius: 999px; border: none;",
    "  background: #2563eb; color: #fff; font-size: 13px; line-height: 1.4;",
    "  cursor: pointer; box-shadow: 0 2px 10px rgba(0,0,0,.25); user-select: none; touch-action: none;",
    "}",
    ".sk-entry:hover { background: #1d4ed8; }",
    ".sk-card {",
    "  position: fixed; z-index: " + MAX_Z + ";",
    "  width: 360px; max-width: 92vw; max-height: min(560px, calc(100vh - 16px));",
    "  background: #fff; color: #1f2937; border-radius: 12px;",
    "  box-shadow: 0 8px 30px rgba(0,0,0,.22);",
    "  display: flex; flex-direction: column; overflow: hidden;",
    "  font-size: 13px; line-height: 1.55;",
    "}",
    ".sk-head { display: flex; align-items: center; justify-content: space-between; padding: 10px 14px; border-bottom: 1px solid #e5e7eb; cursor: move; user-select: none; touch-action: none; }",
    ".sk-title { font-weight: 600; font-size: 14px; }",
    ".sk-close { background: none; border: none; cursor: pointer; font-size: 16px; color: #6b7280; padding: 0 2px; line-height: 1; }",
    ".sk-close:hover { color: #111827; }",
    ".sk-body { padding: 12px 14px; overflow-y: auto; }",
    ".sk-note { font-size: 12px; color: #92400e; background: #fef3c7; border-radius: 6px; padding: 4px 8px; margin-bottom: 8px; }",
    ".sk-loading { color: #4b5563; padding: 6px 0; }",
    ".sk-loading-hint { font-size: 12px; color: #9ca3af; margin-top: 4px; }",
    ".sk-spin {",
    "  display: inline-block; width: 12px; height: 12px; margin-right: 8px;",
    "  border: 2px solid #cbd5e1; border-top-color: #2563eb; border-radius: 50%;",
    "  animation: sk-spin .8s linear infinite; vertical-align: -2px;",
    "}",
    "@keyframes sk-spin { to { transform: rotate(360deg); } }",
    ".sk-item { border: 1px solid #e5e7eb; border-radius: 8px; margin-bottom: 8px; overflow: hidden; }",
    ".sk-item summary { list-style: none; cursor: pointer; user-select: none; display: flex; align-items: flex-start; gap: 8px; padding: 9px 12px; }",
    ".sk-item summary::-webkit-details-marker { display: none; }",
    ".sk-item summary:hover { background: #f9fafb; }",
    ".sk-chev { flex: none; color: #9ca3af; line-height: 1.5; transition: transform .15s; }",
    ".sk-item[open] > summary .sk-chev { transform: rotate(90deg); }",
    ".sk-item-body { padding: 2px 12px 10px 12px; border-top: 1px solid #f3f4f6; }",
    ".sk-list { margin: 4px 0 0; padding-left: 18px; color: #374151; }",
    ".sk-list li { margin-top: 2px; }",
    ".sk-item-actions { margin-top: 8px; }",
    ".sk-score { flex: none; min-width: 24px; margin-top: 1px; padding: 0 6px; border-radius: 999px; text-align: center; font-size: 12px; font-weight: 600; line-height: 1.6; }",
    ".sk-score-0 { background: #f3f4f6; color: #6b7280; }",
    ".sk-score-1 { background: #dcfce7; color: #15803d; }",
    ".sk-score-2 { background: #fef3c7; color: #92400e; }",
    ".sk-score-3 { background: #fee2e2; color: #b91c1c; }",
    ".sk-cols { display: flex; justify-content: flex-end; padding-right: 13px; margin-bottom: 4px; }",
    ".sk-sort { display: inline-flex; align-items: center; gap: 3px; background: none; border: none; border-radius: 4px; padding: 2px 4px; font-size: 12px; color: #6b7280; cursor: pointer; }",
    ".sk-sort:hover { background: #f3f4f6; color: #111827; }",
    ".sk-sort-icon { font-size: 13px; line-height: 1; }",
    ".sk-tag { display: inline-block; margin-right: 6px; padding: 0 6px; border-radius: 4px; font-size: 12px; line-height: 1.6; }",
    ".sk-tag-blue { background: #dbeafe; color: #1d4ed8; }",
    ".sk-tag-amber { background: #fef3c7; color: #92400e; }",
    ".sk-tag-green { background: #dcfce7; color: #15803d; }",
    ".sk-desc { font-weight: 600; color: #111827; flex: 1; }",
    ".sk-copy { background: none; border: 1px solid #d1d5db; border-radius: 6px; font-size: 12px; color: #4b5563; cursor: pointer; padding: 2px 8px; white-space: nowrap; }",
    ".sk-copy:hover { border-color: #2563eb; color: #2563eb; }",
    ".sk-line { margin-top: 6px; color: #374151; }",
    ".sk-footer { display: flex; justify-content: space-between; align-items: center; padding: 10px 14px; border-top: 1px solid #e5e7eb; }",
    ".sk-btn { background: #2563eb; color: #fff; border: none; border-radius: 6px; padding: 6px 14px; font-size: 13px; cursor: pointer; }",
    ".sk-btn:hover { background: #1d4ed8; }",
    ".sk-btn-plain { background: #f3f4f6; color: #374151; }",
    ".sk-btn-plain:hover { background: #e5e7eb; }",
    ".sk-btn-row { display: flex; gap: 8px; }",
    ".sk-msg { color: #b91c1c; }",
    ".sk-noop-title { font-weight: 600; color: #065f46; margin-bottom: 4px; }",
    ".sk-hint { color: #4b5563; }",
    ".sk-hint-title { font-weight: 600; color: #92400e; margin-bottom: 4px; }",
  ].join("\n");

  function buildEntry() {
    entryBtn = document.createElement("button");
    entryBtn.type = "button";
    entryBtn.className = "sk-entry";
    entryBtn.textContent = T.entryButton;
    entryBtn.title = T.entryHint; // 007：悬停提示——既能点，也能按住拖
    entryBtn.style.display = "none";
    entryBtn.addEventListener("mousedown", function (e) {
      e.stopPropagation();
      e.preventDefault();
    });
    entryBtn.addEventListener("pointerdown", function () {
      entryDragged = false; // 每次新的按压从头算起
    });
    entryBtn.addEventListener("click", function (e) {
      e.stopPropagation();
      // 007：拖动结束时浏览器会补发一次点击，那一下不算点击
      if (entryDragged) {
        entryDragged = false;
        return;
      }
      if (callbacks.onEntryClick) callbacks.onEntryClick();
    });
    // 007：小按钮可以按住拖到别处。拖过的位置只在当前选区有效——选区一变，它重新出现在选区旁
    makeDraggable(entryBtn, {
      onDragged: function () {
        entryDragged = true;
      },
    });
    shadow.appendChild(entryBtn);
  }

  function buildCard() {
    card = document.createElement("div");
    card.className = "sk-card";
    card.style.display = "none";
    card.addEventListener("mousedown", function (e) {
      e.stopPropagation();
    });
    // 007：整张卡片都是拖动面——按住没有按钮的地方就能拖（标题栏、正文都行）
    makeDraggable(card, {
      skip: function (e) {
        return isControl(e.target) || onScrollbar(e);
      },
      onDragged: function () {
        cardMoved = true; // 拖动过：本次展示期间（含重试、状态切换）保持用户放置的位置
      },
    });
    shadow.appendChild(card);
  }

  /* ---------- 定位（fixed + 选区坐标 + 视口收敛，research.md D3） ---------- */

  /** 把卡片位置收敛到视口内（卡片不得溢出视口）；卡片比视口还大时贴边 */
  function clampToViewport(x, y, w, h) {
    var m = 8;
    return {
      x: Math.min(Math.max(x, m), Math.max(m, window.innerWidth - w - m)),
      y: Math.min(Math.max(y, m), Math.max(m, window.innerHeight - h - m)),
    };
  }

  function placeFixed(el, rect) {
    el.style.display = "flex";
    var margin = 8;
    var vw = window.innerWidth;
    var vh = window.innerHeight;
    var x, y;
    if (el === entryBtn) {
      el.style.display = "inline-block";
      x = (rect && rect.right ? rect.right : 100) + 8;
      y = (rect && rect.bottom ? rect.bottom : 100) + 6;
      var ew = el.offsetWidth || 90;
      var eh = el.offsetHeight || 30;
      if (x + ew > vw - margin) x = vw - ew - margin;
      if (y + eh > vh - margin) y = Math.max(margin, (rect ? rect.top : 100) - eh - 6);
    } else {
      el.style.display = "flex";
      x = (rect && rect.right ? rect.right : 100) + 10;
      y = (rect && rect.bottom ? rect.bottom : 100) + 10;
      var cw = el.offsetWidth || 360;
      var ch = el.offsetHeight || 200;
      if (cardMoved) {
        // 用户拖动过：保持其放置的位置，只按当前尺寸做视口收敛（加载 → 结果时卡片会变高）
        var kept = clampToViewport(parseFloat(el.style.left) || margin, parseFloat(el.style.top) || margin, cw, ch);
        el.style.left = kept.x + "px";
        el.style.top = kept.y + "px";
        return;
      }
      if (x + cw > vw - margin) x = Math.max(margin, vw - cw - margin);
      if (y + ch > vh - margin) y = Math.max(margin, (rect ? rect.top : 100) - ch - 10);
    }
    el.style.left = Math.max(margin, x) + "px";
    el.style.top = Math.max(margin, y) + "px";
  }

  /* ---------- 拖动（spec 001 FR-011；007 起结果卡片与入口按钮共用） ---------- */

  /**
   * 让一个浮层元素可以按住拖动，位置始终收敛在视口内。
   * opts.skip(e)：按下点不能当拖动起点时返回 true（按钮、折叠标题、滚动条等）；
   * opts.onDragged()：指针第一次真正移动后调用（卡片用它记住"用户放的位置"，按钮用它区分拖动与点击）。
   */
  function makeDraggable(el, opts) {
    opts = opts || {};
    el.addEventListener("pointerdown", function (e) {
      if (e.button !== 0 || (opts.skip && opts.skip(e))) return; // 只响应主指针；有自己的点击行为的地方不拖
      e.preventDefault(); // 不选中页面文字、不改变焦点
      var box = el.getBoundingClientRect();
      var startX = e.clientX;
      var startY = e.clientY;
      var startLeft = box.left;
      var startTop = box.top;
      var dragged = false;

      function onMove(ev) {
        if (!(ev.buttons & 1)) {
          // 没收到抬起事件（极端情况）：以"左键已松开"为准结束拖动，避免一直跟着鼠标
          onUp(ev);
          return;
        }
        var dx = ev.clientX - startX;
        var dy = ev.clientY - startY;
        if (!dragged) {
          if (Math.abs(dx) < 3 && Math.abs(dy) < 3) return; // 手抖不算拖动
          dragged = true;
          if (opts.onDragged) opts.onDragged();
        }
        var pos = clampToViewport(startLeft + dx, startTop + dy, el.offsetWidth, el.offsetHeight);
        el.style.left = pos.x + "px";
        el.style.top = pos.y + "px";
      }

      function onUp(ev) {
        el.removeEventListener("pointermove", onMove);
        el.removeEventListener("pointerup", onUp);
        el.removeEventListener("pointercancel", onUp);
        if (el.hasPointerCapture && el.hasPointerCapture(ev.pointerId)) {
          el.releasePointerCapture(ev.pointerId);
        }
      }

      el.addEventListener("pointermove", onMove);
      el.addEventListener("pointerup", onUp);
      el.addEventListener("pointercancel", onUp);
      try {
        el.setPointerCapture(e.pointerId); // 指针移出元素甚至窗口外，仍能收到移动/抬起事件
      } catch (_) {
        /* 环境不支持指针捕获时退化为普通监听 */
      }
    });
  }

  /** 按下点是否落在"自己有点击行为"的元素上：从按下点向上找到卡片为止，途中有按钮、折叠标题、链接、输入框就算 */
  function isControl(node) {
    var n = node;
    while (n && n !== card) {
      var tag = n.tagName ? String(n.tagName).toUpperCase() : "";
      if (tag === "BUTTON" || tag === "SUMMARY" || tag === "A" || tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") {
        return true;
      }
      n = n.parentNode;
    }
    return false;
  }

  /** 按下点是否落在卡片内容区的滚动条上：拖滚动条是在滚动，不是在拖卡片 */
  function onScrollbar(e) {
    if (!cardBody || !(cardBody.clientWidth > 0) || !(cardBody.clientHeight > 0)) return false;
    var box = cardBody.getBoundingClientRect();
    return e.clientX >= box.left + cardBody.clientWidth || e.clientY >= box.top + cardBody.clientHeight;
  }

  function buildHead(titleText) {
    while (card.firstChild) card.removeChild(card.firstChild);
    var head = document.createElement("div");
    head.className = "sk-head";
    var title = document.createElement("div");
    title.className = "sk-title";
    title.textContent = titleText;
    var close = document.createElement("button");
    close.type = "button";
    close.className = "sk-close";
    close.textContent = "×";
    close.setAttribute("aria-label", T.close);
    close.addEventListener("click", function (e) {
      e.stopPropagation();
      closeCard();
      if (callbacks.onClose) callbacks.onClose();
    });
    head.appendChild(title);
    head.appendChild(close);
    card.appendChild(head);
    head.setAttribute("title", T.dragHint);
    var body = document.createElement("div");
    body.className = "sk-body";
    card.appendChild(body);
    cardBody = body;
    return body;
  }

  /** 关键词标签：带底色，用来在展开后的详情里快速定位不同内容。tone：blue 分析要点 / amber 难度说明 / green 行动清单 */
  function mkTag(labelText, tone) {
    var tag = document.createElement("span");
    tag.className = "sk-tag sk-tag-" + (tone || "blue");
    tag.textContent = labelText;
    return tag;
  }

  /** 详情中的一行：关键词标签 + 内容 */
  function mkLine(labelText, valueText, tone) {
    var div = document.createElement("div");
    div.className = "sk-line";
    div.appendChild(mkTag(labelText, tone));
    div.appendChild(document.createTextNode(valueText));
    return div;
  }

  /* ---------- 五态渲染 ---------- */

  function renderLoading(rect, note) {
    var body = buildHead(T.cardTitle);
    if (note) {
      var n = document.createElement("div");
      n.className = "sk-note";
      n.textContent = note;
      body.appendChild(n);
    }
    var p = document.createElement("div");
    p.className = "sk-loading";
    var spin = document.createElement("span");
    spin.className = "sk-spin";
    p.appendChild(spin);
    p.appendChild(document.createTextNode(T.loading));
    body.appendChild(p);
    // 003：内容变多后等待更久，给出预期（FR-011）
    var hint = document.createElement("div");
    hint.className = "sk-loading-hint";
    hint.textContent = T.loadingHint;
    body.appendChild(hint);
    var row = document.createElement("div");
    row.className = "sk-btn-row";
    row.style.marginTop = "10px";
    var cancel = document.createElement("button");
    cancel.type = "button";
    cancel.className = "sk-btn sk-btn-plain";
    cancel.textContent = T.cancel;
    cancel.addEventListener("click", function () {
      if (callbacks.onCancel) callbacks.onCancel();
    });
    row.appendChild(cancel);
    body.appendChild(row);
    placeFixed(card, rect);
  }

  function renderShort(rect) {
    var body = buildHead(T.cardTitle);
    var t = document.createElement("div");
    t.className = "sk-hint-title";
    t.textContent = T.tooShortTitle;
    body.appendChild(t);
    var h = document.createElement("div");
    h.className = "sk-hint";
    h.textContent = T.tooShortHint;
    body.appendChild(h);
    var row = document.createElement("div");
    row.className = "sk-btn-row";
    row.style.marginTop = "10px";
    var go = document.createElement("button");
    go.type = "button";
    go.className = "sk-btn";
    go.textContent = T.forceAnalyze;
    go.addEventListener("click", function () {
      if (callbacks.onForceAnalyze) callbacks.onForceAnalyze();
    });
    row.appendChild(go);
    body.appendChild(row);
    placeFixed(card, rect);
  }

  /* ---------- 商机列表：折叠项 + 难度徽标 + 排序（003） ---------- */

  function isUnknownDifficulty(d) {
    return d === null || d === undefined;
  }

  /** 带关键词标签的无序列表（提前准备 / 需满足的条件） */
  function mkList(labelText, items) {
    var wrap = document.createElement("div");
    wrap.className = "sk-line";
    wrap.appendChild(mkTag(labelText, "green"));
    var ul = document.createElement("ul");
    ul.className = "sk-list";
    items.forEach(function (it) {
      var li = document.createElement("li");
      li.textContent = it;
      ul.appendChild(li);
    });
    wrap.appendChild(ul);
    return wrap;
  }

  /** 一条商机：原生 <details>，默认折叠；标题行 = 箭头 + 标题 + 难度分（003 FR-003/FR-005） */
  function buildOpportunityItem(op) {
    var details = document.createElement("details");
    details.className = "sk-item";

    var summary = document.createElement("summary");
    var chev = document.createElement("span");
    chev.className = "sk-chev";
    chev.textContent = "▸";
    var desc = document.createElement("div");
    desc.className = "sk-desc";
    desc.textContent = op.description;
    // 难度分写在题目后方，只显示数字（"难度"二字由列表上方的列标题统一说明）
    var score = document.createElement("span");
    score.className = "sk-score sk-score-" + S.difficultyLevel(op.difficulty);
    score.textContent = S.difficultyScore(op.difficulty);
    if (isUnknownDifficulty(op.difficulty)) {
      score.setAttribute("title", T.difficultyUnknown);
    }
    summary.appendChild(chev);
    summary.appendChild(desc);
    summary.appendChild(score);
    details.appendChild(summary);

    // 详情：点开才显示；空的小节不显示（FR-006）
    var content = document.createElement("div");
    content.className = "sk-item-body";
    // 关键词标签分色：amber = 难度说明，blue = 分析要点，green = 行动清单
    if (op.difficulty_reason) {
      content.appendChild(mkLine(T.difficultyReasonLabel, op.difficulty_reason, "amber"));
    }
    content.appendChild(mkLine(T.labels.rationale, op.rationale));
    content.appendChild(mkLine(T.labels.monetization, op.monetization));
    content.appendChild(mkLine(T.labels.audience, op.audience));
    // 002：个人信息存在时展示"匹配"行
    if (op.match) {
      content.appendChild(mkLine(T.matchLabel, op.match));
    }
    if (op.preparations && op.preparations.length) {
      content.appendChild(mkList(T.preparationsLabel, op.preparations));
    }
    if (op.prerequisites && op.prerequisites.length) {
      content.appendChild(mkList(T.prerequisitesLabel, op.prerequisites));
    }

    var actions = document.createElement("div");
    actions.className = "sk-item-actions";
    var copyBtn = document.createElement("button");
    copyBtn.type = "button";
    copyBtn.className = "sk-copy";
    copyBtn.textContent = T.copyItem;
    copyBtn.addEventListener("click", function () {
      if (callbacks.onCopyItem) callbacks.onCopyItem(op, copyBtn);
    });
    actions.appendChild(copyBtn);
    content.appendChild(actions);
    details.appendChild(content);

    // 展开/收起会改变卡片高度：重新收敛位置，避免底部被挤出可视区域（FR-010）
    details.addEventListener("toggle", keepCardInView);
    return details;
  }

  /** 卡片高度变化后重新收敛到视口内 */
  function keepCardInView() {
    if (!card || card.style.display === "none") return;
    var pos = clampToViewport(
      parseFloat(card.style.left) || 8,
      parseFloat(card.style.top) || 8,
      card.offsetWidth,
      card.offsetHeight
    );
    card.style.left = pos.x + "px";
    card.style.top = pos.y + "px";
  }

  function renderResults(rect, result) {
    var body = buildHead(T.cardTitle);
    if (result.truncated) {
      var n = document.createElement("div");
      n.className = "sk-note";
      n.textContent = T.truncationNote;
      body.appendChild(n);
    }

    var entries = result.opportunities.map(function (op, i) {
      return { op: op, index: i, el: buildOpportunityItem(op) };
    });

    // 列标题 + 排序开关（003 修订）：默认难度从低到高，点一下改为从高到低，再点切回。
    // 排序只移动已有节点、不重建内容，已展开状态得以保留。
    var ascending = true;
    var cols = document.createElement("div");
    cols.className = "sk-cols";
    var sortBtn = document.createElement("button");
    sortBtn.type = "button";
    sortBtn.className = "sk-sort";
    var sortLabel = document.createElement("span");
    sortLabel.textContent = T.difficultyLabel;
    var sortIcon = document.createElement("span");
    sortIcon.className = "sk-sort-icon";
    sortBtn.appendChild(sortLabel);
    sortBtn.appendChild(sortIcon);
    cols.appendChild(sortBtn);
    body.appendChild(cols);

    function applySort() {
      var sorted = entries.slice().sort(function (a, b) {
        var ua = isUnknownDifficulty(a.op.difficulty);
        var ub = isUnknownDifficulty(b.op.difficulty);
        if (ua && ub) return a.index - b.index;
        if (ua) return 1; // 未知难度排最后
        if (ub) return -1;
        if (a.op.difficulty !== b.op.difficulty) {
          return (a.op.difficulty - b.op.difficulty) * (ascending ? 1 : -1);
        }
        return a.index - b.index; // 同难度保持原有相对顺序
      });
      sorted.forEach(function (entry) {
        body.appendChild(entry.el);
      });
      var hint = ascending ? T.sortAscendingTitle : T.sortDescendingTitle;
      sortIcon.textContent = ascending ? T.sortIconAscending : T.sortIconDescending;
      sortBtn.setAttribute("title", hint);
      sortBtn.setAttribute("aria-label", hint);
    }

    sortBtn.addEventListener("click", function () {
      ascending = !ascending;
      applySort();
    });
    applySort();

    var footer = document.createElement("div");
    footer.className = "sk-footer";
    var copyAll = document.createElement("button");
    copyAll.type = "button";
    copyAll.className = "sk-btn sk-btn-plain";
    copyAll.textContent = T.copyAll;
    copyAll.addEventListener("click", function () {
      if (callbacks.onCopyAll) callbacks.onCopyAll(copyAll);
    });
    footer.appendChild(copyAll);
    card.appendChild(footer);
    placeFixed(card, rect);
  }

  function renderNoop(rect, data) {
    var body = buildHead(T.cardTitle);
    var t = document.createElement("div");
    t.className = "sk-noop-title";
    t.textContent = T.noOpportunityTitle;
    body.appendChild(t);
    var r = document.createElement("div");
    r.className = "sk-hint";
    r.textContent = data.reason;
    body.appendChild(r);
    var footer = document.createElement("div");
    footer.className = "sk-footer";
    var copyBtn = document.createElement("button");
    copyBtn.type = "button";
    copyBtn.className = "sk-btn sk-btn-plain";
    copyBtn.textContent = T.copyItem;
    copyBtn.addEventListener("click", function () {
      if (callbacks.onCopyNoop) callbacks.onCopyNoop(copyBtn);
    });
    footer.appendChild(copyBtn);
    card.appendChild(footer);
    placeFixed(card, rect);
  }

  function renderError(rect, data) {
    var body = buildHead(T.cardTitle);
    var msg = document.createElement("div");
    msg.className = "sk-msg";
    msg.textContent = data.message;
    body.appendChild(msg);
    var row = document.createElement("div");
    row.className = "sk-btn-row";
    row.style.marginTop = "10px";
    if (data.canRetry) {
      var retry = document.createElement("button");
      retry.type = "button";
      retry.className = "sk-btn";
      retry.textContent = T.retry;
      retry.addEventListener("click", function () {
        if (callbacks.onRetry) callbacks.onRetry();
      });
      row.appendChild(retry);
    }
    if (data.canOpenSettings) {
      var st = document.createElement("button");
      st.type = "button";
      st.className = "sk-btn sk-btn-plain";
      st.textContent = T.openSettings;
      st.addEventListener("click", function () {
        if (callbacks.onOpenSettings) callbacks.onOpenSettings();
      });
      row.appendChild(st);
    }
    body.appendChild(row);
    placeFixed(card, rect);
  }

  function renderUnconfigured(rect) {
    var body = buildHead(T.cardTitle);
    var t = document.createElement("div");
    t.className = "sk-hint-title";
    t.textContent = T.unconfiguredTitle;
    body.appendChild(t);
    var h = document.createElement("div");
    h.className = "sk-hint";
    h.textContent = T.unconfiguredHint;
    body.appendChild(h);
    var row = document.createElement("div");
    row.className = "sk-btn-row";
    row.style.marginTop = "10px";
    var st = document.createElement("button");
    st.type = "button";
    st.className = "sk-btn";
    st.textContent = T.openSettings;
    st.addEventListener("click", function () {
      if (callbacks.onOpenSettings) callbacks.onOpenSettings();
    });
    row.appendChild(st);
    body.appendChild(row);
    placeFixed(card, rect);
  }

  /* ---------- 公开 API（供 content.js 调用） ---------- */

  function showEntryAt(rect) {
    ensureHost();
    placeFixed(entryBtn, rect);
  }

  function hideEntry() {
    if (entryBtn) entryBtn.style.display = "none";
  }

  function closeCard() {
    if (card) card.style.display = "none";
    cardMoved = false; // 下次分析重新出现在选中文本旁
    hideEntry();
  }

  function isCardOpen() {
    return !!(card && card.style.display !== "none");
  }

  function containsNode(node) {
    if (!host || !node) return false;
    var n = node;
    while (n) {
      if (n === host) return true;
      n = n.parentNode;
    }
    return false;
  }

  function containsEventTarget(e) {
    return !!(host && e && e.composedPath && e.composedPath().indexOf(host) !== -1);
  }

  window.SpeckitOverlay = {
    setCallbacks: function (cbs) {
      for (var k in cbs) {
        if (k in callbacks) callbacks[k] = cbs[k];
      }
    },
    showEntryAt: showEntryAt,
    hideEntry: hideEntry,
    closeCard: closeCard,
    isCardOpen: isCardOpen,
    containsNode: containsNode,
    containsEventTarget: containsEventTarget,
    showLoading: renderLoading,
    showShort: renderShort,
    showResults: renderResults,
    showNoop: renderNoop,
    showError: renderError,
    showUnconfigured: renderUnconfigured,
  };
})();
