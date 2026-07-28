import assert from "node:assert/strict";
import test from "node:test";

import { createMcpServer } from "../src/mcp/server.js";

function setEnv(updates) {
  const previous = {};
  for (const [key, value] of Object.entries(updates)) {
    previous[key] = process.env[key];
    if (value === undefined || value === null) {
      delete process.env[key];
    } else {
      process.env[key] = String(value);
    }
  }

  return () => {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = value;
      }
    }
  };
}

function createWikidataClientMock() {
  const calls = {
    actionApiRequest: 0,
    searchEntities: 0,
    getEntityData: 0,
    sparqlQuery: 0,
    enterpriseRequest: 0,
    setupUserSession: 0,
    getUserSessionInfo: 0
  };

  const client = {
    getConnectionInfo() {
      return {
        actionApiBaseUrl: "https://www.wikidata.org/w/api.php",
        timeoutMs: 15000,
        userAgent: "wikidata-mcp-test/0.1"
      };
    },
    listKnownEndpoints() {
      return [{ method: "GET", path: "/w/api.php?action=wbsearchentities" }];
    },
    async searchEntities(payload) {
      calls.searchEntities += 1;
      return { status: 200, data: payload };
    },
    async getEntities(payload) {
      return { status: 200, data: payload };
    },
    async actionApiRequest(payload) {
      calls.actionApiRequest += 1;
      return { status: 200, data: payload };
    },
    async setupUserSession(payload) {
      calls.setupUserSession += 1;
      return { userId: payload.userId, sessionId: payload.sessionId ?? payload.username };
    },
    getUserSessionInfo(payload) {
      calls.getUserSessionInfo += 1;
      return { userId: payload.userId, sessionCount: 1, sessions: [{ sessionId: "s1" }] };
    },
    async getEntityData(payload) {
      calls.getEntityData += 1;
      return { status: 200, data: payload };
    },
    async sparqlQuery(payload) {
      calls.sparqlQuery += 1;
      return { status: 200, data: payload };
    },
    async restApiRequest(payload) {
      return { status: 200, data: payload };
    },
    async graphqlQuery(payload) {
      return { status: 200, data: payload };
    },
    async getRecentChanges(payload) {
      return { status: 200, data: payload };
    },
    async vectorDbRequest(payload) {
      return { status: 200, data: payload };
    },
    async enterpriseRequest(payload) {
      calls.enterpriseRequest += 1;
      return { status: 200, data: payload };
    },
    getMcpInfo() {
      return { officialEndpoint: "https://wd-mcp.wmcloud.org/mcp/" };
    }
  };

  return { client, calls };
}

async function invokeTool(server, name, args = {}) {
  const registeredTools = server._registeredTools;
  assert.ok(registeredTools[name], `Expected tool ${name} to be registered`);
  const result = await registeredTools[name].handler(args);
  const payload = JSON.parse(result.content[0].text);
  return { result, payload };
}

test("tool descriptions explain capabilities clearly for LLM usage", async () => {
  const { client } = createWikidataClientMock();
  const server = createMcpServer({
    name: "wikidata-mcp",
    version: "0.1.0",
    serviceClient: client
  });

  const registered = server._registeredTools;
  assert.match(registered.wikidata_search_entities.description, /Use this for/i);
  assert.match(registered.wikidata_action_api_request.description, /authenticated/i);
  assert.match(registered.wikidata_rest_api_request.description, /Wikibase REST API/i);
  assert.match(registered.wikidata_setup_user.description, /user-scoped session/i);
  assert.match(registered.wikidata_query_suggestion.description, /schemas, fit, and recommended call order/i);
});

test("wikidata_query_suggestion recommends relevant tools for a user goal", async () => {
  const { client } = createWikidataClientMock();
  const server = createMcpServer({
    name: "wikidata-mcp",
    version: "0.1.0",
    serviceClient: client
  });

  const { payload } = await invokeTool(server, "wikidata_query_suggestion", {
    goal: "I need to find an entity from a label and then inspect its claims",
    limit: 3
  });

  assert.equal(payload.ok, true);
  assert.equal(payload.data.matchedTools.length, 3);
  assert.equal(payload.data.matchedTools[0].name, "wikidata_search_entities");
  assert.equal(payload.data.matchedTools[1].name, "wikidata_get_entities");
  assert.ok(payload.data.matchedTools[0].parameters.search);
});

test("wikidata_query_suggestion can return exact schema for a named tool", async () => {
  const { client } = createWikidataClientMock();
  const server = createMcpServer({
    name: "wikidata-mcp",
    version: "0.1.0",
    serviceClient: client
  });

  const { payload } = await invokeTool(server, "wikidata_query_suggestion", {
    toolName: "wikidata_action_api_request"
  });

  assert.equal(payload.ok, true);
  assert.equal(payload.data.matchedTools.length, 1);
  assert.equal(payload.data.matchedTools[0].name, "wikidata_action_api_request");
  assert.equal(payload.data.matchedTools[0].parameters.method.default, "GET");
  assert.equal(payload.data.matchedTools[0].parameters.authorizationKey.sensitive, true);
});

test("wikidata_search_entities returns ok", async () => {
  const restoreEnv = setEnv({ MCP_ADMIN_AUTH_KEY: "" });

  try {
    const { client, calls } = createWikidataClientMock();
    const server = createMcpServer({
      name: "wikidata-mcp",
      version: "0.1.0",
      serviceClient: client
    });

    const { payload } = await invokeTool(server, "wikidata_search_entities", {
      search: "Douglas Adams",
      language: "en",
      limit: 3
    });

    assert.equal(payload.ok, true);
    assert.equal(payload.status, 200);
    assert.equal(calls.searchEntities, 1);
  } finally {
    restoreEnv();
  }
});

test("wikidata_action_api_request enforces authorization for mutating actions", async () => {
  const restoreEnv = setEnv({ MCP_ADMIN_AUTH_KEY: "super-secret" });

  try {
    const { client, calls } = createWikidataClientMock();
    const server = createMcpServer({
      name: "wikidata-mcp",
      version: "0.1.0",
      serviceClient: client
    });

    const unauthorized = await invokeTool(server, "wikidata_action_api_request", {
      method: "POST",
      params: {
        action: "wbsetlabel",
        id: "Q42",
        language: "en",
        value: "Douglas Noel Adams"
      }
    });
    assert.equal(unauthorized.result.isError, true);
    assert.equal(unauthorized.payload.status, 401);

    const authorized = await invokeTool(server, "wikidata_action_api_request", {
      method: "POST",
      params: {
        action: "wbsetlabel",
        id: "Q42",
        language: "en",
        value: "Douglas Noel Adams"
      },
      authorizationKey: "super-secret"
    });

    assert.equal(authorized.payload.ok, true);
    assert.equal(calls.actionApiRequest, 1);
  } finally {
    restoreEnv();
  }
});

test("wikidata_enterprise_request requires authorization key when admin key is set", async () => {
  const restoreEnv = setEnv({ MCP_ADMIN_AUTH_KEY: "super-secret" });

  try {
    const { client, calls } = createWikidataClientMock();
    const server = createMcpServer({
      name: "wikidata-mcp",
      version: "0.1.0",
      serviceClient: client
    });

    const unauthorized = await invokeTool(server, "wikidata_enterprise_request", {
      method: "GET",
      path: "/api/v1/items/Q42"
    });
    assert.equal(unauthorized.result.isError, true);
    assert.equal(unauthorized.payload.status, 401);

    const authorized = await invokeTool(server, "wikidata_enterprise_request", {
      method: "GET",
      path: "/api/v1/items/Q42",
      authorizationKey: "super-secret"
    });

    assert.equal(authorized.payload.ok, true);
    assert.equal(calls.enterpriseRequest, 1);
  } finally {
    restoreEnv();
  }
});

test("wikidata_setup_user and wikidata_user_session_info support user-scoped multi-user sessions", async () => {
  const restoreEnv = setEnv({ MCP_ADMIN_AUTH_KEY: "" });

  try {
    const { client, calls } = createWikidataClientMock();
    const server = createMcpServer({
      name: "wikidata-mcp",
      version: "0.1.0",
      serviceClient: client
    });

    const setup = await invokeTool(server, "wikidata_setup_user", {
      userId: "team-a",
      username: "alice",
      password: "secret",
      sessionId: "alice-main"
    });
    assert.equal(setup.payload.ok, true);
    assert.equal(calls.setupUserSession, 1);

    const info = await invokeTool(server, "wikidata_user_session_info", {
      userId: "team-a"
    });
    assert.equal(info.payload.ok, true);
    assert.equal(calls.getUserSessionInfo, 1);

    await invokeTool(server, "wikidata_action_api_request", {
      method: "GET",
      params: {
        action: "wbgetentities",
        ids: "Q42"
      },
      userId: "team-a",
      sessionId: "alice-main"
    });

    assert.equal(calls.actionApiRequest, 1);
  } finally {
    restoreEnv();
  }
});
