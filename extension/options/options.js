/*
 * 划词商机宝 - 设置页逻辑（T006/T007）
 * 表单校验按 data-model.md Setting.baseUrl/apiKey/model；
 * 保存直接写 chrome.storage.local，以回调形式读写（006，Firefox / Safari 的 chrome.* 不保证返回 Promise）；
 * 设置写入方为 options 页，历史写入方为 background，见 research.md D8。
 */
(function () {
  "use strict";
  var S = window.SPECKIT;
  var T = S.TEXTS;
  // 构建标记：确认插件已重新加载到最新版本（控制台 + 页面底部均可见）
  console.log("[划词商机宝] options 页加载，build 2026-12-05.9");

  // 005：标题下方的关于信息——名称、版本、作者取自扩展清单（manifest.json 是唯一来源）；
  // 读不到清单时保留页面里自带的静态文字，保证作者信息始终可见
  var aboutLine = document.getElementById("about-line");
  var manifestInfo = chrome.runtime && typeof chrome.runtime.getManifest === "function" ? chrome.runtime.getManifest() : null;
  if (manifestInfo && aboutLine) {
    aboutLine.textContent = manifestInfo.name + " v" + manifestInfo.version + " · " + T.authorLabel + "：" + manifestInfo.author;
  }

  // 服务固定为 DeepSeek：接口地址与模型自动配置，用户只需填写 API 密钥
  var preset = S.PRESETS.deepseek;
  var keyLink = document.getElementById("key-link");
  var keyInput = document.getElementById("access-key");
  var keyToggle = document.getElementById("key-toggle");
  var testBtn = document.getElementById("test-btn");
  var saveBtn = document.getElementById("save-btn");
  var saveBtn2 = document.getElementById("save-btn-2");
  var statusEl = document.getElementById("status");

  // 002：个人信息——单个文本框（简历或一段自我介绍），以纯文本存储
  var profileInput = document.getElementById("profile-text");
  var profileCount = document.getElementById("profile-count");

  // 长度上限 + 字数统计
  profileInput.maxLength = S.LIMITS.PROFILE_MAX;
  profileInput.addEventListener("input", updateProfileCount);
  updateProfileCount();

  function updateProfileCount() {
    profileCount.textContent = profileInput.value.length + " / " + S.LIMITS.PROFILE_MAX;
  }

  /** 存量数据兼容：早期版本是 5 个字段的对象，打开设置页时合并成带标签的文本 */
  function profileToText(p) {
    if (typeof p === "string") return p;
    if (!p || typeof p !== "object") return "";
    return S.LEGACY_PROFILE_LABELS
      .filter(function (pair) {
        return p[pair[0]] && String(p[pair[0]]).trim() !== "";
      })
      .map(function (pair) {
        return pair[1] + "：" + String(p[pair[0]]).trim();
      })
      .join("\n");
  }

  function fillProfile(p) {
    profileInput.value = profileToText(p).slice(0, S.LIMITS.PROFILE_MAX);
    updateProfileCount();
  }

  function formProfile() {
    // 超长截断至 PROFILE_MAX（spec 002 FR-006）
    return profileInput.value.trim().slice(0, S.LIMITS.PROFILE_MAX);
  }

  /**
   * 006：以回调形式读写浏览器存储。回调形式在 Chrome / Edge / Firefox / Safari 里都可用；
   * Firefox / Safari 的 chrome.* 不保证返回 Promise。出错时 onDone 收到 null / false，不会抛异常。
   */
  function storageGet(keys, onDone) {
    try {
      chrome.storage.local.get(keys, function (items) {
        onDone(chrome.runtime && chrome.runtime.lastError ? null : items);
      });
    } catch (e) {
      onDone(null);
    }
  }

  function storageSet(items, onDone) {
    try {
      chrome.storage.local.set(items, function () {
        onDone(!(chrome.runtime && chrome.runtime.lastError));
      });
    } catch (e) {
      onDone(false);
    }
  }

  /** 把个人信息写入存储；onDone(ok) */
  function storeProfile(p, onDone) {
    var o = {};
    o[S.STORAGE_KEYS.PROFILE] = p;
    storageSet(o, onDone);
  }

  function genId() {
    return Date.now() + "-" + Math.random().toString(36).slice(2, 8);
  }

  /** 结果横幅：非空消息以彩色横幅显示（ok=绿/err=红），空消息隐藏（测试/保存结果必须醒目可见） */
  function setStatus(msg, kind) {
    if (!statusEl) {
      console.error("[划词商机宝] #status 元素缺失，无法显示结果：", msg);
      return;
    }
    if (!msg) {
      if (!kind) {
        // 不带结果类型 = 清空横幅
        statusEl.className = "";
        statusEl.textContent = "";
        return;
      }
      // 带了结果类型却没有文字：属于文案缺失，显示兜底文案而不是静默隐藏
      console.error("[划词商机宝] 结果文案缺失（kind=" + kind + "），已显示兜底文案");
      msg = kind === "err" ? T.statusFallbackErr : T.statusFallbackOk;
    }
    statusEl.textContent = msg;
    statusEl.className = kind === "err" ? "err" : "ok";
  }

  function formSettings() {
    // 地址与模型固定为 DeepSeek 官方配置（产品决策：仅支持 DeepSeek）
    return {
      baseUrl: preset.baseUrl,
      model: preset.model,
      apiKey: keyInput.value.trim(),
    };
  }

  /** 返回错误文案；通过则返回 null */
  function validate(s) {
    if (!s.apiKey) return T.hintAccessRequired;
    return null;
  }

  // 密钥获取直达链接（DeepSeek 官方）
  keyLink.href = preset.keyUrl;
  keyLink.style.display = "inline";

  // 载入配置与画像；历史遗留的非 DeepSeek 地址/模型自动校正为官方配置（保留已填密钥）
  storageGet([S.STORAGE_KEYS.SETTINGS, S.STORAGE_KEYS.PROFILE], function (r) {
    var s = r ? r[S.STORAGE_KEYS.SETTINGS] : undefined;
    fillProfile(r ? r[S.STORAGE_KEYS.PROFILE] : undefined);
    if (!r) {
      setStatus(T.loadFailed, "err");
      return;
    }
    if (s) {
      if (s.baseUrl !== preset.baseUrl || s.model !== preset.model) {
        var o = {};
        o[S.STORAGE_KEYS.SETTINGS] = { baseUrl: preset.baseUrl, model: preset.model, apiKey: s.apiKey || "" };
        storageSet(o, function () {});
      }
      keyInput.value = s.apiKey || "";
    }
  });

  // 004：设置页内查看分析历史（与工具栏弹窗共用同一套视图，见 lib/history-view.js）
  S.historyView.mount({
    list: document.getElementById("history-list"),
    empty: document.getElementById("history-empty"),
    clear: document.getElementById("history-clear"),
  });

  // 密钥可见性切换：默认隐藏（password），点"显示"看明文（spec 用户要求）
  keyToggle.addEventListener("click", function () {
    var showing = keyInput.type === "text";
    keyInput.type = showing ? "password" : "text";
    keyToggle.textContent = showing ? "显示" : "隐藏";
  });

  /** 保存：连接设置与个人信息一并写入本机（spec 002 FR-001/FR-002）；页面上下两个保存按钮共用 */
  function save() {
    var s = formSettings();
    var err = validate(s);
    if (err) {
      setStatus(T.savedFailed + err, "err");
      return;
    }
    var o = {};
    o[S.STORAGE_KEYS.SETTINGS] = s;
    storageSet(o, function (settingsOk) {
      if (!settingsOk) {
        setStatus(T.savedFailed + T.storageWriteFailed, "err");
        return;
      }
      storeProfile(formProfile(), function (profileOk) {
        setStatus(profileOk ? T.saved : T.savedFailed + T.storageWriteFailed, profileOk ? "ok" : "err");
      });
    });
  }
  saveBtn.addEventListener("click", save);
  saveBtn2.addEventListener("click", save);

  testBtn.addEventListener("click", function () {
    try {
      var s = formSettings();
      var err = validate(s);
      if (err) {
        setStatus(err, "err");
        return;
      }
      testBtn.disabled = true;
      testBtn.textContent = T.testing;
      setStatus("");
      // 看门狗：后台 20s 无响应则恢复按钮并给出诊断提示，避免静默卡死
      var watchdog = setTimeout(function () {
        testBtn.disabled = false;
        testBtn.textContent = T.testConnection;
        setStatus(T.backgroundNoResponse, "err");
      }, 20000);
      console.log("[划词商机宝] 测试连接：请求已发送");
      chrome.runtime.sendMessage(
        { type: S.MSG.TEST_CONNECTION, id: genId(), settings: s },
        function (resp) {
          console.log("[划词商机宝] 测试连接：收到响应", resp);
          clearTimeout(watchdog);
          testBtn.disabled = false;
          testBtn.textContent = T.testConnection;
          if (chrome.runtime.lastError) {
            console.error("[划词商机宝] sendMessage lastError:", chrome.runtime.lastError.message);
            setStatus("扩展通信失败：请重新加载插件后重试。", "err");
            return;
          }
          if (!resp) {
            setStatus(T.loadFailed, "err");
            return;
          }
          setStatus(resp.message, resp.ok ? "ok" : "err");
        }
      );
    } catch (e) {
      testBtn.disabled = false;
      testBtn.textContent = T.testConnection;
      console.error("[划词商机宝] 测试连接异常:", e);
      setStatus("页面异常：" + (e && e.message ? e.message : "未知"), "err");
    }
  });
})();
