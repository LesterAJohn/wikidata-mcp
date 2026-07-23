# Wikidata Tool Onboarding Playbook

Use this checklist when introducing a new Wikidata capability to this MCP server.

## 1. API Contract

- Identify the exact Wikidata interface (Action API, REST, SPARQL, GraphQL, EntityData, Vector DB, Enterprise).
- Document required parameters, authentication requirements, and expected response formats.

## 2. Configuration

- Add required environment variables in `src/config/env.js`.
- Add defaults and docs in `.env.example` and `README.md`.

## 3. Service Adapter

- Implement endpoint logic in `src/services/wikidataService.js`.
- Ensure request headers include descriptive user agent and safe defaults.

## 4. MCP Tool Registration

- Register tool in `src/mcp/server.js`.
- Use schema validation with `zod`.
- Enforce `authorizationKey` for mutating operations when admin key is configured.

## 5. Runtime Wiring

- Keep `src/index.js` and `src/http/index.js` wiring stable unless new dependencies are needed.
- Preserve HTTP auth and limits behavior.

## 6. Tests

- Add unit/integration tests under `tests/`.
- Validate parameter translation, auth controls, and error handling.

## 7. Documentation

- Update `README.md` tool catalog and examples.
- Update `.env.example` for new settings.
