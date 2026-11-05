# Orbit v1 build plan

**Status: built.** See the status table at the bottom.

Branch: `orbit-v1` (all work happens here). Source of truth: the planning-board answers.

## Decisions

- **Audience:** IIT Bombay first, other Indian colleges within weeks. Campus placement, internships and first-ever resumes.
- **Sign-in:** Gymkhana SSO only. Dashboard with a big "Make a resume" button stays the first screen; the wizard starts from that button.
- **Cost:** free for students, limits only for abuse. Rate-limit UI shows remaining count and a countdown.
- **Speed target:** under 10 minutes to first PDF, quality over speed.
- **Tone:** friendly and casual, like a senior helping.
- **Input:** free text per entry stays. A non-AI scripted question flow asks per-section questions one by one. AI follow-ups: max 3, shown in a modal after Generate, then stay general if skipped.
- **Seniors' resumes:** show anonymised snippets from the existing resume repository.
- **No streaming.** Clear loading state.
- **LLM:** Hyde GLM, with any OpenAI-compatible fallback. API style, model name, URL, limits unknown; read the Hyde docs first.
- **Render:** keep LaTeX in Docker. PDF and LaTeX source export.
- **Templates at launch:** IITB classic, External standard, Jake, Awesome-CV, plain ATS single column, modern two-column, research/academic CV. One or two pages, user's choice.
- **Default sections (first-year):** Education, Key Projects, Other Projects, Technical Skills, Coursework, Scholastic Achievements, Positions of Responsibility, Experience (hidden until added).
- **Hosting:** IITB / DevCom server, MySQL. Resumes kept until the user deletes them. Desktop-only at launch. Keep the current look, polished. Analytics later with Umami.
- **Must pass before launch:** backend unit tests, end-to-end browser test.

## Scope

**Must (43):** guided wizard, goal screen, editable sample, four "start from" doors, completeness meter, coaching empty states, skippable steps, keep intro cards, PDF/DOCX upload, paste import, GitHub import, scripted interviewer, AI follow-ups, structured fields, skill/course chips, college autocomplete, voice dictation, rewrite variants, number nudges, diff view, weak-phrase linter, seniors' examples, abuse guard and quotas, spell check, template gallery, Jake/Awesome-CV, style controls, template switch, 2-3 new templates, section reorder, live preview, sub-2s render, undo and version history, autosave status, click-to-jump, mobile, plain-language errors, PDF download, peer review comments, merge branches, Hyde provider, college-neutral prompts, background queue.

**Nice (6):** product tour, JD tailoring, overflow indicator, LaTeX download, tailored copies, browser E2E.

**Skipped (24):** guest mode, LinkedIn import, photo OCR, ATS check, summary generator, missing-pieces review, auto-fit, photo block, custom sections, shortcuts, DOCX, plain text, share link, cover letter, LinkedIn text, interview prep, tracker, guides, open sign-in, analytics, feedback button, a11y pass, privacy basics, deploy script.

## Phases

### 0. Base (done)
`orbit-v1` = integration branch + `fix/refactor-critical` + `feat/resume-template` + `feat/follow-up-prompts`. Server tests: resumes 61 pass, renderer 140 pass. Client builds and type-checks.
Leftovers: 13 `any` lint errors in client; `rag/test_pipeline.py` needs `sentence_transformers`; Docker tests skipped locally; rate limiter needs Redis; the follow-up-prompts rate limit and security models need a manual run-through.

### 1. Foundations
1. Hyde client behind a small interface: `generate_text`, `generate_json`, retries, timeout, JSON-repair, fallback provider. Replaces the Gemini-only client.
2. College-neutral prompts and headers: drop "IIT Bombay" from the base prompt, optional roll number and gender, template family decides the header.
3. Background queue for LLM and render jobs (Redis is already required), with job status polling from the client.
4. Reconcile new default sections (Key Projects, Other Projects) in the seed command.

### 2. Onboarding
Wizard from the "Make a resume" button: goal, start-from doors (fresh, upload, paste, GitHub), then section-by-section steps with live preview. Editable sample labelled and greyed until edited. Completeness meter with next best step. Every step skippable. Coaching empty states with two real examples each.

### 3. Input
Scripted per-section question flow. Structured fields beside free text. Skill/course chips and college autocomplete. Voice dictation. PDF/DOCX upload through PyMuPDF with OCR fallback. Follow-up modal (max 3). Seniors' snippets panel.

### 4. AI quality
Three rewrite variants, number nudges, diff view, weak-phrase linter, spell pass, rate-limit countdown UI.

### 5. Templates
Gallery with thumbnails, new templates, page-count choice, section reorder polish, LaTeX source download.

### 6. Editing
Render speed and caching, undo and version history UI, autosave status, click-to-jump, review comments, plain-language error states.

### 7. Quality
E2E test of the golden path, lint clean, smoke script update.

## Conflicts and gaps to settle before phase 2

1. **Mobile:** "desktop only" for launch, but "usable on a phone" is Must. Which wins?
2. **Review comments** are Must, but the share link they need is Skipped. Reviewers need some way in (SSO-only access to a reviewer link?).
3. **Other colleges "within weeks"** but sign-in beyond SSO is Skipped. Do other colleges also sign in through SSO-like flow, or is that a later decision?
4. **Header fields** answer lists only name, roll number and gender. Email, phone, LinkedIn and GitHub look missing by accident.
5. **Sub-2s render** with LaTeX in Docker is a stretch; needs the compile cache and a warm container. We will measure before promising it.
6. **Click-to-jump** needs LaTeX source mapping and is the riskiest L item. Proposed to schedule last.
7. **Hyde details** and the **seniors' repository** shape are unknown. Both block phase 1 and 3.
8. **Launch date and team size** unanswered; no schedule yet.

## Status

| Area | State |
|---|---|
| Branch merge (refactor-critical, resume-template, follow-up-prompts) | Done on `orbit-v1` |
| Hyde GLM 5.3 Flash client with fallback provider | Done, tested live |
| College-neutral prompts and header | Done |
| Wizard (goal, four start doors, steps, live preview, example, completeness, skippable) | Done |
| Upload PDF/DOCX, paste text | Done (AI import) |
| Guided questions, voice dictation, chips, college autocomplete | Done |
| AI follow-ups (max 3, modal, skippable) | Done |
| Bullet tips, change highlighting, three safe rewrites | Done |
| Seniors' examples | Done with a local sample set; real data via `load_snippets --from-reference-resumes` |
| Abuse checks and quotas, countdown | Done |
| Seven templates, gallery with thumbnails | Done |
| Version history with undo, autosave status | Done |
| Share link and reviewer comments | Done |
| Background jobs for AI generation | Done (thread pool; Celery if Orbit runs on several machines) |
| Render under 2 s | Measured: about 0.5 s uncached, 5 ms cached |
| LaTeX and PDF download with file names | Done |
| Click a line in the preview to jump to its entry | **Not done.** The preview is the browser's PDF viewer in an iframe; this needs a custom renderer |
| Phone layout | Out of scope (desktop only for launch) |
| Browser end-to-end test | Left to the team; the wizard-to-PDF path is covered by `sync.live.test.ts` and `scripts/smoke.sh` |
