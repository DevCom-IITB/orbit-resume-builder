# Running Orbit with REACH locally

Orbit is embedded in REACH as an iframe. Locally that means four processes.

| Part | Where | Port | Branch |
|---|---|---|---|
| REACH backend | `[01] Research Portal/backend/career-portal-api` | 8010 | `orbit-embed` (from `dev-2k26`, adds the verify endpoint) |
| REACH frontend | `[01] Research Portal/frontend/career-portal` | 3000 | `orbit-embed` (from `dev-2k26`, adds the `/resume-builder` iframe page and menu link) |
| Orbit backend | `server/` | 8001 | `orbit-v1` |
| Orbit frontend | `client/` | 5173 | `orbit-v1` |

Port 8000 is left free on purpose; something else on this machine uses it.

## One-time setup

```bash
# Orbit
cd server && python3 -m venv venv && source venv/bin/activate
pip install -r requirements.txt
cp .env.example .env     # fill in HYDE_INFERENCE_KEY; set DJANGO_DEBUG=True, DEV_AUTH_BYPASS=True
python manage.py migrate && python manage.py seed_templates && python manage.py load_snippets --sample
cd ../client && npm install && cp .env.example .env     # VITE_API_HOST=http://localhost:8001

# LaTeX renderer (Docker must be running)
docker build -t resume-renderer:latest server/resume_renderer
docker volume create latex-cache
docker run -d --name latex-renderer --memory=1.5g -v latex-cache:/root/.cache/texmf resume-renderer:latest sleep infinity

# REACH needs MySQL. A throwaway container is enough:
docker run -d --name reach-mysql -e MYSQL_ALLOW_EMPTY_PASSWORD=yes -e MYSQL_DATABASE=careerportal -p 3306:3306 mysql:8.0
```

## Start everything

```bash
# REACH backend (its own venv; DB_HOST must be 127.0.0.1 for the Docker MySQL)
cd "[01] Research Portal/backend/career-portal-api"
DB_PASSWORD= DB_HOST=127.0.0.1 python manage.py migrate
DB_PASSWORD= DB_HOST=127.0.0.1 python manage.py runserver 8010

# REACH frontend
cd "[01] Research Portal/frontend/career-portal"
BROWSER=none PORT=3000 REACT_APP_API_HOST=http://127.0.0.1:8010/ \
  REACT_APP_RB_URL=http://localhost:5173 REACT_APP_RB_ORIGIN=http://localhost:5173 npm start

# Orbit
cd server && python manage.py runserver 8001
cd client && npm run dev
```

`server/.env` must have `REACH_VERIFY_URL=http://127.0.0.1:8010/api/sso/accounts/verify/`.

## Signing in

- **Standalone, no REACH:** `client/.env` has `VITE_DEV_TOKEN=dev:localdev` and `server/.env` has `DEV_AUTH_BYPASS=True`. Open http://localhost:5173.
- **Inside REACH:** sign in to REACH, open the menu, choose Resume Builder. REACH sends its SSO token to the frame; Orbit asks REACH's verify endpoint who it is. A real token always replaces the dev token, so the dev token can stay in `client/.env`.
- The dev shortcut only works when `DJANGO_DEBUG=True`. Production ignores it.

## Checks

```bash
cd server && python -m pytest resumes resume_renderer rag/test_snippets.py   # also: rag tests need sentence-transformers
cd server && ruff check .
cd client && npm run lint && npx prettier --check . && npx vitest run && npm run build
bash scripts/smoke.sh                       # needs the Orbit backend running
ORBIT_LIVE=1 VITE_API_HOST=http://localhost:8001 npx vitest run sync.live   # wizard against a live server
```

## Deploying behind REACH

- Serve Orbit's built client with a header that lets REACH frame it, e.g. `Content-Security-Policy: frame-ancestors <REACH origin>`, and set `VITE_REACH_ORIGIN` at build time.
- Set `RB_SERVICE_KEY` to the same secret on both sides. Outside DEBUG there is no default.
- Set `FRONTEND_URLS` and `REACH_ORIGINS` for CORS.
- The share-link page lives on Orbit's own origin at `/shared/<token>`.
