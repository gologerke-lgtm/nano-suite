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
    button.stop { background: #dc2626; }
    pre { background: #020617; padding: 14px; border-radius: 8px; overflow-x: auto; font-size: 12px; max-height: 260px; }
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
  <h3>Service Logs (<span id="logTarget">none</span>)</h3>
  <pre id="logs">Click "Logs" on any service to inspect output.</pre>
  <script>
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
            '<button onclick="act(\\'' + s.name + '\\', \\'restart\\')">Restart</button>' +
            '<button class="stop" onclick="act(\\'' + s.name + '\\', \\'stop\\')">Stop</button>' +
            '<button onclick="viewLogs(\\'' + s.name + '\\')">Logs</button>' +
          '</td>';
        tbody.appendChild(tr);
      }
    }
    async function act(name, op) {
      await fetch('/api/services/' + encodeURIComponent(name) + '/' + op, { method: 'POST' });
      setTimeout(refresh, 300);
    }
    async function viewLogs(name) {
      document.getElementById('logTarget').textContent = name;
      const res = await fetch('/api/services/' + encodeURIComponent(name) + '/logs');
      const data = await res.json();
      document.getElementById('logs').textContent = (data.lines || []).join('\\n') || '(no logs yet)';
    }
    refresh();
    setInterval(refresh, 3000);
  </script>
</body>
</html>`;
}

function createSuiteServer(orchestrator) {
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

    const actionMatch = /^\/api\/services\/([^/]+)\/(start|stop|restart|logs)$/.exec(pathname);
    if (actionMatch) {
      const name = decodeURIComponent(actionMatch[1]);
      const action = actionMatch[2];
      if (!orchestrator.services.has(name)) {
        return sendJson(404, { error: `Unknown service "${name}"` });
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
      return new Promise((resolve) => {
        server.close(() => resolve());
      });
    }
  };
}

module.exports = { createSuiteServer };
