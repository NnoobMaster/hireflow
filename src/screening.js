// Background queue: AI-scores each CV one at a time so the apply form stays fast.
const store = require('./store');
const { extractText } = require('./extract');
const { scoreCandidate } = require('./ai');
const { cvPath } = require('./exporter');

const queue = [];
let running = false;

function enqueue(applicantId) {
  if (!queue.includes(applicantId)) queue.push(applicantId);
  run();
}

async function run() {
  if (running) return;
  running = true;
  while (queue.length) {
    const id = queue.shift();
    const a = store.applicants.get(id);
    const job = a && store.jobs.get(a.jobId);
    if (!a || !job) continue;
    try {
      const text = await extractText(cvPath(a), a.cvFile);
      const result = await scoreCandidate(job, text);
      store.applicants.update(id, { ai: { status: 'done', ...result, scoredAt: new Date().toISOString() } });
      console.log(`Screened ${a.name}: ${result.score} (${result.recommendation})`);
    } catch (e) {
      store.applicants.update(id, { ai: { status: 'error', error: e.message } });
      console.error(`Screening failed for ${a.name}: ${e.message}`);
    }
  }
  running = false;
}

// Resume anything left pending after a restart
function resumePending() {
  store.applicants.pendingScreening().forEach((a) => enqueue(a.id));
}

module.exports = { enqueue, resumePending };
