# Implementation Plan: 更名为"划词商机宝"、作者信息与安装包

**Branch**: `005-rename-author-package` | **Date**: 2026-12-05 | **Spec**: [spec.md](./spec.md)

## Summary

名称与作者以 `manifest.json` 为单一来源：清单里改名为"划词商机宝"并声明 `author`，设置页标题下方的一行关于信息（名称 + 版本 + 作者）由清单渲染，HTML 里保留一份静态兜底；其余名称（文案常量、日志前缀、文件头注释）同步替换。新增打包工具 `tools/pack-extension.mjs`（仅 Node 内置模块）：把 `extension/` 打成 ZIP，再用 RSA 私钥签成 CRX3 安装包，输出到 `release/`，并生成安装说明；打包后读回磁盘自检。

## Technical Context

- **名称来源**：`manifest.json` 的 `name` / `author` / `version`；设置页用 `chrome.runtime.getManifest()` 读取，读不到时保留 HTML 里的静态文字
- **ZIP 写入**：Node 没有内置 zip 写入器，工具内用 `zlib.deflateRawSync` + `zlib.crc32` 手写（本地头 / 中央目录 / 结束记录），文件名为 ASCII，不用数据描述符
- **CRX3**：`Cr24` + 版本 3 + 头长度 + protobuf `CrxFileHeader`（`sha256_with_rsa` 证明 = DER SPKI 公钥 + RSA PKCS#1 v1.5 / SHA-256 签名；`signed_header_data` = `crx_id`，即公钥 SHA-256 的前 16 字节）+ ZIP 本体；格式依据 Chromium `components/crx_file/crx3.proto`
- **签名覆盖的内容**：不是 ZIP 本身，而是 `"CRX3 SignedData\0"` + 4 字节小端长度 + `signed_header_data` + ZIP 这整段字节（依据 Chromium `components/crx_file/crx_verifier.cc`）。浏览器另外要求：头部里不含 ZIP 结束记录的特征字节（`PK\x05\x06` 等），头部声明的 `crx_id` 与签名公钥一致。首版工具只对 ZIP 签名，浏览器报 `CRX_SIGNATURE_VERIFICATION_FAILED`——教训：本地自检与工具基于同一个假设时不算独立验证，以浏览器源码为准并在真实浏览器里实测
- **私钥**：`release/package-key.pem`（PKCS#8），首次打包时生成（RSA 2048），之后复用；`.gitignore` 忽略 `release/*.pem`；`release/` 在 `extension/` 之外，不会被打进包
- **排除项**：遍历时跳过点开头的文件与目录（如 `extension/.mimosa/`）
- **自检**：读回磁盘上的 CRX 与 ZIP——解析头部、用自带公钥验签、`crx_id` 与公钥一致、内嵌 ZIP 与磁盘 ZIP 逐字节一致、ZIP 内含 `manifest.json` 且每个条目解压后 CRC 正确

## Constitution Check

宪法未批准 → 无约束。未引入第三方依赖、新权限；新增 `tools/pack-extension.mjs`、`tests/pack.test.mjs`。✅

## Project Structure

新增：`tools/pack-extension.mjs`、`tests/pack.test.mjs`、`specs/005-rename-author-package/`、`release/`（打包产物，不进版本库的只有私钥）
修改：`extension/manifest.json`、`extension/lib/constants.js`、`extension/options/options.{html,js}`、各源码文件的头注释与日志前缀、`tests/options-page.test.mjs`、`README.md`、`.gitignore`

## Complexity Tracking

（无违规）
