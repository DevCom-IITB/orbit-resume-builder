# Orbit — Resume Builder

Django + React app that turns rough notes into a LaTeX-compiled PDF resume.

You describe an internship, a project or a position in plain language; an LLM
rewrites it into the structured JSON the IIT Bombay resume format expects;
section converters turn that JSON into LaTeX; and pdflatex compiles the PDF.

Orbit does not own its login. It is embedded in the REACH portal, which passes
a bearer token in by `postMessage`. See **Running standalone** below for how to
work on it without a REACH instance.

---

## Architecture

Content, structure and presentation are three independent layers, so the same
resume content can be re-rendered in a different style without another LLM call.

| Layer | Where it lives | What it decides |
|---|---|---|
| Content | `SectionEntry.content` | What the resume says |
| Structure | `ResumeTemplate` + `TemplateSectionType` | Which sections exist, which are required |
| Presentation | `VisualTheme` (preamble + converter set) | How that content becomes LaTeX |

The full design is in [docs/superpowers/specs](docs/superpowers/specs/2026-06-24-resume-models-design.md).

```
server/
  resumes/            Resume, Section, SectionEntry, templates, themes — the main API
  resume_renderer/    JSON -> LaTeX converters, LLM client, PDF compilation, GitHub import
  rag/                Optional retrieval over reference resumes (see below)
  ssoAuth/            IIT Bombay gymkhana OAuth, used by REACH
client/
  src/lib/api.ts      Every backend call the UI makes
  src/components/editor-panel/   The editor
```

---

## Setup

### Backend

```bash
cd server
python3 -m venv venv
source venv/bin/activate
pip install -r requirements.txt

cp .env.example .env          # then fill in DJANGO_SECRET_KEY at minimum

python manage.py migrate
python manage.py seed_templates   # REQUIRED — see note below
python manage.py runserver
```

> **`seed_templates` is not optional.** The migrations create the template and
> theme rows but leave `VisualTheme.latex_preamble` empty for this command to
> fill in. Skip it and every render fails with a "no usable LaTeX preamble"
> error.

### Frontend

```bash
cd client
npm install
cp .env.example .env.local    # VITE_API_HOST must match the backend port
npm run dev
```

### PDF rendering

Compilation runs in a Docker container holding a TeX Live install:

```bash
docker build -t resume-renderer:latest server/resume_renderer
docker volume create latex-cache
docker run -d --name latex-renderer --memory=1.5g \
  -v latex-cache:/root/.cache/texmf resume-renderer:latest sleep infinity
```

If Docker is unavailable, the renderer falls back to any `pdflatex` on your
PATH. The Docker image is the supported path — it pins the exact package set —
but a local TeX install is enough to preview your work.

---

## Running standalone

The editor normally receives its auth token from the REACH host frame. To run
Orbit on its own, turn on the local bypass at both ends:

```bash
# server/.env
DJANGO_DEBUG=True
DEV_AUTH_BYPASS=True

# client/.env.local
VITE_DEV_TOKEN=dev:yourname
```

The API then accepts `Authorization: Bearer dev:yourname` and signs you in as
that user, creating it on first use. The bypass is ignored unless `DJANGO_DEBUG`
is also true, so it cannot be switched on in a deployed environment.

Useful for poking at the API directly:

```bash
curl -H "Authorization: Bearer dev:yourname" http://127.0.0.1:8000/api/resumes/
```

---

## Optional features

Both are off by default and degrade cleanly when unconfigured.

### RAG retrieval

Grounds generation in real senior resumes: the user's rough input is embedded,
matched against indexed reference-resume chunks, reranked, and the best examples
are passed to the LLM as *style* references (never as facts).

```bash
pip install -r requirements-rag.txt     # chromadb + sentence-transformers + torch
# server/.env
RAG_ENABLED=True
CHROMA_DB_PATH=./chroma_db
CHROMA_COLLECTION_NAME=reference_resumes

python manage.py importReferenceResumes  # build the index from PDFs
```

These extras are several GB, which is why they are a separate requirements
file. With `RAG_ENABLED=False`, or with the packages missing, or with no index
built, generation simply runs without reference examples.

### GitHub project import

Pulls a user's repositories, reads each README, and drafts key-project entries.
Register an OAuth app at <https://github.com/settings/developers> with the
callback below, then:

```bash
# server/.env
GITHUB_CLIENT_ID=...
GITHUB_CLIENT_SECRET=...
GITHUB_REDIRECT_URI=http://localhost:8000/api/resume-renderer/github/callback/
```

Left blank, the GitHub endpoints answer `503` and the UI reports that the
feature is unconfigured.

---

## LLM provider

One env flag picks the backend; all three speak the OpenAI chat-completions API.

```bash
LLM_PROVIDER=truefoundry   # or: bharatcode | google
```

Each provider reads its own key — `LLM_API_KEY`, `BHARATCODE_API_KEY` or
`GOOGLE_API_KEY`. See `server/.env.example`.

---

## Checks

`Taskfile.yml` wraps these; `task check` runs the lot.

```bash
cd server && pytest && ruff check .
cd client && npm run lint && npx prettier --check . && npm run build
```

Tests that need the RAG extras skip themselves when those are not installed.

There is also an end-to-end smoke test that drives a running server the way a
browser session does — auth, the template catalogue, the resume lifecycle,
section rules, cross-user isolation and rendering:

```bash
bash scripts/smoke.sh     # needs the server running with DEV_AUTH_BYPASS=True
```

## Contributing

- Run `ruff check . --fix` in `server/` before committing.
- Run `npm run lint` and `npx prettier --write .` in `client/` — CI checks both.
- New features and bug fixes should come with tests.
