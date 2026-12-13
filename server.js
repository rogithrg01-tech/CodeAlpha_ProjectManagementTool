// Local entry point (VS Code / any Node host): HTTP server + real WebSocket server.
require('dotenv').config();
const http = require('http');
const app = require('./server/app');
const realtime = require('./server/realtime');

const server = http.createServer(app);
realtime.attach(server);

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
  console.log(`\n  Taskly is running  ->  http://localhost:${PORT}`);
  console.log('  Real-time mode     ->  WebSockets\n');
});
