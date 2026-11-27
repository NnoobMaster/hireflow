# HireFlow: how to present it

## Resume line (pick one length)

**Short (1 line)**
- Built *HireFlow*, an AI-powered LinkedIn hiring automation (Node.js, Claude API) that turns a JD into a live job, auto-closes the previous posting, and collects and AI-ranks CVs, cutting HR effort per job from hours to about 1 minute.

**Project section (3–4 bullets)**
- **HireFlow: AI Hiring Automation** | Node.js, Express, Claude API, LinkedIn OAuth/Posts API, ExcelJS
  - Designed and built an end-to-end recruitment pipeline for a company on LinkedIn's free plan: JD document → AI-structured LinkedIn job → hosted apply page → CV intake → AI screening → ranked Excel/ZIP export.
  - Implemented a one-active-job lifecycle (draft → active → closed) that auto-closes the previous posting, stops its applications and archives its CVs, matching LinkedIn's free-plan constraint.
  - Used Claude with forced tool calls (JSON schema) for reliable JD parsing and bias-aware CV scoring (0–100 with strengths/gaps) via a background queue; HR keeps the final decision.
  - Chose an API-compliant design (LinkedIn "external apply" + official Posts API) over browser bots after evaluating ToS, reliability and data-privacy risks; added consent capture, file-type sniffing, rate limiting and password-protected dashboard.

> Add real numbers once it's running: jobs posted, CVs processed, minutes saved per job, time-to-shortlist.

## 60-second interview pitch
"Our company hires on LinkedIn's free plan, which allows one active job and has no API. HR was spending hours per role copying JDs into LinkedIn, closing old posts and downloading CVs one by one. I first checked LinkedIn's APIs: job posting is partner-only. A bot could fake it, but that risks the company page and breaks often. So I redesigned the flow around what *is* allowed. LinkedIn free jobs can send applicants to an external site, so I built that site. Now HR uploads a JD, Claude structures it into LinkedIn's fields, going live auto-closes the previous job, candidates apply on our page, and every CV is saved, de-duplicated and scored against the JD in the background. HR gets a ranked list and a one-click Excel/ZIP. The only manual step left is about a minute of pasting into LinkedIn."

## Questions you may get, with answers
- **Why not Selenium/Puppeteer?** It breaks LinkedIn's terms, so it risks the company page. It's fragile to UI changes, and scraping CVs is a privacy issue. Compliant design > clever hack.
- **How do you get reliable JSON from an LLM?** Forced tool use with a JSON schema and enums matching LinkedIn's dropdowns. I validate and clamp values server-side.
- **How do you avoid AI bias?** The prompt restricts scoring to job-relevant evidence and explicitly excludes personal characteristics. The score is advisory and humans set the status. Gaps are listed so the reasoning is visible.
- **Why a JSON file instead of a database?** Single-company volume, zero setup for a non-tech team. Access is wrapped in a store module, so moving to SQLite/Postgres is a one-file change.
- **What if the server restarts mid-screening?** Pending applicants are re-queued on startup.
- **Security?** Password-protected dashboard, timing-safe comparison, magic-byte file checks, size limits, honeypot + rate limit, path-traversal checks on downloads, OAuth state validation.
- **What would you add next?** Candidate auto-acknowledgement, retention-based CV deletion, interview scheduling, multi-user roles, Docker.

## GitHub tips
- Repo name: `hireflow`. Put the 3 screenshots from `docs/` at the top of the README.
- Never commit `.env` or `data/` (already in `.gitignore`).
- Record a 60–90 second demo GIF: JD upload → go live → apply on phone → ranked applicant appears.
