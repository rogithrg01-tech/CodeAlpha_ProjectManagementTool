const app = require('../server/app');

module.exports = (req, res) => {
  res.setHeader('x-debug-url', req.url || '');
  res.setHeader('x-debug-orig', req.originalUrl || '');
  return app(req, res);
};
