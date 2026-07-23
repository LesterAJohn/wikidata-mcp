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
