// Claude does two jobs: (1) JD → LinkedIn-ready job, (2) CV → match score against the JD.
// Both use forced tool calls so the output is always valid structured JSON.
const Anthropic = require('@anthropic-ai/sdk');
const config = require('./config');

const WORKPLACE = ['On-site', 'Hybrid', 'Remote'];
const EMPLOYMENT = ['Full-time', 'Part-time', 'Contract', 'Temporary', 'Internship', 'Volunteer', 'Other'];
const LEVELS = ['Internship', 'Entry level', 'Associate', 'Mid-Senior level', 'Director', 'Executive'];
const APPLY = '{{APPLY_LINK}}';

let client;
function getClient() {
  if (!config.anthropic.apiKey) throw new Error('ANTHROPIC_API_KEY is missing in .env');
  client ||= new Anthropic({ apiKey: config.anthropic.apiKey });
  return client;
}

async function callTool(system, user, tool, maxTokens = 4000) {
  const res = await getClient().messages.create({
    model: config.anthropic.model,
    max_tokens: maxTokens,
    system,
    tools: [tool],
    tool_choice: { type: 'tool', name: tool.name },
    messages: [{ role: 'user', content: user }],
  });
  const block = res.content.find((b) => b.type === 'tool_use');
  if (!block) throw new Error('AI did not return structured data. Please try again.');
  return block.input;
}

// ---------- 1. JD → LinkedIn job ----------
const jobTool = {
  name: 'save_job',
  description: 'Save the structured LinkedIn job posting extracted from the job description.',
  input_schema: {
    type: 'object',
    properties: {
      title: { type: 'string', description: 'Clean job title as it should appear on LinkedIn, no internal codes.' },
      company: { type: 'string' },
      location: { type: 'string', description: 'City, State, Country' },
      workplaceType: { type: 'string', enum: WORKPLACE },
      employmentType: { type: 'string', enum: EMPLOYMENT },
      experienceLevel: { type: 'string', enum: LEVELS },
      experienceYears: { type: 'string', description: 'e.g. "3-5 years", or "" if not stated' },
      salary: { type: 'string', description: 'As stated in the JD, else ""' },
      skills: { type: 'array', items: { type: 'string' }, maxItems: 10, description: 'Up to 10 key skills (LinkedIn limit).' },
      description: {
        type: 'string',
        description:
          'Full job description ready to paste into LinkedIn. Plain text, short section headings ' +
          '(About us, About the role, Key responsibilities, Requirements, Good to have, What we offer, How to apply) and "• " bullets. ' +
          `Keep every real detail; never invent salary, benefits or facts. In "How to apply" write exactly ${APPLY} as the link.`,
      },
      hiringPost: {
        type: 'string',
        description:
          'Short professional LinkedIn company-page post (max ~1200 chars): hook line, role, location, 3-5 bullet highlights, ' +
          `"Apply here: ${APPLY}", then 4-6 relevant hashtags.`,
      },
      missingInfo: {
        type: 'array',
        items: { type: 'string' },
        description: 'Important fields not in the JD that were guessed or left blank, so HR can check them.',
      },
    },
    required: ['title', 'company', 'location', 'workplaceType', 'employmentType', 'experienceLevel', 'skills', 'description', 'hiringPost', 'missingInfo'],
  },
};

async function extractJob(jdText) {
  const c = config.company;
  const system =
    'You are an HR assistant that converts job descriptions into LinkedIn job postings. ' +
    'Only use facts from the JD or the company defaults. Pick the closest LinkedIn option for enum fields. ' +
    'If something is not stated, use the default and list it in missingInfo.';
  const user =
    `Company defaults:\n- Name: ${c.name}\n- Default location: ${c.defaultLocation || '(not set)'}\n` +
    `- Website: ${c.website || '(not set)'}\n- About: ${c.about || '(not set)'}\n\n` +
    `Job description document:\n"""\n${jdText.slice(0, 60000)}\n"""`;
  const job = await callTool(system, user, jobTool);
  job.skills = (job.skills || []).slice(0, 10);
  return job;
}

// ---------- 2. CV → score ----------
const RECS = ['Strong match', 'Possible match', 'Weak match'];
const scoreTool = {
  name: 'score_candidate',
  description: 'Record how well the candidate CV matches the job.',
  input_schema: {
    type: 'object',
    properties: {
      score: { type: 'integer', minimum: 0, maximum: 100, description: 'Overall job-fit score.' },
      recommendation: { type: 'string', enum: RECS },
      currentRole: { type: 'string', description: 'Current/last job title and employer, "" if unclear' },
      yearsExperience: { type: 'string', description: 'Relevant years of experience, e.g. "5 years"' },
      summary: { type: 'string', description: '2-3 sentence factual summary of fit for HR.' },
      strengths: { type: 'array', items: { type: 'string' }, maxItems: 5 },
      gaps: { type: 'array', items: { type: 'string' }, maxItems: 5, description: 'Job requirements not evidenced in the CV.' },
    },
    required: ['score', 'recommendation', 'summary', 'strengths', 'gaps'],
  },
};

async function scoreCandidate(job, cvText) {
  const system =
    'You are a fair, careful recruitment screener. Score ONLY on job-relevant evidence in the CV: skills, experience, ' +
    'domain, education/certifications the job asks for, and location/relocation when the job requires it. ' +
    'Ignore and never comment on name, gender, age, religion, caste, marital status, photo, nationality or any other ' +
    'personal characteristic. Do not guess facts not in the CV. Scoring guide: 80-100 meets nearly all requirements; ' +
    '55-79 meets the core but has gaps; below 55 misses core requirements. This is decision support; a human decides.';
  const user =
    `JOB: ${job.title} | ${job.location} | ${job.experienceLevel} ${job.experienceYears || ''}\n` +
    `Key skills: ${job.skills.join(', ')}\n\nJob description:\n"""\n${job.description.slice(0, 15000)}\n"""\n\n` +
    `CANDIDATE CV:\n"""\n${cvText.slice(0, 30000)}\n"""`;
  const r = await callTool(system, user, scoreTool, 1500);
  r.score = Math.max(0, Math.min(100, Math.round(r.score)));
  return r;
}

module.exports = { extractJob, scoreCandidate, APPLY_PLACEHOLDER: APPLY };
