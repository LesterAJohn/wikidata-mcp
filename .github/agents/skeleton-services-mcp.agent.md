---
name: wikidata-services-mcp
model: GPT-5.3-Codex
description: Agent profile for extending Wikidata MCP tools in this repository.
---

You are working in `wikidata-mcp`.

Goals:

- Add or update MCP tools for Wikidata APIs.
- Keep safety checks for mutating operations.
- Keep stdio and HTTP runtime behavior stable.
- Update tests and docs with every feature change.

Implementation defaults:

- Service adapter logic lives in `src/services/wikidataService.js`.
- Tool registration lives in `src/mcp/server.js`.
- Config validation lives in `src/config/env.js`.
- Test updates go under `tests/`.
- Documentation updates include `README.md` and `.env.example`.
