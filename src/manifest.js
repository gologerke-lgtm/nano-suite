const os = require("node:os");
const path = require("node:path");

function buildDefaultFleet(options = {}) {
  const home = options.homeDir || os.homedir();
  const stateDir = options.stateDir || path.join(process.cwd(), ".nano-suite");
  const ports = {
    suite: options.suitePort || 8000,
    proxy: options.proxyPort || 8080,
    cron: options.cronPort || 8090,
    cacheHttp: options.cacheHttpPort || 8100,
    cacheTcp: options.cacheTcpPort || 6380,
    tailer: options.tailerPort || 8110
  };

  return {
    stateDir,
    ports,
    services: [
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
        dependsOn: []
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
        healthUrl: `http://127.0.0.1:${ports.cron}/health`,
        dependsOn: []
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
          "--strip-prefix",
          "--limit",
          "120",
          "--window",
          "60000"
        ],
        healthUrl: `http://127.0.0.1:${ports.proxy}/_proxy/stats`,
        dependsOn: ["nano-ttl-cache", "nano-cron-runner"]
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

module.exports = { buildDefaultFleet };
