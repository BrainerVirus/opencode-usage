# Changelog

All notable changes to `@brainervirus/opencode-usage` are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [0.1.1] - 2026-12-26

### Added
- Native OpenCode Desktop (`./gui-experimental`, contract `1.22`) Usage modal, titlebar button, composer pill, and Settings › Plugins toggles.
- Dynamic multi-subscription aggregation across OpenCode Go/Console, `provider-usage.<providerID>` RPC plugins (including `opencode-gemini-agent`), and Google AI Ultra (core `data.google` + opt-in `readGooglePlanDirect`).
- Server-side `opencode-usage` RPC, `usage_limits` tool, and `/limits` slash command.
