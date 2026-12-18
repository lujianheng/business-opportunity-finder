/*
 * 划词商机宝 - 发布前检查
 * 扩展的源码就放在仓库根目录（下载后可以直接"加载已解压的扩展程序"），仓库里同时还放着测试、规格文档和工具。
 * 所以"哪些文件属于扩展"必须显式列出来——RELEASE_FILES 既是打包时的文件清单，也是这里逐项核对的依据。
 * 检查内容：
 *   1) 必需的说明文件齐全；允许清单里的每个文件都存在，并且是普通文件
 *   2) manifest.json 可解析、字段齐全；package.json 的版本与它一致
 *   3) 清单、页面、后台脚本引用到的本地文件都存在，并且都在允许清单里；清单里的脚本、样式、页面都被引用到
 *   4) 每个脚本都能通过 node --check
 *   5) 将要公开的文件里没有疑似密钥的内容
 * 用法（仓库根目录）：npm run check    或    node scripts/check-release.mjs [--print-files]
 *   --print-files：检查通过后按行打印允许清单（打包脚本使用）
 */
import { readFileSync, existsSync, lstatSync } from "node:fs";
import { join, dirname, resolve, posix } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";

const TOOL_PATH = fileURLToPath(import.meta.url);
export const ROOT = resolve(TOOL_PATH, "..", "..");

/** 允许进入安装包（也就是会被浏览器加载）的全部文件。新增文件时必须在这里登记，否则检查不通过 */
export const RELEASE_FILES = [
  "manifest.json",
  "background.js",
  "icons/icon16.png",
  "icons/icon32.png",
  "icons/icon48.png",
  "icons/icon128.png",
  "lib/constants.js",
  "lib/copy-format.js",
  "lib/history-view.js",
  "lib/history.css",
  "content/overlay.js",
  "content/content.js",
  "options/options.html",
  "options/options.js",
  "popup/popup.html",
  "popup/popup.css",
  "popup/popup.js",
];

/** 仓库根目录必须有的说明与配置文件（它们不进安装包，但会随仓库一起公开） */
export const REQUIRED_PUBLIC_FILES = ["README.md", "PRIVACY.md", "SECURITY.md", "LICENSE", "package.json"];

/** 扩展清单直接引用到的文件：后台脚本（两种写法）、弹窗页、设置页、图标、内容脚本 */
export function manifestRefs(manifest) {
  const background = manifest.background || {};
  const refs = [background.service_worker, background.page, manifest.action && manifest.action.default_popup, manifest.options_ui && manifest.options_ui.page];
  refs.push(...(background.scripts || []));
  for (const icon of Object.values(manifest.icons || {})) refs.push(icon);
  for (const icon of Object.values((manifest.action && manifest.action.default_icon) || {})) refs.push(icon);
  for (const entry of manifest.content_scripts || []) {
    refs.push(...(entry.js || []));
    refs.push(...(entry.css || []));
  }
  return refs.filter(Boolean);
}

/** 把"相对于某个文件的引用"换算成相对于仓库根目录的路径 */
function resolveRef(fromFile, ref) {
  return posix.normalize(posix.join(dirname(fromFile), ref));
}

const isLocalRef = (value) => typeof value === "string" && value !== "" && !/^(?:[a-z][a-z0-9+.-]*:|#|\/\/)/i.test(value);

/** 页面（HTML）里引用的本地脚本与样式 */
export function pageRefs(html, file) {
  const refs = [];
  for (const m of html.matchAll(/<(?:script|link)\s+[^>]*?(?:src|href)\s*=\s*["']([^"']+)["']/g)) {
    if (isLocalRef(m[1])) refs.push(resolveRef(file, m[1]));
  }
  return refs;
}

/** 脚本里用 importScripts() 加载的本地文件 */
export function scriptRefs(source, file) {
  const refs = [];
  for (const m of source.matchAll(/\bimportScripts\s*\(\s*([^)]*)\)/g)) {
    for (const s of m[1].matchAll(/["']([^"']+)["']/g)) {
      if (isLocalRef(s[1])) refs.push(resolveRef(file, s[1]));
    }
  }
  return refs;
}

/** 扩展引用到的全部本地文件（去重、排序）：清单 + 页面 + importScripts */
export function collectReferences(root = ROOT) {
  const manifest = readManifest(root);
  const refs = new Set(manifestRefs(manifest));
  for (const file of RELEASE_FILES) {
    const full = join(root, file);
    if (!existsSync(full)) continue;
    if (file.endsWith(".html")) {
      for (const ref of pageRefs(readFileSync(full, "utf8"), file)) refs.add(ref);
    } else if (file.endsWith(".js")) {
      for (const ref of scriptRefs(readFileSync(full, "utf8"), file)) refs.add(ref);
    }
  }
  return [...refs].sort();
}

export function readManifest(root = ROOT) {
  return JSON.parse(readFileSync(join(root, "manifest.json"), "utf8"));
}

/** 第 1–4 项检查；返回 { problems, files, referenced }，不抛异常 */
export function checkRelease(root = ROOT) {
  const problems = [];
  const files = RELEASE_FILES.slice();
  for (const file of [...RELEASE_FILES, ...REQUIRED_PUBLIC_FILES]) {
    const full = join(root, file);
    if (!existsSync(full)) {
      problems.push("缺少文件：" + file);
      continue;
    }
    const stat = lstatSync(full);
    if (!stat.isFile()) problems.push("不是普通文件：" + file);
    else if (stat.isSymbolicLink()) problems.push("不应是符号链接：" + file);
  }
  if (problems.length) return { problems, files, referenced: [] };

  let manifest;
  let pkg = null;
  try {
    manifest = readManifest(root);
  } catch (e) {
    return { problems: problems.concat("manifest.json 不是合法的 JSON：" + e.message), files, referenced: [] };
  }
  try {
    pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
  } catch (e) {
    problems.push("package.json 不是合法的 JSON：" + e.message);
  }
  if (manifest.manifest_version !== 3) problems.push("manifest.json 必须声明 manifest_version 为 3");
  for (const field of ["name", "version", "description"]) {
    if (typeof manifest[field] !== "string" || manifest[field].trim() === "") problems.push("manifest.json 缺少 " + field);
  }
  if (typeof manifest.version === "string" && !/^\d+\.\d+\.\d+$/.test(manifest.version)) {
    problems.push("manifest.json 的版本号必须是三段数字：" + manifest.version);
  }
  if (pkg) {
    if (pkg.version !== manifest.version) {
      problems.push("package.json 的版本（" + pkg.version + "）与 manifest.json（" + manifest.version + "）不一致");
    }
    for (const name of ["test", "check", "package"]) {
      if (!pkg.scripts || typeof pkg.scripts[name] !== "string") problems.push("package.json 缺少 scripts." + name);
    }
  }

  const referenced = collectReferences(root);
  for (const ref of referenced) {
    if (posix.isAbsolute(ref) || ref === ".." || ref.startsWith("../")) problems.push("引用了仓库之外的路径：" + ref);
    else if (!existsSync(join(root, ref))) problems.push("引用的文件不存在：" + ref);
    else if (!RELEASE_FILES.includes(ref)) problems.push("引用的文件不在允许清单里：" + ref);
  }
  for (const file of RELEASE_FILES) {
    if (/\.(?:js|css|html)$/.test(file) && !referenced.includes(file)) problems.push("允许清单里的文件没有被任何入口引用：" + file);
  }

  for (const file of RELEASE_FILES) {
    if (!file.endsWith(".js")) continue;
    const result = spawnSync(process.execPath, ["--check", join(root, file)], { encoding: "utf8" });
    if (result.status !== 0) {
      const reason = result.stderr ? result.stderr.trim().split("\n").pop() : "";
      problems.push("脚本语法错误：" + file + (reason ? "（" + reason + "）" : ""));
    }
  }

  const gitignore = join(root, ".gitignore");
  if (!existsSync(gitignore) || !/^release\/$/m.test(readFileSync(gitignore, "utf8"))) {
    problems.push(".gitignore 里没有 release/（本地生成的安装包不应提交）");
  }
  return { problems, files, referenced };
}

/** 疑似密钥的特征。只认形状，不放过任何一处；命中后由人来判断 */
const SECRET_PATTERNS = [
  ["私钥内容", /-----BEGIN (?:[A-Z0-9 ]+ )?PRIVATE KEY-----/],
  ["服务商 API 密钥（sk- 开头）", /\bsk-[A-Za-z0-9]{20,}\b/],
  ["GitHub 令牌", /\b(?:gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,})\b/],
  ["AWS 访问密钥", /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/],
  ["Google API 密钥", /\bAIza[0-9A-Za-z_-]{30,}\b/],
  ["直接写死的凭据", /\b(?:api[_-]?key|secret|access[_-]?token|auth[_-]?token|password)\b\s*[:=]\s*["'][^"'\s]{16,}["']/i],
];

/** 一段文字里疑似密钥的位置：[{ label, line }] */
export function findSecrets(text) {
  const hits = [];
  String(text)
    .split("\n")
    .forEach((line, i) => {
      for (const [label, pattern] of SECRET_PATTERNS) {
        if (pattern.test(line)) {
          hits.push({ label, line: i + 1 });
          break;
        }
      }
    });
  return hits;
}

/** 将要公开的文件：以 git 的视角列出（已跟踪 + 未跟踪但未被忽略）；不在 git 仓库里时只看允许清单与必需文件 */
export function publicFiles(root = ROOT) {
  const result = spawnSync("git", ["ls-files", "-co", "--exclude-standard", "-z"], { cwd: root, encoding: "utf8" });
  if (result.status !== 0 || !result.stdout) return [...RELEASE_FILES, ...REQUIRED_PUBLIC_FILES];
  return result.stdout
    .split("\0")
    .filter(Boolean)
    .map((p) => p.split("\\").join("/"));
}

const isTextFile = (file) => /\.(?:js|mjs|json|html|css|md|txt|yml|yaml|sh|ps1)$/i.test(file) || file === "LICENSE";

/** 第 5 项检查：逐个文件查找疑似密钥 */
export function scanForSecrets(files, root = ROOT) {
  const problems = [];
  for (const file of files) {
    if (!isTextFile(file)) continue;
    const full = join(root, file);
    if (!existsSync(full)) continue;
    for (const hit of findSecrets(readFileSync(full, "utf8"))) {
      problems.push("疑似密钥（" + hit.label + "）：" + file + " 第 " + hit.line + " 行");
    }
  }
  return problems;
}

/** 命令行入口：返回退出码（0 通过，1 有问题， 2 用法错误） */
export function releaseCheckMain(argv = process.argv.slice(2)) {
  const printFiles = argv.includes("--print-files");
  if (argv.some((a) => a !== "--print-files")) {
    console.error("用法：node scripts/check-release.mjs [--print-files]");
    return 2;
  }
  let result;
  try {
    result = checkRelease();
  } catch (e) {
    console.error("发布检查失败：" + (e && e.message ? e.message : e));
    return 1;
  }
  const problems = result.problems.concat(result.problems.length ? [] : scanForSecrets(publicFiles()));
  if (problems.length) {
    for (const problem of problems) console.error("发布检查未通过：" + problem);
    console.error("共 " + problems.length + " 个问题");
    return 1;
  }
  console.log(
    "发布检查通过：允许清单 " + RELEASE_FILES.length + " 个文件，引用 " + result.referenced.length + " 个本地文件，未发现疑似密钥"
  );
  if (printFiles) console.log(RELEASE_FILES.join("\n"));
  return 0;
}

if (process.argv[1] && resolve(process.argv[1]).toLowerCase() === resolve(TOOL_PATH).toLowerCase()) {
  process.exit(releaseCheckMain());
}
