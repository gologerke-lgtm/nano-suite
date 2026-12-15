const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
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

test("end-to-end fleet routing: boots all 8 services and proxies /cache, /cron, /vault, /queue, /events, and /flags", async () => {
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
    flagsPort
  ] = await getFreePorts(11);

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
    flagsPort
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
    assert.equal(healthSnap.runningCount, 8, JSON.stringify(healthSnap.services));
    assert.equal(healthSnap.healthyCount, 8, JSON.stringify(healthSnap.services));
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
      body: JSON.stringify({ payload: { services: 8 }, retain: true })
    });
    assert.equal(pubRes.status, 202);
    assert.equal(pubRes.headers.get("x-proxy-route"), "/events");

    const retainedRes = await (await fetch(`${proxyBase}/events/retained?pattern=fleet.*`)).json();
    assert.equal(retainedRes.messages.length, 1);
    assert.deepEqual(retainedRes.messages[0].payload, { services: 8 });

    // 6. Evaluate seeded feature flag in nano-feature-flags via nano-rate-proxy (/flags/*)
    const evalRes = await fetch(`${proxyBase}/flags/evaluate`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ key: "suite-live-mode", context: { userId: "admin-1" } })
    });
    assert.equal(evalRes.status, 200);
    assert.equal(evalRes.headers.get("x-proxy-route"), "/flags");
    assert.equal((await evalRes.json()).enabled, true);

    // 7. Verify nano-suite API reports 8/8 healthy
    const apiFleet = await (await fetch(`${suiteBase}/api/fleet`)).json();
    assert.equal(apiFleet.healthyCount, 8);
  } finally {
    await web.close();
    await orchestrator.stopAll();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
