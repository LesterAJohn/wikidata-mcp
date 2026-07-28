# wikidata-mcp

MCP server for Wikidata data access APIs, built from the `skeleton-mcp` architecture and adapted for Wikidata-specific tools.

## Scope

This server provides MCP tools for all major interfaces listed on Wikidata data access docs:

- MediaWiki Action API (`/w/api.php`)
- Linked Data Interface (`Special:EntityData`)
- Wikidata Query Service (SPARQL)
- Wikibase REST API
- Wikibase GraphQL
- Recent Changes (API snapshot workflow)
- Wikidata Vector Database (generic request)
- Wikimedia Enterprise API (generic request)
- Official Wikidata MCP endpoint metadata

## Tool Catalog

Read-oriented tools:

- `wikidata_connection_info`
- `wikidata_list_access_methods`
- `wikidata_query_suggestion`
- `wikidata_user_session_info`
- `wikidata_search_entities`
- `wikidata_get_entities`
- `wikidata_entity_data`
- `wikidata_sparql_query`
- `wikidata_graphql_query`
- `wikidata_recent_changes`
- `wikidata_mcp_info`

Generic action/request tools:

- `wikidata_setup_user`
- `wikidata_action_api_request`
- `wikidata_rest_api_request`
- `wikidata_vector_db_request`
- `wikidata_enterprise_request`

## Detailed Tool Definitions

All tools return a JSON text payload using the same envelope:

```json
{
  "ok": true,
  "status": 200,
  "data": {}
}
```

On errors, tools return:

```json
{
  "ok": false,
  "status": 4xx_or_5xx,
  "error": "message",
  "details": {}
}
```

### `wikidata_connection_info`

- Use when: You need server identity, endpoint defaults, and auth posture before calling other tools.
- Do not use when: You already validated configuration in the current session.
- Risk: Read-only.
- Permissions/prerequisites: None.
- Environment-selection behavior: Returns currently loaded runtime environment and endpoint configuration.
- Parameters: none.
- Response shape:
  - `data.server.name` (string)
  - `data.server.version` (string)
  - `data.server.adminAuthConfigured` (boolean)
  - `data.wikidata` (object with endpoint settings)
- Common failures: Misconfigured environment variables can surface as incomplete endpoint data.
- Recommended tools:
  - Before: none
  - After: `wikidata_list_access_methods`, then one of the request/query tools
- Example:

```json
{ "name": "wikidata_connection_info", "arguments": {} }
```

### `wikidata_list_access_methods`

- Use when: You need a capability map of supported Wikidata interfaces.
- Do not use when: You only need one known endpoint.
- Risk: Read-only.
- Permissions/prerequisites: None.
- Environment-selection behavior: Lists methods available in this server build/runtime.
- Parameters: none.
- Response shape: `data.methods` (array of endpoint/method descriptors).
- Common failures: Rare; only server/runtime failures.
- Recommended tools:
  - Before: `wikidata_connection_info`
  - After: choose a specific tool (`wikidata_sparql_query`, `wikidata_action_api_request`, etc.)
- Example:

```json
{ "name": "wikidata_list_access_methods", "arguments": {} }
```

### `wikidata_query_suggestion`

- Use when: You want the MCP to recommend which Wikidata tool to call next, inspect a tool's input schema, or discover the safest order to combine multiple tools in a workflow.
- Do not use when: You already know the exact tool and parameters you need.
- Risk: Read-only.
- Permissions/prerequisites: None.
- Environment-selection behavior: Returns recommendations based on this server's registered tool catalog.
- Parameters and constraints:
  - `goal` (optional string, min length 1): Natural-language task description used for ranking tool recommendations.
  - `toolName` (optional string, min length 1): Exact tool name for schema lookup.
  - `includeSchema` (optional boolean, default `true`): Include parameter definitions.
  - `includeExamples` (optional boolean, default `true`): Include example argument payloads.
  - `includeAllTools` (optional boolean, default `false`): Return the full catalog instead of top matches.
  - `limit` (optional integer, default `5`, max `20`): Maximum number of ranked suggestions.
- Response shape:
  - `data.query` (string or `null`)
  - `data.totalTools` (integer)
  - `data.matchedTools` (array of recommendation objects)
  - `data.guidance` (array of workflow hints) when using goal-based recommendation
- Common failures:
  - Unknown `toolName` returns `404`
  - Validation failure if both `goal` and `toolName` are omitted and the MCP client enforces local validation rules more strictly than the server
- Recommended tools:
  - Before: `wikidata_connection_info`, `wikidata_list_access_methods`
  - After: whichever suggested tool matches the recommended workflow
- Example: ranked recommendation by goal

```json
{
  "name": "wikidata_query_suggestion",
  "arguments": {
    "goal": "Find a person by label, inspect claims, then run a SPARQL query",
    "limit": 4
  }
}
```

- Example: exact schema lookup

```json
{
  "name": "wikidata_query_suggestion",
  "arguments": {
    "toolName": "wikidata_action_api_request"
  }
}
```

### `wikidata_search_entities`

- Use when: You need candidate entities by text (`wbsearchentities`).
- Do not use when: You already have IDs; use `wikidata_get_entities`.
- Risk: Read-only.
- Permissions/prerequisites: None.
- Environment-selection behavior: Uses configured Action API endpoint.
- Parameters and constraints:
  - `search` (string, required, min length 1)
  - `language` (string, optional, default `en`, min length 2)
  - `limit` (integer, optional, default `10`, max `50`)
  - `entityType` (enum: `item|property|lexeme|form|sense`, default `item`)
  - `continueToken` (integer >= 0, optional)
- Response shape: `data` is the Action API search result payload.
- Common failures:
  - Validation errors for bad `limit`/empty `search`
  - Upstream API throttling (`429`) or maxlag pressure
- Recommended tools:
  - Before: `wikidata_connection_info`
  - After: `wikidata_get_entities`, `wikidata_entity_data`
- Example:

```json
{
  "name": "wikidata_search_entities",
  "arguments": { "search": "Ada Lovelace", "language": "en", "limit": 5 }
}
```

### `wikidata_get_entities`

- Use when: You need entity documents by known IDs (`wbgetentities`).
- Do not use when: You only need label lookup by text; use `wikidata_search_entities` first.
- Risk: Read-only.
- Permissions/prerequisites: None.
- Environment-selection behavior: Uses configured Action API endpoint.
- Parameters and constraints:
  - `ids` (required): either a non-empty string or non-empty string array
  - `languages` (optional string)
  - `props` (optional string)
- Response shape: `data` is the Action API entities payload.
- Common failures:
  - Invalid/malformed IDs
  - Upstream API transport errors
- Recommended tools:
  - Before: `wikidata_search_entities`
  - After: `wikidata_entity_data`, `wikidata_sparql_query`
- Example:

```json
{
  "name": "wikidata_get_entities",
  "arguments": { "ids": ["Q42", "Q1"], "languages": "en", "props": "labels|descriptions|claims" }
}
```

### `wikidata_setup_user`

- Use when: You need authenticated user-scoped session setup for mutating Action API workflows.
- Do not use when: You only run anonymous read queries.
- Risk: Mutating (session state and remote auth context).
- Permissions/prerequisites:
  - Valid Wikidata credentials
  - Proper secret handling in your MCP client
- Environment-selection behavior: Creates/updates session under the specified `userId` and optional `sessionId`.
- Parameters and constraints:
  - `userId` (string, default `default`)
  - `username` (string, required)
  - `password` (string, required, sensitive)
  - `sessionId` (string, optional)
- Response shape: `data` includes session metadata (without exposing raw cookie material).
- Common failures:
  - Invalid credentials
  - CSRF/login handshake failures
- Recommended tools:
  - Before: `wikidata_connection_info`
  - After: `wikidata_user_session_info`, `wikidata_action_api_request`
- Safety warning: Never log or store plaintext credentials in prompts/history.
- Example:

```json
{
  "name": "wikidata_setup_user",
  "arguments": { "userId": "analyst-1", "username": "<user>", "password": "<secret>" }
}
```

### `wikidata_user_session_info`

- Use when: You need to confirm available sessions for a user scope before authenticated calls.
- Do not use when: You are not using authenticated workflows.
- Risk: Read-only.
- Permissions/prerequisites: Existing session entries for the `userId`.
- Environment-selection behavior: Reads session index scoped by `userId`.
- Parameters and constraints:
  - `userId` (string, default `default`)
- Response shape: `data` contains user-session inventory and metadata.
- Common failures: Missing/expired sessions in downstream auth flows (not usually here).
- Recommended tools:
  - Before: `wikidata_setup_user`
  - After: `wikidata_action_api_request`
- Example:

```json
{
  "name": "wikidata_user_session_info",
  "arguments": { "userId": "analyst-1" }
}
```

### `wikidata_action_api_request`

- Use when: You need generic MediaWiki Action API access, including `wb*` actions.
- Do not use when: A dedicated higher-level tool already covers your use case.
- Risk: Read-only or mutating depending on `method`/`params.action`.
- Permissions/prerequisites:
  - If `MCP_ADMIN_AUTH_KEY` is set, mutating operations require `authorizationKey`
  - For authenticated actions, provide valid `userId` and optional `sessionId`
- Environment-selection behavior:
  - Session selection by `userId`/`sessionId`
  - CSRF token injection for mutating actions
- Parameters and constraints:
  - `method` (enum `GET|POST`, default `GET`)
  - `params` (required object with string keys and string/number/boolean values)
  - `userId` (string, default `default`)
  - `sessionId` (optional string)
  - `headers` (optional string map)
  - `authorizationKey` (optional string; required for protected mutations)
- Response shape: `data` is upstream Action API response.
- Common failures:
  - Unauthorized (`401`) when protected mutation lacks/has wrong `authorizationKey`
  - Missing auth session for user-scoped mutations
  - API validation failures on `action`-specific params
- Recommended tools:
  - Before: `wikidata_setup_user`, `wikidata_user_session_info`
  - After: `wikidata_recent_changes` to verify change visibility
- Safety warning: Mutating calls can write to Wikidata. Prefer sandbox/test entities.
- Example:

```json
{
  "name": "wikidata_action_api_request",
  "arguments": {
    "method": "GET",
    "params": { "action": "wbgetentities", "ids": "Q42", "format": "json" },
    "userId": "default"
  }
}
```

### `wikidata_entity_data`

- Use when: You need Linked Data representations via `Special:EntityData`.
- Do not use when: You only need Action API JSON entity blobs.
- Risk: Read-only.
- Permissions/prerequisites: None.
- Environment-selection behavior: Uses configured EntityData base URL.
- Parameters and constraints:
  - `entityId` (required regex `^[QP][1-9]\d*$`, case-insensitive)
  - `format` (enum `json|rdf|ttl|nt|jsonld`, default `json`)
  - `revision` (optional positive integer or string)
  - `flavor` (optional enum `full|dump|simple`)
- Response shape: `data` contains requested linked-data representation.
- Common failures:
  - Invalid entity IDs
  - Unsupported format/flavor combinations
- Recommended tools:
  - Before: `wikidata_get_entities`
  - After: `wikidata_sparql_query`
- Example:

```json
{
  "name": "wikidata_entity_data",
  "arguments": { "entityId": "Q42", "format": "jsonld" }
}
```

### `wikidata_sparql_query`

- Use when: You need graph joins, filtering, and set operations via WDQS SPARQL.
- Do not use when: Simple entity fetches are enough (`wikidata_get_entities`).
- Risk: Read-only.
- Permissions/prerequisites: None.
- Environment-selection behavior: Uses configured SPARQL endpoint.
- Parameters and constraints:
  - `query` (string, required, min length 1)
  - `format` (enum `json|csv|tsv|xml`, default `json`)
- Response shape: `data` matches the selected WDQS output format.
- Common failures:
  - Query timeouts for broad scans
  - Syntax errors in SPARQL
  - Service throttling / query limits
- Recommended tools:
  - Before: `wikidata_search_entities` to discover IDs
  - After: `wikidata_get_entities` to enrich selected rows
- Example:

```json
{
  "name": "wikidata_sparql_query",
  "arguments": {
    "query": "SELECT ?item WHERE { ?item wdt:P31 wd:Q5 } LIMIT 10",
    "format": "json"
  }
}
```

### `wikidata_rest_api_request`

- Use when: You need generic Wikibase REST access (`/w/rest.php/wikibase/v1`).
- Do not use when: Action API semantics are required (`wikidata_action_api_request`).
- Risk: Read-only or mutating based on HTTP method.
- Permissions/prerequisites:
  - If `MCP_ADMIN_AUTH_KEY` is set, non-read methods require `authorizationKey`
- Environment-selection behavior: Normalizes path and routes to configured REST base URL.
- Parameters and constraints:
  - `method` (string, default `GET`)
  - `path` (string, required)
  - `query` (optional map of string/number/boolean)
  - `body` (optional, any JSON)
  - `headers` (optional string map)
  - `authorizationKey` (optional string; required for protected mutations)
- Response shape: `data` is upstream REST response payload.
- Common failures:
  - Unauthorized (`401`) on protected mutating methods
  - Path mistakes causing `404`
  - Invalid body shape (`400`)
- Recommended tools:
  - Before: `wikidata_connection_info`
  - After: `wikidata_recent_changes` when writes are involved
- Safety warning: `POST/PUT/PATCH/DELETE` can change remote state.
- Example:

```json
{
  "name": "wikidata_rest_api_request",
  "arguments": { "method": "GET", "path": "/entities/items/Q42" }
}
```

### `wikidata_graphql_query`

- Use when: You want typed graph retrieval via GraphQL.
- Do not use when: Endpoint-specific REST resources are a better fit.
- Risk: Read-only.
- Permissions/prerequisites: None (subject to endpoint policy).
- Environment-selection behavior: Uses configured GraphQL endpoint.
- Parameters and constraints:
  - `query` (string, required)
  - `variables` (optional object)
  - `operationName` (optional string)
- Response shape: `data` is GraphQL response (`data` and/or `errors` from upstream).
- Common failures:
  - GraphQL schema validation errors
  - Resolver timeouts for expensive queries
- Recommended tools:
  - Before: `wikidata_list_access_methods`
  - After: `wikidata_get_entities` for ID-based expansion
- Example:

```json
{
  "name": "wikidata_graphql_query",
  "arguments": {
    "query": "query($id:String!){ entity(id:$id){ id label } }",
    "variables": { "id": "Q42" }
  }
}
```

### `wikidata_recent_changes`

- Use when: You need recent edit/log/change stream snapshots for monitoring.
- Do not use when: You need full historical analysis (use external pipelines).
- Risk: Read-only.
- Permissions/prerequisites: None.
- Environment-selection behavior: Uses configured recent changes source.
- Parameters and constraints:
  - `limit` (integer, default `10`, max `500`)
  - `namespace` (optional integer)
  - `type` (optional enum `edit|new|log|external|categorize`)
- Response shape: `data` contains recent changes list and metadata.
- Common failures: Throttling or transient upstream API errors.
- Recommended tools:
  - Before: none
  - After: `wikidata_action_api_request`/`wikidata_rest_api_request` verification workflows
- Example:

```json
{
  "name": "wikidata_recent_changes",
  "arguments": { "limit": 20, "type": "edit" }
}
```

### `wikidata_vector_db_request`

- Use when: You need generic Wikimedia Vector DB API access.
- Do not use when: Standard Wikidata entity/query endpoints satisfy the use case.
- Risk: Read-only or mutating based on HTTP method.
- Permissions/prerequisites:
  - If `MCP_ADMIN_AUTH_KEY` is set, mutating methods require `authorizationKey`
- Environment-selection behavior: Normalizes path and routes to configured vector DB base URL.
- Parameters and constraints:
  - `method` (string, default `GET`)
  - `path` (string, default `/`)
  - `query` (optional map of string/number/boolean)
  - `body` (optional JSON)
  - `headers` (optional string map)
  - `authorizationKey` (optional string; required for protected mutations)
- Response shape: `data` is upstream vector service response.
- Common failures:
  - Unauthorized (`401`) for protected mutations
  - Endpoint/path mismatches
- Recommended tools:
  - Before: `wikidata_connection_info`
  - After: domain-specific post-processing in your client
- Safety warning: Non-GET methods may persist or alter vector-side data.
- Example:

```json
{
  "name": "wikidata_vector_db_request",
  "arguments": { "method": "GET", "path": "/health" }
}
```

### `wikidata_enterprise_request`

- Use when: You need Wikimedia Enterprise Wikidata endpoints.
- Do not use when: Public Wikidata interfaces are sufficient.
- Risk: High-risk mutating gate (always admin-gated in this server).
- Permissions/prerequisites:
  - `MCP_ADMIN_AUTH_KEY` configured and valid `authorizationKey` supplied
  - `WIKIDATA_ENTERPRISE_API_KEY` configured in server env
- Environment-selection behavior: Routes to configured enterprise base URL with enterprise auth.
- Parameters and constraints:
  - `method` (string, default `GET`)
  - `path` (string, required)
  - `query` (optional map of string/number/boolean)
  - `body` (optional JSON)
  - `headers` (optional string map)
  - `authorizationKey` (string, required when admin key is enabled)
- Response shape: `data` is enterprise API response payload.
- Common failures:
  - Unauthorized (`401`) if `authorizationKey` is missing/invalid
  - Enterprise API key missing/invalid
  - Path/contract mismatches
- Recommended tools:
  - Before: `wikidata_connection_info`
  - After: downstream ETL/validation tooling
- Safety warning: Treat enterprise endpoints and payloads as potentially sensitive/commercially scoped.
- Example:

```json
{
  "name": "wikidata_enterprise_request",
  "arguments": {
    "method": "GET",
    "path": "/datasets/current/snapshot",
    "authorizationKey": "<admin-key>"
  }
}
```

### `wikidata_mcp_info`

- Use when: You need metadata about official Wikidata MCP ecosystem references.
- Do not use when: You only need runtime endpoint configuration (`wikidata_connection_info`).
- Risk: Read-only.
- Permissions/prerequisites: None.
- Environment-selection behavior: Returns metadata from service client configuration/static mapping.
- Parameters: none.
- Response shape: `data` includes MCP ecosystem metadata.
- Common failures: Rare; runtime/service-client metadata loading issues.
- Recommended tools:
  - Before: none
  - After: `wikidata_connection_info` for local runtime details
- Example:

```json
{ "name": "wikidata_mcp_info", "arguments": {} }
```

## Multi-User Session Framework

- `wikidata_setup_user` accepts `userId`, `username`, `password`, and optional `sessionId`.
- Sessions are stored per `userId`, so different MCP users can keep isolated Wikidata auth state.
- `wikidata_user_session_info` lists sessions for one `userId` without exposing cookie material.
- `wikidata_action_api_request` accepts `userId` and `sessionId` to run requests in that user scope.
- For mutating Action API calls, CSRF token injection is handled from the selected user session.

## Authorization Model

- If `MCP_ADMIN_AUTH_KEY` is empty, all tools are open.
- If `MCP_ADMIN_AUTH_KEY` is set:
- Mutating Action API calls (for example `wbsetlabel`, `wbeditentity`) require `authorizationKey`.
- Non-GET REST/Vector requests require `authorizationKey`.
- `wikidata_enterprise_request` requires `authorizationKey`.

## Wikimedia API Etiquette

This server sets headers and supports `maxlag`, but you should still:

- Set a descriptive `WIKIDATA_USER_AGENT`.
- Keep request rates reasonable.
- Respect `429` and retry-after behavior.
- Prefer narrow WDQS queries and avoid broad scans.

## Environment Variables

Use `.env.example` as the reference source.

Key variables:

- `WIKIDATA_ACTION_API_BASE_URL`
- `WIKIDATA_ENTITY_DATA_BASE_URL`
- `WIKIDATA_SPARQL_ENDPOINT`
- `WIKIDATA_REST_API_BASE_URL`
- `WIKIDATA_GRAPHQL_ENDPOINT`
- `WIKIDATA_EVENTSTREAMS_URL`
- `WIKIDATA_VECTOR_DB_BASE_URL`
- `WIKIDATA_ENTERPRISE_BASE_URL`
- `WIKIDATA_ENTERPRISE_API_KEY`
- `WIKIDATA_USER_AGENT`
- `WIKIDATA_TIMEOUT_MS`
- `WIKIDATA_MAXLAG`

HTTP transport variables:

- `MCP_HTTP_HOST`
- `MCP_HTTP_PORT`
- `MCP_HTTP_PATH`
- `MCP_HTTP_HEALTH_PATH`
- `MCP_HTTP_AUTH_MODE`
- `MCP_HTTP_AUTH_TOKENS`

## Quick Start

1. Install dependencies:

```bash
npm install
```

2. Create runtime config:

```bash
cp .env.example .env
```

3. Start in stdio mode:

```bash
npm run start:stdio
```

4. Or start HTTP mode:

```bash
npm run start:http
```

5. Run tests:

```bash
npm test
```

## MCP Client Registration

Stdio example:

```json
{
  "mcpServers": {
    "wikidata-mcp": {
      "command": "npm",
      "args": ["run", "start:stdio"],
      "cwd": "/Users/lesterjohn/Documents/GitHub/wikidata-mcp"
    }
  }
}
```

HTTP endpoint (when running `start:http`):

- `http://127.0.0.1:3000/mcp`

## Tests Added For This Solution

- `tests/server.integration.test.js`: Wikidata tool registration and auth rules.
- `tests/http.integration.test.js`: HTTP MCP auth and health endpoint behavior.
- `tests/wikidata-service.test.js`: Wikidata API request composition and enterprise-key enforcement.
