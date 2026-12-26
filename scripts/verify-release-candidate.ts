#!/usr/bin/env bun
import { execSync } from "node:child_process";
import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const ROOT = join(import.meta.dir, "..");
const REQUIRED = [
  "dist/index.js",
  "dist/index.d.ts",
  "gui/plugin.toml",
  "gui/init.ts",
  "gui/icons/gauge.svg",
  "package.json",
  "README.md",
  "CHANGELOG.md",
  "LICENSE",
];
const FORBIDDEN = ["tests/", ".github/", "src/", "scripts/"];

const dir = mkdtempSync(join(tmpdir(), "opencode-usage-pack-"));
try {
  execSync(`npm pack --pack-destination ${JSON.stringify(dir)}`, {
    cwd: ROOT,
    stdio: "pipe",
    encoding: "utf8",
  });
  const tgz = readdirSync(dir).find((file) => file.endsWith(".tgz"));
  if (!tgz) throw new Error("npm pack produced no tarball");
  const tgzPath = join(dir, tgz);
  const files = execSync(`tar -tzf ${JSON.stringify(tgzPath)}`, { encoding: "utf8" })
    .split("\n")
    .filter(Boolean)
    .map((file) => file.replace(/^package\//, ""));

  for (const needed of REQUIRED) {
    if (!files.includes(needed)) throw new Error(`tarball missing required file: ${needed}`);
  }
  for (const banned of FORBIDDEN) {
    if (files.some((file) => file === banned || file.startsWith(banned))) {
      throw new Error(`tarball must not include: ${banned}`);
    }
  }
  console.log(`verified ${tgz} (${files.length} files)`);
} finally {
  rmSync(dir, { recursive: true, force: true });
}
