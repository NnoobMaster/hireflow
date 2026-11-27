# HireFlow: AI-powered LinkedIn Job Automation

**One JD file in → job live, old job closed, CVs collected and AI-ranked. No LinkedIn Premium needed.**

Built for a company that posts on LinkedIn's **free plan** (only one active job at a time) and was spending hours per hire on repetitive work: rewriting JDs into LinkedIn's form, closing the old job, downloading CVs one by one, and shortlisting manually.

| Dashboard | Applicants (AI-ranked) | Candidate apply page (mobile) |
|---|---|---|
| ![](docs/dashboard-job.png) | ![](docs/dashboard-applicants.png) | ![](docs/apply-mobile.png) |

---

## 1. The problem

| Manual step (before) | Time |
|---|---|
| Read the JD, fill about 10 LinkedIn fields, reformat the description | 20–30 min |
| Remember to close the old free job, then post the new one | 5 min |
| Open each applicant, download the CV, rename it, save it in a folder | 2–3 min × every applicant |
| Read every CV and make a shortlist in Excel | 5 min × every applicant |
| Write a "We're hiring" post for the company page | 10 min |

## 2. The solution

| Step | Who / what does it | Automatic? |
|---|---|---|
| JD (.docx/.pdf/.txt) → LinkedIn-ready title, type, level, skills, formatted description | Claude AI | ✅ |
| Only one job live; **going live closes the previous job** (its apply page stops, CVs archived) | HireFlow | ✅ |
| Candidates apply on HireFlow's own apply page (LinkedIn "External website" option) | Candidate | ✅ |
| CV saved, renamed, de-duplicated, real file type verified | HireFlow | ✅ |
| CV scored 0–100 against the JD, with strengths and gaps | Claude AI | ✅ |
| Ranked Excel + ZIP of all CVs (named `001_88pts_Name.pdf`) | HireFlow | ✅ |
| "We're hiring" post on the company page | LinkedIn Posts API | ✅ (one click, or fully automatic) |
| Paste fields into LinkedIn "Post a job" + close old LinkedIn listing | HR | ⏱ ~1 min, guided checklist |

**Result: about 1 minute of HR time per job, versus hours.**

---

## 3. Why this design (key decision)

LinkedIn offers **no API for free job posts**. Posting, closing and applicant download APIs are only for approved ATS partners, and LinkedIn is not accepting new ones. The only way to fully automate the LinkedIn website itself is a bot that clicks through it (Puppeteer/Selenium). I rejected that approach because:

- It breaks LinkedIn's User Agreement, so the company page and the admin's account could be restricted
- It breaks every time LinkedIn changes its layout
- Scraping candidate CVs from LinkedIn raises data-protection questions

**Instead, HireFlow uses what LinkedIn officially allows:** a free job can send applicants to an **external website**. HireFlow *is* that website. CVs therefore never need to be downloaded from LinkedIn. They arrive directly in our system, with the candidate's consent. The company-page announcement uses LinkedIn's official Posts API. HR keeps only one action that has no official API (pasting into the job form), and the app guides that step.

---

## 4. How it works

```
          ┌───────────── HR ─────────────┐
JD file → │ Dashboard  or  inbox/ folder │
          └──────────────┬───────────────┘
                         ▼
              Claude AI (structured tool call)
              JD → title, workplace, type, level,
                   skills, description, hiring post
                         ▼
                   Job = DRAFT ──(HR reviews)──► GO LIVE
                                                   │
             ┌─────────────────────────────────────┼──────────────────────────┐
             ▼                                     ▼                          ▼
   Previous ACTIVE job → CLOSED         LinkedIn Posts API           HR pastes fields on LinkedIn
   • apply page shows "closed"          "We're hiring" post on       Apply method = External website
   • CVs + Excel archived to ZIP        company page                 → https://<your-domain>/apply/<job>
                                                                              │
                                              Candidate (from LinkedIn) ◄────┘
                                                         ▼
                                     Apply page: details + CV upload + consent
                                                         ▼
                                validate → save → rename → queue → Claude scores CV vs JD
                                                         ▼
                                Dashboard: ranked table, status, notes, Excel, ZIP
```

### Job lifecycle (state machine)
```
draft ──activate──► active ──activate another job / Close / JOB_MAX_DAYS──► closed
```
- Exactly **one active job** (matches LinkedIn's free-plan rule)
- `activate(new)` closes every other active job first, then writes `<job>_applications.zip` (Excel + ranked CVs)
- A closed job's apply page returns *"This position is closed"* (HTTP 410), so late CVs never arrive
- An hourly check auto-closes jobs older than `JOB_MAX_DAYS`

### CV intake rules
- Required: name, email, mobile, CV (PDF/DOCX ≤ 5 MB), consent tick
- **Real file type is checked from its first bytes** (`%PDF` / `PK..`), not from the extension
- One application per email per job (duplicates rejected politely)
- Hidden honeypot field + per-IP rate limit block spam bots
- Stored as `data/jobs/<jobId>/cvs/YYYYMMDD_Name_<id>.pdf`

### AI screening
- Background queue (one CV at a time), so candidates never wait
- Claude returns **score 0–100, recommendation (Strong/Possible/Weak), current role, relevant experience, summary, strengths, gaps**
- The prompt instructs it to judge **only job-relevant evidence** and ignore name, gender, age, religion, caste, photo and similar
- Shown as *decision support*. HR changes status (new / shortlisted / on-hold / rejected); the AI never rejects anyone

---

## 5. Tech stack

| Layer | Used | Why |
|---|---|---|
| Runtime | **Node.js 18+**, Express | Simple, one process, runs on any PC/server |
| AI | **Claude API** (`@anthropic-ai/sdk`) with **forced tool use** | Always returns valid JSON matching a schema (no parsing guesswork) |
| Documents | mammoth (.docx), pdf-parse (.pdf) | Read JDs and CVs |
| Uploads | multer | File limits and temp storage |
| Exports | exceljs, archiver | Ranked Excel sheet + ZIP of CVs |
| LinkedIn | OAuth 2.0 + **Posts API** (`w_organization_social`) | Official company-page posting, with "little text" escaping |
| Automation | chokidar | `inbox/` folder watcher |
| Storage | JSON file DB with atomic writes | Zero setup; swappable for SQLite/Postgres |
| Frontend | Vanilla HTML/CSS/JS | No build step; mobile-first apply page |
| Security | Basic Auth (dashboard), timing-safe compare, file sniffing, rate limit, path checks, OAuth `state` | |

### Project structure
```
src/
  server.js          Express app, OAuth, startup jobs
  config.js          .env settings
  store.js           JSON database (jobs, applicants)
  jobs.js            Job lifecycle: create, activate (auto-close old), close, archive
  ai.js              Claude: JD → job, CV → score
  screening.js       Background AI screening queue
  exporter.js        Excel + ZIP generation
  linkedin.js        OAuth token + company-page post
  extract.js         Text extraction + real file-type sniffing
  watch.js           inbox/ folder automation
  auth.js            Dashboard password
  routes/public.js   Apply page API (candidates)
  routes/admin.js    Dashboard API (HR)
public/
  admin.html         HR dashboard
  apply.html         Candidate apply page
data/                (created at runtime: db.json, CVs, archives; never commit)
```

### Data model
```jsonc
// Job
{ "id", "slug", "status": "draft|active|closed", "title", "company", "location", "workplaceType",
  "employmentType", "experienceLevel", "experienceYears", "salary", "skills": [], "description",
  "hiringPost", "missingInfo": [], "activatedAt", "closedAt", "closeReason", "archiveFile",
  "linkedinJobUrl", "linkedinPostUrl" }
// Applicant
{ "id", "jobId", "name", "email", "phone", "location", "totalExperience", "currentCtc", "expectedCtc",
  "noticePeriod", "linkedinUrl", "source", "cvFile", "status": "new|shortlisted|on-hold|rejected",
  "notes", "consentAt", "appliedAt",
  "ai": { "status": "pending|done|error|off", "score", "recommendation", "currentRole",
          "yearsExperience", "summary", "strengths": [], "gaps": [] } }
```

---

## 6. Setup

### 6.1 Install
```bash
npm install
cp .env.example .env        # Windows: copy .env.example .env
```
Fill in `.env`: at least `ADMIN_PASSWORD`, `ANTHROPIC_API_KEY` (from https://console.anthropic.com) and the company details.

```bash
npm start
```
Dashboard: http://localhost:3000/admin

### 6.2 Go online (required: candidates must reach the apply page)
The apply link is pasted on LinkedIn, so it must be a **stable public HTTPS address**.

**Option A: Office PC + Cloudflare Tunnel (free).** Needs the company domain on Cloudflare.
```bash
cloudflared tunnel login
cloudflared tunnel create hireflow
cloudflared tunnel route dns hireflow careers.yourcompany.com
cloudflared tunnel run --url http://localhost:3000 hireflow
```
Set `PUBLIC_BASE_URL=https://careers.yourcompany.com`. The PC must stay on.

**Option B: Small cloud VPS (most reliable).** Run with `pm2 start src/server.js --name hireflow`, put Nginx + Let's Encrypt in front, and point a subdomain at it.

> Avoid free hosts with temporary disks (CVs would be lost on restart) and "quick tunnel" URLs that change on every restart (the LinkedIn link would break).

### 6.3 LinkedIn app (for the automatic company-page post)
1. https://www.linkedin.com/developers/apps → **Create app** → select the company page → verify it from the page (super admin)
2. **Products** → request **Community Management API**. LinkedIn reviews this; it can take days and may need business verification
3. **Auth** → redirect URL `https://careers.yourcompany.com/auth/linkedin/callback`
4. Put the Client ID / Secret and `LINKEDIN_ORG_ID` (number in `linkedin.com/company/<ID>/admin`) in `.env`
5. Dashboard → **Connect LinkedIn** (repeat about every 60 days when the token expires)

Everything else works without this; only the automatic post waits for approval.

---

## 7. Daily use (HR)
1. **New job from JD** → drop the file → *Generate job with AI*
2. Check the yellow *"Check before posting"* notes and edit fields if needed → **Save**
3. **🚀 Go live**: the old job closes automatically and its CVs are archived
4. Follow the **LinkedIn checklist**: close the old listing → *Post a job* → paste fields → *External website* = apply link
5. **Publish to company page**
6. Applications appear by themselves, ranked by AI score. Shortlist, add notes, then **⬇ Excel** / **⬇ All CVs (ZIP)**

**Folder mode:** drop a JD in `inbox/`. With `AUTO_ACTIVATE=true` and `AUTO_POST=true` it goes live and announces on the company page with nobody involved; `outbox/<name>.txt` holds the LinkedIn fields.

---

## 8. Troubleshooting
| Problem | Fix |
|---|---|
| Dashboard says *Set ADMIN_PASSWORD* | Add it to `.env`, restart |
| Yellow "apply page is only on this PC" banner | Set `PUBLIC_BASE_URL` to your public HTTPS address (section 6.2) |
| AI score shows "–" | Hover to see the error; usually API key/credit. Use ↻ *Re-run AI screening* |
| `LinkedIn post failed (403)` | Community Management API not approved yet, or the connected user isn't a page admin |
| `426` / version error | Set `LINKEDIN_VERSION` to a recent month (YYYYMM) |
| "Could not read enough text" | Scanned-image PDF; ask for a text PDF/DOCX |

## 9. Privacy
CVs are personal data. HireFlow collects explicit consent, stores files only on your server, and protects the dashboard with a password. Recommended policy: delete CVs of closed jobs after a fixed period (e.g. 6–12 months) and tell candidates so on the careers page.

## 10. Roadmap
- Email/WhatsApp auto-acknowledgement to candidates; daily digest to HR
- Auto-delete CVs after the retention period
- Interview scheduling from the shortlist
- Multiple users / roles; SQLite storage; Docker image
- Careers page listing all past and current openings
