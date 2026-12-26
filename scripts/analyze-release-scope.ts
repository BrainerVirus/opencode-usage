#!/usr/bin/env bun
// Path-gated releases: cuts a release only when `src/`, `gui/`, or `package.json`
// changed with `fix|feat|perf`. `chore` never releases.
import { execFileSync } from "node:child_process";
import { resolve } from "node:path";

const PRODUCT_FILES = new Set(["package.json"]);

export function isProductPath(file: string): boolean {
  return PRODUCT_FILES.has(file) || file.startsWith("src/") || file.startsWith("gui/");
}

const runGit = (root: string, args: string[]): string =>
  execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim();

const SEMVER_TAG = /^v\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?$/;

export function latestTag(root = process.cwd()): string | null {
  const out = runGit(root, ["tag", "--list", "v*", "--sort=-v:refname"])
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => SEMVER_TAG.test(line));
  return out[0] ?? null;
}

type Level = "major" | "minor" | "patch";
const LEVEL_RANK: Record<Level, number> = { patch: 1, minor: 2, major: 3 };
const TYPE_LEVEL: Record<string, Level> = { fix: "patch", perf: "patch", feat: "minor" };

export function subjectLevel(commit: string): Level | null {
  const firstLine = commit.split("\n")[0] ?? "";
  const match = /^(?:fix|perf|feat)(?:\([^)]*\))?!?:/.exec(firstLine);
  if (!match) return null;
  if (match[0].includes("!")) return "major";
  const body = commit.split("\n").slice(1).join("\n");
  const type = match[0].replace(/\(.*$/, "").replace(/!$/, "").replace(/:$/, "");
  return /BREAKING[- ]CHANGE:/.test(body) ? "major" : (TYPE_LEVEL[type] ?? null);
}

const commitsSince = (root: string, from: string): { message: string; files: string[] }[] => {
  const hashes = runGit(root, ["log", "--reverse", "--format=%H", `${from}..HEAD`])
    .split("\n")
    .filter(Boolean);
  return hashes.map((hash) => ({
    message: runGit(root, ["show", "-s", "--format=%B", hash]),
    files: runGit(root, [
      "diff-tree",
      "--no-commit-id",
      "--name-only",
      "-r",
      "-m",
      "--root",
      "-z",
      hash,
    ])
      .split("\0")
      .filter(Boolean),
  }));
};

export function analyzeReleaseScope(root = process.cwd()): { level: Level | null } {
  const from = latestTag(root);
  if (from === null) return { level: "minor" };
  const levels: Level[] = [];
  for (const { message, files } of commitsSince(root, from)) {
    if (!files.some(isProductPath)) continue;
    const lvl = subjectLevel(message);
    if (lvl) levels.push(lvl);
  }
  if (levels.length === 0) return { level: null };
  const level = levels.reduce<Level>(
    (best, current) => (LEVEL_RANK[current] > LEVEL_RANK[best] ? current : best),
    "patch",
  );
  return { level };
}

if (import.meta.main) {
  const root = process.argv[2] ? resolve(process.argv[2]) : process.cwd();
  const { level } = analyzeReleaseScope(root);
  if (level) process.stdout.write(`${level}\n`);
}
