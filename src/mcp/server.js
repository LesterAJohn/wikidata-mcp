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

const TOOL_DISCOVERY_KEYWORDS = {
  bootstrap: ["start", "bootstrap", "discover", "overview", "connection", "configuration", "endpoint"],
  auth: ["login", "authenticate", "session", "user", "password", "csrf", "credentials"],
  search: ["search", "find", "lookup", "label", "alias", "candidate"],
  entity: ["entity", "entities", "id", "claims", "labels", "descriptions", "metadata"],
  linkedData: ["rdf", "ttl", "nt", "jsonld", "linked data", "entitydata", "special:entitydata"],
  sparql: ["sparql", "wdqs", "graph query", "join", "triple", "query service"],
  rest: ["rest", "resource", "wikibase rest", "http path", "rest api"],
  graphql: ["graphql", "selection set", "graph ql"],
  monitoring: ["recent changes", "monitor", "audit", "stream", "change tracking"],
  vector: ["vector", "embedding", "retrieval", "semantic search"],
  enterprise: ["enterprise", "licensed", "api key", "snapshot"],
  mutate: ["edit", "write", "mutate", "update", "create", "delete", "remove", "merge", "set"]
};

const TOOL_CATALOG = [
  {
    name: "wikidata_connection_info",
    description:
      "Use this to inspect the MCP server identity, endpoint defaults, and whether admin authorization is enabled before calling other Wikidata tools.",
    category: "bootstrap",
    keywords: ["connection", "config", "server", "endpoint", "auth"],
    risk: "read-only",
    useCases: ["Inspect endpoint defaults", "Check whether admin auth is enabled"],
    recommendedBefore: [],
    recommendedAfter: ["wikidata_list_access_methods", "wikidata_query_suggestion"],
    parameters: {}
  },
  {
    name: "wikidata_list_access_methods",
    description:
      "Use this to discover the supported Wikidata access methods and the kinds of data workflows this MCP server can perform.",
    category: "bootstrap",
    keywords: ["discover", "capabilities", "methods", "interfaces", "endpoints"],
    risk: "read-only",
    useCases: ["See which upstream Wikidata interfaces are exposed", "Choose the right API family before querying"],
    recommendedBefore: ["wikidata_connection_info"],
    recommendedAfter: ["wikidata_query_suggestion", "wikidata_sparql_query", "wikidata_action_api_request"],
    parameters: {}
  },
  {
    name: "wikidata_search_entities",
    description:
      "Use this for finding candidate Wikidata entities by label, alias, or text search. It wraps the MediaWiki Action API wbsearchentities endpoint and is the best first step for entity discovery.",
    category: "search",
    keywords: ["search", "find", "label", "alias", "text", "discovery"],
    risk: "read-only",
    useCases: ["Find candidate Q/P/L IDs from text", "Resolve user text into canonical entity IDs"],
    recommendedBefore: ["wikidata_connection_info"],
    recommendedAfter: ["wikidata_get_entities", "wikidata_entity_data"],
    parameters: {
      search: { type: "string", required: true, minLength: 1, description: "Search text such as a label, alias, or phrase." },
      language: { type: "string", required: false, default: "en", minLength: 2, description: "Search language code." },
      limit: { type: "integer", required: false, default: 10, minimum: 1, maximum: 50, description: "Maximum number of results." },
      entityType: { type: "enum", required: false, default: "item", values: ["item", "property", "lexeme", "form", "sense"], description: "Entity type to search." },
      continueToken: { type: "integer", required: false, minimum: 0, description: "Pagination continuation token." }
    }
  },
  {
    name: "wikidata_get_entities",
    description:
      "Use this to retrieve full entity metadata for one or more Wikidata items, properties, or lexemes by ID. It wraps wbgetentities and is ideal when you already know the entity identifiers.",
    category: "entity",
    keywords: ["entity", "entities", "id", "claims", "labels", "descriptions", "metadata"],
    risk: "read-only",
    useCases: ["Fetch labels, descriptions, and claims by ID", "Expand a shortlist of known entity IDs"],
    recommendedBefore: ["wikidata_search_entities"],
    recommendedAfter: ["wikidata_entity_data", "wikidata_sparql_query"],
    parameters: {
      ids: { type: "string|string[]", required: true, description: "One entity ID or a non-empty array of entity IDs." },
      languages: { type: "string", required: false, description: "Pipe-separated language codes." },
      props: { type: "string", required: false, description: "Pipe-separated wbgetentities property groups." }
    }
  },
  {
    name: "wikidata_setup_user",
    description:
      "Use this to create a user-scoped session for authenticated workflows. It prepares login state, CSRF handling, and per-user session storage for future authenticated requests.",
    category: "auth",
    keywords: ["login", "authenticate", "session", "user", "csrf", "password"],
    risk: "mutating",
    useCases: ["Create a stored authenticated session", "Prepare for write operations through the Action API"],
    recommendedBefore: ["wikidata_connection_info"],
    recommendedAfter: ["wikidata_user_session_info", "wikidata_action_api_request"],
    parameters: {
      userId: { type: "string", required: false, default: "default", description: "Logical MCP user scope." },
      username: { type: "string", required: true, description: "Wikidata username." },
      password: { type: "string", required: true, sensitive: true, description: "Wikidata password or app password." },
      sessionId: { type: "string", required: false, description: "Optional stable session identifier." }
    }
  },
  {
    name: "wikidata_user_session_info",
    description:
      "Use this to inspect stored authenticated Wikidata sessions for a specific MCP user scope. It helps you verify which user sessions are available before making authenticated calls.",
    category: "auth",
    keywords: ["session", "auth", "user", "stored sessions"],
    risk: "read-only",
    useCases: ["Check available sessions", "Confirm the session scope to reuse"],
    recommendedBefore: ["wikidata_setup_user"],
    recommendedAfter: ["wikidata_action_api_request"],
    parameters: {
      userId: { type: "string", required: false, default: "default", description: "Logical MCP user scope." }
    }
  },
  {
    name: "wikidata_action_api_request",
    description:
      "Use this for generic MediaWiki Action API calls against Wikidata, including read-only queries and authenticated mutating actions such as wbsetlabel or wbcreateclaim. Provide a userId/sessionId for authenticated flows and an authorizationKey for mutating operations when admin protection is enabled.",
    category: "mutate",
    keywords: ["action api", "wbsetlabel", "wbcreateclaim", "mutate", "edit", "write"],
    risk: "read-only-or-mutating",
    useCases: ["Call unsupported wb* actions", "Perform authenticated mutations with session state"],
    recommendedBefore: ["wikidata_setup_user", "wikidata_user_session_info"],
    recommendedAfter: ["wikidata_recent_changes"],
    parameters: {
      method: { type: "enum", required: false, default: "GET", values: ["GET", "POST"], description: "HTTP method for the Action API request." },
      params: { type: "record<string, string|number|boolean>", required: true, description: "Action API parameters, including action-specific fields." },
      userId: { type: "string", required: false, default: "default", description: "Logical MCP user scope for session lookup." },
      sessionId: { type: "string", required: false, description: "Optional specific stored session ID." },
      headers: { type: "record<string, string>", required: false, description: "Additional HTTP headers." },
      authorizationKey: { type: "string", required: false, sensitive: true, description: "Admin authorization key for protected mutations." }
    }
  },
  {
    name: "wikidata_entity_data",
    description:
      "Use this to fetch entity payloads from the Linked Data interface via Special:EntityData. It is useful when you need RDF/JSON/TTL/entity dump representations for a specific entity ID.",
    category: "linkedData",
    keywords: ["rdf", "ttl", "jsonld", "linked data", "entitydata"],
    risk: "read-only",
    useCases: ["Fetch RDF, Turtle, JSON-LD, or JSON entity payloads", "Export a specific entity in linked-data formats"],
    recommendedBefore: ["wikidata_search_entities", "wikidata_get_entities"],
    recommendedAfter: [],
    parameters: {
      entityId: { type: "string", required: true, pattern: "^[QP][1-9]\\d*$", description: "Wikidata entity ID such as Q42 or P31." },
      format: { type: "enum", required: false, default: "json", values: ["json", "rdf", "ttl", "nt", "jsonld"], description: "Response format." },
      revision: { type: "string|integer", required: false, description: "Optional revision ID." },
      flavor: { type: "enum", required: false, values: ["full", "dump", "simple"], description: "EntityData flavor variant." }
    }
  },
  {
    name: "wikidata_sparql_query",
    description:
      "Use this to execute a SPARQL query against the Wikidata Query Service endpoint for complex graph queries, joins, and structured data retrieval across entities and properties.",
    category: "sparql",
    keywords: ["sparql", "wdqs", "graph", "join", "triple", "analytics"],
    risk: "read-only",
    useCases: ["Run joins across many entities", "Ask analytical graph queries against WDQS"],
    recommendedBefore: ["wikidata_connection_info"],
    recommendedAfter: [],
    parameters: {
      query: { type: "string", required: true, minLength: 1, description: "SPARQL query text." },
      format: { type: "enum", required: false, default: "json", values: ["json", "csv", "tsv", "xml"], description: "Response serialization format." }
    }
  },
  {
    name: "wikidata_rest_api_request",
    description:
      "Use this for generic calls to the Wikibase REST API under /w/rest.php/wikibase/v1. It is the right tool for REST-style resource access and can be used for both read-only and mutating operations when authorization is configured.",
    category: "rest",
    keywords: ["rest", "resource", "http", "path", "wikibase"],
    risk: "read-only-or-mutating",
    useCases: ["Call REST endpoints not covered by a dedicated tool", "Use resource-oriented Wikibase APIs"],
    recommendedBefore: ["wikidata_connection_info"],
    recommendedAfter: [],
    parameters: {
      method: { type: "string", required: false, default: "GET", description: "HTTP method." },
      path: { type: "string", required: true, description: "REST API path under /w/rest.php/wikibase/v1." },
      query: { type: "record<string, string|number|boolean>", required: false, description: "Query parameters." },
      body: { type: "unknown", required: false, description: "Request body." },
      headers: { type: "record<string, string>", required: false, description: "Additional HTTP headers." },
      authorizationKey: { type: "string", required: false, sensitive: true, description: "Admin authorization key for protected mutations." }
    }
  },
  {
    name: "wikidata_graphql_query",
    description:
      "Use this to execute a GraphQL query against the Wikibase GraphQL endpoint when you want a structured query response instead of REST-style resource access.",
    category: "graphql",
    keywords: ["graphql", "query", "selection", "variables"],
    risk: "read-only",
    useCases: ["Select specific fields through GraphQL", "Use GraphQL variables and operation names"],
    recommendedBefore: ["wikidata_connection_info"],
    recommendedAfter: [],
    parameters: {
      query: { type: "string", required: true, minLength: 1, description: "GraphQL document." },
      variables: { type: "record<string, unknown>", required: false, description: "Optional GraphQL variables." },
      operationName: { type: "string", required: false, description: "Named GraphQL operation to execute." }
    }
  },
  {
    name: "wikidata_recent_changes",
    description:
      "Use this to retrieve recent Wikidata change activity for monitoring, audit, or change-tracking workflows. It wraps the MediaWiki recent changes API and is useful for observing edits and updates.",
    category: "monitoring",
    keywords: ["recent changes", "monitor", "audit", "change tracking", "updates"],
    risk: "read-only",
    useCases: ["Inspect recent edit activity", "Verify that a mutation became visible"],
    recommendedBefore: ["wikidata_action_api_request"],
    recommendedAfter: [],
    parameters: {
      limit: { type: "integer", required: false, default: 10, minimum: 1, maximum: 500, description: "Maximum number of recent changes to return." },
      namespace: { type: "integer", required: false, description: "Optional namespace filter." },
      type: { type: "enum", required: false, values: ["edit", "new", "log", "external", "categorize"], description: "Recent change type filter." }
    }
  },
  {
    name: "wikidata_vector_db_request",
    description:
      "Use this for generic requests to the Wikimedia Vector Database API when you need vector or retrieval-oriented access capabilities beyond the standard entity APIs.",
    category: "vector",
    keywords: ["vector", "embedding", "retrieval", "semantic"],
    risk: "read-only-or-mutating",
    useCases: ["Call vector search or retrieval APIs", "Use endpoints outside the standard Wikibase surfaces"],
    recommendedBefore: ["wikidata_connection_info"],
    recommendedAfter: [],
    parameters: {
      method: { type: "string", required: false, default: "GET", description: "HTTP method." },
      path: { type: "string", required: false, default: "/", description: "Vector DB API path." },
      query: { type: "record<string, string|number|boolean>", required: false, description: "Query parameters." },
      body: { type: "unknown", required: false, description: "Request body." },
      headers: { type: "record<string, string>", required: false, description: "Additional HTTP headers." },
      authorizationKey: { type: "string", required: false, sensitive: true, description: "Admin authorization key for protected mutations." }
    }
  },
  {
    name: "wikidata_enterprise_request",
    description:
      "Use this for generic calls to Wikimedia Enterprise Wikidata APIs. It requires a configured enterprise API key and is intended for richer or enterprise-specific access patterns.",
    category: "enterprise",
    keywords: ["enterprise", "api key", "licensed", "snapshot"],
    risk: "mutating-or-protected",
    useCases: ["Call enterprise-only endpoints", "Use paid or richer Wikidata API surfaces"],
    recommendedBefore: ["wikidata_connection_info"],
    recommendedAfter: [],
    parameters: {
      method: { type: "string", required: false, default: "GET", description: "HTTP method." },
      path: { type: "string", required: true, description: "Enterprise API path." },
      query: { type: "record<string, string|number|boolean>", required: false, description: "Query parameters." },
      body: { type: "unknown", required: false, description: "Request body." },
      headers: { type: "record<string, string>", required: false, description: "Additional HTTP headers." },
      authorizationKey: { type: "string", required: false, sensitive: true, description: "Admin authorization key for access control." }
    }
  },
  {
    name: "wikidata_mcp_info",
    description:
      "Use this to retrieve official metadata about the Wikidata MCP ecosystem and the relationship between this local server and the official Wikidata MCP endpoint.",
    category: "bootstrap",
    keywords: ["mcp", "metadata", "official endpoint", "ecosystem"],
    risk: "read-only",
    useCases: ["Compare this server to the official Wikidata MCP endpoint", "Inspect MCP ecosystem metadata"],
    recommendedBefore: ["wikidata_connection_info"],
    recommendedAfter: [],
    parameters: {}
  }
];

const TOOL_CATALOG_BY_NAME = new Map(TOOL_CATALOG.map((tool) => [tool.name, tool]));

function normalizeDiscoveryText(value) {
  return String(value ?? "")
    .trim()
    .toLowerCase();
}

function categoryScore(category, queryText) {
  const keywords = TOOL_DISCOVERY_KEYWORDS[category] ?? [];
  return keywords.reduce((score, keyword) => score + (queryText.includes(keyword) ? 1 : 0), 0);
}

function scoreTool(tool, queryText) {
  if (!queryText) {
    return 0;
  }

  let score = categoryScore(tool.category, queryText);
  for (const keyword of tool.keywords ?? []) {
    if (queryText.includes(normalizeDiscoveryText(keyword))) {
      score += 2;
    }
  }

  if (queryText.includes(tool.name.replace(/^wikidata_/, "").replaceAll("_", " "))) {
    score += 4;
  }

  for (const useCase of tool.useCases ?? []) {
    const normalizedUseCase = normalizeDiscoveryText(useCase);
    if (normalizedUseCase && queryText.includes(normalizedUseCase)) {
      score += 3;
    }
  }

  if (queryText.includes("schema") || queryText.includes("parameter") || queryText.includes("arguments")) {
    score += 1;
  }

  if (tool.category === "search" && /(find|search|label|alias|text)/.test(queryText)) {
    score += 2;
  }

  return score;
}

function buildToolDiscoveryPayload({ goal, toolName, includeSchema, includeExamples, includeAllTools, limit }) {
  const shouldIncludeSchema = includeSchema !== false;
  const shouldIncludeExamples = includeExamples !== false;
  const shouldIncludeAllTools = includeAllTools === true;
  const maxResults = Number.isInteger(limit) && limit > 0 ? limit : 5;
  const normalizedToolName = String(toolName ?? "").trim();
  if (normalizedToolName) {
    const selected = TOOL_CATALOG_BY_NAME.get(normalizedToolName);
    if (!selected) {
      const notFound = new Error(`Unknown tool: ${normalizedToolName}`);
      notFound.status = 404;
      throw notFound;
    }

    return {
      query: goal ?? null,
      matchedTools: [
        {
          ...selected,
          parameters: shouldIncludeSchema ? selected.parameters : undefined,
          example: shouldIncludeExamples
            ? {
                name: selected.name,
                arguments: Object.fromEntries(
                  Object.entries(selected.parameters).flatMap(([key, definition]) => {
                    if (!shouldIncludeSchema) {
                      return [];
                    }
                    if (definition.default !== undefined) {
                      return [[key, definition.default]];
                    }
                    if (definition.required) {
                      return [[key, `<${definition.type}>`]];
                    }
                    return [];
                  })
                )
              }
            : undefined
        }
      ],
      totalTools: TOOL_CATALOG.length
    };
  }

  const queryText = normalizeDiscoveryText(goal);
  const scored = TOOL_CATALOG
    .map((tool) => ({ tool, score: scoreTool(tool, queryText) }))
    .filter(({ tool, score }) => shouldIncludeAllTools || !queryText || score > 0 || tool.category === "bootstrap")
    .sort((left, right) => right.score - left.score || left.tool.name.localeCompare(right.tool.name));

  const matchedTools = scored.slice(0, shouldIncludeAllTools ? TOOL_CATALOG.length : maxResults).map(({ tool, score }) => ({
    name: tool.name,
    description: tool.description,
    category: tool.category,
    risk: tool.risk,
    score,
    useCases: tool.useCases,
    recommendedBefore: tool.recommendedBefore,
    recommendedAfter: tool.recommendedAfter,
    parameters: shouldIncludeSchema ? tool.parameters : undefined,
    example: shouldIncludeExamples
      ? {
          name: tool.name,
          arguments: Object.fromEntries(
            Object.entries(tool.parameters).flatMap(([key, definition]) => {
              if (definition.default !== undefined) {
                return [[key, definition.default]];
              }
              if (definition.required) {
                return [[key, `<${definition.type}>`]];
              }
              return [];
            })
          )
        }
      : undefined
  }));

  return {
    query: goal ?? null,
    totalTools: TOOL_CATALOG.length,
    matchedTools,
    guidance: [
      "Start with wikidata_connection_info when you are unsure which endpoints or auth controls are active.",
      "Prefer dedicated tools such as wikidata_search_entities or wikidata_sparql_query before generic request tools.",
      "For write operations, establish a user session first and include authorizationKey whenever admin protection is enabled."
    ]
  };
}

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
    "wikidata_query_suggestion",
    "Use this to discover the schemas, fit, and recommended call order for the other Wikidata MCP tools. Provide a goal for ranked suggestions, or a toolName for exact schema discovery.",
    {
      goal: z.string().min(1).optional(),
      toolName: z.string().min(1).optional(),
      includeSchema: z.boolean().default(true),
      includeExamples: z.boolean().default(true),
      includeAllTools: z.boolean().default(false),
      limit: z.number().int().positive().max(20).default(5)
    },
    withErrorHandling(async ({ goal, toolName, includeSchema, includeExamples, includeAllTools, limit }) => ({
      ok: true,
      status: 200,
      data: buildToolDiscoveryPayload({
        goal,
        toolName,
        includeSchema,
        includeExamples,
        includeAllTools,
        limit
      })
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
