const DEFAULT_TIMEOUT_MS = 15000;
const MUTATING_ACTION_PREFIXES = ["wbset", "wbedit", "wbcreate", "wbremove", "wbmerge"];

function extractSetCookies(headers) {
  if (typeof headers?.getSetCookie === "function") {
    return headers.getSetCookie();
  }

  const single = headers?.get?.("set-cookie");
  return single ? [single] : [];
}

function mergeCookies(existingCookieHeader, setCookieLines) {
  const cookieMap = new Map();

  for (const part of String(existingCookieHeader ?? "").split(";")) {
    const trimmed = part.trim();
    if (!trimmed) {
      continue;
    }
    const index = trimmed.indexOf("=");
    if (index < 1) {
      continue;
    }
    cookieMap.set(trimmed.slice(0, index), trimmed.slice(index + 1));
  }

  for (const line of setCookieLines) {
    const head = String(line ?? "").split(";")[0];
    const index = head.indexOf("=");
    if (index < 1) {
      continue;
    }
    cookieMap.set(head.slice(0, index), head.slice(index + 1));
  }

  return Array.from(cookieMap.entries())
    .map(([key, value]) => `${key}=${value}`)
    .join("; ");
}

function isLikelyMutatingAction(actionName) {
  const normalized = String(actionName ?? "").toLowerCase();
  return MUTATING_ACTION_PREFIXES.some((prefix) => normalized.startsWith(prefix));
}

function normalizeBaseUrl(value, fallback) {
  const raw = String(value ?? fallback).trim();
  return raw.endsWith("/") ? raw.slice(0, -1) : raw;
}

function normalizePath(path) {
  const raw = String(path ?? "").trim();
  if (!raw) {
    return "/";
  }
  return raw.startsWith("/") ? raw : `/${raw}`;
}

function parseResponseBody(contentType, text) {
  if (!text) {
    return null;
  }

  if (contentType.includes("application/json") || contentType.includes("application/sparql-results+json")) {
    try {
      return JSON.parse(text);
    } catch {
      return text;
    }
  }

  return text;
}

function buildUrl(baseUrl, path = "/", query = {}) {
  const url = new URL(normalizePath(path), `${baseUrl}/`);
  if (query && typeof query === "object") {
    for (const [key, value] of Object.entries(query)) {
      if (value === undefined || value === null || value === "") {
        continue;
      }
      url.searchParams.set(key, String(value));
    }
  }
  return url;
}

export class WikidataServiceClient {
  constructor({
    actionApiBaseUrl,
    entityDataBaseUrl,
    sparqlEndpoint,
    restApiBaseUrl,
    graphqlEndpoint,
    eventStreamsUrl,
    vectorDbBaseUrl,
    enterpriseBaseUrl,
    enterpriseApiKey = "",
    userAgent,
    timeoutMs = DEFAULT_TIMEOUT_MS,
    maxlag = 5
  }) {
    this.actionApiBaseUrl = normalizeBaseUrl(actionApiBaseUrl, "https://www.wikidata.org/w/api.php");
    this.entityDataBaseUrl = normalizeBaseUrl(
      entityDataBaseUrl,
      "https://www.wikidata.org/wiki/Special:EntityData"
    );
    this.sparqlEndpoint = normalizeBaseUrl(sparqlEndpoint, "https://query.wikidata.org/sparql");
    this.restApiBaseUrl = normalizeBaseUrl(restApiBaseUrl, "https://www.wikidata.org/w/rest.php/wikibase/v1");
    this.graphqlEndpoint = normalizeBaseUrl(graphqlEndpoint, "https://query.wikidata.org/graphql");
    this.eventStreamsUrl = normalizeBaseUrl(eventStreamsUrl, "https://stream.wikimedia.org/v2/stream/recentchange");
    this.vectorDbBaseUrl = normalizeBaseUrl(vectorDbBaseUrl, "https://wd-vectordb.wmcloud.org");
    this.enterpriseBaseUrl = normalizeBaseUrl(enterpriseBaseUrl, "https://api.enterprise.wikimedia.com");
    this.enterpriseApiKey = String(enterpriseApiKey ?? "").trim();
    this.userAgent = String(userAgent ?? "wikidata-mcp/0.1 (+https://github.com/LesterAJohn/wikidata-mcp)").trim();
    this.timeoutMs = Number(timeoutMs) > 0 ? Number(timeoutMs) : DEFAULT_TIMEOUT_MS;
    this.maxlag = Number(maxlag) >= 0 ? Number(maxlag) : 5;
    this.userSessionsByUser = new Map();

    if (!this.userAgent) {
      throw new Error("WIKIDATA_USER_AGENT must be set to a descriptive value per Wikimedia API policy");
    }
  }

  getConnectionInfo() {
    return {
      actionApiBaseUrl: this.actionApiBaseUrl,
      entityDataBaseUrl: this.entityDataBaseUrl,
      sparqlEndpoint: this.sparqlEndpoint,
      restApiBaseUrl: this.restApiBaseUrl,
      graphqlEndpoint: this.graphqlEndpoint,
      eventStreamsUrl: this.eventStreamsUrl,
      vectorDbBaseUrl: this.vectorDbBaseUrl,
      enterpriseBaseUrl: this.enterpriseBaseUrl,
      enterpriseApiKeyConfigured: Boolean(this.enterpriseApiKey),
      timeoutMs: this.timeoutMs,
      maxlag: this.maxlag,
      userAgent: this.userAgent
    };
  }

  listKnownEndpoints() {
    return [
      {
        method: "GET",
        path: "/w/api.php?action=wbsearchentities",
        description: "MediaWiki Action API: search entities"
      },
      {
        method: "GET",
        path: "/w/api.php?action=wbgetentities",
        description: "MediaWiki Action API: fetch entities by id"
      },
      {
        method: "GET",
        path: "/wiki/Special:EntityData/<ID>.<format>",
        description: "Linked Data Interface for entity payloads"
      },
      {
        method: "GET|POST",
        path: "/sparql",
        description: "Wikidata Query Service SPARQL endpoint"
      },
      {
        method: "*",
        path: "/w/rest.php/wikibase/v1/*",
        description: "Wikibase REST API"
      },
      {
        method: "POST",
        path: "/graphql",
        description: "Wikibase GraphQL endpoint"
      },
      {
        method: "GET",
        path: "/v2/stream/recentchange",
        description: "Wikimedia EventStreams endpoint"
      },
      {
        method: "*",
        path: "https://wd-vectordb.wmcloud.org/*",
        description: "Wikidata Vector Database API"
      },
      {
        method: "*",
        path: "https://api.enterprise.wikimedia.com/*",
        description: "Wikimedia Enterprise API"
      }
    ];
  }

  async requestUrl(url, { method = "GET", headers = {}, body } = {}) {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), this.timeoutMs);

    const mergedHeaders = {
      "User-Agent": this.userAgent,
      "Accept-Encoding": "gzip,deflate",
      ...headers
    };

    let payload = body;
    if (body !== undefined && body !== null && typeof body !== "string" && !(body instanceof URLSearchParams)) {
      payload = JSON.stringify(body);
      if (!mergedHeaders["content-type"] && !mergedHeaders["Content-Type"]) {
        mergedHeaders["Content-Type"] = "application/json";
      }
    }

    try {
      const response = await fetch(url, {
        method: String(method ?? "GET").toUpperCase(),
        headers: mergedHeaders,
        body: payload,
        signal: controller.signal
      });

      const text = await response.text();
      const contentType = String(response.headers.get("content-type") ?? "");
      const data = parseResponseBody(contentType, text);

      if (!response.ok) {
        const error = new Error(`Wikidata request failed: ${response.status} ${response.statusText}`);
        error.status = response.status;
        error.response = data;
        throw error;
      }

      return {
        status: response.status,
        url: String(url),
        contentType,
        data
      };
    } finally {
      clearTimeout(timeoutId);
    }
  }

  async actionApiRequest({ method = "GET", params = {}, headers = {}, userId = "default", sessionId }) {
    const requestParams = {
      format: "json",
      formatversion: 2,
      maxlag: this.maxlag,
      ...params
    };
    const requestHeaders = { ...headers };
    const normalizedUserId = String(userId ?? "default").trim() || "default";

    if (sessionId !== undefined && sessionId !== null && String(sessionId).trim() !== "") {
      const userSessions = this.userSessionsByUser.get(normalizedUserId);
      const session = userSessions?.get(String(sessionId));
      if (!session) {
        const missing = new Error(`Unknown user session: userId=${normalizedUserId}, sessionId=${sessionId}`);
        missing.status = 404;
        throw missing;
      }

      requestHeaders.Cookie = session.cookieHeader;

      if (isLikelyMutatingAction(requestParams.action) && !requestParams.token) {
        requestParams.token = session.csrfToken;
      }
    }

    const url = new URL(this.actionApiBaseUrl);
    for (const [key, value] of Object.entries(requestParams)) {
      if (value === undefined || value === null || value === "") {
        continue;
      }
      url.searchParams.set(key, String(value));
    }

    const upperMethod = String(method ?? "GET").toUpperCase();
    if (upperMethod === "GET") {
      return this.requestUrl(url, { method: "GET", headers: { Accept: "application/json", ...requestHeaders } });
    }

    const body = new URLSearchParams();
    for (const [key, value] of Object.entries(requestParams)) {
      if (value === undefined || value === null || value === "") {
        continue;
      }
      body.set(key, String(value));
    }

    return this.requestUrl(this.actionApiBaseUrl, {
      method: upperMethod,
      headers: {
        Accept: "application/json",
        "Content-Type": "application/x-www-form-urlencoded",
        ...requestHeaders
      },
      body
    });
  }

  async setupUserSession({ userId = "default", username, password, sessionId }) {
    const normalizedUserId = String(userId ?? "default").trim() || "default";
    const normalizedUsername = String(username ?? "").trim();
    const normalizedPassword = String(password ?? "");
    const desiredSessionId = String(sessionId ?? "").trim() || normalizedUsername;

    if (!normalizedUsername) {
      const error = new Error("username is required");
      error.status = 400;
      throw error;
    }

    if (!normalizedPassword) {
      const error = new Error("password is required");
      error.status = 400;
      throw error;
    }

    const fetchAction = async ({ method = "GET", params = {}, cookieHeader = "" }) => {
      const requestParams = {
        format: "json",
        formatversion: 2,
        maxlag: this.maxlag,
        ...params
      };

      const upperMethod = String(method ?? "GET").toUpperCase();
      const headers = {
        "User-Agent": this.userAgent,
        "Accept-Encoding": "gzip,deflate",
        Accept: "application/json"
      };

      if (cookieHeader) {
        headers.Cookie = cookieHeader;
      }

      let requestUrl;
      let body;

      if (upperMethod === "GET") {
        requestUrl = new URL(this.actionApiBaseUrl);
        for (const [key, value] of Object.entries(requestParams)) {
          if (value === undefined || value === null || value === "") {
            continue;
          }
          requestUrl.searchParams.set(key, String(value));
        }
      } else {
        requestUrl = this.actionApiBaseUrl;
        headers["Content-Type"] = "application/x-www-form-urlencoded";
        body = new URLSearchParams();
        for (const [key, value] of Object.entries(requestParams)) {
          if (value === undefined || value === null || value === "") {
            continue;
          }
          body.set(key, String(value));
        }
      }

      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), this.timeoutMs);

      try {
        const response = await fetch(requestUrl, {
          method: upperMethod,
          headers,
          body,
          signal: controller.signal
        });

        const text = await response.text();
        const contentType = String(response.headers.get("content-type") ?? "");
        const data = parseResponseBody(contentType, text);

        if (!response.ok) {
          const error = new Error(`Wikidata request failed: ${response.status} ${response.statusText}`);
          error.status = response.status;
          error.response = data;
          throw error;
        }

        const mergedCookieHeader = mergeCookies(cookieHeader, extractSetCookies(response.headers));
        return { data, cookieHeader: mergedCookieHeader };
      } finally {
        clearTimeout(timeoutId);
      }
    };

    const loginTokenResponse = await fetchAction({
      method: "GET",
      params: {
        action: "query",
        meta: "tokens",
        type: "login"
      }
    });

    const loginToken = loginTokenResponse.data?.query?.tokens?.logintoken;
    if (!loginToken) {
      const tokenError = new Error("Unable to retrieve Wikidata login token");
      tokenError.status = 502;
      tokenError.response = loginTokenResponse.data;
      throw tokenError;
    }

    const loginResponse = await fetchAction({
      method: "POST",
      params: {
        action: "login",
        lgname: normalizedUsername,
        lgpassword: normalizedPassword,
        lgtoken: loginToken
      },
      cookieHeader: loginTokenResponse.cookieHeader
    });

    const loginResult = String(loginResponse.data?.login?.result ?? "");
    if (loginResult.toLowerCase() !== "success") {
      const loginError = new Error(`Wikidata login failed: ${loginResult || "Unknown"}`);
      loginError.status = 401;
      loginError.response = loginResponse.data;
      throw loginError;
    }

    const csrfResponse = await fetchAction({
      method: "GET",
      params: {
        action: "query",
        meta: "tokens",
        type: "csrf"
      },
      cookieHeader: loginResponse.cookieHeader
    });

    const csrfToken = csrfResponse.data?.query?.tokens?.csrftoken;
    if (!csrfToken) {
      const csrfError = new Error("Unable to retrieve CSRF token after login");
      csrfError.status = 502;
      csrfError.response = csrfResponse.data;
      throw csrfError;
    }

    const session = {
      userId: normalizedUserId,
      sessionId: desiredSessionId,
      username: normalizedUsername,
      cookieHeader: csrfResponse.cookieHeader,
      csrfToken,
      createdAt: new Date().toISOString()
    };

    const userSessions = this.userSessionsByUser.get(normalizedUserId) ?? new Map();
    userSessions.set(desiredSessionId, session);
    this.userSessionsByUser.set(normalizedUserId, userSessions);

    return {
      userId: session.userId,
      sessionId: session.sessionId,
      username: session.username,
      csrfToken: session.csrfToken,
      createdAt: session.createdAt
    };
  }

  getUserSessionInfo({ userId = "default" }) {
    const normalizedUserId = String(userId ?? "default").trim() || "default";
    const sessions = Array.from((this.userSessionsByUser.get(normalizedUserId) ?? new Map()).values()).map(
      (session) => ({
        userId: session.userId,
        sessionId: session.sessionId,
        username: session.username,
        createdAt: session.createdAt
      })
    );

    return {
      userId: normalizedUserId,
      sessionCount: sessions.length,
      sessions
    };
  }

  async searchEntities({ search, language = "en", limit = 10, entityType = "item", continueToken }) {
    return this.actionApiRequest({
      method: "GET",
      params: {
        action: "wbsearchentities",
        search,
        language,
        uselang: language,
        type: entityType,
        limit,
        continue: continueToken
      }
    });
  }

  async getEntities({ ids, languages = "en", props = "labels|descriptions|aliases|claims|sitelinks" }) {
    return this.actionApiRequest({
      method: "GET",
      params: {
        action: "wbgetentities",
        ids: Array.isArray(ids) ? ids.join("|") : ids,
        languages,
        props
      }
    });
  }

  async getEntityData({ entityId, format = "json", revision, flavor }) {
    const allowedFormats = new Set(["json", "rdf", "ttl", "nt", "jsonld"]);
    const normalizedFormat = String(format ?? "json").toLowerCase();
    if (!allowedFormats.has(normalizedFormat)) {
      throw new Error("format must be one of: json, rdf, ttl, nt, jsonld");
    }

    const url = new URL(`${this.entityDataBaseUrl}/${entityId}.${normalizedFormat}`);
    if (revision !== undefined && revision !== null && revision !== "") {
      url.searchParams.set("revision", String(revision));
    }
    if (flavor !== undefined && flavor !== null && flavor !== "") {
      url.searchParams.set("flavor", String(flavor));
    }

    return this.requestUrl(url, {
      headers: {
        Accept: normalizedFormat === "json" ? "application/json" : "text/plain"
      }
    });
  }

  async sparqlQuery({ query, format = "json" }) {
    const acceptByFormat = {
      json: "application/sparql-results+json",
      csv: "text/csv",
      tsv: "text/tab-separated-values",
      xml: "application/sparql-results+xml"
    };

    const normalizedFormat = String(format ?? "json").toLowerCase();
    const accept = acceptByFormat[normalizedFormat] ?? acceptByFormat.json;

    const url = new URL(this.sparqlEndpoint);
    url.searchParams.set("query", query);

    return this.requestUrl(url, {
      method: "GET",
      headers: { Accept: accept }
    });
  }

  async restApiRequest({ method = "GET", path = "/", query = {}, body, headers = {} }) {
    const url = buildUrl(this.restApiBaseUrl, path, query);
    return this.requestUrl(url, {
      method,
      body,
      headers: {
        Accept: "application/json",
        ...headers
      }
    });
  }

  async graphqlQuery({ query, variables, operationName }) {
    return this.requestUrl(this.graphqlEndpoint, {
      method: "POST",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json"
      },
      body: {
        query,
        variables,
        operationName
      }
    });
  }

  async getRecentChanges({ limit = 10, namespace, type }) {
    return this.actionApiRequest({
      method: "GET",
      params: {
        action: "query",
        list: "recentchanges",
        rclimit: limit,
        rcprop: "title|ids|sizes|flags|user|timestamp|comment|loginfo",
        rcnamespace: namespace,
        rctype: type
      }
    });
  }

  async vectorDbRequest({ method = "GET", path = "/", query = {}, body, headers = {} }) {
    const url = buildUrl(this.vectorDbBaseUrl, path, query);
    return this.requestUrl(url, {
      method,
      body,
      headers: {
        Accept: "application/json",
        ...headers
      }
    });
  }

  async enterpriseRequest({ method = "GET", path = "/", query = {}, body, headers = {} }) {
    if (!this.enterpriseApiKey) {
      const error = new Error("WIKIDATA_ENTERPRISE_API_KEY is required for enterprise requests");
      error.status = 400;
      throw error;
    }

    const url = buildUrl(this.enterpriseBaseUrl, path, query);
    return this.requestUrl(url, {
      method,
      body,
      headers: {
        Authorization: `Bearer ${this.enterpriseApiKey}`,
        Accept: "application/json",
        ...headers
      }
    });
  }

  getMcpInfo() {
    return {
      officialEndpoint: "https://wd-mcp.wmcloud.org/mcp/",
      notes: [
        "Official Wikidata MCP is read-only.",
        "This wikidata-mcp server adds direct tool access to multiple Wikidata data access APIs for agent workflows."
      ]
    };
  }
}
