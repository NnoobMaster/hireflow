// Folder mode (most hands-free): drop a JD into ./inbox
//   → AI creates the job → (AUTO_ACTIVATE) goes live & closes the old job
//   → (AUTO_POST) publishes "We're hiring" on the company page
//   → outbox/<name>.txt has the LinkedIn fields + apply link to paste
// Runs inside the server process (WATCH_INBOX=true) so it shares the same database.
const fs = require('fs');
const path = require('path');
const chokidar = require('chokidar');
const config = require('./config');
const { extractText } = require('./extract');
const jobs = require('./jobs');
const linkedin = require('./linkedin');

const DONE = path.join(config.INBOX_DIR, 'processed');
const FAIL = path.join(config.INBOX_DIR, 'failed');
[config.INBOX_DIR, config.OUTBOX_DIR, DONE, FAIL].forEach((d) => fs.mkdirSync(d, { recursive: true }));
const OK_EXT = ['.docx', '.pdf', '.txt', '.md'];

async function processFile(file) {
  const name = path.basename(file);
  const base = name.replace(/\.[^.]+$/, '');
  console.log(`\n→ New JD: ${name}`);
  try {
    const job = await jobs.createFromText(await extractText(file, name), name);
    console.log(`  ✓ Job created: ${job.title}`);
    if (job.missingInfo?.length) console.log(`  ! Check: ${job.missingInfo.join('; ')}`);

    if (config.autoActivate) {
      const { closed } = await jobs.activate(job.id);
      closed.forEach((c) => console.log(`  ✓ Closed previous job "${c.title}" (CVs archived)`));
      console.log(`  ✓ LIVE. Apply link: ${jobs.applyUrl(job)}`);
      if (config.autoPost) {
        const r = await linkedin.postToCompanyPage(jobs.withLinks(job).hiringPost);
        console.log(`  ✓ Company-page post published: ${r.url || r.postUrn}`);
      }
    } else {
      console.log('  … Saved as draft. Open the dashboard to review and go live.');
    }
    fs.writeFileSync(path.join(config.OUTBOX_DIR, `${base}.txt`), jobs.toText(job));
    console.log(`  ✓ LinkedIn fields: outbox/${base}.txt`);
    fs.renameSync(file, path.join(DONE, name));
  } catch (e) {
    console.error(`  ✗ Failed: ${e.message}`);
    fs.renameSync(file, path.join(FAIL, name));
  }
}

function start() {
  chokidar
    .watch(config.INBOX_DIR, { depth: 0, awaitWriteFinish: { stabilityThreshold: 1500 } })
    .on('add', (f) => OK_EXT.includes(path.extname(f).toLowerCase()) && processFile(f));
  console.log(`  Inbox folder : ${config.INBOX_DIR}`);
  console.log(`                 auto go-live ${config.autoActivate ? 'ON' : 'OFF'} | auto company post ${config.autoPost ? 'ON' : 'OFF'}\n`);
}

module.exports = { start };
