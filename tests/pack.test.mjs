/*
 * 打包与发布检查测试（005 / 仓库整理）：加载真实的 scripts/check-release.mjs 与 scripts/package-extension.mjs，
 * 全部在内存里验证，不向磁盘写任何文件：
 *  1) 扩展清单：名称、作者与版本；2) 文件清单：允许清单覆盖引用到的每个文件，且不含仓库里的非扩展文件；
 *  3) ZIP 写入后能读回并逐条校验；4) CRX3：签名可验证、扩展 ID 只由私钥决定、篡改可检出；
 *  5) 发布检查、密钥扫描、安装说明与根目录文档。运行：node tests/pack.test.mjs （仓库根）
 */
import { readFileSync, existsSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { generateKeyPairSync, createPublicKey, createPrivateKey, sign, constants, createHash } from "node:crypto";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const { RELEASE_FILES, REQUIRED_PUBLIC_FILES, manifestRefs, collectReferences, checkRelease, findSecrets, scanForSecrets, pageRefs, scriptRefs } =
  await import(pathToFileURL(join(ROOT, "scripts", "check-release.mjs")).href);
const { releaseFiles, buildZip, readZip, buildCrx3, inspectCrx3, extensionId, installGuide, signedMessage, crx3Assemble } = await import(
  pathToFileURL(join(ROOT, "scripts", "package-extension.mjs")).href
);

let failed = 0;
function check(name, cond, extra) {
  if (cond) {
    console.log("PASS", name);
  } else {
    failed++;
    console.log("FAIL", name, extra ? "-> " + extra : "");
  }
}
const throws = (fn) => {
  try {
    fn();
    return false;
  } catch (e) {
    return true;
  }
};

const NAME = "划词商机宝";
const manifest = JSON.parse(readFileSync(join(ROOT, "manifest.json"), "utf8"));
const BASE = NAME + "-" + manifest.version;

/* ---------- 1. 扩展清单与 package.json ---------- */

check(
  "manifest: the extension is named 划词商机宝, authored by Leo, with a semantic version",
  manifest.name === NAME && manifest.author === "Leo" && /^\d+\.\d+\.\d+$/.test(manifest.version) && manifest.manifest_version === 3,
  JSON.stringify({ name: manifest.name, author: manifest.author, version: manifest.version })
);
check("manifest: the toolbar tooltip shows the same name", manifest.action.default_title === NAME, manifest.action.default_title);
const pkg = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8"));
check(
  "package.json: same name and version as the manifest, MIT, private, and the three commands the README documents",
  pkg.name === "business-opportunity-finder" &&
    pkg.version === manifest.version &&
    pkg.license === "MIT" &&
    pkg.private === true &&
    ["test", "check", "package"].every((s) => typeof pkg.scripts[s] === "string" && /^node (tests|scripts)\//.test(pkg.scripts[s])),
  JSON.stringify({ name: pkg.name, version: pkg.version, license: pkg.license })
);

/* ---------- 2. 文件清单（允许清单 = 安装包的内容） ---------- */

const files = releaseFiles();
const paths = files.map((f) => f.path);
check(
  "the allowlist is the package: manifest.json first, grouped by role, no duplicates",
  paths[0] === "manifest.json" && new Set(paths).size === paths.length && JSON.stringify(paths) === JSON.stringify(RELEASE_FILES),
  paths.join(",")
);
check(
  "the manifest sits at the repository root, so the downloaded project folder can be loaded as it is",
  existsSync(join(ROOT, "manifest.json")) && !existsSync(join(ROOT, "extension", "manifest.json"))
);
const referenced = collectReferences(ROOT);
const missing = referenced.filter((r) => paths.indexOf(r) === -1);
check("package contains every local file the manifest, the pages and the background scripts reference", missing.length === 0, missing.join(", "));
check(
  "every script, stylesheet and page in the package is reached from some entry point (nothing stray)",
  files.filter((f) => /\.(js|css|html)$/.test(f.path)).every((f) => referenced.includes(f.path)),
  files.map((f) => f.path).join(",")
);
check(
  "package contains nothing that is not the extension: no dot entries, no tests / specs / scripts / release files, no keys",
  paths.every((p) => p.split("/").every((seg) => !seg.startsWith(".")) && !/^(?:tests|specs|scripts|release)\//.test(p) && !/\.pem$|\.tmp$/.test(p)),
  paths.join(",")
);
check("package contains the shared history view and its stylesheet", ["lib/history-view.js", "lib/history.css"].every((p) => paths.indexOf(p) !== -1));
check(
  "the four icons live in icons/ exactly where the manifest points",
  ["16", "32", "48", "128"].every((size) => paths.indexOf("icons/icon" + size + ".png") !== -1 && manifest.icons[size] === "icons/icon" + size + ".png"),
  JSON.stringify(manifest.icons)
);

const oldName = files.filter((f) => /\.(js|html|css|json)$/.test(f.path) && f.data.toString("utf8").includes("划词商机发现")).map((f) => f.path);
check("no packaged file still carries the old name", oldName.length === 0, oldName.join(", "));
check(
  "settings page shows the author right under the title without scrolling (static fallback in the HTML)",
  /<h1>设置 - 划词商机宝<\/h1>\s*<p class="byline" id="about-line">[^<]*作者：Leo/.test(readFileSync(join(ROOT, "options", "options.html"), "utf8"))
);

/* ---------- 3. ZIP ---------- */

const DOS = { time: 0, date: 0x5d85 };
const zip = buildZip(files, DOS);
const entries = readZip(zip);
check(
  "zip: every entry reads back with a matching CRC, same order and sizes",
  entries.map((e) => e.path).join("|") === paths.join("|") && entries.every((e, i) => e.size === files[i].data.length)
);
check("zip: two builds of the same files are byte-identical", buildZip(files, DOS).equals(zip));
check(
  "zip: the end-of-central-directory record is well formed",
  zip.readUInt32LE(zip.length - 22) === 0x06054b50 && zip.readUInt16LE(zip.length - 12) === files.length && zip.readUInt16LE(zip.length - 2) === 0
);
const nowDate = buildZip(files).readUInt16LE(12);
check("zip: timestamps use a valid DOS date (month 1–12, day ≥ 1)", ((nowDate >> 5) & 0x0f) >= 1 && ((nowDate >> 5) & 0x0f) <= 12 && (nowDate & 0x1f) >= 1, "date field = " + nowDate);
check("zip: a corrupted archive is rejected when read back", throws(() => readZip(Buffer.from(zip.slice(0, zip.length - 1)))));

/* ---------- 4. CRX3 ---------- */

const keyA = generateKeyPairSync("rsa", { modulusLength: 2048 }).privateKey;
const keyB = generateKeyPairSync("rsa", { modulusLength: 2048 }).privateKey;
const crx = buildCrx3(zip, keyA);
const info = inspectCrx3(crx);
check("crx: starts with the Cr24 magic and version 3, header length consistent", crx.subarray(0, 4).toString("ascii") === "Cr24" && crx.readUInt32LE(4) === 3 && 12 + crx.readUInt32LE(8) + zip.length === crx.length);
check(
  "crx: the embedded signature verifies with the embedded public key, the header declares the same id, and no ZIP end-record token hides in the header",
  info.valid && info.idMatches && info.declaredId === info.id && !info.headerHasEocdToken
);
check("crx: the payload is exactly the zip", info.zip.equals(zip));
const spkiA = createPublicKey(keyA).export({ type: "spki", format: "der" });
const spkiB = createPublicKey(keyB).export({ type: "spki", format: "der" });
check("crx: the extension id is 32 letters a–p derived from the public key", /^[a-p]{32}$/.test(info.id) && info.id === extensionId(spkiA));
check(
  "crx: the id depends only on the key — same key gives the same id, another key gives another id",
  inspectCrx3(buildCrx3(zip, keyA)).id === info.id && inspectCrx3(buildCrx3(zip, keyB)).id !== info.id
);
check("crx: a key saved as PEM and loaded again gives the same id", inspectCrx3(buildCrx3(zip, createPrivateKey(keyA.export({ type: "pkcs8", format: "pem" })))).id === info.id);
check("crx: rebuilding with the same key is byte-identical", buildCrx3(zip, keyA).equals(crx));
const tamperedPayload = Buffer.from(crx);
tamperedPayload[tamperedPayload.length - 1] ^= 0x01;
const tamperedSignature = Buffer.from(crx);
tamperedSignature[16 + 40] ^= 0xff;
check(
  "crx: a modified package fails verification (payload changed / signature changed)",
  inspectCrx3(tamperedPayload).valid === false && inspectCrx3(tamperedSignature).valid === false
);
check("crx: something that is not a CRX3 file is rejected", throws(() => inspectCrx3(zip)) && throws(() => inspectCrx3(Buffer.alloc(30))));

/* ---------- 4b. 签名覆盖的内容：与 Chromium crx_verifier.cc 逐条对齐（回归：首版只签了 ZIP，被 Edge 判为 CRX_SIGNATURE_VERIFICATION_FAILED） ---------- */

const CONTEXT = Buffer.from("CRX3 SignedData\0", "ascii");
const PKCS1 = { key: keyA, padding: constants.RSA_PKCS1_PADDING };
/** 测试用的 protobuf 长度前缀字段编码（与工具里的同构，独立写一遍） */
function field(number, payload) {
  const num = (v) => {
    const out = [];
    while (v > 0x7f) {
      out.push((v & 0x7f) | 0x80);
      v >>>= 7;
    }
    out.push(v);
    return Buffer.from(out);
  };
  return Buffer.concat([num((number << 3) | 2), num(payload.length), payload]);
}
const signedDataFor = (spki) => field(1, createHash("sha256").update(spki).digest().subarray(0, 16));
/** 头部里各字段的值在 CRX 文件中的起始偏移：{ 字段号: 偏移 } */
function headerValueOffsets(buf) {
  const end = 12 + buf.readUInt32LE(8);
  const out = {};
  let i = 12;
  const rv = () => {
    let v = 0;
    let s = 0;
    let b;
    do {
      b = buf[i++];
      v += (b & 0x7f) * 2 ** s;
      s += 7;
    } while (b & 0x80);
    return v;
  };
  while (i < end) {
    const tag = rv();
    const len = rv();
    out[tag >> 3] = i;
    i += len;
  }
  return out;
}
const sd = signedDataFor(spkiA);

check(
  "signature scope: a package signed over the ZIP alone is rejected (that was the bug)",
  inspectCrx3(crx3Assemble(zip, { publicKey: spkiA, signedData: sd, signature: sign("sha256", zip, PKCS1) })).valid === false
);
check(
  'signature scope: the accepted bytes are exactly "CRX3 SignedData\\0" + 4-byte length + signed data + archive',
  (() => {
    const expected = Buffer.concat([CONTEXT, Buffer.from([sd.length, 0, 0, 0]), sd, zip]);
    const assembled = crx3Assemble(zip, { publicKey: spkiA, signedData: sd, signature: sign("sha256", expected, PKCS1) });
    return signedMessage(sd, zip).equals(expected) && inspectCrx3(assembled).valid === true;
  })()
);
check(
  "signature scope: the length is little-endian and part of the signature (300-byte signed data; the big-endian variant fails)",
  (() => {
    const long = Buffer.concat([sd, Buffer.alloc(300 - sd.length, 0)]);
    const good = inspectCrx3(crx3Assemble(zip, { publicKey: spkiA, signedData: long, signature: sign("sha256", signedMessage(long, zip), PKCS1) }));
    const bigEndian = Buffer.concat([CONTEXT, Buffer.from([0, 0, 1, 0x2c]), long, zip]);
    const bad = inspectCrx3(crx3Assemble(zip, { publicKey: spkiA, signedData: long, signature: sign("sha256", bigEndian, PKCS1) }));
    return signedMessage(long, zip).subarray(16, 20).equals(Buffer.from([0x2c, 0x01, 0, 0])) && good.valid && good.idMatches && bad.valid === false;
  })()
);
check(
  "signature scope: altering the signed data (the declared id) invalidates the signature",
  (() => {
    const t = Buffer.from(crx);
    t[headerValueOffsets(t)[10000] + 2] ^= 0x01; // signed_header_data → tag + 长度 → crx_id 的第一个字节
    const r = inspectCrx3(t);
    return r.valid === false && r.idMatches === false;
  })()
);
check(
  "signature scope: a header declaring an id that does not belong to the signing key is reported as a mismatch",
  (() => {
    const other = signedDataFor(spkiB);
    const r = inspectCrx3(crx3Assemble(zip, { publicKey: spkiA, signedData: other, signature: sign("sha256", signedMessage(other, zip), PKCS1) }));
    return r.valid === true && r.idMatches === false;
  })()
);
check(
  "signature scope: a ZIP end-record token inside the header is flagged (Chromium rejects such headers)",
  (() => {
    const sig = sign("sha256", signedMessage(sd, zip), PKCS1);
    const r = inspectCrx3(crx3Assemble(zip, { publicKey: spkiA, signedData: sd, signature: Buffer.concat([Buffer.from([0x50, 0x4b, 0x05, 0x06]), sig.subarray(4)]) }));
    return r.headerHasEocdToken === true && r.valid === false;
  })()
);

/* ---------- 5. 发布检查、密钥扫描、安装说明与根目录文档 ---------- */

const release = checkRelease(ROOT);
check("release check passes on the repository as it is", release.problems.length === 0, release.problems.join(" | "));
check(
  "reference helpers: page and importScripts references are resolved relative to their own file, remote links skipped",
  JSON.stringify(
    pageRefs(
      '<link rel="stylesheet" href="../lib/history.css"><script src="popup.js"></script><a href="https://example.com/x">x</a><script src="#nope"></script>',
      "popup/popup.html"
    )
  ) === JSON.stringify(["lib/history.css", "popup/popup.js"]) &&
    JSON.stringify(scriptRefs('importScripts("lib/constants.js", "lib/copy-format.js");', "background.js")) ===
      JSON.stringify(["lib/constants.js", "lib/copy-format.js"])
);
check("manifestRefs: the event-page scripts (background.scripts) are reported like every other referenced file", (() => {
  const fake = { background: { service_worker: "background.js", scripts: ["lib/not-there.js", "background.js"] } };
  return manifestRefs(fake).includes("lib/not-there.js") && manifestRefs(fake).includes("background.js");
})());

// 密钥样本在运行时拼出来：测试文件里不出现任何形状完整的东西
{
  const keySample = ["sk", "a".repeat(32)].join("-");
  const privateSample = ["-----BEGIN", "RSA", "PRIVATE", "KEY-----"].join(" ");
  const tokenSample = ["ghp", "b".repeat(36)].join("_");
  const text = [
    "const clean = 1;",
    "const config = { value: 1 };",
    "const k = '" + keySample + "';",
    "const p = `" + privateSample + "`;",
    "const t = '" + tokenSample + "';",
  ].join("\n");
  const hits = findSecrets(text);
  check(
    "secret scan: a vendor-style key, a private key block and a GitHub token are found with their line numbers",
    hits.length === 3 && hits.map((h) => h.line).join(",") === "3,4,5",
    JSON.stringify(hits)
  );
  const assigned = "settings.apiKey = '" + ["not", "a", "real", "key", "0123456789abcdef"].join("-") + "';";
  check("secret scan: a credential assigned as a string literal is found", findSecrets(assigned).length === 1);
  check("secret scan: ordinary code, CSS class names and a Bearer header built from a variable are not mistaken for secrets", (() => {
    const benign = [
      "const score = S.difficultyScore(op.difficulty);",
      ".sk-loading-hint { color: #9ca3af; }",
      'Authorization: "Bearer " + settings.apiKey,',
      "apiKey: keyInput.value.trim(),",
    ].join("\n");
    return findSecrets(benign).length === 0;
  })());
  check("secret scan: a file that does not exist is skipped instead of crashing", scanForSecrets(["nope/missing.js"], ROOT).length === 0);
}

const guide = installGuide(manifest, BASE);
check(
  "install guide names both package files and the author, puts extract-and-load first, and uses Windows line endings",
  guide.includes(BASE + ".crx") &&
    guide.includes(BASE + ".zip") &&
    guide.includes("作者：Leo") &&
    guide.includes("\r\n") &&
    /方式一（推荐）：解压后加载/.test(guide) &&
    /方式二：直接拖入安装包/.test(guide) &&
    guide.indexOf("方式一（推荐）") < guide.indexOf("方式二：直接拖入安装包")
);
check(
  'install guide: Chrome and Edge each get their own steps, with the right switch position and button names, and it says which folder to pick',
  /第 2 步（Google Chrome）[\s\S]*chrome:\/\/extensions[\s\S]*右上角的"开发者模式"[\s\S]*加载已解压的扩展程序/.test(guide) &&
    /第 2 步（Microsoft Edge）[\s\S]*edge:\/\/extensions[\s\S]*左侧栏最下方的"开发人员模式"[\s\S]*加载解压缩的扩展/.test(guide) &&
    /解压出来的文件夹里直接有 manifest\.json[\s\S]*不要选它的上一级/.test(guide)
);
check("install guide no longer presents the .crx as the first thing to try", !/crx   安装包（推荐/.test(guide) && !/推荐先试/.test(guide));
check(
  "install guide: Firefox gets temporary-loading steps — address, tab, button, the file to pick, and the restart caveat",
  /第 2 步（Firefox[\s\S]*about:debugging[\s\S]*此 Firefox[\s\S]*临时加载附加组件[\s\S]*manifest\.json[\s\S]*\.zip[\s\S]*重启/.test(guide)
);
check(
  "install guide: Safari is described as Mac + Xcode only, and both Firefox and Safari are marked as not tested",
  /Safari[\s\S]*Mac[\s\S]*Xcode/.test(guide) && (guide.match(/尚未实测/g) || []).length >= 2
);

const readme = readFileSync(join(ROOT, "README.md"), "utf8");
check(
  "README: says the project folder itself is the extension, and tells Chrome / Edge to select exactly that folder",
  /整个项目文件夹本身就是扩展/.test(readme) &&
    /#### 在 Google Chrome 中安装[\s\S]*chrome:\/\/extensions[\s\S]*加载已解压的扩展程序[\s\S]*单击选中 `business-opportunity-finder-main` 文件夹/.test(
      readme
    ) &&
    /#### 在 Microsoft Edge 中安装[\s\S]*edge:\/\/extensions[\s\S]*加载解压缩的扩展[\s\S]*单击选中 `business-opportunity-finder-main` 文件夹/.test(readme) &&
    (readme.match(/直接含有 `manifest\.json`/g) || []).length >= 2
);
check("README: the old 'pick the extension/ subfolder' instruction is gone", !/选中 `extension` 文件夹/.test(readme) && !/## 其他安装文件/.test(readme));
check("README: the agent-install prompt carries the repository URL", /## 让你的编程 Agent 帮你安装[\s\S]*github\.com\/lujianheng\/business-opportunity-finder/.test(readme));
check(
  "README: Firefox temporary loading with the restart caveat, and Safari marked as not tested",
  /#### 在 Firefox 中安装（临时加载）[\s\S]*about:debugging[\s\S]*此 Firefox[\s\S]*临时加载附加组件[\s\S]*manifest\.json[\s\S]*重启/.test(readme) &&
    /#### 在 Safari 中使用（Mac）[\s\S]*xcrun safari-web-extension-converter[\s\S]*(?:尚未|未经)实测/.test(readme)
);
check(
  "README: support scope reads Chrome 121+ / Edge 121+ / Firefox 121+ and says plainly what was not tested in a real browser",
  /Chrome 121\+/.test(readme) &&
    /Edge 121\+/.test(readme) &&
    /Firefox 121\+/.test(readme) &&
    !/不支持 Firefox/.test(readme) &&
    /尚未在真实的 Firefox 上实测/.test(readme)
);
check(
  "README: documents the three check commands and the MIT license",
  /npm test/.test(readme) && /npm run check/.test(readme) && /npm run package/.test(readme) && /## 开源许可[\s\S]*MIT/.test(readme)
);

const license = readFileSync(join(ROOT, "LICENSE"), "utf8");
const privacy = readFileSync(join(ROOT, "PRIVACY.md"), "utf8");
const security = readFileSync(join(ROOT, "SECURITY.md"), "utf8");
check("root carries the regular public files", REQUIRED_PUBLIC_FILES.every((f) => readFileSync(join(ROOT, f), "utf8").trim() !== ""));
check("LICENSE is the MIT license, credited to lujianheng (Leo)", /^MIT License/m.test(license) && /Copyright \(c\) 2026 lujianheng \(Leo\)/.test(license));
check(
  "PRIVACY.md names the only recipient of user data and where data is stored; SECURITY.md the private reporting route",
  /https:\/\/api\.deepseek\.com/.test(privacy) &&
    /storage\.local/.test(privacy) &&
    !/api\.openai\.com|bigmodel\.cn|moonshot\.cn/.test(privacy) &&
    /不要在公开的 Issue/.test(security) &&
    /私下/.test(security) &&
    /api\.deepseek\.com/.test(security)
);
check(
  ".gitignore keeps the local release folder and keys out of the repository, and no release artifact is tracked any more",
  /^release\/$/m.test(readFileSync(join(ROOT, ".gitignore"), "utf8")) &&
    /^\*\.pem$/m.test(readFileSync(join(ROOT, ".gitignore"), "utf8")) &&
    String((spawnSync("git", ["ls-files", "release"], { cwd: ROOT }) || {}).stdout || "").trim() === ""
);

if (failed > 0) {
  console.log(failed + " pack check(s) FAILED");
  process.exit(1);
}
console.log("all pack tests passed");
