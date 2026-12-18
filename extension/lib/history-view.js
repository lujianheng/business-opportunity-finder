/*
 * 划词商机宝 - 分析历史视图（004）
 * 工具栏弹窗与设置页共用的历史列表。整条记录默认折叠，标题区自上而下：
 *   "事件"标签 + 时间 → 标题（当时选中的文字）→ 状态行（有机会 · N 条商机 / 无机会 / 失败）
 * 点击标题区才展开"商机"分区（分区里的每条商机再点开看详情）。
 * 契约：specs/001-business-opportunity-finder/contracts/messages.md（speckit-get-history / speckit-clear-history）
 * 经典脚本，依赖 lib/constants.js、lib/copy-format.js；样式见 lib/history.css。
 * 全部内容以纯文本渲染（textContent），不解析 HTML。
 */
(function (global) {
  "use strict";
  var SPECKIT = (global.SPECKIT = global.SPECKIT || {});
  var T = SPECKIT.TEXTS;

  function el(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text != null) node.textContent = text;
    return node;
  }

  /** 记录状态 → 样式后缀：ok（有机会）/ none（无机会）/ failed（失败） */
  function statusKind(status) {
    if (status === "success") return "ok";
    if (status === "no_opportunity") return "none";
    return "failed";
  }

  function statusText(status) {
    if (status === "success") return T.statusSuccess;
    if (status === "no_opportunity") return T.statusNoOpportunity;
    return T.statusFailed;
  }

  function hasDifficulty(op) {
    return op.difficulty !== null && op.difficulty !== undefined;
  }

  /** 关键词标签 + 文本（与结果卡片同一套底色：amber 难度说明与理由 / blue 分析要点 / green 行动清单 / red 失败原因） */
  function line(labelText, valueText, tone) {
    var row = el("div", "skh-line");
    row.appendChild(el("span", "skh-tag skh-tag-" + (tone || "blue"), labelText));
    row.appendChild(el("span", "skh-line-text", valueText));
    return row;
  }

  function listBlock(labelText, items) {
    var row = el("div", "skh-line");
    row.appendChild(el("span", "skh-tag skh-tag-green", labelText));
    var list = el("ul", "skh-items");
    items.forEach(function (item) {
      list.appendChild(el("li", "", item));
    });
    row.appendChild(list);
    return row;
  }

  /** 一条商机：默认折叠的一行（标题 + 难度数字），展开后是带标签的详情 */
  function buildOpportunity(op) {
    var item = document.createElement("details");
    item.className = "skh-opp";
    var row = document.createElement("summary");
    row.appendChild(el("span", "skh-chev", "▸"));
    row.appendChild(el("span", "skh-opp-title", op.description));
    var score = el(
      "span",
      "skh-score skh-score-" + SPECKIT.difficultyLevel(op.difficulty),
      SPECKIT.difficultyScore(op.difficulty)
    );
    // 旧记录没有难度分：显示"—"，悬停提示"难度未知"
    if (!hasDifficulty(op)) score.title = T.difficultyUnknown;
    row.appendChild(score);
    item.appendChild(row);

    var body = el("div", "skh-opp-body");
    if (op.difficulty_reason) {
      body.appendChild(line(T.difficultyReasonLabel, op.difficulty_reason, "amber"));
    }
    body.appendChild(line(T.labels.rationale, op.rationale, "blue"));
    body.appendChild(line(T.labels.monetization, op.monetization, "blue"));
    body.appendChild(line(T.labels.audience, op.audience, "blue"));
    if (op.match) {
      body.appendChild(line(T.matchLabel, op.match, "blue"));
    }
    if (op.preparations && op.preparations.length) {
      body.appendChild(listBlock(T.preparationsLabel, op.preparations));
    }
    if (op.prerequisites && op.prerequisites.length) {
      body.appendChild(listBlock(T.prerequisitesLabel, op.prerequisites));
    }
    item.appendChild(body);
    return item;
  }

  /**
   * 一条历史记录（AnalysisRecord），整体是一个默认折叠的 <details>：
   * 标题区（事件标签 + 时间 → 标题 → 状态行）始终可见；商机分区点击标题区后才展开。
   */
  function buildRecord(rec) {
    var item = document.createElement("details");
    item.className = "skh-record";
    var source = [rec.pageTitle, rec.pageUrl].filter(Boolean).join("\n");
    if (source) item.title = source;

    var main = el("div", "skh-head-main");

    // 事件：标签 + 时间，下面是标题（当时选中的文字，最多两行，悬停看完整摘录）
    var meta = el("div", "skh-meta");
    meta.appendChild(el("span", "skh-zone", T.historyEventLabel));
    meta.appendChild(el("span", "skh-time", SPECKIT.copyFormat.formatDateTime(rec.triggeredAt)));
    main.appendChild(meta);

    var title = el("div", "skh-title", rec.textExcerpt || "");
    title.title = rec.textExcerpt || "";
    main.appendChild(title);

    // 状态行：紧跟在标题下方（标题之前不放任何徽标）
    var kind = statusKind(rec.status);
    var opps = rec.status === "success" && Array.isArray(rec.opportunities) ? rec.opportunities : [];
    var status = el("div", "skh-status skh-status-" + kind);
    status.appendChild(el("span", "skh-dot skh-dot-" + kind));
    status.appendChild(el("span", "skh-status-text", statusText(rec.status)));
    if (rec.status === "success") {
      status.appendChild(el("span", "skh-count", "· " + opps.length + " " + T.opportunitiesCount));
    }
    main.appendChild(status);

    // 标题区整体可点击：展开 / 收起下面的商机分区
    var summary = document.createElement("summary");
    summary.className = "skh-rec-head";
    summary.appendChild(main);
    summary.appendChild(el("span", "skh-chev", "▸"));
    item.appendChild(summary);

    // 商机：带底色的分区，与上面的事件区隔开
    var section = el("div", "skh-sec");
    var head = el("div", "skh-sec-head");
    head.appendChild(el("span", "skh-zone", T.historyOppLabel));
    if (opps.length) {
      head.appendChild(el("span", "skh-cols", T.difficultyLabel));
    }
    section.appendChild(head);
    if (rec.status === "success") {
      opps.forEach(function (op) {
        section.appendChild(buildOpportunity(op));
      });
    } else if (rec.status === "no_opportunity") {
      section.appendChild(line(T.historyReasonLabel, rec.reason || "", "amber"));
    } else {
      section.appendChild(line(T.historyErrorLabel, rec.errorReason || "", "red"));
    }
    item.appendChild(section);
    return item;
  }

  /**
   * 把历史视图接到页面上：拉取历史、清除（点两次确认）、存储变化时自动刷新、读取失败提示。
   * targets：{ list, empty, clear }（empty / clear 可省略）；
   * opts.watchdogMs 缺省 LIMITS.HISTORY_WATCHDOG_MS，opts.armedMs 缺省 LIMITS.CLEAR_ARMED_MS（仅测试需要改）。
   */
  function mount(targets, opts) {
    var listEl = targets.list;
    var emptyEl = targets.empty;
    var clearEl = targets.clear;
    var watchdogMs = (opts && opts.watchdogMs) || SPECKIT.LIMITS.HISTORY_WATCHDOG_MS;
    var armedMs = (opts && opts.armedMs) || SPECKIT.LIMITS.CLEAR_ARMED_MS;
    var seq = 0;

    /**
     * 006：清除不用浏览器原生 confirm()，改为"点两次"。第一次点击把按钮换成确认提示（待确认状态），
     * armedMs 内再点一次才真正清除；超时、清除完成或历史已被清空时恢复原样。
     */
    var clearLabel = clearEl ? clearEl.textContent : "";
    var armedTimer = null;

    function setArmed(on) {
      if (!clearEl) return;
      var names = clearEl.className.split(/\s+/).filter(function (name) {
        return name && name !== "skh-clear-armed";
      });
      if (on) names.push("skh-clear-armed");
      clearEl.className = names.join(" ");
      clearEl.textContent = on ? T.clearArmed : clearLabel;
    }

    function disarm() {
      if (armedTimer) clearTimeout(armedTimer);
      armedTimer = null;
      setArmed(false);
    }

    /** 消息关联 ID（非加密用途）：时间戳 + 页内自增序号 */
    function genId() {
      seq += 1;
      return Date.now() + "-" + seq;
    }

    /** 空状态 / 读取失败提示：必须有可见文字，不留白 */
    function showNotice(text, failed) {
      listEl.textContent = "";
      if (emptyEl) {
        emptyEl.hidden = false;
        emptyEl.textContent = text;
        emptyEl.className = "skh-empty" + (failed ? " skh-empty-failed" : "");
      }
      if (clearEl) clearEl.disabled = true;
    }

    function renderAll(records) {
      if (!records || !records.length) {
        disarm(); // 历史已空，没有可确认的清除
        showNotice(T.historyEmpty, false);
        return;
      }
      listEl.textContent = "";
      records.forEach(function (rec) {
        listEl.appendChild(buildRecord(rec));
      });
      if (emptyEl) emptyEl.hidden = true;
      if (clearEl) clearEl.disabled = false;
    }

    function load() {
      // 看门狗：后台迟迟不回音时先给出失败提示；迟到的正常响应仍会覆盖它
      var timer = setTimeout(function () {
        showNotice(T.historyLoadFailed, true);
      }, watchdogMs);
      try {
        chrome.runtime.sendMessage({ type: SPECKIT.MSG.GET_HISTORY, id: genId() }, function (resp) {
          clearTimeout(timer);
          if (chrome.runtime.lastError || !resp || !Array.isArray(resp.records)) {
            showNotice(T.historyLoadFailed, true);
            return;
          }
          renderAll(resp.records);
        });
      } catch (e) {
        clearTimeout(timer);
        showNotice(T.historyLoadFailed, true);
      }
    }

    if (clearEl) {
      clearEl.addEventListener("click", function () {
        if (!armedTimer) {
          setArmed(true);
          armedTimer = setTimeout(disarm, armedMs);
          return;
        }
        disarm();
        chrome.runtime.sendMessage({ type: SPECKIT.MSG.CLEAR_HISTORY, id: genId() }, function (resp) {
          if (chrome.runtime.lastError || !resp || !resp.ok) return;
          renderAll([]);
        });
      });
    }

    // 另一入口清除了历史、或有新的分析完成：本页自动刷新，两处始终一致
    if (chrome.storage && chrome.storage.onChanged) {
      chrome.storage.onChanged.addListener(function (changes, area) {
        if (area !== "local") return;
        var change = changes[SPECKIT.STORAGE_KEYS.HISTORY];
        if (change) renderAll(Array.isArray(change.newValue) ? change.newValue : []);
      });
    }

    load();
  }

  SPECKIT.historyView = {
    renderRecord: buildRecord,
    mount: mount,
  };
})(typeof window !== "undefined" ? window : self);
