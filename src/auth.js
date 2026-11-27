// Password protection for the HR dashboard (HTTP Basic Auth; use HTTPS when online)
const crypto = require('crypto');
const config = require('./config');

const same = (a, b) => {
  const x = Buffer.from(String(a));
  const y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
};

module.exports = function requireAdmin(req, res, next) {
  if (!config.admin.password) {
    return res.status(503).send('Set ADMIN_PASSWORD in .env to use the dashboard.');
  }
  const [type, value] = (req.headers.authorization || '').split(' ');
  if (type === 'Basic' && value) {
    const [user, ...rest] = Buffer.from(value, 'base64').toString().split(':');
    if (same(user, config.admin.user) && same(rest.join(':'), config.admin.password)) return next();
  }
  res.set('WWW-Authenticate', 'Basic realm="HireFlow HR Dashboard"');
  res.status(401).send('Login required');
};
