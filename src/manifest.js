const crypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { EnvVault } = require("../../nano-env-vault/src");

function ensureSuiteVault(stateDir, masterKey) {
  fs.mkdirSync(stateDir, { recursive: true });
  const vaultFile = path.join(stateDir, "suite.vault");
  const keyFile = path.join(stateDir, ".vault-key");

  let resolvedKey = masterKey || process.env.NANO_VAULT_KEY || "";
  if (!resolvedKey) {
    if (fs.existsSync(keyFile)) {
      resolvedKey = fs.readFileSync(keyFile, "utf8").trim();
    } else {
      resolvedKey = crypto.randomBytes(24).toString("hex");
      fs.writeFileSync(keyFile, resolvedKey + "\n", { encoding: "utf8", mode: 0o600 });
    }
  }

  const vault = new EnvVault({ vaultFile, masterKey: resolvedKey });
  if (vault.secrets.size === 0) {
    vault.set("SUITE_ENV", "production", { description: "Default nano-suite environment" });
    vault.set("PROXY_GATEWAY_KEY", `sk_suite_${crypto.randomBytes(8).toString("hex")}`, {
      description: "Internal gateway API key"
    });
  }
  return { vaultFile, masterKey: resolvedKey };
}

function buildDefaultFleet(options = {}) {
  const home = options.homeDir || os.homedir();
  const stateDir = options.stateDir || path.join(home, ".nano-suite");
  const ports = {
    suite: options.suitePort || 8000,
    proxy: options.proxyPort || 8080,
    cron: options.cronPort || 8090,
    cacheHttp: options.cacheHttpPort || 8100,
    cacheTcp: options.cacheTcpPort || 6380,
    tailer: options.tailerPort || 8110,
    vault: options.vaultPort || 8120,
    queue: options.queuePort || 8130,
    pubsubHttp: options.pubsubHttpPort || 8140,
    pubsubTcp: options.pubsubTcpPort || 6390,
    flags: options.flagsPort || 8150,
    webhooks: options.webhooksPort || 8160,
    uptime: options.uptimePort || 8170,
  };

  const vaultCfg =
    options.skipVaultInit && options.vaultFile && options.vaultKey
      ? { vaultFile: options.vaultFile, masterKey: options.vaultKey }
      : ensureSuiteVault(stateDir, options.vaultKey);

  return {
    stateDir,
    ports,
    vaultFile: vaultCfg.vaultFile,
    vaultKey: vaultCfg.masterKey,
    services: [
      {
        name: "nano-env-vault",
        cwd: path.join(home, "nano-env-vault"),
        command: process.execPath,
        args: [
          "bin/cli.js",
          "serve",
          "--file",
          vaultCfg.vaultFile,
          "--port",
          String(ports.vault)
        ],
        env: {
          NANO_VAULT_KEY: vaultCfg.masterKey
        },
        healthUrl: `http://127.0.0.1:${ports.vault}/health`,
        dependsOn: []
      },
      {
        name: "nano-ttl-cache",
        cwd: path.join(home, "nano-ttl-cache"),
        command: process.execPath,
        args: [
          "bin/cli.js",
          "--port",
          String(ports.cacheHttp),
          "--tcp-port",
          String(ports.cacheTcp),
          "--snapshot-file",
          path.join(stateDir, "cache-snapshot.json")
        ],
        healthUrl: `http://127.0.0.1:${ports.cacheHttp}/health`,
        dependsOn: ["nano-env-vault"]
      },
      {
        name: "nano-cron-runner",
        cwd: path.join(home, "nano-cron-runner"),
        command: process.execPath,
        args: [
          "bin/cli.js",
          "--port",
          String(ports.cron),
          "--state-file",
          path.join(stateDir, "cron-state.json"),
          "--job",
          "suite-heartbeat|@every 30s|echo nano-suite-alive"
        ],
        healthUrl: `http://127.0.0.1:${ports.cron}/jobs`,
        dependsOn: ["nano-env-vault"]
      },
      {
        name: "nano-job-queue",
        cwd: path.join(home, "nano-job-queue"),
        command: process.execPath,
        args: [
          "bin/cli.js",
          "--port",
          String(ports.queue),
          "--state-file",
          path.join(stateDir, "queue-state.json"),
          "--worker",
          "default|2|echo processed"
        ],
        healthUrl: `http://127.0.0.1:${ports.queue}/health`,
        dependsOn: ["nano-env-vault"]
      },
      {
        name: "nano-pub-sub",
        cwd: path.join(home, "nano-pub-sub"),
        command: process.execPath,
        args: [
          "bin/cli.js",
          "--port",
          String(ports.pubsubHttp),
          "--tcp-port",
          String(ports.pubsubTcp),
          "--retained-file",
          path.join(stateDir, "retained-events.json")
        ],
        healthUrl: `http://127.0.0.1:${ports.pubsubHttp}/health`,
        dependsOn: ["nano-env-vault"]
      },
      {
        name: "nano-feature-flags",
        cwd: path.join(home, "nano-feature-flags"),
        command: process.execPath,
        args: [
          "bin/cli.js",
          "--port",
          String(ports.flags),
          "--flags-file",
          path.join(stateDir, "flags.json"),
          "--flag",
          "suite-live-mode=true:100"
        ],
        healthUrl: `http://127.0.0.1:${ports.flags}/health`,
        dependsOn: ["nano-env-vault"]
      },
      {
        name: "nano-webhook-relay",
        cwd: path.join(home, "nano-webhook-relay"),
        command: process.execPath,
        args: [
          "bin/cli.js",
          "--port",
          String(ports.webhooks),
          "--state-file",
          path.join(stateDir, "relay-state.json")
        ],
        healthUrl: `http://127.0.0.1:${ports.webhooks}/health`,
        dependsOn: ["nano-env-vault"]
      },
      {
        name: "nano-rate-proxy",
        cwd: path.join(home, "nano-rate-proxy"),
        command: process.execPath,
        args: [
          "bin/cli.js",
          "--port",
          String(ports.proxy),
          "--route",
          `/cache=http://127.0.0.1:${ports.cacheHttp}`,
          "--route",
          `/cron=http://127.0.0.1:${ports.cron}`,
          "--route",
          `/vault=http://127.0.0.1:${ports.vault}`,
          "--route",
          `/queue=http://127.0.0.1:${ports.queue}`,
          "--route",
          `/events=http://127.0.0.1:${ports.pubsubHttp}`,
          "--route",
          `/flags=http://127.0.0.1:${ports.flags}`,
          "--route",
          `/webhooks=http://127.0.0.1:${ports.webhooks}`,
        "--route",
        `/uptime=http://127.0.0.1:${ports.uptime}`,
          "--strip-prefix",
          "--limit",
          "120",
          "--window",
          "60000"
        ],
        healthUrl: `http://127.0.0.1:${ports.proxy}/_proxy/stats`,
        dependsOn: [
          "nano-ttl-cache",
          "nano-cron-runner",
          "nano-env-vault",
          "nano-job-queue",
          "nano-pub-sub",
          "nano-feature-flags",
          "nano-webhook-relay"
        ]
      },
    {
      name: "nano-uptime-probe",
      cwd: path.join(home, "nano-uptime-probe"),
      command: process.execPath,
      args: [
        "bin/cli.js",
        "--port",
        String(ports.uptime),
        "--interval",
        "10000",
        "--incidents-file",
        path.join(stateDir, "uptime-incidents.ndjson"),
        "--targets",
        `http://127.0.0.1:${ports.proxy}/_proxy/stats,http://127.0.0.1:${ports.vault}/health`
      ],
      healthUrl: `http://127.0.0.1:${ports.uptime}/sla`,
      dependsOn: ["nano-rate-proxy", "nano-env-vault"]
    },
      {
        name: "nano-log-tailer",
        cwd: path.join(home, "nano-log-tailer"),
        command: process.execPath,
        args: [
          "bin/cli.js",
          path.join(stateDir, "logs", "*.log"),
          "--web",
          "--port",
          String(ports.tailer)
        ],
        healthUrl: `http://127.0.0.1:${ports.tailer}/`,
        dependsOn: []
      }
    ]
  };
}

module.exports = { buildDefaultFleet, ensureSuiteVault };
