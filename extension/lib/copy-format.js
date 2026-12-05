/*
 * 划词商机宝 - 复制文本格式生成（T015）
 * 契约：specs/001-business-opportunity-finder/contracts/copy-format.md
 * 经典脚本，依赖 lib/constants.js（SPECKIT.LIMITS.EXCERPT_MAX）。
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

  SPECKIT.copyFormat = {
    formatDateTime: formatDateTime,
    excerpt: excerpt,
    formatSingle: formatSingle,
    formatFull: formatFull,
    formatNoop: formatNoop,
  };
})(typeof window !== "undefined" ? window : self);
