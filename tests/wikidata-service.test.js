import assert from "node:assert/strict";
import test from "node:test";

import { WikidataServiceClient } from "../src/services/wikidataService.js";

function createJsonResponse(payload, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      "content-type": "application/json"
    }
  });
}

test("actionApiRequest sends default format and maxlag params", async () => {
  const originalFetch = globalThis.fetch;

  try {
    let calledUrl = null;
    globalThis.fetch = async (url) => {
      calledUrl = String(url);
      return createJsonResponse({ success: true });
    };

    const client = new WikidataServiceClient({
      userAgent: "wikidata-mcp-test/0.1",
      actionApiBaseUrl: "https://www.wikidata.org/w/api.php"
    });

    await client.actionApiRequest({
      method: "GET",
      params: {
        action: "wbsearchentities",
        search: "Q42"
      }
    });

    assert.ok(calledUrl);
    assert.match(calledUrl, /action=wbsearchentities/);
    assert.match(calledUrl, /format=json/);
    assert.match(calledUrl, /formatversion=2/);
    assert.match(calledUrl, /maxlag=5/);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("getEntityData builds Special:EntityData URL", async () => {
  const originalFetch = globalThis.fetch;

  try {
    let calledUrl = null;
    globalThis.fetch = async (url) => {
      calledUrl = String(url);
      return createJsonResponse({ entities: { Q42: {} } });
    };

    const client = new WikidataServiceClient({
      userAgent: "wikidata-mcp-test/0.1",
      entityDataBaseUrl: "https://www.wikidata.org/wiki/Special:EntityData"
    });

    await client.getEntityData({
      entityId: "Q42",
      format: "json",
      revision: 123,
      flavor: "full"
    });

    assert.equal(
      calledUrl,
      "https://www.wikidata.org/wiki/Special:EntityData/Q42.json?revision=123&flavor=full"
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("enterpriseRequest requires API key", async () => {
  const client = new WikidataServiceClient({
    userAgent: "wikidata-mcp-test/0.1",
    enterpriseApiKey: ""
  });

  await assert.rejects(
    client.enterpriseRequest({ method: "GET", path: "/api/v1/items/Q42" }),
    /WIKIDATA_ENTERPRISE_API_KEY is required/
  );
});

test("setupUserSession stores sessions per userId and action lookup is user-scoped", async () => {
  const originalFetch = globalThis.fetch;

  try {
    const responses = [
      createJsonResponse({ query: { tokens: { logintoken: "login-token-a" } } }),
      createJsonResponse({ login: { result: "Success" } }),
      createJsonResponse({ query: { tokens: { csrftoken: "csrf-a" } } })
    ];

    globalThis.fetch = async () => {
      const next = responses.shift();
      if (!next) {
        throw new Error("Unexpected extra fetch");
      }
      return next;
    };

    const client = new WikidataServiceClient({
      userAgent: "wikidata-mcp-test/0.1"
    });

    await client.setupUserSession({
      userId: "user-a",
      username: "alice",
      password: "pw",
      sessionId: "main"
    });

    const userInfo = client.getUserSessionInfo({ userId: "user-a" });
    assert.equal(userInfo.sessionCount, 1);
    assert.equal(userInfo.sessions[0].sessionId, "main");

    await assert.rejects(
      client.actionApiRequest({
        method: "GET",
        params: { action: "wbgetentities", ids: "Q42" },
        userId: "user-b",
        sessionId: "main"
      }),
      /Unknown user session/
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});
