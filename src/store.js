// Tiny JSON-file database (atomic writes). Enough for a single company's hiring volume,
// zero setup. Swap for SQLite/Postgres later without touching the rest of the code.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const config = require('./config');

const DB_FILE = path.join(config.DATA_DIR, 'db.json');
let db = { jobs: [], applicants: [] };

function load() {
  try {
    db = JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
  } catch {
    /* first run */
  }
  db.jobs ||= [];
  db.applicants ||= [];
}

function save() {
  fs.mkdirSync(config.DATA_DIR, { recursive: true });
  const tmp = `${DB_FILE}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(db, null, 2));
  fs.renameSync(tmp, DB_FILE);
}

const newId = () => crypto.randomBytes(6).toString('hex');

const jobs = {
  all: () => [...db.jobs].sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
  get: (id) => db.jobs.find((j) => j.id === id),
  bySlug: (slug) => db.jobs.find((j) => j.slug === slug),
  active: () => db.jobs.filter((j) => j.status === 'active'),
  add(job) {
    db.jobs.push(job);
    save();
    return job;
  },
  update(id, patch) {
    const j = jobs.get(id);
    if (!j) return null;
    Object.assign(j, patch, { updatedAt: new Date().toISOString() });
    save();
    return j;
  },
};

const applicants = {
  forJob: (jobId) => db.applicants.filter((a) => a.jobId === jobId),
  get: (id) => db.applicants.find((a) => a.id === id),
  pendingScreening: () => db.applicants.filter((a) => a.ai?.status === 'pending'),
  findByEmail: (jobId, email) =>
    db.applicants.find((a) => a.jobId === jobId && a.email.toLowerCase() === email.toLowerCase()),
  add(a) {
    db.applicants.push(a);
    save();
    return a;
  },
  update(id, patch) {
    const a = applicants.get(id);
    if (!a) return null;
    Object.assign(a, patch);
    save();
    return a;
  },
};

load();
module.exports = { jobs, applicants, newId };
