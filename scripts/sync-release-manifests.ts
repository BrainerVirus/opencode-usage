#!/usr/bin/env bun
import { execSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const ROOT = join(import.meta.dir, "..");
const tag = execSync("git tag --list 'v*' --sort=-v:refname", { cwd: ROOT, encoding: "utf8" })
  .split("\n")[0]
  ?.trim();
if (!tag) process.exit(0);

const version = tag.replace(/^v/, "");
const pkgPath = join(ROOT, "package.json");
const pkg = JSON.parse(readFileSync(pkgPath, "utf8")) as { version: string };
if (pkg.version !== version) {
  pkg.version = version;
  writeFileSync(pkgPath, `${JSON.stringify(pkg, null, 2)}\n`);
}

const tomlPath = join(ROOT, "gui", "plugin.toml");
const toml = readFileSync(tomlPath, "utf8");
const updatedToml = toml.replace(/^version\s*=\s*"[^"]*"/m, `version = "${version}"`);
if (updatedToml !== toml) {
  writeFileSync(tomlPath, updatedToml);
}
console.log(`aligned package.json and gui/plugin.toml to ${tag}`);
