/*
 * 划词商机宝 - 打包工具
 * 把 extension/ 目录打成两种安装文件，输出到 release/：
 *   <名称>-<版本>.zip   应用商店上传用；也可解压后用"加载已解压的扩展程序"安装；Firefox 可直接用它临时加载
 *   <名称>-<版本>.crx   签名安装包（CRX3，仅 Chrome / Edge），拖进浏览器的扩展管理页即可安装
 * 并附一份"安装说明.txt"。只使用 Node 内置模块（需要 Node 22.2+：zlib.crc32）。
 *
 * 用法（仓库根目录）：node tools/pack-extension.mjs
 *
 * 签名私钥 release/package-key.pem：首次打包时自动生成，之后一直复用。它决定扩展 ID——
 * 换一把钥匙就等于另一个扩展，已安装的用户不会原地升级。请备份，不要提交到版本库。
 * 点开头的文件与目录（例如安全扫描工具留下的 extension/.mimosa/）不会被打进包里。
 * CRX3 格式依据 Chromium 的 components/crx_file/crx3.proto 与 crx_verifier.cc。
 * 签名覆盖"CRX3 SignedData\0" + 签名数据长度 + 签名数据 + ZIP，而不是只签 ZIP（否则浏览器报
 * CRX_SIGNATURE_VERIFICATION_FAILED）。
 */
import { readFileSync, writeFileSync, readdirSync, statSync, mkdirSync, existsSync, renameSync, unlinkSync } from "node:fs";
import { join, relative, sep, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  createHash,
  generateKeyPairSync,
  sign,
  verify,
  constants,
  createPrivateKey,
  createPublicKey,
} from "node:crypto";
import { deflateRawSync, inflateRawSync, crc32 } from "node:zlib";

const TOOL_PATH = fileURLToPath(import.meta.url);
const ROOT = join(dirname(TOOL_PATH), "..");
const EXT_DIR = join(ROOT, "extension");
const OUT_DIR = join(ROOT, "release");
const KEY_PATH = join(OUT_DIR, "package-key.pem");
const GUIDE_NAME = "安装说明.txt";

/** 列出目录下的全部文件（路径统一用 /），跳过点开头的文件与目录；被跳过的记到 skipped 里 */
export function listFiles(dir, base = dir, out = [], skipped = []) {
  for (const name of readdirSync(dir).sort()) {
    if (name.startsWith(".")) {
      skipped.push(relative(base, join(dir, name)).split(sep).join("/"));
      continue;
    }
    const full = join(dir, name);
    if (statSync(full).isDirectory()) listFiles(full, base, out, skipped);
    else out.push({ path: relative(base, full).split(sep).join("/"), data: readFileSync(full) });
  }
  return out;
}

/** 扩展清单引用到的各个文件（图标、后台脚本——含事件页用的 background.scripts、内容脚本、弹窗页、设置页） */
export function manifestRefs(manifest) {
  const background = manifest.background || {};
  const refs = [background.service_worker, manifest.action && manifest.action.default_popup, manifest.options_ui && manifest.options_ui.page];
  refs.push(...(background.scripts || []));
  for (const icon of Object.values(manifest.icons || {})) refs.push(icon);
  for (const entry of manifest.content_scripts || []) refs.push(...(entry.js || []));
  return refs.filter(Boolean);
}

/** 当前时刻 → ZIP 的 DOS 日期/时间字段（只有两秒精度；这里只求合法） */
function dosNow(d = new Date()) {
  return {
    time: (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1),
    date: ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate(),
  };
}

/**
 * 极简 ZIP 写入器：deflate 压缩、无数据描述符、无 ZIP64、不带目录条目。
 * files：[{ path, data: Buffer }]，path 为 ASCII、以 / 分隔。
 */
export function buildZip(files, dos = dosNow()) {
  const locals = [];
  const centrals = [];
  let offset = 0;
  for (const f of files) {
    const name = Buffer.from(f.path, "ascii");
    const packed = deflateRawSync(f.data, { level: 9 });
    const crc = crc32(f.data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0); // 本地文件头标记
    local.writeUInt16LE(20, 4); // 解压所需版本
    local.writeUInt16LE(0, 6); // 标志位
    local.writeUInt16LE(8, 8); // 压缩方式：deflate
    local.writeUInt16LE(dos.time, 10);
    local.writeUInt16LE(dos.date, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(packed.length, 18);
    local.writeUInt32LE(f.data.length, 22);
    local.writeUInt16LE(name.length, 26);
    local.writeUInt16LE(0, 28);
    const record = Buffer.concat([local, name, packed]);
    locals.push(record);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0); // 中央目录条目标记
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0, 8);
    central.writeUInt16LE(8, 10);
    central.writeUInt16LE(dos.time, 12);
    central.writeUInt16LE(dos.date, 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(packed.length, 20);
    central.writeUInt32LE(f.data.length, 24);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt16LE(0, 30);
    central.writeUInt16LE(0, 32);
    central.writeUInt16LE(0, 34);
    central.writeUInt16LE(0, 36);
    central.writeUInt32LE(0, 38);
    central.writeUInt32LE(offset, 42);
    centrals.push(Buffer.concat([central, name]));
    offset += record.length;
  }
  const centralDir = Buffer.concat(centrals);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0); // 结束记录标记
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(files.length, 8);
  eocd.writeUInt16LE(files.length, 10);
  eocd.writeUInt32LE(centralDir.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);
  return Buffer.concat([...locals, centralDir, eocd]);
}

/** 读回一个 ZIP（仅支持本工具写出的格式）：返回条目清单，并逐条解压校验 CRC，出错抛异常 */
export function readZip(zip) {
  const eocd = zip.length - 22;
  if (eocd < 0 || zip.readUInt32LE(eocd) !== 0x06054b50) throw new Error("ZIP 的结束记录缺失，或不是本工具写出的格式");
  const total = zip.readUInt16LE(eocd + 10);
  let at = zip.readUInt32LE(eocd + 16);
  const entries = [];
  for (let n = 0; n < total; n++) {
    if (zip.readUInt32LE(at) !== 0x02014b50) throw new Error("ZIP 的中央目录已损坏");
    const method = zip.readUInt16LE(at + 10);
    const expectedCrc = zip.readUInt32LE(at + 16);
    const packedSize = zip.readUInt32LE(at + 20);
    const size = zip.readUInt32LE(at + 24);
    const nameLen = zip.readUInt16LE(at + 28);
    const extraLen = zip.readUInt16LE(at + 30);
    const commentLen = zip.readUInt16LE(at + 32);
    const local = zip.readUInt32LE(at + 42);
    const path = zip.subarray(at + 46, at + 46 + nameLen).toString("utf8");
    // 数据紧跟在"本地文件头 30 字节 + 文件名 + 附加字段"之后
    const dataStart = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28);
    const packed = zip.subarray(dataStart, dataStart + packedSize);
    const data = method === 8 ? inflateRawSync(packed) : packed;
    if (data.length !== size || crc32(data) !== expectedCrc) throw new Error("ZIP 条目校验失败：" + path);
    entries.push({ path, size });
    at += 46 + nameLen + extraLen + commentLen;
  }
  return entries;
}

/** protobuf 变长整数 */
function varint(n) {
  const out = [];
  while (n > 0x7f) {
    out.push((n & 0x7f) | 0x80);
    n >>>= 7;
  }
  out.push(n);
  return Buffer.from(out);
}

/** protobuf 长度前缀字段：tag + 长度 + 内容 */
function bytesField(fieldNumber, payload) {
  return Buffer.concat([varint((fieldNumber << 3) | 2), varint(payload.length), payload]);
}

/** 解析一段只含长度前缀字段的 protobuf 消息 → [{ field, value }] */
function parseFields(buf) {
  const fields = [];
  let i = 0;
  const readVarint = () => {
    let v = 0;
    let shift = 0;
    let b;
    do {
      b = buf[i++];
      v += (b & 0x7f) * 2 ** shift;
      shift += 7;
    } while (b & 0x80);
    return v;
  };
  while (i < buf.length) {
    const tag = readVarint();
    const len = readVarint();
    fields.push({ field: tag >> 3, value: buf.subarray(i, i + len) });
    i += len;
  }
  return fields;
}

/** 16 字节 → 32 个字母 a–p（Chromium id_util::GenerateIdFromHex 的映射） */
function idFrom16Bytes(bytes) {
  return Buffer.from(bytes)
    .toString("hex")
    .replace(/[0-9a-f]/g, (c) => String.fromCharCode(97 + parseInt(c, 16)));
}

/** 扩展 ID：公钥（DER SPKI）SHA-256 的前 16 字节 → a–p */
export function extensionId(publicKeyDer) {
  return idFrom16Bytes(createHash("sha256").update(publicKeyDer).digest().subarray(0, 16));
}

/**
 * 签名覆盖的内容。Chromium components/crx_file/crx3.proto 的原话：
 *   "CRX3 SignedData\x00" + signed_header_size + signed_header_data + archive
 * 其中 signed_header_size 是签名数据的字节数，用 4 字节小端表示。
 * 只签 ZIP 本体会被浏览器判为 CRX_SIGNATURE_VERIFICATION_FAILED。
 */
const SIGNATURE_CONTEXT = Buffer.from("CRX3 SignedData\0", "ascii");
/** 浏览器拒绝头部里出现这些 ZIP 结束记录特征字节的安装包（Chromium crx_verifier.cc） */
const EOCD_TOKENS = [
  Buffer.from([0x50, 0x4b, 0x05, 0x06]),
  Buffer.from([0x50, 0x4b, 0x06, 0x07]),
  Buffer.from([0x50, 0x4b, 0x06, 0x06]),
];

/** 被签名的内容：前缀 + 签名数据长度（4 字节小端）+ 签名数据 + ZIP */
export function signedMessage(signedData, zip) {
  const size = Buffer.alloc(4);
  size.writeUInt32LE(signedData.length);
  return Buffer.concat([SIGNATURE_CONTEXT, size, signedData, zip]);
}

/** 把一份已有的证明（DER SPKI 公钥 + RSA PKCS#1 v1.5 签名）和签名数据装进 CRX3 容器 */
export function crx3Assemble(zip, { publicKey, signature, signedData }) {
  const proof = Buffer.concat([bytesField(1, publicKey), bytesField(2, signature)]); // AsymmetricKeyProof
  const header = Buffer.concat([bytesField(2, proof), bytesField(10000, signedData)]);
  const prefix = Buffer.alloc(12);
  prefix.write("Cr24", 0, "ascii");
  prefix.writeUInt32LE(3, 4);
  prefix.writeUInt32LE(header.length, 8);
  return Buffer.concat([prefix, header, zip]);
}

/** CRX3 = "Cr24" + 版本 3 + 头长度 + CrxFileHeader（protobuf）+ ZIP；用私钥按浏览器的规则签名 */
export function buildCrx3(zip, privateKey) {
  const publicKey = createPublicKey(privateKey).export({ type: "spki", format: "der" });
  // SignedData { crx_id }：头部声明的扩展 ID，浏览器要求它与公钥推出来的一致
  const signedData = bytesField(1, createHash("sha256").update(publicKey).digest().subarray(0, 16));
  const signature = sign("sha256", signedMessage(signedData, zip), { key: privateKey, padding: constants.RSA_PKCS1_PADDING });
  const crx = crx3Assemble(zip, { publicKey, signature, signedData });
  const header = crx.subarray(12, 12 + crx.readUInt32LE(8));
  if (EOCD_TOKENS.some((t) => header.includes(t))) {
    throw new Error("CRX3 头部里恰好出现了 ZIP 结束记录的特征字节（概率约亿分之一），浏览器会拒绝；请换一把签名私钥后重试");
  }
  return crx;
}

/**
 * 读回并按 Chromium 校验器（components/crx_file/crx_verifier.cc）的规则检查一个 CRX3：
 * 签名必须覆盖"前缀 + 签名数据长度 + 签名数据 + ZIP"；头部声明的扩展 ID 必须与公钥推出来的一致；
 * 头部不得含 ZIP 结束记录的特征字节。
 */
export function inspectCrx3(buf) {
  if (buf.length < 12 + 22 || buf.subarray(0, 4).toString("ascii") !== "Cr24") throw new Error("不是 CRX 文件（缺少 Cr24 标记）");
  const version = buf.readUInt32LE(4);
  if (version !== 3) throw new Error("不是 CRX3（版本 = " + version + "）");
  const headerLength = buf.readUInt32LE(8);
  const headerBytes = buf.subarray(12, 12 + headerLength);
  const header = parseFields(headerBytes);
  const proof = header.find((f) => f.field === 2);
  if (!proof) throw new Error("CRX3 头部缺少 RSA 签名");
  const parts = parseFields(proof.value);
  const publicKey = parts.find((f) => f.field === 1).value;
  const signature = parts.find((f) => f.field === 2).value;
  const signed = header.find((f) => f.field === 10000);
  if (!signed) throw new Error("CRX3 头部缺少签名数据（signed_header_data）");
  const crxId = parseFields(signed.value).find((f) => f.field === 1);
  const id = extensionId(publicKey);
  const declaredId = crxId && crxId.value.length === 16 ? idFrom16Bytes(crxId.value) : null;
  const zip = buf.subarray(12 + headerLength);
  const valid = verify(
    "sha256",
    signedMessage(signed.value, zip),
    { key: createPublicKey({ key: publicKey, format: "der", type: "spki" }), padding: constants.RSA_PKCS1_PADDING },
    signature
  );
  return {
    valid,
    id,
    declaredId,
    idMatches: declaredId !== null && declaredId === id,
    headerHasEocdToken: EOCD_TOKENS.some((t) => headerBytes.includes(t)),
    zip,
  };
}

/** 随安装包附带的安装说明（Windows 记事本友好的 CRLF 换行） */
export function installGuide(manifest, base) {
  return [
    manifest.name + " 安装说明",
    "作者：" + manifest.author + "    版本：" + manifest.version,
    "",
    "安装包里有两个文件：",
    "  " + base + ".zip   压缩包：解压后加载（推荐；也是上传应用商店用的文件；Firefox 可以直接选用它）",
    "  " + base + ".crx   安装包：部分浏览器版本支持直接拖入安装，被拒绝时请用压缩包（仅 Chrome 与 Edge；Firefox、Safari 不支持 .crx）",
    "",
    "方式一（推荐）：解压后加载",
    "第 1 步（Chrome 与 Edge 相同）",
    "1. 把 " + base + ".zip 解压到一个固定不变的文件夹（安装后不要移动或删除它）",
    "2. 解压出来的文件夹里直接有 manifest.json——安装时要选的就是这个文件夹本身，不要选它的上一级",
    "第 2 步（Google Chrome）",
    "1. 在地址栏输入 chrome://extensions，回车",
    '2. 打开页面右上角的"开发者模式"',
    '3. 点页面左上角的"加载已解压的扩展程序"',
    '4. 单击选中解压出来的文件夹，点"选择文件夹"',
    "第 2 步（Microsoft Edge）",
    "1. 在地址栏输入 edge://extensions，回车",
    '2. 打开左侧栏最下方的"开发人员模式"（窗口较窄时看不到它：先点左上角的菜单按钮展开左侧栏）',
    '3. 点页面上方的"加载解压缩的扩展"',
    '4. 单击选中解压出来的文件夹，点"选择文件夹"',
    '装好后，扩展列表里会出现"' + manifest.name + '"。',
    "第 2 步（Firefox，临时加载）",
    "1. 在地址栏输入 about:debugging，回车",
    '2. 点左侧的"此 Firefox"',
    '3. 点"临时加载附加组件…"',
    '4. 如果已按第 1 步解压：进入解压出来的文件夹，选中里面的 manifest.json；没有解压的话，直接选中 ' + base + '.zip 也可以。然后点"打开"',
    '装好后，"临时扩展"里会出现"' + manifest.name + '"。',
    "注意：Firefox 的临时加载在重启浏览器后会自动卸载，下次使用时按上面 4 步再加载一次即可（Firefox 的规定，长期保留需要 Mozilla 签名）。",
    "如果加载后网页上不出现\"分析商机\"入口：打开 about:addons，进入本扩展的\"权限\"选项卡，勾选访问网站的权限，再刷新网页。",
    "以上 Firefox 步骤依据 Mozilla 官方文档编写，尚未实测。",
    "",
    "Safari（只能在 Mac 上使用，需要自己打包）",
    "1. 把扩展文件夹拷到 Mac 上，打开\"终端\"，进入它的上一级文件夹，运行：xcrun safari-web-extension-converter 扩展文件夹名",
    '2. 用 Xcode 打开生成的工程并运行，再到 Safari 的"设置 → 扩展"里启用本扩展，并允许它访问网站（不允许的话网页上不会出现"分析商机"入口）',
    "对外分发还需要加入付费的 Apple Developer Program。以上步骤依据苹果官方文档整理，尚未实测。",
    "",
    "方式二：直接拖入安装包（部分浏览器版本支持）",
    "1. 按上面第 2 步打开扩展管理页，并打开开发者模式",
    '2. 把 ' + base + '.crx 拖到这个页面上，松手后在弹出的窗口里点"添加扩展程序"',
    '   如果浏览器拒绝（例如提示只允许从应用商店安装，或提示"包无效"），请改用方式一。',
    "",
    "安装后",
    '1. 点工具栏上的插件图标 → 右上角"设置"',
    '2. 点"获取 API 密钥"到 DeepSeek 官网创建密钥，粘贴进来，点"测试连接"，显示"连接成功"后点"保存"',
    '3. 在任意网页选中一段文字，点选区旁的"分析商机"（或右键菜单里的"分析商机"）',
    "",
    "注意",
    "· 分析要用你自己的 DeepSeek 账号，按 DeepSeek 的计费标准付费；密钥只保存在你自己的电脑上",
    '· 用不同方式装出的扩展互不相同，请只保留一份：用"加载已解压的扩展程序"装过压缩包、安装包或源码文件夹的话，同时启用会出现两个图标，设置和历史不互通',
    "",
  ].join("\r\n");
}

/** 读入签名私钥；不存在时生成一把新的并落盘 */
function loadOrCreateKey() {
  if (existsSync(KEY_PATH)) return createPrivateKey(readFileSync(KEY_PATH, "utf8"));
  const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  writeFileSync(KEY_PATH, privateKey.export({ type: "pkcs8", format: "pem" }), { mode: 0o600 });
  console.log("已生成签名私钥：" + KEY_PATH);
  console.log("  它决定扩展 ID，以后发新版必须继续用这把钥匙——请备份，不要外传，不要提交到版本库。");
  return privateKey;
}

const kb = (buf) => (buf.length / 1024).toFixed(1) + " KB";
const sha256 = (buf) => createHash("sha256").update(buf).digest("hex");

function main() {
  const manifest = JSON.parse(readFileSync(join(EXT_DIR, "manifest.json"), "utf8"));
  for (const key of ["name", "version", "author"]) {
    if (typeof manifest[key] !== "string" || manifest[key].trim() === "") throw new Error("manifest.json 缺少 " + key + "，不能打包");
  }
  const skipped = [];
  const files = listFiles(EXT_DIR, EXT_DIR, [], skipped);
  const paths = files.map((f) => f.path);
  for (const ref of manifestRefs(manifest)) {
    if (paths.indexOf(ref) === -1) throw new Error("清单引用的文件不存在：" + ref);
  }

  const zip = buildZip(files);
  mkdirSync(OUT_DIR, { recursive: true });
  const crx = buildCrx3(zip, loadOrCreateKey());

  const base = manifest.name + "-" + manifest.version;
  const targets = [
    { final: join(OUT_DIR, base + ".zip"), buf: zip },
    { final: join(OUT_DIR, base + ".crx"), buf: crx },
  ];
  for (const t of targets) {
    t.tmp = t.final + ".tmp";
    writeFileSync(t.tmp, t.buf);
  }
  let check;
  try {
    // 自检：只看磁盘上的文件
    const zipOnDisk = readFileSync(targets[0].tmp);
    check = inspectCrx3(readFileSync(targets[1].tmp));
    if (!check.valid) throw new Error("安装包的签名无法验证");
    if (!check.idMatches) throw new Error("安装包头部的扩展 ID 与公钥不一致");
    if (check.headerHasEocdToken) throw new Error("安装包头部里出现了 ZIP 结束记录的特征字节");
    if (!check.zip.equals(zipOnDisk)) throw new Error("安装包内嵌的 ZIP 与压缩包文件不一致");
    const entries = readZip(zipOnDisk);
    if (entries.map((e) => e.path).join("\n") !== paths.join("\n")) throw new Error("压缩包内的文件清单与源码目录不一致");
  } catch (e) {
    for (const t of targets) if (existsSync(t.tmp)) unlinkSync(t.tmp);
    throw e;
  }
  for (const t of targets) renameSync(t.tmp, t.final);
  writeFileSync(join(OUT_DIR, GUIDE_NAME), installGuide(manifest, base));

  console.log(
    [
      "打包完成：" + manifest.name + " " + manifest.version + "（作者 " + manifest.author + "，共 " + files.length + " 个文件）",
      "  " + relative(ROOT, targets[0].final) + "   " + kb(zip),
      "  " + relative(ROOT, targets[1].final) + "   " + kb(crx),
      "  " + relative(ROOT, join(OUT_DIR, GUIDE_NAME)),
      "扩展 ID：" + check.id,
      "SHA-256（zip）：" + sha256(zip),
      "SHA-256（crx）：" + sha256(crx),
    ].join("\n")
  );
  if (skipped.length) console.log("已跳过（点开头，不打包）：" + skipped.join("、"));
}

if (process.argv[1] && resolve(process.argv[1]).toLowerCase() === resolve(TOOL_PATH).toLowerCase()) {
  try {
    main();
  } catch (e) {
    console.error("打包失败：" + (e && e.message ? e.message : e));
    process.exit(1);
  }
}

export { EXT_DIR, OUT_DIR, main };
