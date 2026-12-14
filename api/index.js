const app = require('../server/app');

module.exports = (req, res) => {
  if (req.headers['x-now-route-matches']) {
    // preserve path
  }
  if (!req.url.startsWith('/api/')) {
    req.url = req.originalUrl || req.url;
  }
  return app(req, res);
};
