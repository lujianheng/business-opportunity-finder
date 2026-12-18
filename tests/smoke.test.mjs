/*
 * 冒烟测试：background.js 的 extractJson / validateModelJson 纯逻辑。
 * 运行：node tests/smoke.test.mjs （仓库根）
 */
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
globalThis.self = globalThis;
globalThis.importScripts = function () {
  const base = new URL("../extension/", import.meta.url);
  for (let i = 0; i < arguments.length; i++) {
    eval(readFileSync(new URL(arguments[i], base), "utf8"));
  }
};
globalThis.chrome = {
  storage: {
    local: {
      // 006：后台以回调形式读写存储；假对象同时兼容回调与 Promise 两种用法
      get: (keys, cb) => {
        const out = {};
        if (cb) cb(out);
        return Promise.resolve(out);
      },
      set: (items, cb) => {
        if (cb) cb();
        return Promise.resolve();
      },
    },
  },
  runtime: { onMessage: { addListener: () => {} }, onInstalled: { addListener: () => {} }, openOptionsPage: () => {} },
  contextMenus: { removeAll: (cb) => cb && cb(), create: () => {}, onClicked: { addListener: () => {} } },
  tabs: { sendMessage: () => Promise.resolve() },
};

const src = readFileSync(new URL("../extension/background.js", import.meta.url), "utf8");
eval(src + "\n;globalThis.__t = { extractJson, validateModelJson };");
const { extractJson, validateModelJson } = globalThis.__t;

let failed = 0;
function check(name, fn) {
  try {
    fn();
    console.log("PASS", name);
  } catch (e) {
    failed++;
    console.log("FAIL", name, "->", e && e.message);
  }
}

function assert(cond, msg) {
  if (!cond) throw new Error(msg || "assertion failed");
}

check("direct JSON.parse path", () => {
  const obj = extractJson('{"has_opportunity": true, "reason": "", "opportunities": [{"description": "a", "rationale": "b", "monetization": "c", "audience": "d"}]}');
  const v = validateModelJson(obj);
  assert(v.status === "success");
  assert(v.opportunities.length === 1);
  assert(v.opportunities[0].description === "a");
});

check("balanced-scan extraction with prose around JSON", () => {
  const obj = extractJson('前言{"has_opportunity": false, "reason": "纯八卦"}后缀');
  const v = validateModelJson(obj);
  assert(v.status === "no_opportunity");
  assert(v.reason === "纯八卦");
});

check("balanced-scan handles escaped quotes in strings", () => {
  const obj = extractJson('x{"a": {"b\\"c": 1}, "has_opportunity": false, "reason": "r"}y');
  assert(validateModelJson(obj).status === "no_opportunity");
});

check("reject empty opportunities array on true", () => {
  let ok = false;
  try {
    validateModelJson({ has_opportunity: true, opportunities: [] });
  } catch (_) {
    ok = true;
  }
  assert(ok);
});

check("reject empty field in opportunity", () => {
  let ok = false;
  try {
    validateModelJson({ has_opportunity: true, opportunities: [{ description: "a", rationale: "", monetization: "c", audience: "d" }] });
  } catch (_) {
    ok = true;
  }
  assert(ok);
});

check("reject false without reason", () => {
  let ok = false;
  try {
    validateModelJson({ has_opportunity: false, reason: "" });
  } catch (_) {
    ok = true;
  }
  assert(ok);
});

check("reject non-JSON text", () => {
  let ok = false;
  try {
    extractJson("no json here");
  } catch (_) {
    ok = true;
  }
  assert(ok);
});

check("002: match field passthrough (string kept, non-string dropped)", () => {
  const v1 = validateModelJson({
    has_opportunity: true,
    opportunities: [{ description: "a", rationale: "b", monetization: "c", audience: "d", match: "契合用户背景" }],
  });
  assert(v1.opportunities[0].match === "契合用户背景");
  const v2 = validateModelJson({
    has_opportunity: true,
    opportunities: [{ description: "a", rationale: "b", monetization: "c", audience: "d", match: 42 }],
  });
  assert(v2.opportunities[0].match === "");
});

check("003: difficulty normalization (round, clamp, numeric string, invalid -> unknown)", () => {
  const difficultyOf = (difficulty) =>
    validateModelJson({
      has_opportunity: true,
      opportunities: [{ description: "a", rationale: "b", monetization: "c", audience: "d", difficulty }],
    }).opportunities[0].difficulty;
  assert(difficultyOf(3) === 3, "integer kept");
  assert(difficultyOf(2.6) === 3, "rounded");
  assert(difficultyOf(9) === 5, "clamped high");
  assert(difficultyOf(-1) === 0, "clamped low");
  assert(difficultyOf("4") === 4, "numeric string");
  assert(difficultyOf("abc") === null, "garbage -> unknown");
  assert(difficultyOf(undefined) === null, "missing -> unknown");
  assert(difficultyOf(true) === null, "boolean -> unknown");
});

check("003: new optional fields degrade leniently and never fail the analysis", () => {
  const result = validateModelJson({
    has_opportunity: true,
    opportunities: [
      {
        description: "a",
        rationale: "b",
        monetization: "c",
        audience: "d",
        difficulty: 2,
        difficulty_reason: "  需要供应链资源  ",
        preparations: ["  选品 ", "", 7, "找货源"],
        prerequisites: "not-an-array",
      },
    ],
  });
  assert(result.status === "success");
  const op = result.opportunities[0];
  assert(op.difficulty === 2);
  assert(op.difficulty_reason === "需要供应链资源");
  assert(op.preparations.length === 2 && op.preparations[0] === "选品" && op.preparations[1] === "找货源");
  assert(Array.isArray(op.prerequisites) && op.prerequisites.length === 0);
});

check("003: copy formats include difficulty, preparations and prerequisites", () => {
  const cf = globalThis.SPECKIT.copyFormat;
  const single = cf.formatSingle({
    description: "选品",
    rationale: "依据",
    monetization: "变现",
    audience: "人群",
    match: "",
    difficulty: 3,
    difficulty_reason: "要资金",
    preparations: ["找货源", "谈物流"],
    prerequisites: ["有执照"],
  });
  const expected = [
    "【商机】选品",
    "难度：3/5（要资金）",
    "依据：依据",
    "变现：变现",
    "人群：人群",
    "提前准备：",
    "  1. 找货源",
    "  2. 谈物流",
    "需满足的条件：",
    "  1. 有执照",
  ].join("\n");
  assert(single === expected, JSON.stringify(single));

  const legacy = cf.formatSingle({ description: "旧", rationale: "r", monetization: "m", audience: "a" });
  assert(legacy === ["【商机】旧", "难度：未知", "依据：r", "变现：m", "人群：a"].join("\n"), JSON.stringify(legacy));

  const full = cf.formatFull({
    textExcerpt: "x",
    pageTitle: "p",
    pageUrl: "u",
    triggeredAt: "2026-12-05T10:00:00",
    opportunities: [
      { description: "A", rationale: "r", monetization: "m", audience: "a", difficulty: 1, difficulty_reason: "", preparations: [], prerequisites: ["c1"] },
    ],
  });
  assert(full.indexOf("1. A\n   难度：1/5\n   依据：r") !== -1, JSON.stringify(full));
  assert(full.indexOf("   需满足的条件：\n     1. c1") !== -1, JSON.stringify(full));
  assert(full.indexOf("提前准备") === -1, "empty list section omitted");
});

check("reject more than 5 opportunities", () => {
  const ops = [];
  for (let i = 0; i < 6; i++) ops.push({ description: String(i), rationale: "r", monetization: "m", audience: "a" });
  let ok = false;
  try {
    validateModelJson({ has_opportunity: true, opportunities: ops });
  } catch (_) {
    ok = true;
  }
  assert(ok);
});

if (failed > 0) {
  console.log(failed + " test(s) FAILED");
  process.exit(1);
}
console.log("all smoke tests passed");
