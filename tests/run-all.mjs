/*
 * 一次跑完全部测试套件：依次运行 tests/ 下每个 *.test.mjs，汇总通过的检查数，任何一套失败则以非零状态退出。
 * 用法（仓库根目录）：npm test    或    node tests/run-all.mjs
 * 每个套件也可以单独运行，例如 node tests/popup.test.mjs（单个运行时会打印每一项 PASS）。
 */
import { readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import { spawnSync } from "node:child_process";

const TESTS_DIR = fileURLToPath(new URL(".", import.meta.url));
const suites = readdirSync(TESTS_DIR)
  .filter((name) => name.endsWith(".test.mjs"))
  .sort();

if (suites.length === 0) {
  console.error("tests/ 下没有找到 *.test.mjs");
  process.exit(1);
}

let total = 0;
const failedSuites = [];
for (const name of suites) {
  const result = spawnSync(process.execPath, [join(TESTS_DIR, name)], { encoding: "utf8" });
  const output = (result.stdout || "") + (result.stderr || "");
  const passed = (output.match(/^PASS\b/gm) || []).length;
  total += passed;
  const ok = result.status === 0;
  console.log((ok ? "通过  " : "失败  ") + name + "：" + passed + " 项检查");
  if (!ok) {
    failedSuites.push(name);
    // 只打印非 PASS 的行（失败信息与报错），完整的逐项输出请单独运行该套件查看
    for (const line of output.split("\n")) {
      if (line.trim() && !/^PASS\b/.test(line)) console.log("    " + line);
    }
  }
}

console.log("");
if (failedSuites.length) {
  console.log("失败：" + failedSuites.join("、") + "（共 " + suites.length + " 套，" + total + " 项通过）");
  process.exit(1);
}
console.log("全部通过：" + suites.length + " 套测试，共 " + total + " 项检查");
