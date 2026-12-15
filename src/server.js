const http = require("node:http");

function renderDashboardHtml() {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>nano-suite Fleet Console</title>
  <style>
    body { font-family: system-ui, -apple-system, sans-serif; background: #0f172a; color: #e2e8f0; margin: 0; padding: 24px; }
    h1 { margin: 0 0 8px; font-size: 22px; }
    .sub { color: #94a3b8; margin-bottom: 20px; font-size: 14px; }
    table { width: 100%; border-collapse: collapse; background: #1e293b; border-radius: 8px; overflow: hidden; }
    th, td { text-align: left; padding: 12px 14px; border-bottom: 1px solid #334155; font-size: 14px; }
    th { background: #0b1120; color: #94a3b8; text-transform: uppercase; font-size: 12px; }
    .pill { display: inline-block; padding: 2px 8px; border-radius: 999px; font-size: 12px; font-weight: 600; }
    .ok { background: #064e3b; color: #6ee7b7; }
    .warn { background: #78350f; color: #fcd34d; }
    .bad { background: #7f1d1d; color: #fca5a5; }
    button { background: #2563eb; color: #fff; border: none; padding: 6px 10px; border-radius: 6px; cursor: pointer; margin-right: 6px; font-size: 12px; }
    button.stream { background: #059669; }
    button.stop { background: #dc2626; }
    button.secondary { background: #334155; }
    .log-bar { display: flex; align-items: center; justify-content: space-between; margin: 20px 0 8px; }
    pre { background: #020617; padding: 14px; border-radius: 8px; overflow-y: auto; font-size: 12px; height: 280px; margin: 0; line-height: 1.45; }
  </style>
</head>
<body>
  <h1>nano-suite Fleet Orchestrator</h1>
  <div class="sub" id="summary">Loading fleet status...</div>
  <table>
    <thead>
      <tr><th>Service</th><th>PID</th><th>Status</th><th>Health</th><th>Restarts</th><th>Actions</th></tr>
    </thead>
    <tbody id="rows"></tbody>
  </table>
  <div class="log-bar">
    <div>
      <strong>Live Logs:</strong> <span id="logTarget">none</span>
      <span id="streamBadge" class="pill warn" style="margin-left:8px;">IDLE</span>
    </div>
    <div>
      <button class="stream" onclick="streamAll()">Stream All</button>
      <button class="secondary" onclick="clearLogs()">Clear</button>
      <button class="stop" onclick="stopStream()">Stop Stream</button>
    </div>
  </div>
  <pre id="logs">Click "Stream" on any service or "Stream All" to tail live output over SSE.</pre>
  <script>
    let activeSource = null;

    function appendLogLine(text) {
      const pre = document.getElementById('logs');
      pre.textContent += (pre.textContent ? '\\n' : '') + text;
      pre.scrollTop = pre.scrollHeight;
    }

    function stopStream() {
      if (activeSource) {
        activeSource.close();
        activeSource = null;
      }
      const badge = document.getElementById('streamBadge');
      badge.textContent = 'IDLE';
      badge.className = 'pill warn';
    }

    function clearLogs() {
      document.getElementById('logs').textContent = '';
    }

    function openStream(url, label) {
      stopStream();
      clearLogs();
      document.getElementById('logTarget').textContent = label;
      const badge = document.getElementById('streamBadge');
      badge.textContent = 'LIVE SSE';
      badge.className = 'pill ok';

      const es = new EventSource(url);
      activeSource = es;
      es.addEventListener('log', (ev) => {
        const entry = JSON.parse(ev.data);
        appendLogLine('[' + entry.service + '] ' + entry.line);
      });
      es.onerror = () => {
        badge.textContent = 'RECONNECTING';
        badge.className = 'pill warn';
      };
    }

    function streamService(name) {
      openStream('/api/services/' + encodeURIComponent(name) + '/stream', name);
    }

    function streamAll() {
      openStream('/api/logs/stream', 'all services');
    }

    async function refresh() {
      const res = await fetch('/api/fleet');
      const data = await res.json();
      document.getElementById('summary').textContent =
        data.runningCount + '/' + data.totalServices + ' running | ' + data.healthyCount + '/' + data.totalServices + ' healthy';
      const tbody = document.getElementById('rows');
      tbody.innerHTML = '';
      for (const s of data.services) {
        const tr = document.createElement('tr');
        const stCls = s.status === 'RUNNING' ? 'ok' : 'bad';
        const hlCls = s.healthy ? 'ok' : 'warn';
        tr.innerHTML =
          '<td><strong>' + s.name + '</strong></td>' +
          '<td>' + (s.pid || '-') + '</td>' +
          '<td><span class="pill ' + stCls + '">' + s.status + '</span></td>' +
          '<td><span class="pill ' + hlCls + '">' + (s.healthy ? 'HEALTHY' : 'UNHEALTHY') + '</span></td>' +
          '<td>' + s.restarts + '</td>' +
          '<td>' +
            '<button class="stream" onclick="streamService(\\'' + s.name + '\\')">Stream</button>' +
            '<button onclick="act(\\'' + s.name + '\\', \\'restart\\')">Restart</button>' +
            '<button class="stop" onclick="act(\\'' + s.name + '\\', \\'stop\\')">Stop</button>' +
          '</td>';
        tbody.appendChild(tr);
      }
    }

    async function act(name, op) {
      await fetch('/api/services/' + encodeURIComponent(name) + '/' + op, { method: 'POST' });
      setTimeout(refresh, 300);
    }

    refresh();
    setInterval(refresh, 3000);
  </script>
</body>
</html>`;
}

function createSuiteServer(orchestrator) {
  const sseCleanups = new Set();

  function attachLogSse(req, res, serviceFilter = null) {
    res.writeHead(200, {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache",
      Connection: "keep-alive"
    });
    res.write(": connected\n\n");

    const sendEvent = (payload) => {
      if (!res.writableEnded) {
        res.write(`event: log\ndata: ${JSON.stringify(payload)}\n\n`);
      }
    };

    // Send recent historical lines as initial backfill
    const targets = serviceFilter ? [serviceFilter] : Array.from(orchestrator.services.keys());
    for (const svcName of targets) {
      const recent = orchestrator.tailLogs(svcName, 25);
      for (const line of recent) {
        sendEvent({ service: svcName, stream: "history", line, ts: new Date().toISOString() });
      }
    }

    const onServiceLog = ({ service, stream, text }) => {
      if (serviceFilter && service !== serviceFilter) return;
      const lines = String(text).split(/\r?\n/).filter((l) => l.length > 0);
      for (const line of lines) {
        sendEvent({ service, stream, line, ts: new Date().toISOString() });
      }
    };

    orchestrator.on("serviceLog", onServiceLog);

    const cleanup = () => {
      orchestrator.off("serviceLog", onServiceLog);
      sseCleanups.delete(cleanup);
      if (!res.writableEnded) {
        res.end();
      }
    };

    sseCleanups.add(cleanup);
    req.on("close", cleanup);
  }

  const server = http.createServer(async (req, res) => {
    const pathname = (req.url || "/").split("?")[0];

    const sendJson = (code, data) => {
      res.writeHead(code, { "Content-Type": "application/json" });
      res.end(JSON.stringify(data));
    };

    if (req.method === "GET" && pathname === "/") {
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      res.end(renderDashboardHtml());
      return;
    }

    if (req.method === "GET" && pathname === "/health") {
      const snap = orchestrator.snapshot();
      return sendJson(200, {
        ok: snap.runningCount === snap.totalServices,
        runningCount: snap.runningCount,
        healthyCount: snap.healthyCount,
        totalServices: snap.totalServices
      });
    }

    if (req.method === "GET" && pathname === "/api/fleet") {
      await orchestrator.checkHealthOnce();
      return sendJson(200, orchestrator.snapshot());
    }

    if (req.method === "GET" && pathname === "/api/logs/stream") {
      attachLogSse(req, res, null);
      return;
    }

    const actionMatch = /^\/api\/services\/([^/]+)\/(start|stop|restart|logs|stream)$/.exec(pathname);
    if (actionMatch) {
      const name = decodeURIComponent(actionMatch[1]);
      const action = actionMatch[2];
      if (!orchestrator.services.has(name)) {
        return sendJson(404, { error: `Unknown service "${name}"` });
      }

      if (action === "stream" && req.method === "GET") {
        attachLogSse(req, res, name);
        return;
      }
      if (action === "logs" && req.method === "GET") {
        return sendJson(200, { service: name, lines: orchestrator.tailLogs(name, 50) });
      }
      if (action === "start" && req.method === "POST") {
        orchestrator.startService(name);
        return sendJson(200, { service: name, action: "started" });
      }
      if (action === "stop" && req.method === "POST") {
        await orchestrator.stopService(name);
        return sendJson(200, { service: name, action: "stopped" });
      }
      if (action === "restart" && req.method === "POST") {
        await orchestrator.restartService(name);
        return sendJson(200, { service: name, action: "restarted" });
      }
    }

    return sendJson(404, { error: "Not Found" });
  });

  return {
    server,
    listen(port = 8000, host = "127.0.0.1") {
      return new Promise((resolve) => {
        server.listen(port, host, () => resolve(server.address()));
      });
    },
    close() {
      for (const cleanup of sseCleanups) cleanup();
      return new Promise((resolve) => {
        server.close(() => resolve());
      });
    }
  };
}

module.exports = { createSuiteServer };
