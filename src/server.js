const path = require('path');
const express = require('express');
const config = require('./config');
const requireAdmin = require('./auth');
const linkedin = require('./linkedin');
const jobs = require('./jobs');
const screening = require('./screening');

const app = express();
app.set('trust proxy', 1); // correct client IPs behind Cloudflare Tunnel / ngrok / reverse proxy
app.disable('x-powered-by');
app.use(express.json({ limit: '2mb' }));
app.use('/assets', express.static(path.join(config.ROOT, 'public', 'assets')));

app.get('/', (req, res) => res.redirect('/careers'));
app.get('/health', (req, res) => res.json({ ok: true }));

// Public (candidates)
app.use(require('./routes/public'));

// LinkedIn OAuth callback (protected by the random state value, not by password)
let oauthState = null;
app.get('/auth/linkedin', requireAdmin, (req, res) => {
  if (!linkedin.isConfigured()) return res.status(400).send('Set LINKEDIN_CLIENT_ID, LINKEDIN_CLIENT_SECRET and LINKEDIN_ORG_ID in .env first.');
  const { url, state } = linkedin.getAuthUrl();
  oauthState = state;
  res.redirect(url);
});
app.get('/auth/linkedin/callback', async (req, res) => {
  try {
    if (req.query.error) throw new Error(req.query.error_description || req.query.error);
    if (!req.query.state || req.query.state !== oauthState) throw new Error('OAuth state mismatch. Please try again.');
    await linkedin.exchangeCode(req.query.code);
    oauthState = null;
    res.redirect('/admin?linkedin=connected');
  } catch (e) {
    res.status(400).send(`LinkedIn connection failed: ${e.message}`);
  }
});

// HR dashboard
app.use(['/admin', '/api/admin'], requireAdmin);
app.use(require('./routes/admin'));

app.listen(config.port, () => {
  console.log(`\n  HireFlow running`);
  console.log(`  HR dashboard : http://localhost:${config.port}/admin`);
  console.log(`  Public URL   : ${config.publicBaseUrl}  (candidates apply here)\n`);
  if (!config.admin.password) console.warn('  ⚠  ADMIN_PASSWORD missing: dashboard is locked until you set it');
  if (!config.anthropic.apiKey) console.warn('  ⚠  ANTHROPIC_API_KEY missing: AI features disabled');
  if (!linkedin.isConfigured()) console.warn('  ⚠  LinkedIn app not configured: company-page posting disabled');
  if (/localhost/.test(config.publicBaseUrl)) console.warn('  ⚠  PUBLIC_BASE_URL is localhost: candidates cannot reach the apply page yet (see README → Go online)');
});

if (config.watchInbox) require('./watch').start();
screening.resumePending();
jobs.closeExpired();
setInterval(() => jobs.closeExpired().catch(console.error), 3600_000);
