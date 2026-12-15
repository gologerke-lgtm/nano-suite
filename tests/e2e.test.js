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

test("end-to-end fleet routing: boots all 4 services and routes /cache and /cron through nano-rate-proxy", async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "nano-suite-e2e-"));
  const [suitePort, proxyPort, cronPort, cacheHttpPort, cacheTcpPort, tailerPort] = await getFreePorts(6);

  const fleet = buildDefaultFleet({
    stateDir: tmpDir,
    suitePort,
    proxyPort,
    cronPort,
    cacheHttpPort,
    cacheTcpPort,
    tailerPort
  });

  const orchestrator = new SuiteOrchestrator({
    stateDir: fleet.stateDir,
    services: fleet.services,
    healthIntervalMs: 50000
  });
  const web = createSuiteServer(orchestrator);

  try {
    const suiteAddr = await web.listen(suitePort);
    const suiteBase = `http://127.0.0.1:${suiteAddr.port}`;
    const proxyBase = `http://127.0.0.1:${proxyPort}`;

    await orchestrator.startAll();
    const healthSnap = await waitForFleetHealthy(orchestrator);
    assert.equal(healthSnap.runningCount, 4, JSON.stringify(healthSnap.services));
    assert.equal(healthSnap.healthyCount, 4, JSON.stringify(healthSnap.services));

    // 1. Write and read a key in nano-ttl-cache via nano-rate-proxy (/cache/*)
    const putRes = await fetch(`${proxyBase}/cache/cache/fleet:status`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ value: { ok: true, mode: "e2e" }, ttlMs: 30000 })
    });
    assert.equal(putRes.status, 200);
    assert.equal(putRes.headers.get("x-proxy-route"), "/cache");

    const getRes = await fetch(`${proxyBase}/cache/cache/fleet:status`);
    assert.equal(getRes.status, 200);
    const getBody = await getRes.json();
    assert.deepEqual(getBody.value, { ok: true, mode: "e2e" });

    // 2. Trigger the scheduled job in nano-cron-runner via nano-rate-proxy (/cron/*)
    const cronRunRes = await fetch(`${proxyBase}/cron/jobs/suite-heartbeat/run`, {
      method: "POST"
    });
    assert.equal(cronRunRes.status, 200);
    assert.equal(cronRunRes.headers.get("x-proxy-route"), "/cron");
    const cronBody = await cronRunRes.json();
    assert.equal(cronBody.status, "SUCCESS");
    assert.equal(cronBody.output, "nano-suite-alive");

    // 3. Verify nano-rate-proxy recorded all 3 proxied requests
    const proxyStats = await (await fetch(`${proxyBase}/_proxy/stats`)).json();
    assert.equal(proxyStats.proxied, 3);

    // 4. Verify nano-suite API reports 4/4 healthy and captures proxy access logs
    const apiFleet = await (await fetch(`${suiteBase}/api/fleet`)).json();
    assert.equal(apiFleet.healthyCount, 4);

    await new Promise((r) => setTimeout(r, 100));
    const proxyLogs = await (await fetch(`${suiteBase}/api/services/nano-rate-proxy/logs`)).json();
    assert.ok(proxyLogs.lines.some((line) => line.includes("/cache/fleet:status")));
    assert.ok(proxyLogs.lines.some((line) => line.includes("/jobs/suite-heartbeat/run")));
  } finally {
    await web.close();
    await orchestrator.stopAll();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
