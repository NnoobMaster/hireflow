const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });

const ROOT = path.join(__dirname, '..');
const bool = (v, d = false) => (v === undefined || v === '' ? d : String(v).toLowerCase() === 'true');
const port = Number(process.env.PORT) || 3000;
const publicBaseUrl = (process.env.PUBLIC_BASE_URL || `http://localhost:${port}`).replace(/\/+$/, '');

module.exports = {
  ROOT,
  DATA_DIR: path.join(ROOT, 'data'),
  INBOX_DIR: path.join(ROOT, 'inbox'),
  OUTBOX_DIR: path.join(ROOT, 'outbox'),
  port,
  publicBaseUrl,

  admin: {
    user: process.env.ADMIN_USER || 'admin',
    password: process.env.ADMIN_PASSWORD || '',
  },

  watchInbox: bool(process.env.WATCH_INBOX, true),     // folder mode on/off
  autoActivate: bool(process.env.AUTO_ACTIVATE, false), // folder mode: go live automatically
  autoPost: bool(process.env.AUTO_POST, false),         // publish company-page post automatically
  autoScreen: bool(process.env.AUTO_SCREEN, true),      // AI-score every CV on arrival
  maxCvMb: Number(process.env.MAX_CV_MB) || 5,
  jobMaxDays: Number(process.env.JOB_MAX_DAYS) || 30,   // auto-close an active job after N days
  brandColor: process.env.BRAND_COLOR || '#0a66c2',

  anthropic: {
    apiKey: process.env.ANTHROPIC_API_KEY,
    model: process.env.ANTHROPIC_MODEL || 'claude-sonnet-5-5',
  },

  company: {
    name: process.env.COMPANY_NAME || 'Our Company',
    defaultLocation: process.env.DEFAULT_LOCATION || '',
    website: process.env.COMPANY_WEBSITE || '',
    about: process.env.COMPANY_ABOUT || '',
  },

  linkedin: {
    clientId: process.env.LINKEDIN_CLIENT_ID,
    clientSecret: process.env.LINKEDIN_CLIENT_SECRET,
    redirectUri: process.env.LINKEDIN_REDIRECT_URI || `${publicBaseUrl}/auth/linkedin/callback`,
    orgId: process.env.LINKEDIN_ORG_ID,
    version: process.env.LINKEDIN_VERSION || '202610',
  },
};
