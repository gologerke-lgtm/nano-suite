const path = require('node:path');
const os = require('node:os');
const { createRouterServer } = require(path.join(os.homedir(), 'nano-llm-router', 'src', 'router.js'));

const args = process.argv.slice(2);
const portIdx = args.indexOf('--port');
const port = portIdx !== -1 ? Number(args[portIdx + 1]) : Number(process.env.PORT || 8280);
const pulseUrl = process.env.PULSE_URL || ('http://' + 'localhost' + ':' + 3030 + '/api/ai-models');

const server = createRouterServer({ pulseUrl });
server.listen(port, '0.0.0.0', () => {
  console.log(`nano-llm-router listening on http://localhost:${port}`);
});
