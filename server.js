require('dotenv').config();
const http = require('http');
const app = require('./server/app');
const realtime = require('./server/realtime');

if (!process.env.VERCEL) {
  const server = http.createServer(app);
  realtime.attach(server);

  const PORT = process.env.PORT || 3000;
  server.listen(PORT, () => {
    console.log(`\n  Taskly is running  ->  http://localhost:${PORT}`);
    console.log('  Real-time mode     ->  WebSockets\n');
  });
}

module.exports = app;
