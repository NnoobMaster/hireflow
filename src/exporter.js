// Excel sheet of applicants + ZIP of all CVs (ranked by AI score)
const fs = require('fs');
const path = require('path');
const ExcelJS = require('exceljs');
const archiver = require('archiver');
const config = require('./config');

const safe = (s) => String(s || '').replace(/[^a-z0-9]+/gi, '_').replace(/^_|_$/g, '').slice(0, 40) || 'candidate';
const byScore = (list) =>
  [...list].sort((a, b) => (b.ai?.score ?? -1) - (a.ai?.score ?? -1) || a.appliedAt.localeCompare(b.appliedAt));
const cvPath = (a) => path.join(config.DATA_DIR, a.cvFile);

async function applicantsWorkbook(job, applicants) {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'HireFlow';
  const ws = wb.addWorksheet('Applicants', { views: [{ state: 'frozen', ySplit: 1 }] });
  ws.columns = [
    { header: 'Rank', key: 'rank', width: 6 },
    { header: 'Name', key: 'name', width: 24 },
    { header: 'Email', key: 'email', width: 28 },
    { header: 'Phone', key: 'phone', width: 15 },
    { header: 'Location', key: 'location', width: 18 },
    { header: 'Total Exp', key: 'totalExperience', width: 10 },
    { header: 'Current CTC', key: 'currentCtc', width: 12 },
    { header: 'Expected CTC', key: 'expectedCtc', width: 12 },
    { header: 'Notice', key: 'noticePeriod', width: 12 },
    { header: 'AI Score', key: 'score', width: 9 },
    { header: 'AI Recommendation', key: 'rec', width: 16 },
    { header: 'Current Role (AI)', key: 'role', width: 26 },
    { header: 'AI Summary', key: 'summary', width: 60 },
    { header: 'Strengths', key: 'strengths', width: 40 },
    { header: 'Gaps', key: 'gaps', width: 40 },
    { header: 'HR Status', key: 'status', width: 12 },
    { header: 'Applied On', key: 'appliedAt', width: 18 },
    { header: 'Source', key: 'source', width: 10 },
    { header: 'LinkedIn', key: 'linkedinUrl', width: 30 },
    { header: 'CV File (in ZIP)', key: 'zipName', width: 36 },
  ];
  byScore(applicants).forEach((a, i) => {
    ws.addRow({
      ...a,
      rank: i + 1,
      score: a.ai?.score ?? '',
      rec: a.ai?.recommendation || (a.ai?.status === 'pending' ? 'Pending' : ''),
      role: a.ai?.currentRole || '',
      summary: a.ai?.summary || '',
      strengths: (a.ai?.strengths || []).join('; '),
      gaps: (a.ai?.gaps || []).join('; '),
      appliedAt: new Date(a.appliedAt).toLocaleString('en-IN'),
      zipName: zipName(a, i),
    });
  });
  ws.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
  ws.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0A66C2' } };
  ws.autoFilter = { from: 'A1', to: 'T1' };
  ws.eachRow((row, n) => n > 1 && (row.alignment = { vertical: 'top', wrapText: true }));

  const info = wb.addWorksheet('Job');
  info.columns = [{ width: 20 }, { width: 80 }];
  [['Title', job.title], ['Location', job.location], ['Status', job.status], ['Activated', job.activatedAt || ''],
    ['Closed', job.closedAt || ''], ['Applicants', applicants.length]].forEach((r) => info.addRow(r));
  return wb.xlsx.writeBuffer();
}

function zipName(a, i) {
  const rank = String(i + 1).padStart(3, '0');
  const score = a.ai?.score != null ? `${a.ai.score}pts` : 'unscored';
  return `${rank}_${score}_${safe(a.name)}${path.extname(a.cvFile)}`;
}

// Stream a ZIP (applicants.xlsx + ranked CVs) into any writable stream
async function streamJobZip(job, applicants, out) {
  const zip = archiver('zip', { zlib: { level: 6 } });
  const done = new Promise((resolve, reject) => {
    out.on('close', resolve);
    out.on('finish', resolve);
    zip.on('error', reject);
  });
  zip.pipe(out);
  zip.append(Buffer.from(await applicantsWorkbook(job, applicants)), { name: `${safe(job.title)}_applicants.xlsx` });
  byScore(applicants).forEach((a, i) => {
    if (fs.existsSync(cvPath(a))) zip.file(cvPath(a), { name: `CVs/${zipName(a, i)}` });
  });
  await zip.finalize();
  return done;
}

async function writeJobArchive(job, applicants) {
  const dir = path.join(config.DATA_DIR, 'jobs', job.id);
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `${job.slug}_applications.zip`);
  await streamJobZip(job, applicants, fs.createWriteStream(file));
  return file;
}

module.exports = { applicantsWorkbook, streamJobZip, writeJobArchive, cvPath, safe };
