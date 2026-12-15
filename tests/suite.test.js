const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { SuiteOrchestrator, createSuiteServer, buildDefaultFleet } = require("../src");

test("builds default 10-service fleet topology with vault, queue, pub/sub, feature flags, and webhook relay", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "nano-suite-manifest-"));
  try {
    const fleet = buildDefaultFleet({
      homeDir: "/tmp/demo-home",
      stateDir: tmpDir,
      proxyPort: 9080,
      cacheHttpPort: 9100,
      queuePort: 9130,
      pubsubHttpPort: 9140,
      flagsPort: 9150,
      webhooksPort: 9160
    });
    assert.equal(fleet.services.length, 10);
    assert.equal(fs.existsSync(fleet.vaultFile), true);
    const proxySvc = fleet.services.find((s) => s.name === "nano-rate-proxy");
    assert.deepEqual(proxySvc.dependsOn, [
      "nano-ttl-cache",
      "nano-cron-runner",
      "nano-env-vault",
      "nano-job-queue",
      "nano-pub-sub",
      "nano-feature-flags",
      "nano-webhook-relay"
    ]);
    assert.ok(proxySvc.args.includes("/cache=http://127.0.0.1:9100"));
    assert.ok(proxySvc.args.includes("/queue=http://127.0.0.1:9130"));
    assert.ok(proxySvc.args.includes("/events=http://127.0.0.1:9140"));
    assert.ok(proxySvc.args.includes("/flags=http://127.0.0.1:9150"));
    assert.ok(proxySvc.args.includes("/webhooks=http://127.0.0.1:9160"));
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("supervises child processes, streams live SSE logs, auto-restarts crashes, and serves fleet API", async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "nano-suite-test-"));

  const workerScript = path.join(tmpDir, "worker.js");
  fs.writeFileSync(
    workerScript,
    `const http = require("node:http");
     const srv = http.createServer((req, res) => { res.writeHead(200); res.end("ok"); });
     srv.listen(0, "127.0.0.1", () => {
       console.log("PORT=" + srv.address().port);
     });
     setInterval(() => console.log("worker-heartbeat-tick"), 60);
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

    const sseController = new AbortController();
    const sseRes = await fetch(`${baseUrl}/api/services/demo-worker/stream`, {
      signal: sseController.signal
    });
    assert.equal(sseRes.status, 200);
    assert.equal(sseRes.headers.get("content-type"), "text/event-stream");

    const reader = sseRes.body.getReader();
    const decoder = new TextDecoder();
    let sseBuffer = "";
    while (!sseBuffer.includes("worker-heartbeat-tick")) {
      const { value, done } = await reader.read();
      if (done) break;
      sseBuffer += decoder.decode(value, { stream: true });
    }
    assert.ok(sseBuffer.includes("event: log"));
    assert.ok(sseBuffer.includes("worker-heartbeat-tick"));
    sseController.abort();

    const logsRes = await (await fetch(`${baseUrl}/api/services/flaky-worker/logs`)).json();
    assert.ok(logsRes.lines.includes("booting-crasher"));

    const stopRes = await fetch(`${baseUrl}/api/services/demo-worker/stop`, { method: "POST" });
    assert.equal(stopRes.status, 200);
    assert.equal(orchestrator.services.get("demo-worker").status, "STOPPED");
  } finally {
    await web.close();
    await orchestrator.stopAll();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
