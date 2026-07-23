import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";

const MUTATING_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);
const MUTATING_ACTIONS = new Set([
  "wbeditentity",
  "wbsetlabel",
  "wbsetdescription",
  "wbsetaliases",
  "wbsetsitelink",
  "wbsetclaim",
  "wbcreateclaim",
  "wbremoveclaims",
  "wbmergeitems",
  "wbmergelexemes"
]);

function normalizeMethod(method) {
  return String(method ?? "GET").trim().toUpperCase();
}

function normalizePath(path) {
  const raw = String(path ?? "").trim();
  if (!raw) {
    return "/";
  }
  return raw.startsWith("/") ? raw : `/${raw}`;
}

function toJsonText(value) {
  return {
    content: [
      {
        type: "text",
        text: JSON.stringify(value, null, 2)
      }
    ]
  };
}

function classifyToolError(error) {
  const status = Number(error?.status ?? error?.statusCode ?? 500);
  const message = error instanceof Error ? error.message : String(error);

  return {
    ok: false,
    status: Number.isFinite(status) ? status : 500,
    error: message,
    details: error?.response ?? undefined
  };
}

export function createMcpServer({ name, version, serviceClient }) {
  const server = new McpServer({ name, version });
  const adminAuthKey = String(process.env.MCP_ADMIN_AUTH_KEY ?? "");

  function withErrorHandling(handler) {
    return async (args) => {
      try {
        return toJsonText(await handler(args));
      } catch (error) {
        return {
          ...toJsonText(classifyToolError(error)),
          isError: true
        };
      }
    };
  }

  function assertAuthorized(authorizationKey) {
    if (!adminAuthKey) {
      return;
    }

    if (!authorizationKey || authorizationKey !== adminAuthKey) {
      const unauthorized = new Error("Unauthorized: invalid authorizationKey for mutating API operation");
      unauthorized.status = 401;
      throw unauthorized;
    }
  }

  server.tool(
    "wikidata_connection_info",
    "Use this to inspect the MCP server identity, endpoint defaults, and whether admin authorization is enabled before calling other Wikidata tools.",
    {},
    withErrorHandling(async () => ({
      ok: true,
      status: 200,
      data: {
        server: {
          name,
          version,
          adminAuthConfigured: Boolean(adminAuthKey)
        },
        wikidata: serviceClient.getConnectionInfo()
      }
    }))
  );

  server.tool(
    "wikidata_list_access_methods",
    "Use this to discover the supported Wikidata access methods and the kinds of data workflows this MCP server can perform.",
    {},
    withErrorHandling(async () => ({
      ok: true,
      status: 200,
      data: {
        methods: serviceClient.listKnownEndpoints()
      }
    }))
  );

  server.tool(
    "wikidata_search_entities",
    "Use this for finding candidate Wikidata entities by label, alias, or text search. It wraps the MediaWiki Action API wbsearchentities endpoint and is the best first step for entity discovery.",
    {
      search: z.string().min(1),
      language: z.string().min(2).default("en"),
      limit: z.number().int().positive().max(50).default(10),
      entityType: z.enum(["item", "property", "lexeme", "form", "sense"]).default("item"),
      continueToken: z.number().int().nonnegative().optional()
    },
    withErrorHandling(async ({ search, language, limit, entityType, continueToken }) => ({
      ok: true,
      status: 200,
      data: await serviceClient.searchEntities({
        search,
        language,
        limit,
        entityType,
        continueToken
      })
    }))
  );

  server.tool(
    "wikidata_get_entities",
    "Use this to retrieve full entity metadata for one or more Wikidata items, properties, or lexemes by ID. It wraps wbgetentities and is ideal when you already know the entity identifiers.",
    {
      ids: z.union([z.string().min(1), z.array(z.string().min(1)).min(1)]),
      languages: z.string().optional(),
      props: z.string().optional()
    },
    withErrorHandling(async ({ ids, languages, props }) => ({
      ok: true,
      status: 200,
      data: await serviceClient.getEntities({ ids, languages, props })
    }))
  );

  server.tool(
    "wikidata_setup_user",
    "Use this to create a user-scoped session for authenticated workflows. It prepares login state, CSRF handling, and per-user session storage for future authenticated requests.",
    {
      userId: z.string().min(1).default("default"),
      username: z.string().min(1),
      password: z.string().min(1),
      sessionId: z.string().min(1).optional()
    },
    withErrorHandling(async ({ userId, username, password, sessionId }) => ({
      ok: true,
      status: 200,
      data: await serviceClient.setupUserSession({ userId, username, password, sessionId })
    }))
  );

  server.tool(
    "wikidata_user_session_info",
    "Use this to inspect stored authenticated Wikidata sessions for a specific MCP user scope. It helps you verify which user sessions are available before making authenticated calls.",
    {
      userId: z.string().min(1).default("default")
    },
    withErrorHandling(async ({ userId }) => ({
      ok: true,
      status: 200,
      data: serviceClient.getUserSessionInfo({ userId })
    }))
  );

  server.tool(
    "wikidata_action_api_request",
    "Use this for generic MediaWiki Action API calls against Wikidata, including read-only queries and authenticated mutating actions such as wbsetlabel or wbcreateclaim. Provide a userId/sessionId for authenticated flows and an authorizationKey for mutating operations when admin protection is enabled.",
    {
      method: z.enum(["GET", "POST"]).default("GET"),
      params: z.record(z.string(), z.union([z.string(), z.number(), z.boolean()])),
      userId: z.string().min(1).default("default"),
      sessionId: z.string().min(1).optional(),
      headers: z.record(z.string(), z.string()).optional(),
      authorizationKey: z.string().min(1).optional()
    },
    withErrorHandling(async ({ method, params, userId, sessionId, headers, authorizationKey }) => {
      const upperMethod = normalizeMethod(method);
      const action = String(params.action ?? "").toLowerCase();
      if (upperMethod !== "GET" || MUTATING_ACTIONS.has(action)) {
        assertAuthorized(authorizationKey);
      }

      return {
        ok: true,
        status: 200,
        data: await serviceClient.actionApiRequest({
          method: upperMethod,
          params,
          userId,
          sessionId,
          headers
        })
      };
    })
  );

  server.tool(
    "wikidata_entity_data",
    "Use this to fetch entity payloads from the Linked Data interface via Special:EntityData. It is useful when you need RDF/JSON/TTL/entity dump representations for a specific entity ID.",
    {
      entityId: z.string().regex(/^[QP][1-9]\d*$/i),
      format: z.enum(["json", "rdf", "ttl", "nt", "jsonld"]).default("json"),
      revision: z.union([z.string(), z.number().int().positive()]).optional(),
      flavor: z.enum(["full", "dump", "simple"]).optional()
    },
    withErrorHandling(async ({ entityId, format, revision, flavor }) => ({
      ok: true,
      status: 200,
      data: await serviceClient.getEntityData({ entityId, format, revision, flavor })
    }))
  );

  server.tool(
    "wikidata_sparql_query",
    "Use this to execute a SPARQL query against the Wikidata Query Service endpoint for complex graph queries, joins, and structured data retrieval across entities and properties.",
    {
      query: z.string().min(1),
      format: z.enum(["json", "csv", "tsv", "xml"]).default("json")
    },
    withErrorHandling(async ({ query, format }) => ({
      ok: true,
      status: 200,
      data: await serviceClient.sparqlQuery({ query, format })
    }))
  );

  server.tool(
    "wikidata_rest_api_request",
    "Use this for generic calls to the Wikibase REST API under /w/rest.php/wikibase/v1. It is the right tool for REST-style resource access and can be used for both read-only and mutating operations when authorization is configured.",
    {
      method: z.string().min(1).default("GET"),
      path: z.string().min(1),
      query: z.record(z.string(), z.union([z.string(), z.number(), z.boolean()])).optional(),
      body: z.unknown().optional(),
      headers: z.record(z.string(), z.string()).optional(),
      authorizationKey: z.string().min(1).optional()
    },
    withErrorHandling(async ({ method, path, query, body, headers, authorizationKey }) => {
      const upperMethod = normalizeMethod(method);
      if (MUTATING_METHODS.has(upperMethod)) {
        assertAuthorized(authorizationKey);
      }

      return {
        ok: true,
        status: 200,
        data: await serviceClient.restApiRequest({
          method: upperMethod,
          path: normalizePath(path),
          query,
          body,
          headers
        })
      };
    })
  );

  server.tool(
    "wikidata_graphql_query",
    "Use this to execute a GraphQL query against the Wikibase GraphQL endpoint when you want a structured query response instead of REST-style resource access.",
    {
      query: z.string().min(1),
      variables: z.record(z.string(), z.unknown()).optional(),
      operationName: z.string().optional()
    },
    withErrorHandling(async ({ query, variables, operationName }) => ({
      ok: true,
      status: 200,
      data: await serviceClient.graphqlQuery({ query, variables, operationName })
    }))
  );

  server.tool(
    "wikidata_recent_changes",
    "Use this to retrieve recent Wikidata change activity for monitoring, audit, or change-tracking workflows. It wraps the MediaWiki recent changes API and is useful for observing edits and updates.",
    {
      limit: z.number().int().positive().max(500).default(10),
      namespace: z.number().int().optional(),
      type: z.enum(["edit", "new", "log", "external", "categorize"]).optional()
    },
    withErrorHandling(async ({ limit, namespace, type }) => ({
      ok: true,
      status: 200,
      data: await serviceClient.getRecentChanges({ limit, namespace, type })
    }))
  );

  server.tool(
    "wikidata_vector_db_request",
    "Use this for generic requests to the Wikimedia Vector Database API when you need vector or retrieval-oriented access capabilities beyond the standard entity APIs.",
    {
      method: z.string().min(1).default("GET"),
      path: z.string().min(1).default("/"),
      query: z.record(z.string(), z.union([z.string(), z.number(), z.boolean()])).optional(),
      body: z.unknown().optional(),
      headers: z.record(z.string(), z.string()).optional(),
      authorizationKey: z.string().min(1).optional()
    },
    withErrorHandling(async ({ method, path, query, body, headers, authorizationKey }) => {
      const upperMethod = normalizeMethod(method);
      if (MUTATING_METHODS.has(upperMethod)) {
        assertAuthorized(authorizationKey);
      }

      return {
        ok: true,
        status: 200,
        data: await serviceClient.vectorDbRequest({
          method: upperMethod,
          path: normalizePath(path),
          query,
          body,
          headers
        })
      };
    })
  );

  server.tool(
    "wikidata_enterprise_request",
    "Use this for generic calls to Wikimedia Enterprise Wikidata APIs. It requires a configured enterprise API key and is intended for richer or enterprise-specific access patterns.",
    {
      method: z.string().min(1).default("GET"),
      path: z.string().min(1),
      query: z.record(z.string(), z.union([z.string(), z.number(), z.boolean()])).optional(),
      body: z.unknown().optional(),
      headers: z.record(z.string(), z.string()).optional(),
      authorizationKey: z.string().min(1).optional()
    },
    withErrorHandling(async ({ method, path, query, body, headers, authorizationKey }) => {
      assertAuthorized(authorizationKey);
      return {
        ok: true,
        status: 200,
        data: await serviceClient.enterpriseRequest({
          method: normalizeMethod(method),
          path: normalizePath(path),
          query,
          body,
          headers
        })
      };
    })
  );

  server.tool(
    "wikidata_mcp_info",
    "Use this to retrieve official metadata about the Wikidata MCP ecosystem and the relationship between this local server and the official Wikidata MCP endpoint.",
    {},
    withErrorHandling(async () => ({
      ok: true,
      status: 200,
      data: serviceClient.getMcpInfo()
    }))
  );

  return server;
}
