# SANCHAY

**Security Deposit & Automated Network for Compliance, Holding & AICTE Yield-Tracking**  
Problem Statement 26265 · PSIT Kanpur · The Alpha Crew

SANCHAY is an academic prototype for tracking institution-submitted security deposits and FDRs from declaration through review and release. Institution-declared information is distinct from bank-confirmed information. Bank verification is simulated using a local mock registry. The application records decisions; it never transfers money. It is not an official AICTE system.

## Local setup (Windows)

Requirements: Node.js 20+, Python 3.11+, npm, and (optionally) Tesseract OCR. No cloud account is required.

1. Copy `.env.example` to `.env`.
2. Create local secrets in PowerShell (do not commit `.env`):

   ```powershell
   $jwtBytes = New-Object byte[] 48; [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($jwtBytes)
   $jwt = [Convert]::ToBase64String($jwtBytes)
   $aesBytes = New-Object byte[] 32; [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($aesBytes)
   $aes = [Convert]::ToBase64String($aesBytes)
   (Get-Content .env) -replace 'replace-with-a-long-random-secret', $jwt -replace 'replace-with-base64-encoded-32-byte-key', $aes | Set-Content .env -Encoding Ascii
   ```

3. Install dependencies:

   ```powershell
   py -3.11 -m venv .venv
   .\.venv\Scripts\Activate.ps1
   pip install -r backend\requirements.txt
   npm install
   npm --prefix frontend install
   ```

4. Start both applications from the project root:

   ```powershell
   npm run dev
   ```

   Or run `run.bat`. Frontend: <http://localhost:5173>; API docs: <http://localhost:8000/docs>.

The database and encrypted file storage are local. OCR is optional; when Tesseract is unavailable, manual data entry remains available with a clear message.

### Optional PostgreSQL

Set `DATABASE_URL=postgresql+psycopg://sanchay:local-dev-only@localhost:5432/sanchay` in `.env`, then run `docker compose --profile postgres up -d`. The default SQLite setup does not require Docker.

## Demo accounts

All demo data is fictional. Change the demo passwords before use outside a local demonstration.

| Role | Email | Password |
|---|---|---|
| System Administrator | `admin@sanchay.demo` | `SanchayAdmin!23` |
| AICTE Regulation Bureau Officer (senior) | `senior.officer@sanchay.demo` | `SanchayOfficer!23` |
| AICTE Regulation Bureau Officer | `officer@sanchay.demo` | `SanchayOfficer!23` |
| Institution user (PSIT Kanpur demo) | `institution@sanchay.demo` | `SanchayInstitution!23` |
| Institution user (fictional demo) | `institution2@sanchay.demo` | `SanchayInstitution!23` |
| Institution user (fictional demo) | `institution3@sanchay.demo` | `SanchayInstitution!23` |

Institution self-registration is available. Officer and administrator accounts are restricted to administrator creation.

## Architecture

1. **Users and roles:** Institution users, AICTE Regulation Bureau Officers (including senior escalation recipients), and System Administrators.
2. **React presentation tier:** React, TypeScript, Vite, React Router and responsive UI components. Role-specific screens call the API.
3. **FastAPI application tier:** Authentication/RBAC, FDR repository, validation and discrepancy engine, simulated bank-verification adapter, lifecycle/workflow handlers, reminder/escalation scheduler, audit-chain verification and reporting.
4. **Data/infrastructure tier:** SQLAlchemy 2, SQLite by default (optional PostgreSQL), Alembic migration support, encrypted local file storage, and APScheduler. For production scheduling, Celery + Redis would be a suitable upgrade; they are deliberately not required for this offline prototype.

## Viva demo script

1. **Institution submission:** Sign up or use the institution demo, submit an FDR with a document, and confirm the declaration is visible in the repository.
2. **Review and discrepancy:** Sign in as an officer; inspect the flagged record, compare declared and simulated bank-confirmed values, add a comment, and record a review decision.
3. **Clock, reminders and escalation:** Sign in as admin, advance the Simulated Clock and observe the banner, maturity reminders, and senior-officer escalation notifications.
4. **Renewal and release:** As an institution, link a renewal or request release/refund with a comment; as an officer, approve or reject it and inspect the timestamps and instrument history.
5. **Role separation:** Switch between the institution, officer, and administrator accounts. Show that each sees only authorized actions/data and verify the audit hash chain as admin.

## Limitations and honest security notes

- Academic prototype only; all seed users, institutions, bank registry entries, and banking outcomes are fictional. There is no real bank connection or payment/refund transfer.
- The audit hash chain is **tamper-evident, not tamper-proof**. It is not production-grade security.
- Local AES-GCM file encryption protects stored upload bytes; key management, backup, rotation, malware scanning, and operational hardening need production design.
- JWT/session revocation, simulated password reset, and in-app reminders are demonstrators, not an identity provider, email/SMS service, or production notification service.
- SQLite is the default and Alembic is included for schema evolution; configure and apply migrations before any production database use.
- APScheduler is process-local and suitable only for this single-instance demonstration. Use Celery + Redis or another durable scheduler for production.
- Tesseract OCR is optional and its output is untrusted; users must review all extracted values.
- This prototype has no official AICTE affiliation, certification, or connection. Use only fictional data.
