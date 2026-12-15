const fs = require("node:fs");
const path = require("node:path");
const { spawn } = require("node:child_process");
const { EventEmitter } = require("node:events");
const { EnvVault } = require("../../nano-env-vault/src");

class SuiteOrchestrator extends EventEmitter {
  constructor(options = {}) {
    super();
    this.stateDir = options.stateDir || path.join(require("node:os").homedir(), ".nano-suite");
    this.logDir = path.join(this.stateDir, "logs");
    this.restartDelayMs = options.restartDelayMs ?? 1500;
    this.maxRestarts = options.maxRestarts ?? 5;
    this.healthIntervalMs = options.healthIntervalMs ?? 5000;
    this.vaultFile = options.vaultFile || null;
    this.vaultKey = options.vaultKey || process.env.NANO_VAULT_KEY || null;
    this.services = new Map();
    this._healthTimer = null;
    this._shuttingDown = false;

    fs.mkdirSync(this.logDir, { recursive: true });

    for (const svc of options.services || []) {
      this.register(svc);
    }
  }

  _loadVaultEnv() {
    if (!this.vaultFile || !this.vaultKey || !fs.existsSync(this.vaultFile)) {
      return {};
    }
    const vault = new EnvVault({ vaultFile: this.vaultFile, masterKey: this.vaultKey });
    return vault.toEnvObject();
  }

  register(spec) {
    if (!spec || !spec.name) throw new Error("Service requires a name");
    if (!spec.command) throw new Error(`Service "${spec.name}" requires a command`);
    const entry = {
      name: spec.name,
      command: spec.command,
      args: spec.args || [],
      cwd: spec.cwd || process.cwd(),
      env: spec.env || {},
      healthUrl: spec.healthUrl || null,
      dependsOn: spec.dependsOn || [],
      autoRestart: spec.autoRestart !== false,
      child: null,
      pid: null,
      status: "STOPPED",
      healthy: false,
      restarts: 0,
      startedAt: null,
      lastExitCode: null,
      lastError: null,
      logFile: path.join(this.logDir, `${spec.name}.log`),
      _restartTimer: null,
      _manualStop: false
    };
    fs.closeSync(fs.openSync(entry.logFile, "a"));
    this.services.set(entry.name, entry);
    return entry;
  }

  _writeServiceLog(entry, streamName, chunk) {
    const text = chunk.toString();
    fs.appendFileSync(entry.logFile, text, "utf8");
    this.emit("serviceLog", { service: entry.name, stream: streamName, text });
  }

  startService(name) {
    const entry = this.services.get(name);
    if (!entry) throw new Error(`Unknown service "${name}"`);
    if (entry.child && entry.status === "RUNNING") return entry;

    if (entry._restartTimer) {
      clearTimeout(entry._restartTimer);
      entry._restartTimer = null;
    }

    entry._manualStop = false;
    entry.status = "STARTING";
    entry.lastError = null;

    const injectedSecrets = this._loadVaultEnv();
    const child = spawn(entry.command, entry.args, {
      cwd: entry.cwd,
      env: { ...process.env, ...injectedSecrets, ...entry.env },
      stdio: ["ignore", "pipe", "pipe"]
    });

    entry.child = child;
    entry.pid = child.pid || null;
    entry.status = "RUNNING";
    entry.startedAt = new Date().toISOString();

    child.stdout?.on("data", (chunk) => this._writeServiceLog(entry, "stdout", chunk));
    child.stderr?.on("data", (chunk) => this._writeServiceLog(entry, "stderr", chunk));

    child.on("error", (err) => {
      entry.lastError = err.message;
      entry.status = "ERROR";
      entry.healthy = false;
      this.emit("stateChange", this.snapshot());
    });

    child.on("exit", (code) => {
      entry.child = null;
      entry.pid = null;
      entry.healthy = false;
      entry.lastExitCode = code;

      if (this._shuttingDown || entry._manualStop) {
        entry.status = "STOPPED";
        this.emit("stateChange", this.snapshot());
        return;
      }

      entry.status = "CRASHED";
      this.emit("stateChange", this.snapshot());

      if (entry.autoRestart && entry.restarts < this.maxRestarts) {
        entry.restarts += 1;
        entry.status = "RESTARTING";
        entry._restartTimer = setTimeout(() => {
          this.startService(entry.name);
        }, this.restartDelayMs);
        entry._restartTimer.unref?.();
      }
    });

    this.emit("stateChange", this.snapshot());
    return entry;
  }

  stopService(name) {
    const entry = this.services.get(name);
    if (!entry) throw new Error(`Unknown service "${name}"`);
    entry._manualStop = true;
    if (entry._restartTimer) {
      clearTimeout(entry._restartTimer);
      entry._restartTimer = null;
    }
    if (!entry.child) {
      entry.status = "STOPPED";
      entry.healthy = false;
      return Promise.resolve();
    }
    return new Promise((resolve) => {
      const child = entry.child;
      const killTimer = setTimeout(() => {
        try {
          child.kill("SIGKILL");
        } catch {}
      }, 2000);
      killTimer.unref?.();
      child.once("exit", () => {
        clearTimeout(killTimer);
        resolve();
      });
      try {
        child.kill("SIGTERM");
      } catch {
        clearTimeout(killTimer);
        resolve();
      }
    });
  }

  async restartService(name) {
    await this.stopService(name);
    const entry = this.services.get(name);
    if (entry) entry.restarts = 0;
    return this.startService(name);
  }

  async checkHealthOnce() {
    const checks = Array.from(this.services.values()).map(async (entry) => {
      if (entry.status !== "RUNNING" || !entry.healthUrl) {
        entry.healthy = entry.status === "RUNNING" && !entry.healthUrl;
        return;
      }
      try {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 1500);
        const res = await fetch(entry.healthUrl, { signal: controller.signal });
        clearTimeout(timer);
        entry.healthy = res.ok;
      } catch {
        entry.healthy = false;
      }
    });
    await Promise.all(checks);
    return this.snapshot();
  }

  async startAll() {
    this._shuttingDown = false;
    const ordered = [];
    const visited = new Set();

    const visit = (svc) => {
      if (visited.has(svc.name)) return;
      visited.add(svc.name);
      for (const depName of svc.dependsOn) {
        const dep = this.services.get(depName);
        if (dep) visit(dep);
      }
      ordered.push(svc);
    };

    for (const svc of this.services.values()) {
      visit(svc);
    }

    for (const svc of ordered) {
      this.startService(svc.name);
    }

    if (!this._healthTimer && this.healthIntervalMs > 0) {
      this._healthTimer = setInterval(() => {
        this.checkHealthOnce().catch(() => {});
      }, this.healthIntervalMs);
      this._healthTimer.unref?.();
    }
  }

  async stopAll() {
    this._shuttingDown = true;
    if (this._healthTimer) {
      clearInterval(this._healthTimer);
      this._healthTimer = null;
    }
    const names = Array.from(this.services.keys()).reverse();
    for (const name of names) {
      await this.stopService(name);
    }
  }

  tailLogs(name, lines = 40) {
    const entry = this.services.get(name);
    if (!entry) throw new Error(`Unknown service "${name}"`);
    if (!fs.existsSync(entry.logFile)) return [];
    const raw = fs.readFileSync(entry.logFile, "utf8").trim();
    if (!raw) return [];
    return raw.split(/\r?\n/).slice(-lines);
  }

  snapshot() {
    const list = [];
    for (const entry of this.services.values()) {
      list.push({
        name: entry.name,
        pid: entry.pid,
        status: entry.status,
        healthy: entry.healthy,
        restarts: entry.restarts,
        startedAt: entry.startedAt,
        lastExitCode: entry.lastExitCode,
        lastError: entry.lastError,
        healthUrl: entry.healthUrl,
        dependsOn: entry.dependsOn
      });
    }
    return {
      totalServices: list.length,
      runningCount: list.filter((s) => s.status === "RUNNING").length,
      healthyCount: list.filter((s) => s.healthy).length,
      vaultEnabled: Boolean(this.vaultFile && this.vaultKey),
      services: list
    };
  }
}

module.exports = { SuiteOrchestrator };
