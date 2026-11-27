// LinkedIn OAuth + company-page posting (official Posts API, scope w_organization_social)
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const config = require('./config');

const TOKEN_FILE = path.join(config.DATA_DIR, 'linkedin-token.json');
const li = config.linkedin;

const isConfigured = () => Boolean(li.clientId && li.clientSecret && li.orgId);

function getAuthUrl() {
  const state = crypto.randomBytes(12).toString('hex');
  const params = new URLSearchParams({
    response_type: 'code',
    client_id: li.clientId,
    redirect_uri: li.redirectUri,
    state,
    scope: 'w_organization_social r_organization_social',
  });
  return { url: `https://www.linkedin.com/oauth/v2/authorization?${params}`, state };
}

async function exchangeCode(code) {
  const res = await fetch('https://www.linkedin.com/oauth/v2/accessToken', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'authorization_code',
      code,
      redirect_uri: li.redirectUri,
      client_id: li.clientId,
      client_secret: li.clientSecret,
    }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(`LinkedIn token error: ${data.error_description || JSON.stringify(data)}`);
  const token = { accessToken: data.access_token, expiresAt: Date.now() + data.expires_in * 1000 };
  fs.mkdirSync(config.DATA_DIR, { recursive: true });
  fs.writeFileSync(TOKEN_FILE, JSON.stringify(token, null, 2));
  return token;
}

function loadToken() {
  try {
    const t = JSON.parse(fs.readFileSync(TOKEN_FILE, 'utf8'));
    return t.expiresAt > Date.now() + 60_000 ? t : null;
  } catch {
    return null;
  }
}

function status() {
  const t = loadToken();
  return { configured: isConfigured(), connected: Boolean(t), expiresAt: t ? new Date(t.expiresAt).toISOString() : null };
}

// LinkedIn "little text" format: reserved characters must be escaped and hashtags use
// the {hashtag|\#|tag} template, otherwise the post is silently cut off.
function toLittleText(input) {
  const tags = [];
  let s = input.replace(/#([\p{L}\p{N}_]+)/gu, (_, t) => {
    tags.push(t);
    return `\u0000${tags.length - 1}\u0000`;
  });
  s = s.replace(/[\\|{}@\[\]()<>#*_~]/g, (c) => '\\' + c);
  return s.replace(/\u0000(\d+)\u0000/g, (_, i) => `{hashtag|\\#|${tags[i]}}`);
}

async function postToCompanyPage(text) {
  if (!isConfigured()) throw new Error('LinkedIn is not configured (check LINKEDIN_* in .env).');
  const token = loadToken();
  if (!token) throw new Error('LinkedIn not connected or token expired. Click "Connect LinkedIn" again.');
  if (!text || !text.trim()) throw new Error('Post text is empty.');

  const res = await fetch('https://api.linkedin.com/rest/posts', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token.accessToken}`,
      'Content-Type': 'application/json',
      'LinkedIn-Version': li.version,
      'X-Restli-Protocol-Version': '2.0.0',
    },
    body: JSON.stringify({
      author: `urn:li:organization:${li.orgId}`,
      commentary: toLittleText(text.trim()).slice(0, 3000),
      visibility: 'PUBLIC',
      distribution: { feedDistribution: 'MAIN_FEED', targetEntities: [], thirdPartyDistributionChannels: [] },
      lifecycleState: 'PUBLISHED',
      isReshareDisabledByAuthor: false,
    }),
  });
  if (res.status !== 201) throw new Error(`LinkedIn post failed (${res.status}): ${await res.text()}`);
  const postUrn = res.headers.get('x-restli-id');
  return { postUrn, url: postUrn ? `https://www.linkedin.com/feed/update/${postUrn}` : null };
}

module.exports = { isConfigured, getAuthUrl, exchangeCode, status, postToCompanyPage, toLittleText };
