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
python3 manage.py migrate
python3 manage.py seed_templates
python3 manage.py runserver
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

## Note to contributors

- Please run `ruff . --fix` in the `server` directory before committing to ensure code quality and consistency.
- Please run `pytest` in the `server` directory to ensure all tests pass before pushing your changes.
- Please run `npm test` in the `client` directory to ensure all frontend tests pass before pushing your changes.
- Please lint your JavaScript code using `eslint` in the `client` directory and checking with `npm run lint` before committing to maintain code quality and consistency.
- Please ensure that any new features or bug fixes are accompanied by appropriate tests to maintain the integrity of the codebase.

Compilation runs in a Docker container holding a TeX Live install:

A `Taskfile.yml` is included in the project to automate common tasks such as setting up the development environment, running tests, and starting the development server. To use the Taskfile, you can run commands like:
