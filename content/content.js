/*
 * 划词商机宝 - 划词检测与分析流程（T009/T011/T012/T013/T014）
 * 依赖：lib/constants.js、lib/copy-format.js、content/overlay.js（经典脚本按 manifest 顺序加载）
 * 契约：contracts/messages.md
 */
(function () {
  "use strict";
  var S = window.SPECKIT;
  var overlay = window.SpeckitOverlay;

  var currentAnalysisId = null;
  var lastSelection = null; // { text, pageTitle, pageUrl, rect }
  var lastResult = null; // 供复制使用：{ textExcerpt, pageTitle, pageUrl, triggeredAt, opportunities[], reason }

  function genId() {
    return (
      Date.now() + "-" + (window.crypto && crypto.randomUUID ? crypto.randomUUID() : Math.random().toString(36).slice(2))
    );
  }

  function debounce(fn, ms) {
    var timer = null;
    return function () {
      if (timer) clearTimeout(timer);
      timer = setTimeout(fn, ms);
    };
  }

  /* ---------- 划词检测（T009，research.md D4） ---------- */

  function getSelectionInfo() {
    var sel = window.getSelection();
    if (!sel || sel.rangeCount === 0 || sel.isCollapsed) return null;
    var text = sel.toString();
    if (!text || !text.trim()) return null;
    if (overlay.containsNode(sel.anchorNode) || overlay.containsNode(sel.focusNode)) return null;
    var range = sel.getRangeAt(0);
    var rect = range.getBoundingClientRect();
    if (!rect || (rect.width === 0 && rect.height === 0)) return null;
    return { text: text, rect: rect };
  }

  function refreshEntry() {
    if (overlay.isCardOpen()) return;
    var info = getSelectionInfo();
    if (info) {
      overlay.showEntryAt(info.rect);
    } else {
      overlay.hideEntry();
    }
  }
  var refreshEntryDebounced = debounce(refreshEntry, S.LIMITS.DEBOUNCE_MS);

  document.addEventListener("mouseup", function (e) {
    if (overlay.containsEventTarget(e)) return;
    refreshEntryDebounced();
  });
  document.addEventListener("selectionchange", function () {
    if (overlay.isCardOpen()) return;
    refreshEntryDebounced();
  });

  /* ---------- 分析流程（T011/T013/T014） ---------- */

  function startAnalysis(opts) {
    opts = opts || {};
    var info = getSelectionInfo() || lastSelection;
    if (!info || !info.text || !info.text.trim()) {
      overlay.hideEntry();
      return;
    }
    if (!opts.retry) lastSelection = info;

    var rawText = lastSelection.text;
    var rect = lastSelection.rect;
    var short = rawText.trim().length < S.LIMITS.SHORT_TEXT_MIN;
    if (short && !opts.force && !opts.retry) {
      overlay.showShort(rect);
      return;
    }

    if (overlay.isCardOpen() && currentAnalysisId) {
      // 同一卡片内重试前，先中止旧请求
      abortCurrent();
    }

    // 未配置预检查（T013，FR-010）：不进入 loading
    chrome.runtime.sendMessage({ type: S.MSG.GET_SETTINGS, id: genId() }, function (resp) {
      if (chrome.runtime.lastError || !resp) return;
      if (!resp.settings) {
        overlay.showUnconfigured(rect);
        return;
      }
      launchRequest(rect);
    });
  }

  function launchRequest(rect) {
    var truncated = lastSelection.text.length > S.LIMITS.TEXT_MAX;
    var text = truncated ? lastSelection.text.slice(0, S.LIMITS.TEXT_MAX) : lastSelection.text;
    var id = genId();
    currentAnalysisId = id;
    var triggeredAt = new Date().toISOString();
    overlay.showLoading(rect, truncated ? S.TEXTS.truncationNote : null);
    chrome.runtime.sendMessage(
      {
        type: S.MSG.ANALYZE,
        id: id,
        text: text,
        pageTitle: document.title || "",
        pageUrl: location.href,
      },
      function (resp) {
        if (chrome.runtime.lastError) {
          if (currentAnalysisId === id) {
            currentAnalysisId = null;
            overlay.showError(rect, {
              message: S.TEXTS.errorTitle + "：扩展上下文已失效，请刷新页面后重试",
              canRetry: true,
              canOpenSettings: false,
            });
          }
          return;
        }
        if (!resp || currentAnalysisId !== id) return; // 被取消或被新分析取代
        currentAnalysisId = null;
        handleResult(resp, rect, truncated, triggeredAt);
      }
    );
  }

  function abortCurrent() {
    if (currentAnalysisId) {
      chrome.runtime.sendMessage({ type: S.MSG.ABORT, id: currentAnalysisId }, function () {
        void chrome.runtime.lastError; // 忽略 ack 错误
      });
      currentAnalysisId = null;
    }
  }

  function handleResult(resp, rect, truncated, triggeredAt) {
    if (resp.status === "success") {
      lastResult = {
        textExcerpt: lastSelection.text,
        pageTitle: document.title || "",
        pageUrl: location.href,
        triggeredAt: triggeredAt,
        opportunities: resp.opportunities,
      };
      overlay.showResults(rect, { opportunities: resp.opportunities, truncated: truncated });
    } else if (resp.status === "no_opportunity") {
      lastResult = {
        textExcerpt: lastSelection.text,
        pageTitle: document.title || "",
        pageUrl: location.href,
        triggeredAt: triggeredAt,
        reason: resp.reason,
      };
      overlay.showNoop(rect, { reason: resp.reason });
    } else if (resp.status === "failed") {
      overlay.showError(rect, resp);
    }
  }

  /* ---------- 复制（T016，contracts/copy-format.md） ---------- */

  function copyText(text, btn) {
    var original = btn ? btn.textContent : null;
    // 006：异步剪贴板接口不可用或被拒绝时（http 页面、Firefox / Safari），由公共库兜底复制
    SPECKIT.copyFormat.copyToClipboard(text, document).then(function (ok) {
      if (!btn) return;
      if (ok && original) {
        btn.textContent = S.TEXTS.copied;
        setTimeout(function () {
          btn.textContent = original;
        }, 1200);
      } else if (!ok) {
        btn.textContent = S.TEXTS.copyFailed;
      }
    });
  }

  overlay.setCallbacks({
    onEntryClick: function () {
      startAnalysis({});
    },
    onCancel: function () {
      abortCurrent();
      overlay.closeCard();
    },
    onClose: function () {
      abortCurrent();
    },
    onRetry: function () {
      startAnalysis({ retry: true });
    },
    onForceAnalyze: function () {
      startAnalysis({ force: true });
    },
    onOpenSettings: function () {
      chrome.runtime.sendMessage({ type: S.MSG.OPEN_OPTIONS, id: genId() }, function () {
        void chrome.runtime.lastError; // 后台未响应时静默，不在控制台报未处理的错误
      });
    },
    onCopyItem: function (op, btn) {
      copyText(SPECKIT.copyFormat.formatSingle(op), btn);
    },
    onCopyAll: function (btn) {
      if (lastResult && lastResult.opportunities) {
        copyText(SPECKIT.copyFormat.formatFull(lastResult), btn);
      }
    },
    onCopyNoop: function (btn) {
      if (lastResult && lastResult.reason) {
        copyText(
          SPECKIT.copyFormat.formatNoop(lastResult.reason, lastResult.pageTitle, lastResult.pageUrl),
          btn
        );
      }
    },
  });

  /* ---------- 右键菜单触发（T012，contracts/messages.md speckit-trigger-analyze） ---------- */

  chrome.runtime.onMessage.addListener(function (msg) {
    if (msg && msg.type === S.MSG.TRIGGER_ANALYZE) {
      var info = getSelectionInfo() || lastSelection;
      if (info && info.text && info.text.trim()) {
        lastSelection = info;
        startAnalysis({});
      }
    }
  });
})();
