# SANCHAY backend

The backend setup, demo credentials, architecture, and limitations are documented in the repository [README](../README.md). Use that guide as the source of truth; the prototype seeds exactly three roles: institution, officer, and admin.

For a backend-only local run from the repository root:

```powershell
.\backend\.venv\Scripts\Activate.ps1
python -m uvicorn app.main:app --app-dir backend --reload --host 127.0.0.1 --port 8000
```

Create the root `.env` and install `backend\requirements.txt` first, following the root README. API documentation is available at `http://localhost:8000/docs`; `GET /health` is the health check.

Run backend tests from the `backend` directory:

```powershell
python -m pytest -q
```
