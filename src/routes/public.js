// Candidate-facing routes: job info + CV upload. This is the "External website" link on LinkedIn.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const express = require('express');
const multer = require('multer');
const config = require('../config');
const store = require('../store');
const jobs = require('../jobs');
const { sniffType } = require('../extract');
const screening = require('../screening');

const router = express.Router();
const TMP = path.join(config.DATA_DIR, 'tmp');
fs.mkdirSync(TMP, { recursive: true });

const upload = multer({
  dest: TMP,
  limits: { fileSize: config.maxCvMb * 1024 * 1024, files: 1, fields: 20 },
});

// Simple per-IP rate limit: 8 attempts / 10 minutes
const hits = new Map();
function rateLimit(req, res, next) {
  const now = Date.now();
  const list = (hits.get(req.ip) || []).filter((t) => now - t < 600_000);
  if (list.length >= 8) return res.status(429).json({ error: 'Too many attempts. Please try again in a few minutes.' });
  list.push(now);
  hits.set(req.ip, list);
  next();
}

const publicJob = (j) => {
  const job = jobs.withLinks(j);
  return {
    slug: job.slug, status: job.status, title: job.title, company: job.company, location: job.location,
    workplaceType: job.workplaceType, employmentType: job.employmentType, experienceLevel: job.experienceLevel,
    experienceYears: job.experienceYears, salary: job.salary, skills: job.skills, description: job.description,
    maxCvMb: config.maxCvMb, brandColor: config.brandColor,
  };
};

router.get('/apply/:slug', (req, res) => res.sendFile(path.join(config.ROOT, 'public', 'apply.html')));

// /careers → current open job (handy link for the website / WhatsApp)
router.get('/careers', (req, res) => {
  const [job] = store.jobs.active();
  if (job) return res.redirect(`/apply/${job.slug}?src=careers`);
  res.send(`<p style="font-family:sans-serif;padding:40px">No open positions at ${config.company.name} right now. Please check back soon.</p>`);
});

router.get('/api/public/jobs/:slug', (req, res) => {
  const job = store.jobs.bySlug(req.params.slug);
  if (!job || job.status === 'draft') return res.status(404).json({ error: 'Job not found' });
  res.json(publicJob(job));
});

const clean = (v, max = 120) => String(v || '').trim().slice(0, max);

router.post('/api/public/jobs/:slug/apply', rateLimit, (req, res) => {
  upload.single('cv')(req, res, async (err) => {
    const tmpFile = req.file?.path;
    const fail = (code, msg) => {
      if (tmpFile) fs.unlink(tmpFile, () => {});
      res.status(code).json({ error: msg });
    };
    try {
      if (err) return fail(400, err.code === 'LIMIT_FILE_SIZE' ? `CV must be smaller than ${config.maxCvMb} MB.` : err.message);

      const job = store.jobs.bySlug(req.params.slug);
      if (!job) return fail(404, 'Job not found.');
      if (job.status !== 'active') return fail(410, 'Sorry, this position is closed and no longer accepting applications.');

      const b = req.body;
      if (b.website) return fail(400, 'Invalid submission.'); // honeypot (bots fill hidden fields)
      const name = clean(b.name, 80);
      const email = clean(b.email, 120).toLowerCase();
      const phone = clean(b.phone, 20).replace(/[^\d+]/g, '');
      if (name.length < 2) return fail(400, 'Please enter your full name.');
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return fail(400, 'Please enter a valid email address.');
      if (phone.replace(/\D/g, '').length < 10) return fail(400, 'Please enter a valid phone number.');
      if (b.consent !== 'yes') return fail(400, 'Please accept the consent to process your CV.');
      if (!req.file) return fail(400, 'Please attach your CV (PDF or Word .docx).');

      const realType = await sniffType(tmpFile);
      if (!realType) return fail(400, 'CV must be a PDF or Word (.docx) file.');
      if (store.applicants.findByEmail(job.id, email)) return fail(409, 'You have already applied for this position. Thank you!');

      const id = store.newId();
      const date = new Date().toISOString().slice(0, 10).replace(/-/g, '');
      const fileName = `${date}_${name.replace(/[^a-z0-9]+/gi, '_').slice(0, 40)}_${id.slice(0, 6)}${realType}`;
      const rel = path.join('jobs', job.id, 'cvs', fileName);
      fs.mkdirSync(path.dirname(path.join(config.DATA_DIR, rel)), { recursive: true });
      fs.renameSync(tmpFile, path.join(config.DATA_DIR, rel));

      store.applicants.add({
        id,
        jobId: job.id,
        name,
        email,
        phone,
        location: clean(b.location, 60),
        totalExperience: clean(b.totalExperience, 20),
        currentCtc: clean(b.currentCtc, 20),
        expectedCtc: clean(b.expectedCtc, 20),
        noticePeriod: clean(b.noticePeriod, 30),
        linkedinUrl: /^https?:\/\//i.test(b.linkedinUrl || '') ? clean(b.linkedinUrl, 200) : '',
        source: clean(req.query.src || b.src || 'direct', 20),
        cvFile: rel,
        cvOriginalName: clean(req.file.originalname, 120),
        status: 'new',
        notes: '',
        consentAt: new Date().toISOString(),
        appliedAt: new Date().toISOString(),
        ai: { status: config.autoScreen && config.anthropic.apiKey ? 'pending' : 'off' },
      });
      if (config.autoScreen && config.anthropic.apiKey) screening.enqueue(id);
      res.json({ ok: true, ref: id.slice(0, 6).toUpperCase() });
    } catch (e) {
      console.error(e);
      fail(500, 'Something went wrong. Please try again.');
    }
  });
});

module.exports = router;
