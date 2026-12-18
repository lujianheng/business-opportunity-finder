/*
 * 划词商机宝 - 复制文本格式生成（T015）与复制到剪贴板（006）
 * 契约：specs/001-business-opportunity-finder/contracts/copy-format.md
 * 经典脚本，依赖 lib/constants.js（SPECKIT.LIMITS.EXCERPT_MAX）。
 * 会被后台脚本加载，所以除 copyToClipboard 外都不能碰 document。
 */
(function (global) {
  "use strict";
  var SPECKIT = (global.SPECKIT = global.SPECKIT || {});
  var T = SPECKIT.TEXTS;

  function pad(n) {
    return n < 10 ? "0" + n : "" + n;
  }

  /** ISO 时间 → "YYYY-MM-DD HH:mm"（本地时区） */
  function formatDateTime(iso) {
    var d = new Date(iso);
    if (isNaN(d.getTime())) return "";
    return (
      d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate()) +
      " " + pad(d.getHours()) + ":" + pad(d.getMinutes())
    );
  }

  /** 摘录：前 EXCERPT_MAX 字符 + "…" */
  function excerpt(text, max) {
    var m = max || SPECKIT.LIMITS.EXCERPT_MAX;
    if (!text) return "";
    return text.length > m ? text.slice(0, m) + "…" : text;
  }

  /** 003：编号列表小节；列表为空时整个小节省略 */
  function listLines(label, items, indent) {
    if (!items || !items.length) return [];
    var out = [indent + label + "："];
    items.forEach(function (item, i) {
      out.push(indent + "  " + (i + 1) + ". " + item);
    });
    return out;
  }

  /** 003：商机详情行（单条与完整格式共用）：难度、依据、变现、人群、匹配、提前准备、需满足的条件 */
  function detailLines(opportunity, indent) {
    var difficulty = indent + T.difficultyLabel + "：";
    if (opportunity.difficulty === null || opportunity.difficulty === undefined) {
      difficulty += T.difficultyUnknownValue;
    } else {
      difficulty += opportunity.difficulty + "/5";
      if (opportunity.difficulty_reason) {
        difficulty += "（" + opportunity.difficulty_reason + "）";
      }
    }
    var lines = [
      difficulty,
      indent + "依据：" + opportunity.rationale,
      indent + "变现：" + opportunity.monetization,
      indent + "人群：" + opportunity.audience,
    ];
    if (opportunity.match) {
      lines.push(indent + "匹配：" + opportunity.match);
    }
    lines = lines.concat(listLines(T.preparationsLabel, opportunity.preparations, indent));
    lines = lines.concat(listLines(T.prerequisitesLabel, opportunity.prerequisites, indent));
    return lines;
  }

  /** 单条商机格式（contracts/copy-format.md） */
  function formatSingle(opportunity) {
    return ["【商机】" + opportunity.description].concat(detailLines(opportunity, "")).join("\n");
  }

  /** 完整分析格式。analysis: { textExcerpt, pageTitle, pageUrl, triggeredAt, opportunities[] } */
  function formatFull(analysis) {
    var lines = [
      "【划词商机分析】",
      "来源：" + analysis.pageTitle + "（" + analysis.pageUrl + "）",
      "时间：" + formatDateTime(analysis.triggeredAt),
      "原文摘录：" + excerpt(analysis.textExcerpt),
      "",
    ];
    analysis.opportunities.forEach(function (op, i) {
      lines.push(i + 1 + ". " + op.description);
      lines = lines.concat(detailLines(op, "   "));
      if (i < analysis.opportunities.length - 1) lines.push("");
    });
    return lines.join("\n");
  }

  /** 无机会格式 */
  function formatNoop(reason, pageTitle, pageUrl) {
    return [
      "【划词商机分析】未发现明显商业机会",
      "理由：" + reason,
      "来源：" + pageTitle + "（" + pageUrl + "）",
    ].join("\n");
  }

  /* ---------- 复制到剪贴板（006，research.md D5） ---------- */

  /** 记下页面当前的选区；返回恢复函数。取不到选区时返回 null */
  function rememberSelection(doc) {
    try {
      var sel = doc.getSelection();
      if (!sel) return null;
      var ranges = [];
      for (var i = 0; i < sel.rangeCount; i++) ranges.push(sel.getRangeAt(i).cloneRange());
      return function () {
        sel.removeAllRanges();
        ranges.forEach(function (range) {
          sel.addRange(range);
        });
      };
    } catch (e) {
      return null;
    }
  }

  /** 兜底：把文字放进一个隐藏的文本框，选中后执行复制命令。任何一步出问题都按失败处理 */
  function copyByCommand(text, doc) {
    var parent = doc.body || doc.documentElement;
    if (!parent) return false;
    var restore = rememberSelection(doc);
    var box = doc.createElement("textarea");
    box.value = text;
    box.setAttribute("readonly", ""); // 不弹软键盘
    box.setAttribute("aria-hidden", "true");
    // 留在视口内并完全透明：display:none 或移出屏幕时，部分浏览器会拒绝复制
    box.style.position = "fixed";
    box.style.top = "0";
    box.style.left = "0";
    box.style.width = "1px";
    box.style.height = "1px";
    box.style.padding = "0";
    box.style.border = "none";
    box.style.outline = "none";
    box.style.boxShadow = "none";
    box.style.background = "transparent";
    box.style.opacity = "0";
    var ok = false;
    parent.appendChild(box);
    try {
      box.focus();
      box.select();
      ok = doc.execCommand("copy") === true;
    } catch (e) {
      ok = false;
    }
    box.remove();
    // 复制过程中页面选区被文本框占用过，恢复它，用户划选的文字不会因此失去高亮
    if (restore) restore();
    return ok;
  }

  /**
   * 把文字复制到剪贴板，返回 Promise<boolean>，不会抛异常。
   * 优先用异步剪贴板接口；它不可用（http 页面）时同步兜底，被拒绝时再兜底一次（见 copyByCommand）。
   * doc 可省略，默认是当前文档。
   */
  function copyToClipboard(text, doc) {
    doc = doc || global.document;
    var clipboard = global.navigator ? global.navigator.clipboard : null;
    var fallback = function () {
      return doc ? copyByCommand(text, doc) : false;
    };
    if (!clipboard || typeof clipboard.writeText !== "function") {
      // 没有异步接口（http 页面）：就在点击事件的处理过程中同步兜底——复制命令要求"用户刚操作过"
      return Promise.resolve(fallback());
    }
    return new Promise(function (resolve) {
      var pending;
      try {
        pending = clipboard.writeText(text);
      } catch (e) {
        resolve(fallback());
        return;
      }
      if (!pending || typeof pending.then !== "function") {
        resolve(fallback());
        return;
      }
      pending.then(
        function () {
          resolve(true);
        },
        function () {
          resolve(fallback());
        }
      );
    });
  }

  SPECKIT.copyFormat = {
    formatDateTime: formatDateTime,
    excerpt: excerpt,
    formatSingle: formatSingle,
    formatFull: formatFull,
    formatNoop: formatNoop,
    copyToClipboard: copyToClipboard,
  };
})(typeof window !== "undefined" ? window : self);
