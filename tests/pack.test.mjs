/*
 * 打包工具测试（005）：加载真实的 tools/pack-extension.mjs，全部在内存里验证，不向磁盘写任何文件：
 *  1) 扩展清单：新名称与作者；2) 文件清单：覆盖清单引用的每个文件，且不含点开头的项；
 *  3) ZIP 写入后能读回并逐条校验；4) CRX3：签名可验证、扩展 ID 只由私钥决定、篡改可检出；
 *  5) 安装说明与文档。运行：node tests/pack.test.mjs （仓库根）
 */
import { readFileSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { join } from "node:path";
import { generateKeyPairSync, createPublicKey, createPrivateKey, sign, constants, createHash } from "node:crypto";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const {
  listFiles,
  manifestRefs,
  buildZip,
  readZip,
  buildCrx3,
  inspectCrx3,
  extensionId,
  installGuide,
  signedMessage,
  crx3Assemble,
  EXT_DIR,
} = await import(pathToFileURL(join(ROOT, "tools", "pack-extension.mjs")).href);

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
/** 页面里引用的相对路径（如 "../lib/x.js"）→ 相对扩展根目录的路径 */
function resolveRef(fromFile, ref) {
  const segs = fromFile.split("/").slice(0, -1);
  for (const s of ref.split("/")) {
    if (s === "..") segs.pop();
    else if (s !== "." && s !== "") segs.push(s);
  }
  return segs.join("/");
}

const NAME = "划词商机宝";
const manifest = JSON.parse(readFileSync(join(EXT_DIR, "manifest.json"), "utf8"));
const BASE = NAME + "-" + manifest.version;

/* ---------- 1. 扩展清单 ---------- */

check(
  "manifest: the extension is named 划词商机宝, authored by Leo, with a semantic version",
  manifest.name === NAME && manifest.author === "Leo" && /^\d+\.\d+\.\d+$/.test(manifest.version) && manifest.manifest_version === 3,
  JSON.stringify({ name: manifest.name, author: manifest.author, version: manifest.version })
);
check("manifest: the toolbar tooltip shows the same name", manifest.action.default_title === NAME, manifest.action.default_title);

/* ---------- 2. 文件清单 ---------- */

const skipped = [];
const files = listFiles(EXT_DIR, EXT_DIR, [], skipped);
const paths = files.map((f) => f.path);
check("package lists manifest.json at the root", paths.indexOf("manifest.json") !== -1);
const missing = manifestRefs(manifest).filter((r) => paths.indexOf(r) === -1);
check("package contains every file the manifest references", missing.length === 0, missing.join(", "));
check(
  "package contains no dot-prefixed file or folder (tool snapshots stay out)",
  paths.every((p) => p.split("/").every((seg) => !seg.startsWith("."))) && skipped.indexOf(".mimosa") !== -1,
  "skipped: " + skipped.join(",")
);
check("package contains neither the signing key nor build outputs", paths.every((p) => !/\.pem$|^release\/|\.tmp$/.test(p)));
check("package contains the shared history view and its stylesheet", ["lib/history-view.js", "lib/history.css"].every((p) => paths.indexOf(p) !== -1));
const pageRefs = [];
for (const p of paths.filter((x) => x.endsWith(".html"))) {
  for (const m of readFileSync(join(EXT_DIR, p), "utf8").matchAll(/<(?:script|link)\s+[^>]*(?:src|href)="([^"]+)"/g)) {
    if (!/^(https?:|#)/.test(m[1])) pageRefs.push(resolveRef(p, m[1]));
  }
}
const pageMissing = pageRefs.filter((r) => paths.indexOf(r) === -1);
check("package contains every script and stylesheet the pages reference", pageMissing.length === 0, pageMissing.join(", "));

const oldName = files.filter((f) => /\.(js|html|css|json)$/.test(f.path) && f.data.toString("utf8").includes("划词商机发现")).map((f) => f.path);
check("no packaged file still carries the old name", oldName.length === 0, oldName.join(", "));
check(
  "settings page shows the author right under the title without scrolling (static fallback in the HTML)",
  /<h1>设置 - 划词商机宝<\/h1>\s*<p class="byline" id="about-line">[^<]*作者：Leo/.test(readFileSync(join(EXT_DIR, "options", "options.html"), "utf8"))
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

/* ---------- 5. 安装说明与文档 ---------- */

const guide = installGuide(manifest, BASE);
check(
  "install guide names both package files and the author, puts extract-and-load first, and uses Windows line endings",
  guide.includes(BASE + ".crx") &&
    guide.includes(BASE + ".zip") &&
    guide.includes("作者：Leo") &&
    guide.includes("\r\n") &&
    /方式一（推荐）：解压后加载/.test(guide) &&
    /方式二：直接拖入安装包/.test(guide) &&
    guide.indexOf("方式一（推荐）") < guide.indexOf("方式二：直接拖入")
);
check(
  'install guide: Chrome and Edge each get their own steps, with the right switch position and button names, and it says which folder to pick',
  /第 2 步（Google Chrome）[\s\S]*chrome:\/\/extensions[\s\S]*右上角的"开发者模式"[\s\S]*加载已解压的扩展程序/.test(guide) &&
    /第 2 步（Microsoft Edge）[\s\S]*edge:\/\/extensions[\s\S]*左侧栏最下方的"开发人员模式"[\s\S]*加载解压缩的扩展/.test(guide) &&
    /解压出来的文件夹里直接有 manifest\.json[\s\S]*不要选它的上一级/.test(guide)
);
check("install guide no longer presents the .crx as the first thing to try", !/crx   安装包（推荐/.test(guide) && !/推荐先试/.test(guide));

/* ---------- 5b. 跨浏览器（006）：清单引用、安装说明与 README ---------- */

const refs = manifestRefs(manifest);
check(
  "manifestRefs (006): the event-page scripts (background.scripts) are part of the files checked against the package",
  Array.isArray(manifest.background.scripts) &&
    manifest.background.scripts.length > 0 &&
    manifest.background.scripts.every((s) => refs.includes(s)) &&
    manifest.background.scripts[manifest.background.scripts.length - 1] === manifest.background.service_worker,
  refs.join(",")
);
check(
  "manifestRefs (006): a missing event-page script would be reported",
  (() => {
    const fake = { background: { service_worker: "background.js", scripts: ["lib/not-there.js", "background.js"] } };
    return manifestRefs(fake).includes("lib/not-there.js") && manifestRefs(fake).includes("background.js");
  })()
);
check(
  "install guide (006): Firefox gets temporary-loading steps — address, tab, button, the file to pick, and the restart caveat",
  /第 2 步（Firefox[\s\S]*about:debugging[\s\S]*此 Firefox[\s\S]*临时加载附加组件[\s\S]*manifest\.json[\s\S]*\.zip[\s\S]*重启/.test(guide)
);
check(
  "install guide (006): Safari is described as Mac + Xcode only, and both Firefox and Safari are marked as not tested",
  /Safari[\s\S]*Mac[\s\S]*Xcode/.test(guide) && (guide.match(/尚未实测/g) || []).length >= 2
);

const readme = readFileSync(join(ROOT, "README.md"), "utf8");
check("README carries the new name and documents the pack command", readme.includes(NAME) && /node tools\/pack-extension\.mjs/.test(readme));
check(
  "README install steps: load the extension/ folder, separate steps for Chrome and Edge, and the 'manifest missing' error explained",
  /### 第 1 步：获取代码[\s\S]*### 第 2 步：在 Google Chrome 中安装[\s\S]*chrome:\/\/extensions[\s\S]*### 第 2 步：在 Microsoft Edge 中安装[\s\S]*edge:\/\/extensions/.test(
    readme
  ) &&
    (readme.match(/选中 `extension` 文件夹/g) || []).length >= 2 &&
    /清单文件缺失或不可读取/.test(readme) &&
    /最外层的 `business-opportunity-finder-main`/.test(readme)
);
check(".gitignore keeps the signing key out of the repository", /^release\/\*\.pem$/m.test(readFileSync(join(ROOT, ".gitignore"), "utf8")));
check(
  "README (006): Firefox install section with the temporary-loading steps and the restart caveat",
  /### 第 2 步：在 Firefox 中安装[\s\S]*about:debugging[\s\S]*此 Firefox[\s\S]*临时加载附加组件[\s\S]*manifest\.json[\s\S]*重启/.test(readme)
);
check(
  "README (006): the Safari section names the Mac + Xcode route and the converter command, and is marked as not tested",
  /### 在 Safari 中使用（Mac）[\s\S]*xcrun safari-web-extension-converter[\s\S]*(?:尚未|未经)实测/.test(readme)
);
check(
  "README (006): compatibility reads Chrome 121+ / Edge 121+ / Firefox 121+, and Firefox is no longer listed as unsupported",
  /Chrome 121\+/.test(readme) && /Edge 121\+/.test(readme) && /Firefox 121\+/.test(readme) && !/不支持 Firefox/.test(readme)
);
check(
  "README (006): the ninth test suite is listed in the development section",
  /node tests\/cross-browser\.test\.mjs/.test(readme)
);

if (failed > 0) {
  console.log(failed + " pack check(s) FAILED");
  process.exit(1);
}
console.log("all pack tests passed");
