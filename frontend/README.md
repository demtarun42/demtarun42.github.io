# Sanchay frontend

React, TypeScript and Vite frontend for Sanchay’s fixed deposit receipt (FDR) register.

## Run locally

```sh
npm install
npm run dev
```

Set `VITE_API_BASE_URL` in `.env` to the backend origin (defaults to `http://localhost:8000`). The backend must allow the Vite origin through CORS. Build with `npm run build`.

## FDR API contract used by the UI

Requests are made to `/api/...`; JSON requests include `Content-Type: application/json`, and authenticated requests include `Authorization: Bearer <access_token>`. Login expects `{ access_token, user }` (or `{ token, user }`). Signup accepts `{ name, email, password, role, department }` and may return the same session shape. Roles are `user`, `officer`, and `admin`; the client gates the verification and administration routes accordingly.

FDRs use the lifecycle statuses `Submitted`, `Under Verification`, `Active`, `Expiring`, `Matured`, `Renewed`, `Release Requested`, and `Released`. The UI uses `GET /api/dashboard`, `GET /api/fdrs?search=...&status=...`, `GET /api/fdrs/:id`, `POST /api/fdrs`, `PATCH /api/fdrs/:id/status`, `GET /api/notifications`, `GET /api/reports/fdrs`, `GET|PATCH /api/users/me`, `PATCH /api/users/me/settings`, `GET /api/admin/overview`, and `POST /api/admin/clock`. FDR records use `fdr_number`, `bank_name`, `account_holder`, `principal_amount`, `interest_rate`, `issue_date`, `maturity_date`, and `status`. Collection responses may be arrays or objects containing `items` or `results`. Errors returned as JSON `detail`, `message`, or `error` are displayed in the relevant screen.
