#!/usr/bin/env sh
set -eu
cd "$(dirname "$0")"
if [ ! -x .venv/bin/python ]; then python3 -m venv .venv; fi
p=.venv/bin/python
if ! cmp -s backend/requirements.txt .venv/installed-requirements.txt; then
    "$p" -m pip install -r backend/requirements.txt
    cp backend/requirements.txt .venv/installed-requirements.txt
fi
if [ "${1:-}" = "--rebuild" ] || [ ! -f frontend/dist/index.html ]; then
    (
        cd frontend
        if [ -f package-lock.json ]; then npm ci; else npm install; fi
        npm run build
    )
fi
printf '%s\n' 'Open http://127.0.0.1:8000/ in your browser. Ctrl+C stops the server.'
exec "$p" -m uvicorn backend.main:app --host 127.0.0.1 --port 8000 --no-proxy-headers
