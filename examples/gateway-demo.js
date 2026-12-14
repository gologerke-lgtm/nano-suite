const assert = require("node:assert/strict");
const { loadSdk } = require("../src/suite");

async function main() {
  const sdk = loadSdk();
  const { NanoRouter, SessionStore, FeatureFlags, PropertyGraph, KVCache } = sdk;

  // 1. Initialize core components from the nano-* fleet
  const sessions = new SessionStore({ secret: "suite-demo-secret", ttlMs: 60_000 });
  const flags = new FeatureFlags({
    "graph-shortest-path": { enabled: true, rollout: 50, allowList: ["alice"] }
  });
  const graph = new PropertyGraph();
  const cache = new KVCache({ defaultTtlMs: 30_000 });
  const router = new NanoRouter();

  // Seed a microservice topology graph
  graph.addNode("edge-gw", "Gateway", { port: 8190 });
  graph.addNode("auth-svc", "Service", { port: 8250 });
  graph.addNode("flag-svc", "Service", { port: 8270 });
  graph.addNode("graph-svc", "Service", { port: 8260 });
  graph.addEdge("edge-gw", "auth-svc", "ROUTES_TO");
  graph.addEdge("auth-svc", "flag-svc", "CHECKS");
  graph.addEdge("flag-svc", "graph-svc", "QUERIES");

  // Helper for JSON responses
  const json = (res, code, payload, extra = {}) => {
    res.writeHead(code, { "Content-Type": "application/json", ...extra });
    res.end(JSON.stringify(payload));
  };

  // 2. POST /login -> creates an encrypted AES-256-GCM session + HMAC cookie
  router.post("/login", async (req, res) => {
    let body = "";
    for await (const chunk of req) body += chunk;
    const { userId = "guest", role = "user" } = JSON.parse(body || "{}");
    const created = sessions.create({ userId, role });
    json(res, 201, { userId, signedId: created.signedId, csrfToken: created.csrfToken }, {
      "Set-Cookie": created.cookie
    });
  });

  // 3. GET /topology/path -> Session auth + FeatureFlag gate + KVCache + PropertyGraph
  router.get("/topology/path", (req, res) => {
    const sid = req.headers["x-session-id"] || "";
    const sess = sessions.get(sid);
    if (!sess) return json(res, 401, { error: "Unauthorized session" });

    const userId = sess.data.userId;
    const evaluation = flags.evaluate("graph-shortest-path", { userId });
    if (!evaluation.enabled) {
      return json(res, 403, { error: "Feature disabled for user", reason: evaluation.reason });
    }

    const url = new URL(req.url, "http://localhost");
    const from = url.searchParams.get("from") || "edge-gw";
    const to = url.searchParams.get("to") || "graph-svc";
    const cacheKey = `path:${from}->${to}`;

    const cached = cache.get(cacheKey);
    if (cached !== undefined && cached !== null) {
      return json(res, 200, { source: "kv-cache", userId, flagReason: evaluation.reason, path: cached });
    }

    const path = graph.shortestPath(from, to);
    if (!path) return json(res, 404, { error: "No path found" });

    const summary = { hops: path.hops, route: path.nodes.map((n) => n.id) };
    cache.set(cacheKey, summary);
    return json(res, 200, { source: "graph-db", userId, flagReason: evaluation.reason, path: summary });
  });

  // 4. Boot server on ephemeral port & run full end-to-end verification
  const server = await new Promise((resolve) => {
    const srv = router.listen(0, () => resolve(srv));
  });
  const base = `http://127.0.0.1:${server.address().port}`;

  try {
    // Unauthenticated request -> 401
    const unauth = await fetch(`${base}/topology/path`);
    assert.equal(unauth.status, 401);

    // Login as "alice" (on allowList)
    const loginAlice = await (await fetch(`${base}/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ userId: "alice", role: "admin" })
    })).json();

    // First call -> cache miss, computes shortest path from PropertyGraph
    const first = await (await fetch(`${base}/topology/path?from=edge-gw&to=graph-svc`, {
      headers: { "x-session-id": loginAlice.signedId }
    })).json();
    assert.equal(first.source, "graph-db");
    assert.deepEqual(first.path, { hops: 3, route: ["edge-gw", "auth-svc", "flag-svc", "graph-svc"] });

    // Second call -> served straight from KVCache
    const second = await (await fetch(`${base}/topology/path?from=edge-gw&to=graph-svc`, {
      headers: { "x-session-id": loginAlice.signedId }
    })).json();
    assert.equal(second.source, "kv-cache");

    console.log("1. Unauthenticated blocked:", unauth.status);
    console.log("2. First query (graph-db):", first);
    console.log("3. Second query (kv-cache):", second);
    console.log("4. Cache stats:", cache.getStats());
    console.log("\nAll 5 nano-* modules integrated and verified end-to-end!");
  } finally {
    server.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
