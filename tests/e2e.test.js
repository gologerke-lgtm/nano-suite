const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const http = require("node:http");
const net = require("node:net");
const os = require("node:os");
const path = require("node:path");
const { SuiteOrchestrator, createSuiteServer, buildDefaultFleet } = require("../src");

function getFreePorts(count) {
  return Promise.all(
    Array.from({ length: count }, () => {
      return new Promise((resolve, reject) => {
        const srv = net.createServer();
        srv.listen(0, () => {
          const { port } = srv.address();
          srv.close((err) => (err ? reject(err) : resolve(port)));
        });
      });
    })
  );
}

async function waitForFleetHealthy(orchestrator, timeoutMs = 5000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const snap = await orchestrator.checkHealthOnce();
    if (snap.healthyCount === snap.totalServices) {
      return snap;
    }
    await new Promise((r) => setTimeout(r, 100));
  }
  return orchestrator.checkHealthOnce();
}

test("end-to-end fleet routing: boots all 10 services and proxies /cache, /cron, /vault, /queue, /events, /flags, and /webhooks, and /uptime", async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "nano-suite-e2e-"));
  const [
    suitePort,
    proxyPort,
    cronPort,
    cacheHttpPort,
    cacheTcpPort,
    tailerPort,
    vaultPort,
    queuePort,
    pubsubHttpPort,
    pubsubTcpPort,
    flagsPort,
    webhooksPort,
    uptimePort
  ] = await getFreePorts(13);

  // Spin up an external webhook receiver to verify end-to-end signed webhook delivery
  const receivedHooks = [];
  const hookReceiver = http.createServer((req, res) => {
    let raw = "";
    req.on("data", (c) => (raw += c.toString()));
    req.on("end", () => {
      receivedHooks.push({
        event: req.headers["x-webhook-event"],
        sig: req.headers["x-webhook-signature"],
        body: JSON.parse(raw)
      });
      res.writeHead(200);
      res.end("ok");
    });
  });
  await new Promise((r) => hookReceiver.listen(0, r));
  const hookUrl = `http://127.0.0.1:${hookReceiver.address().port}/notify`;

  const fleet = buildDefaultFleet({
    stateDir: tmpDir,
    suitePort,
    proxyPort,
    cronPort,
    cacheHttpPort,
    cacheTcpPort,
    tailerPort,
    vaultPort,
    queuePort,
    pubsubHttpPort,
    pubsubTcpPort,
    flagsPort,
    webhooksPort,
    uptimePort
  });

  const orchestrator = new SuiteOrchestrator({
    stateDir: fleet.stateDir,
    services: fleet.services,
    vaultFile: fleet.vaultFile,
    vaultKey: fleet.vaultKey,
    healthIntervalMs: 50000
  });
  const web = createSuiteServer(orchestrator);

  try {
    const suiteAddr = await web.listen(suitePort);
    const suiteBase = `http://127.0.0.1:${suiteAddr.port}`;
    const proxyBase = `http://127.0.0.1:${proxyPort}`;

    await orchestrator.startAll();
    const healthSnap = await waitForFleetHealthy(orchestrator);
    assert.equal(healthSnap.runningCount, 10, JSON.stringify(healthSnap.services));
    assert.equal(healthSnap.healthyCount, 10, JSON.stringify(healthSnap.services));
    assert.equal(healthSnap.vaultEnabled, true);

    // 1. Read decrypted vault secret via nano-rate-proxy (/vault/*)
    const vaultRes = await fetch(`${proxyBase}/vault/secrets/SUITE_ENV`, {
      headers: { Authorization: `Bearer ${fleet.vaultKey}` }
    });
    assert.equal(vaultRes.status, 200);
    assert.equal(vaultRes.headers.get("x-proxy-route"), "/vault");
    assert.equal((await vaultRes.json()).value, "production");

    // 2. Write and read a key in nano-ttl-cache via nano-rate-proxy (/cache/*)
    const putRes = await fetch(`${proxyBase}/cache/cache/fleet:status`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ value: { ok: true, mode: "e2e" }, ttlMs: 30000 })
    });
    assert.equal(putRes.status, 200);

    const getRes = await fetch(`${proxyBase}/cache/cache/fleet:status`);
    assert.equal(getRes.status, 200);
    assert.deepEqual((await getRes.json()).value, { ok: true, mode: "e2e" });

    // 3. Trigger the scheduled job in nano-cron-runner via nano-rate-proxy (/cron/*)
    const cronRunRes = await fetch(`${proxyBase}/cron/jobs/suite-heartbeat/run`, {
      method: "POST"
    });
    assert.equal(cronRunRes.status, 200);
    const cronBody = await cronRunRes.json();
    assert.equal(cronBody.status, "SUCCESS");
    assert.equal(cronBody.output, "nano-suite-alive");

    // 4. Enqueue a background job in nano-job-queue via nano-rate-proxy (/queue/*)
    const enqRes = await fetch(`${proxyBase}/queue/queues/default/jobs`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ payload: { task: "welcome-email" } })
    });
    assert.equal(enqRes.status, 201);
    assert.equal(enqRes.headers.get("x-proxy-route"), "/queue");

    await new Promise((r) => setTimeout(r, 120));
    const queueStats = await (await fetch(`${proxyBase}/queue/stats`)).json();
    assert.equal(queueStats.stats.completed, 1);

    // 5. Publish and query a retained event in nano-pub-sub via nano-rate-proxy (/events/*)
    const pubRes = await fetch(`${proxyBase}/events/topics/fleet.ready`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ payload: { services: 9 }, retain: true })
    });
    assert.equal(pubRes.status, 202);
    assert.equal(pubRes.headers.get("x-proxy-route"), "/events");

    const retainedRes = await (await fetch(`${proxyBase}/events/retained?pattern=fleet.*`)).json();
    assert.equal(retainedRes.messages.length, 1);
    assert.deepEqual(retainedRes.messages[0].payload, { services: 9 });

    // 6. Evaluate seeded feature flag in nano-feature-flags via nano-rate-proxy (/flags/*)
    const evalRes = await fetch(`${proxyBase}/flags/evaluate`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ key: "suite-live-mode", context: { userId: "admin-1" } })
    });
    assert.equal(evalRes.status, 200);
    assert.equal(evalRes.headers.get("x-proxy-route"), "/flags");
    assert.equal((await evalRes.json()).enabled, true);

    // 7. Register endpoint and dispatch signed webhook in nano-webhook-relay via nano-rate-proxy (/webhooks/*)
    const regHookRes = await fetch(`${proxyBase}/webhooks/endpoints`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: "e2e-hook", url: hookUrl, secret: "whsec_e2e_test" })
    });
    assert.equal(regHookRes.status, 201);
    assert.equal(regHookRes.headers.get("x-proxy-route"), "/webhooks");

    const dispRes = await fetch(`${proxyBase}/webhooks/dispatch`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ event: "fleet.verified", data: { healthy: 9 } })
    });
    assert.equal(dispRes.status, 200);
    assert.equal(receivedHooks.length, 1);
    assert.equal(receivedHooks[0].event, "fleet.verified");
    assert.ok(receivedHooks[0].sig.startsWith("t="));

    // 8. Verify nano-suite API reports 9/9 healthy
    // 8. Verify nano-uptime-probe SLA report via nano-rate-proxy (/uptime/*)
    const slaRes = await fetch(`${proxyBase}/uptime/sla`);
    assert.equal(slaRes.status, 200);
    assert.equal(slaRes.headers.get("x-proxy-route"), "/uptime");
    const slaJson = await slaRes.json();
    assert.equal(slaJson.overallStatus, "UP");

    // 9. Verify nano-suite API reports 10/10 healthy
    const apiFleet = await (await fetch(`${suiteBase}/api/fleet`)).json();
    assert.equal(apiFleet.healthyCount, 10);
  } finally {
    await new Promise((r) => hookReceiver.close(r));
    await web.close();
    await orchestrator.stopAll();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
