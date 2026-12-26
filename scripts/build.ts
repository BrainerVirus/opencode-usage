#!/usr/bin/env bun
// Builds dist/index.js and declarations. @opencode/plugin stays external for the server runtime.
import { spawnSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { join } from "node:path";

const ROOT = join(import.meta.dir, "..");
const DIST = join(ROOT, "dist");
mkdirSync(DIST, { recursive: true });

const result = spawnSync(
  "bun",
  [
    "build",
    join(ROOT, "src/index.ts"),
    "--outdir",
    DIST,
    "--target",
    "node",
    "--format",
    "esm",
    "--external",
    "@opencode/plugin",
  ],
  { encoding: "utf8", cwd: ROOT },
);
if (result.stdout) process.stdout.write(result.stdout);
if (result.stderr) process.stderr.write(result.stderr);
if (result.status !== 0) {
  throw new Error(`bun build src/index.ts failed (exit ${result.status ?? "unknown"})`);
}

const dts = spawnSync("bunx", ["tsc", "-p", "tsconfig.json", "--emitDeclarationOnly"], {
  encoding: "utf8",
  cwd: ROOT,
});
if (dts.stdout) process.stdout.write(dts.stdout);
if (dts.stderr) process.stderr.write(dts.stderr);
if (dts.status !== 0) {
  throw new Error(`tsc --emitDeclarationOnly failed (exit ${dts.status ?? "unknown"})`);
}

console.log("Built dist/index.js and declarations.");
