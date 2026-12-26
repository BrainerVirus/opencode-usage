#!/usr/bin/env bun
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export function cutKeepAChangelog(content: string, version: string, date: string): string {
  if (content.includes(`## [${version}]`)) return content;
  const heading = "## [Unreleased]";
  const index = content.indexOf(heading);
  if (index === -1) return `${content.trimEnd()}\n\n## [${version}] - ${date}\n`;
  const afterHeading = index + heading.length;
  return `${content.slice(0, afterHeading)}\n\n## [${version}] - ${date}${content.slice(afterHeading)}`;
}

if (import.meta.main) {
  const version = process.argv[2];
  const date = process.argv[3] ?? new Date().toISOString().slice(0, 10);
  if (!version) throw new Error("usage: cut-changelog.ts <version> [YYYY-MM-DD]");
  const filePath = join(import.meta.dir, "..", "CHANGELOG.md");
  writeFileSync(filePath, cutKeepAChangelog(readFileSync(filePath, "utf8"), version, date));
}
