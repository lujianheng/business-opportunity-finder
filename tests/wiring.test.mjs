/*
 * 静态接线测试：防止"引用了不存在的东西"这类静默缺陷。
 *  1) 源码引用的 SPECKIT 常量键（TEXTS / MSG / LIMITS / STORAGE_KEYS / PRESETS）必须在 constants.js 中定义
 *  2) 每个脚本用到的能力，必须由其所属入口在它之前加载的脚本提供
 *     （入口 = HTML 的 <script src>、manifest 的 content_scripts、后台的 importScripts、
 *       以及事件页所用的 manifest background.scripts）
 *  3) 不存在未被任何入口加载的孤儿脚本
 * 运行：node tests/wiring.test.mjs （仓库根）
 */
import { readFileSync, readdirSync, statSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("../extension/", import.meta.url));
const ROOT_FWD = ROOT.split("\\").join("/");
const rel = (p) => p.split("\\").join("/").replace(ROOT_FWD, "");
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

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const p = dir + name;
    if (statSync(p).isDirectory()) walk(p + "/", out);
    else if (name.endsWith(".js")) out.push(p);
  }
  return out;
}

const scripts = walk(ROOT).map(rel);
const source = Object.fromEntries(scripts.map((f) => [f, read(f)]));

/* ---------- 1. 常量键引用 ---------- */

globalThis.self = globalThis;
eval(read("lib/constants.js"));
const SPECKIT = globalThis.SPECKIT;

const NAMESPACES = ["TEXTS", "MSG", "LIMITS", "STORAGE_KEYS", "PRESETS"];

function referencedKeys(src) {
  const refs = [];
  const qualified = new RegExp("\\b(?:S|SPECKIT)\\.(" + NAMESPACES.join("|") + ")\\.([A-Za-z_]+)", "g");
  let m;
  while ((m = qualified.exec(src))) refs.push([m[1], m[2]]);
  const alias = /\bT\.([A-Za-z_]+)/g; // T 是 S.TEXTS 的别名
  while ((m = alias.exec(src))) refs.push(["TEXTS", m[1]]);
  return refs;
}

const missing = [];
for (const f of scripts) {
  for (const [ns, key] of referencedKeys(source[f])) {
    const bucket = SPECKIT[ns];
    if (!bucket || bucket[key] === undefined) missing.push(ns + "." + key + " (" + f + ")");
  }
}
check("referenced constant keys are all defined", missing.length === 0, missing.join("; "));

/* ---------- 2. 入口接线 ---------- */

function scriptSrcs(html) {
  const out = [];
  const re = /<script\s+[^>]*src="([^"]+)"/g;
  let m;
  while ((m = re.exec(html))) out.push(m[1]);
  return out;
}

/** 相对路径归一化（"options/" + "../lib/x.js" → "lib/x.js"） */
function normalize(baseDir, p) {
  const out = [];
  for (const seg of (baseDir + p).split("/")) {
    if (seg === "..") out.pop();
    else if (seg !== "" && seg !== ".") out.push(seg);
  }
  return out.join("/");
}

function pageEntry(htmlPath) {
  const dir = htmlPath.includes("/") ? htmlPath.slice(0, htmlPath.lastIndexOf("/") + 1) : "";
  return { name: htmlPath, scripts: scriptSrcs(read(htmlPath)).map((s) => normalize(dir, s)) };
}

const manifest = JSON.parse(read("manifest.json"));
const background = manifest.background.service_worker;
const imported = [...read(background).matchAll(/importScripts\(([^)]*)\)/g)].flatMap((m) =>
  [...m[1].matchAll(/["']([^"']+)["']/g)].map((x) => x[1])
);

const entries = [
  pageEntry("options/options.html"),
  pageEntry("popup/popup.html"),
  ...manifest.content_scripts.map((cs, i) => ({ name: "manifest content_scripts[" + i + "]", scripts: cs.js.slice() })),
  // 后台有两种运行方式（006）：Service Worker 用 importScripts 加载公共库；事件页按清单 background.scripts 的顺序加载
  { name: background + " (service worker, importScripts)", scripts: [...imported, background] },
  { name: background + " (event page, background.scripts)", scripts: (manifest.background.scripts || []).slice() },
];

const eventPage = (manifest.background.scripts || []).slice();
check(
  "the event page loads the same background file, after exactly the libraries the service worker imports",
  eventPage.length === imported.length + 1 && eventPage[eventPage.length - 1] === background && eventPage.slice(0, -1).join("|") === imported.join("|"),
  "background.scripts=" + eventPage.join(",") + " importScripts=" + imported.join(",")
);

/** 能力 → 提供它的脚本（正则用于判断某脚本是否用到了该能力） */
const PROVIDERS = [
  {
    file: "lib/constants.js",
    provides: "SPECKIT constants",
    re: /\b(?:S|SPECKIT)\.(?:TEXTS|MSG|LIMITS|STORAGE_KEYS|PRESETS)\b|\bT\.[A-Za-z_]/,
  },
  { file: "lib/copy-format.js", provides: "S.copyFormat", re: /\b(?:S|SPECKIT)\.copyFormat\b/ },
  { file: "lib/history-view.js", provides: "SPECKIT.historyView", re: /\b(?:S|SPECKIT)\.historyView\b/ },
  { file: "content/overlay.js", provides: "window.SpeckitOverlay", re: /\bSpeckitOverlay\b/ },
];

const absent = [];
const misordered = [];
for (const entry of entries) {
  for (const s of entry.scripts) {
    if (!existsSync(ROOT + s)) absent.push(entry.name + " -> " + s);
  }
  for (let i = 0; i < entry.scripts.length; i++) {
    const file = entry.scripts[i];
    const src = source[file];
    if (src === undefined) continue;
    for (const p of PROVIDERS) {
      if (p.file === file || !p.re.test(src)) continue;
      const at = entry.scripts.indexOf(p.file);
      if (at === -1 || at > i) {
        misordered.push(entry.name + ": " + file + " uses " + p.provides + " but " + p.file + " is not loaded before it");
      }
    }
  }
}
check("all scripts listed by entries exist on disk", absent.length === 0, absent.join("; "));
check("every script's dependencies are loaded before it", misordered.length === 0, misordered.join("; "));

/* ---------- 3. 孤儿脚本 ---------- */

const loaded = new Set(entries.flatMap((e) => e.scripts));
const orphans = scripts.filter((f) => !loaded.has(f));
check("no orphan scripts (every .js is loaded by an entry)", orphans.length === 0, orphans.join(", "));

if (failed > 0) {
  console.log(failed + " wiring check(s) FAILED");
  process.exit(1);
}
console.log("all wiring tests passed");
