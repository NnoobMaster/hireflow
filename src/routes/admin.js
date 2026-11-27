// HR dashboard API (password protected)
const fs = require('fs');
const path = require('path');
const express = require('express');
const multer = require('multer');
const config = require('../config');
const store = require('../store');
const jobs = require('../jobs');
const linkedin = require('../linkedin');
const screening = require('../screening');
const { extractText } = require('../extract');
const { applicantsWorkbook, streamJobZip, cvPath, safe } = require('../exporter');

const router = express.Router();
const upload = multer({ dest: path.join(config.DATA_DIR, 'tmp'), limits: { fileSize: 10 * 1024 * 1024 } });
const wrap = (fn) => (req, res) => Promise.resolve(fn(req, res)).catch((e) => {
  console.error(e);
  res.status(500).json({ error: e.message });
});

function summary(job) {
  const list = store.applicants.forJob(job.id);
  const days = job.activatedAt ? Math.floor((Date.now() - new Date(job.activatedAt)) / 86400_000) : null;
  return {
    ...jobs.withLinks(job),
    jdText: undefined,
    daysActive: job.status === 'active' ? days : null,
    counts: {
      total: list.length,
      strong: list.filter((a) => a.ai?.recommendation === 'Strong match').length,
      shortlisted: list.filter((a) => a.status === 'shortlisted').length,
      new: list.filter((a) => a.status === 'new').length,
    },
  };
}

router.get('/admin', (req, res) => res.sendFile(path.join(config.ROOT, 'public', 'admin.html')));

router.get('/api/admin/status', (req, res) => {
  res.json({
    ai: Boolean(config.anthropic.apiKey),
    linkedin: linkedin.status(),
    company: config.company.name,
    publicBaseUrl: config.publicBaseUrl,
    isLocalOnly: /localhost|127\.0\.0\.1/.test(config.publicBaseUrl),
    jobMaxDays: config.jobMaxDays,
  });
});

router.get('/api/admin/jobs', (req, res) => res.json(store.jobs.all().map(summary)));
router.get('/api/admin/jobs/:id', (req, res) => {
  const job = store.jobs.get(req.params.id);
  return job ? res.json(summary(job)) : res.status(404).json({ error: 'Not found' });
});

// 1. JD (file or text) → draft job
router.post('/api/admin/jobs/generate', upload.single('jd'), wrap(async (req, res) => {
  let text = (req.body.text || '').trim();
  try {
    if (req.file) text = await extractText(req.file.path, req.file.originalname);
  } finally {
    if (req.file) fs.unlink(req.file.path, () => {});
  }
  if (!text) return res.status(400).json({ error: 'Upload a JD file or paste the JD text.' });
  const job = await jobs.createFromText(text, req.file?.originalname || 'pasted');
  res.json(summary(job));
}));

router.patch('/api/admin/jobs/:id', wrap(async (req, res) => {
  const job = jobs.update(req.params.id, req.body);
  return job ? res.json(summary(job)) : res.status(404).json({ error: 'Not found' });
}));

// 2. Go live: closes the previous active job automatically
router.post('/api/admin/jobs/:id/activate', wrap(async (req, res) => {
  const { job, closed } = await jobs.activate(req.params.id);
  res.json({ job: summary(job), closed: closed.map(summary) });
}));

router.post('/api/admin/jobs/:id/close', wrap(async (req, res) => {
  const job = await jobs.close(req.params.id, 'manual');
  res.json(summary(job));
}));

// 3. Company-page "We're hiring" post
router.post('/api/admin/jobs/:id/post-hiring', wrap(async (req, res) => {
  const job = store.jobs.get(req.params.id);
  if (!job) return res.status(404).json({ error: 'Not found' });
  const text = req.body.text || jobs.withLinks(job).hiringPost;
  const r = await linkedin.postToCompanyPage(text);
  store.jobs.update(job.id, { linkedinPostUrl: r.url || r.postUrn, hiringPostedAt: new Date().toISOString() });
  res.json(r);
}));

router.get('/api/admin/jobs/:id/text', (req, res) => {
  const job = store.jobs.get(req.params.id);
  if (!job) return res.status(404).end();
  res.attachment(`${safe(job.title)}_linkedin.txt`).type('text/plain').send(jobs.toText(job));
});

// Applicants
router.get('/api/admin/jobs/:id/applicants', (req, res) => {
  const list = store.applicants.forJob(req.params.id)
    .sort((a, b) => (b.ai?.score ?? -1) - (a.ai?.score ?? -1) || b.appliedAt.localeCompare(a.appliedAt));
  res.json(list);
});

router.patch('/api/admin/applicants/:id', wrap(async (req, res) => {
  const patch = {};
  if (['new', 'shortlisted', 'on-hold', 'rejected'].includes(req.body.status)) patch.status = req.body.status;
  if (typeof req.body.notes === 'string') patch.notes = req.body.notes.slice(0, 1000);
  const a = store.applicants.update(req.params.id, patch);
  return a ? res.json(a) : res.status(404).json({ error: 'Not found' });
}));

router.post('/api/admin/applicants/:id/rescreen', wrap(async (req, res) => {
  if (!config.anthropic.apiKey) return res.status(400).json({ error: 'ANTHROPIC_API_KEY missing' });
  const a = store.applicants.update(req.params.id, { ai: { status: 'pending' } });
  if (!a) return res.status(404).json({ error: 'Not found' });
  screening.enqueue(a.id);
  res.json(a);
}));

router.get('/api/admin/applicants/:id/cv', (req, res) => {
  const a = store.applicants.get(req.params.id);
  if (!a) return res.status(404).end();
  const file = cvPath(a);
  if (!path.resolve(file).startsWith(path.resolve(config.DATA_DIR)) || !fs.existsSync(file)) return res.status(404).end();
  res.download(file, `${safe(a.name)}_CV${path.extname(file)}`);
});

router.get('/api/admin/jobs/:id/export.xlsx', wrap(async (req, res) => {
  const job = store.jobs.get(req.params.id);
  if (!job) return res.status(404).end();
  const buf = await applicantsWorkbook(job, store.applicants.forJob(job.id));
  res.attachment(`${safe(job.title)}_applicants.xlsx`).send(Buffer.from(buf));
}));

router.get('/api/admin/jobs/:id/cvs.zip', wrap(async (req, res) => {
  const job = store.jobs.get(req.params.id);
  if (!job) return res.status(404).end();
  res.attachment(`${safe(job.title)}_CVs.zip`);
  await streamJobZip(job, store.applicants.forJob(job.id), res);
}));

module.exports = router;
