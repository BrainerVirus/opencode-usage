const { execFileSync } = require("node:child_process");
const { join } = require("node:path");

module.exports = {
  prepare(_config, context) {
    const version = context.nextRelease.version;
    const date = new Date().toISOString().slice(0, 10);
    execFileSync("bun", [join(__dirname, "cut-changelog.ts"), version, date], { stdio: "inherit" });
  },
};
