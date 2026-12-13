require('dotenv').config();
const express = require('express');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const path = require('path');
const db = require('./db');
const realtime = require('./realtime');

const app = express();
app.set('trust proxy', 1);
app.use(helmet({ contentSecurityPolicy: false }));
app.use(express.json({ limit: '200kb' }));

// Tells the browser whether to use WebSockets (local) or polling (Vercel)
app.get('/api/config', (req, res) => res.json({ realtime: realtime.enabled() ? 'ws' : 'polling' }));

// Make sure the database schema exists before any API call
app.use('/api', (req, res, next) => db.ready().then(() => next(), next));

app.use('/api/auth', rateLimit({ windowMs: 15 * 60 * 1000, max: 120, standardHeaders: true, legacyHeaders: false }), require('./routes/auth'));
app.use('/api/notifications', require('./routes/notifications'));
app.use('/api', require('./routes/boards'));
app.use('/api', require('./routes/cards'));
app.use('/api', (req, res) => res.status(404).json({ error: 'Endpoint not found' }));

// Static frontend (on Vercel the /public folder is served by the platform itself)
app.use(express.static(path.join(__dirname, '..', 'public')));

app.use((err, req, res, next) => {
  const status = err.status || 500;
  if (status >= 500) console.error(err);
  res.status(status).json({ error: status >= 500 && !err.status ? 'Something went wrong on the server' : err.message });
});

module.exports = app;
