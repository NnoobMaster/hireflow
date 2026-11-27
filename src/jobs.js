// Job lifecycle: draft → active → closed.
// Mirrors LinkedIn's free plan: only ONE active job. Activating a new job closes the old one,
// which stops its apply page and archives its CVs (ZIP + Excel).
const fs = require('fs');
const path = require('path');
const config = require('./config');
const store = require('./store');
const { extractJob, APPLY_PLACEHOLDER } = require('./ai');
const { writeJobArchive } = require('./exporter');

const slugify = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 50);
const applyUrl = (job) => `${config.publicBaseUrl}/apply/${job.slug}?src=linkedin`;
const jobDir = (job) => path.join(config.DATA_DIR, 'jobs', job.id);

function withLinks(job) {
  const link = applyUrl(job);
  const fill = (s) => (s || '').split(APPLY_PLACEHOLDER).join(link);
  return { ...job, applyUrl: link, description: fill(job.description), hiringPost: fill(job.hiringPost) };
}

async function createFromText(jdText, sourceName = '') {
  const ai = await extractJob(jdText);
  const id = store.newId();
  const now = new Date().toISOString();
  const job = {
    id,
    slug: `${slugify(ai.title) || 'job'}-${id.slice(0, 4)}`,
    status: 'draft',
    ...ai,
    sourceFile: sourceName,
    jdText,
    linkedinJobUrl: '',
    linkedinPostUrl: '',
    createdAt: now,
    updatedAt: now,
  };
  fs.mkdirSync(path.join(jobDir(job), 'cvs'), { recursive: true });
  return store.jobs.add(job);
}

const EDITABLE = ['title', 'company', 'location', 'workplaceType', 'employmentType', 'experienceLevel', 'experienceYears',
  'salary', 'skills', 'description', 'hiringPost', 'linkedinJobUrl', 'linkedinPostUrl'];

function update(id, patch) {
  const clean = {};
  for (const k of EDITABLE) if (patch[k] !== undefined) clean[k] = patch[k];
  if (typeof clean.skills === 'string') clean.skills = clean.skills.split(',').map((s) => s.trim()).filter(Boolean).slice(0, 10);
  return store.jobs.update(id, clean);
}

async function close(id, reason = 'manual') {
  const job = store.jobs.get(id);
  if (!job || job.status === 'closed') return job;
  store.jobs.update(id, { status: 'closed', closedAt: new Date().toISOString(), closeReason: reason });
  const archive = await writeJobArchive(job, store.applicants.forJob(id));
  return store.jobs.update(id, { archiveFile: path.relative(config.DATA_DIR, archive) });
}

async function activate(id) {
  const job = store.jobs.get(id);
  if (!job) throw new Error('Job not found');
  if (job.status === 'closed') throw new Error('This job is closed. Create a new job instead.');
  const closed = [];
  for (const old of store.jobs.active()) {
    if (old.id !== id) closed.push(await close(old.id, 'replaced'));
  }
  const updated = store.jobs.update(id, { status: 'active', activatedAt: new Date().toISOString() });
  return { job: updated, closed };
}

// Safety net: LinkedIn free jobs stop getting reach after a few weeks; close stale ones here too.
async function closeExpired() {
  const limit = config.jobMaxDays * 86400_000;
  for (const j of store.jobs.active()) {
    if (Date.now() - new Date(j.activatedAt).getTime() > limit) {
      await close(j.id, `auto-closed after ${config.jobMaxDays} days`);
      console.log(`Auto-closed expired job: ${j.title}`);
    }
  }
}

// Plain-text version for copy/paste or the outbox folder
function toText(rawJob) {
  const job = withLinks(rawJob);
  return [
    `JOB TITLE: ${job.title}`,
    `COMPANY: ${job.company}`,
    `WORKPLACE TYPE: ${job.workplaceType}`,
    `LOCATION: ${job.location}`,
    `JOB TYPE: ${job.employmentType}`,
    `EXPERIENCE LEVEL: ${job.experienceLevel}${job.experienceYears ? ` (${job.experienceYears})` : ''}`,
    job.salary ? `SALARY: ${job.salary}` : null,
    `SKILLS: ${job.skills.join(', ')}`,
    `APPLY METHOD: External website → ${job.applyUrl}`,
    '',
    '----- DESCRIPTION -----',
    job.description,
    '',
    '----- COMPANY PAGE POST -----',
    job.hiringPost,
    job.missingInfo?.length ? `\nCHECK BEFORE POSTING: ${job.missingInfo.join('; ')}` : null,
  ].filter((l) => l !== null).join('\n');
}

module.exports = { createFromText, update, activate, close, closeExpired, withLinks, applyUrl, jobDir, toText };
