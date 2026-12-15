const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { SuiteOrchestrator, createSuiteServer, buildDefaultFleet } = require("../src");

test("builds default fleet topology wiring cache, cron, rate-proxy, and log-tailer", () => {
  const fleet = buildDefaultFleet({ homeDir: "/tmp/demo-home", proxyPort: 9080, cacheHttpPort: 9100 });
  assert.equal(fleet.services.length, 4);
  const proxySvc = fleet.services.find((s) => s.name === "nano-rate-proxy");
  assert.deepEqual(proxySvc.dependsOn, ["nano-ttl-cache", "nano-cron-runner"]);
  assert.ok(proxySvc.args.includes("/cache=http://127.0.0.1:9100"));
});

test("supervises child processes, auto-restarts crashes, checks HTTP health, and serves fleet API", async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "nano-suite-test-"));

  // Create a tiny HTTP worker script and a one-shot crasher script
  const workerScript = path.join(tmpDir, "worker.js");
  fs.writeFileSync(
    workerScript,
    `const http = require("node:http");
     const srv = http.createServer((req, res) => { res.writeHead(200); res.end("ok"); });
     srv.listen(0, "127.0.0.1", () => {
       console.log("PORT=" + srv.address().port);
     });
     process.on("SIGTERM", () => process.exit(0));`
  );

  const crashScript = path.join(tmpDir, "crasher.js");
  fs.writeFileSync(
    crashScript,
    `console.log("booting-crasher");
     setTimeout(() => process.exit(1), 40);`
  );

  const orchestrator = new SuiteOrchestrator({
    stateDir: tmpDir,
    restartDelayMs: 60,
    maxRestarts: 2,
    healthIntervalMs: 50000,
    services: [
      {
        name: "demo-worker",
        command: process.execPath,
        args: [workerScript]
      },
      {
        name: "flaky-worker",
        command: process.execPath,
        args: [crashScript]
      }
    ]
  });

  const web = createSuiteServer(orchestrator);
  const addr = await web.listen(0);
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  try {
    await orchestrator.startAll();
    // Wait long enough for flaky-worker to crash and auto-restart at least once
    await new Promise((r) => setTimeout(r, 260));

    const fleetRes = await fetch(`${baseUrl}/api/fleet`);
    assert.equal(fleetRes.status, 200);
    const fleet = await fleetRes.json();
    assert.equal(fleet.totalServices, 2);

    const demo = fleet.services.find((s) => s.name === "demo-worker");
    const flaky = fleet.services.find((s) => s.name === "flaky-worker");
    assert.equal(demo.status, "RUNNING");
    assert.equal(demo.healthy, true);
    assert.ok(flaky.restarts >= 1);

    // Inspect captured service logs via API
    const logsRes = await (await fetch(`${baseUrl}/api/services/flaky-worker/logs`)).json();
    assert.ok(logsRes.lines.includes("booting-crasher"));

    // Stop demo-worker via control API
    const stopRes = await fetch(`${baseUrl}/api/services/demo-worker/stop`, { method: "POST" });
    assert.equal(stopRes.status, 200);
    assert.equal(orchestrator.services.get("demo-worker").status, "STOPPED");
  } finally {
    await web.close();
    await orchestrator.stopAll();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
