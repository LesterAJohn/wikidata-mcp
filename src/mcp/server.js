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
    "Return MCP server details and active Wikidata endpoint configuration.",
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
    "List Wikidata data-access methods represented by this MCP server.",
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
    "Search Wikidata entities with MediaWiki Action API wbsearchentities.",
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
    "Fetch Wikidata entities by id using wbgetentities.",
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
    "Set up an authenticated Wikidata user session (login token, login, CSRF token).",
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
    "List stored authenticated Wikidata sessions for a specific MCP user scope.",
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
    "Generic MediaWiki Action API call for Wikidata, including Wikibase actions.",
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
    "Fetch entity payload from Linked Data interface (Special:EntityData).",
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
    "Execute a SPARQL query against the Wikidata Query Service endpoint.",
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
    "Call Wikibase REST API endpoints under /w/rest.php/wikibase/v1.",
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
    "Execute a GraphQL query against the Wikibase GraphQL endpoint.",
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
    "Read recent Wikidata changes (API snapshot) aligned with recent-change monitoring workflows.",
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
    "Generic call to the Wikidata Vector Database API.",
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
    "Generic call to Wikimedia Enterprise Wikidata APIs.",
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
    "Return official Wikidata MCP endpoint information.",
    {},
    withErrorHandling(async () => ({
      ok: true,
      status: 200,
      data: serviceClient.getMcpInfo()
    }))
  );

  return server;
}
