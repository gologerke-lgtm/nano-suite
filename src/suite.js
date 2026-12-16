const os = require('node:os');
const path = require('node:path');
const { LogRotator } = require('./log-rotator');
new LogRotator().start(process.env.NANO_LOG_DIR || path.join(os.homedir(), '.nano-suite', 'logs'));
const fs = require("node:fs");
const path = require("node:path");
const { execSync } = require("node:child_process");

const CATALOG = [
  { name: "nano-uptime-probe", entry: "src/prober.js", port: 8070, health: "/sla" },
  { name: "nano-chaos-proxy", entry: "src/proxy.js", port: 8080, health: "/_chaos/stats" },
  { name: "nano-webhook-relay", entry: "src/relay.js", port: 8090, health: "/health" },
  { name: "nano-rate-limit", entry: "src/limiter.js", port: 8100, health: "/_ratelimit/stats" },
  { name: "nano-circuit", entry: "src/circuit.js", port: 8110, health: "/_circuit/stats" },
  { name: "nano-worker-pool", entry: "src/pool.js", port: 8120, health: "/_pool/stats" },
  { name: "nano-cron", entry: "src/cron.js", port: 8130, health: "/jobs" },
  { name: "nano-kv-cache", entry: "src/cache.js", port: 8140, health: "/_kv/stats" },
  { name: "nano-event-bus", entry: "src/bus.js", port: 8150, health: "/_bus/stats" },
  { name: "nano-log-shipper", entry: "src/shipper.js", port: 8160, health: "/_shipper/stats" },
  { name: "nano-config-vault", entry: "src/vault.js", port: 8170, health: "/health" },
  { name: "nano-jwt", entry: "src/jwt.js", port: 8180, health: "/health" },
  { name: "nano-router", entry: "src/router.js", port: 8190, health: "/health" },
  { name: "nano-migrations", entry: "src/migrator.js", port: null, health: null },
  { name: "nano-health-dashboard", entry: "src/dashboard.js", port: 8200, health: "/health" },
  { name: "nano-lb", entry: "src/balancer.js", port: 8210, health: "/_lb/stats" },
  { name: "nano-sqlite-orm", entry: "src/orm.js", port: null, health: null },
  { name: "nano-queue", entry: "src/queue.js", port: 8220, health: "/_queue/stats" },
  { name: "nano-stream-etl", entry: "src/etl.js", port: null, health: null },
  { name: "nano-dns-mock", entry: "src/dns.js", port: 8230, health: "/_dns/stats" },
  { name: "nano-ws-hub", entry: "src/ws.js", port: 8240, health: "/_ws/stats" },
  { name: "nano-cli-ui", entry: "src/ui.js", port: null, health: null },
  { name: "nano-auth-session", entry: "src/session.js", port: 8250, health: "/health" },
  { name: "nano-graph-db", entry: "src/graph.js", port: 8260, health: "/health" },
  { name: "nano-feature-flags", entry: "src/flags.js", port: 8270, health: "/health" },
  { name: "nano-llm-router", entry: "src/llm-router.js", port: 8280, health: "/health" },
  { name: "nano-api-monetizer", entry: "src/api-monetizer.js", port: 8290, health: "/health" }
];

function resolveRoot(baseDir) {
  return path.resolve(baseDir || process.env.NANO_SUITE_ROOT || path.resolve(__dirname, "../.."));
}

function discoverPackages(baseDir) {
  const root = resolveRoot(baseDir);
  return CATALOG.map((item) => {
    const pkgDir = path.join(root, item.name);
    const installed = fs.existsSync(path.join(pkgDir, "package.json"));
    let version = null;
    let description = "";
    if (installed) {
      const pkg = JSON.parse(fs.readFileSync(path.join(pkgDir, "package.json"), "utf8"));
      version = pkg.version;
      description = pkg.description || "";
    }
    return {
      ...item,
      dir: pkgDir,
      installed,
      version,
      description
    };
  });
}

function loadSdk(baseDir) {
  const root = resolveRoot(baseDir);
  const sdk = {};
  for (const item of CATALOG) {
    const modPath = path.join(root, item.name, item.entry);
    if (fs.existsSync(modPath)) {
      Object.assign(sdk, require(modPath));
    }
  }
  return sdk;
}

function runSuiteTests(baseDir, filterName = "") {
  const packages = discoverPackages(baseDir).filter(
    (p) => p.installed && (!filterName || p.name.includes(filterName))
  );
  return packages.map((pkg) => {
    const start = Date.now();
    try {
      execSync("npm test", { cwd: pkg.dir, stdio: "pipe" });
      return { name: pkg.name, ok: true, durationMs: Date.now() - start };
    } catch (err) {
      return {
        name: pkg.name,
        ok: false,
        durationMs: Date.now() - start,
        error: err.message
      };
    }
  });
}


async function startFleet(rootDir, filter = "") {
  const fs = require("node:fs");
  const { spawn } = require("node:child_process");
  fs.writeFileSync("/tmp/nano-fleet.log", "");
  const extraArgs = {
    "nano-uptime-probe": ["--targets", "http://localhost:8190/health"],
    "nano-chaos-proxy": ["--target", "http://127.0.0.1:8190"],
    "nano-rate-limit": ["--target", "http://127.0.0.1:8190"],
    "nano-circuit": ["--target", "http://127.0.0.1:8190"],
    "nano-log-shipper": ["--file", "/tmp/nano-fleet.log", "--endpoint", "http://127.0.0.1:8090"],
    "nano-config-vault": ["serve", "--key", "nano-fleet-master-key"],
    "nano-lb": ["--targets", "http://127.0.0.1:8190"],
    "nano-dns-mock": ["--port", "15353", "--http-port", "8230"]
  };
  const services = discoverPackages(rootDir).filter(
    (p) => p.installed && p.port && p.health && (!filter || p.name.includes(filter))
  );
  const procs = [];
  const waitHealth = async (port, healthPath, timeoutMs = 4000) => {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      try {
        const res = await fetch("http://127.0.0.1:" + port + healthPath);
        if (res.ok) return true;
      } catch {}
      await new Promise((r) => setTimeout(r, 100));
    }
    return false;
  };
  for (const svc of services) {
    const args = svc.name === "nano-dns-mock"
      ? ["bin/cli.js", ...extraArgs[svc.name]]
      : ["bin/cli.js", ...(extraArgs[svc.name] || []), "--port", String(svc.port)];
    const child = spawn(process.execPath, args, {
      cwd: svc.dir,
      env: { ...process.env, PORT: String(svc.port) },
      stdio: "ignore"
    });
    procs.push({ svc, child });
  }
  const statuses = await Promise.all(
    procs.map(async ({ svc, child }) => ({
      name: svc.name,
      port: svc.port,
      health: svc.health,
      pid: child.pid,
      healthy: await waitHealth(svc.port, svc.health)
    }))
  );
  const stopAll = () => {
    for (const { child } of procs) {
      try { child.kill("SIGTERM"); } catch {}
    }
  };
  return { statuses, stopAll };
}

module.exports = {
  startFleet,
  CATALOG,
  discoverPackages,
  loadSdk,
  runSuiteTests
};
