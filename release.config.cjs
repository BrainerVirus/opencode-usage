module.exports = {
  branches: ["main"],
  plugins: [
    [
      "@semantic-release/exec",
      {
        analyzeCommitsCmd: "bun scripts/analyze-release-scope.ts",
      },
    ],
    "@semantic-release/release-notes-generator",
    "./scripts/semantic-release-changelog.cjs",
    "@semantic-release/npm",
    ["@semantic-release/github", { assignees: ["BrainerVirus"] }],
  ],
};
