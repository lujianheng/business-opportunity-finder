/*
 * 划词商机宝 - 历史面板（T018/T019；004 起改用共享视图 lib/history-view.js）
 * 契约：contracts/messages.md（speckit-get-history / speckit-clear-history）
 */
(function () {
  "use strict";
  var S = window.SPECKIT;

  // 历史列表、空状态与清除按钮由共享视图接管（设置页用的是同一套）
  S.historyView.mount({
    list: document.getElementById("list"),
    empty: document.getElementById("empty"),
    clear: document.getElementById("clear-btn"),
  });

  document.getElementById("settings-link").addEventListener("click", function (e) {
    e.preventDefault();
    chrome.runtime.openOptionsPage();
  });
})();
