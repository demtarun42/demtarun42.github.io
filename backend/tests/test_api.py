import base64
import os

import pytest
from fastapi.testclient import TestClient

os.environ.setdefault("JWT_SECRET", "test-only-jwt-secret-that-is-never-deployed-123")
os.environ.setdefault("UPLOAD_ENCRYPTION_KEY", base64.b64encode(b"0123456789abcdef0123456789abcdef").decode())

from app.config import Settings
from app.main import TRANSITIONS, create_app
from app.models import AuditEvent, AuthSession, LoginAttempt, Upload

INSTITUTION_EMAIL = "institution@sanchay.demo"
INSTITUTION_PASSWORD = "SanchayInstitution!23"
OFFICER_EMAIL = "officer@sanchay.demo"
OFFICER_PASSWORD = "SanchayOfficer!23"
ADMIN_EMAIL = "admin@sanchay.demo"
ADMIN_PASSWORD = "SanchayAdmin!23"


@pytest.fixture
def api(tmp_path):
    settings = Settings(
        _env_file=None,
        jwt_secret="unit-test-jwt-secret-not-for-deployment-789",
        upload_encryption_key=base64.b64encode(b"0123456789abcdef0123456789abcdef").decode(),
        database_url=f"sqlite:///{tmp_path / 'test.db'}",
        upload_dir=tmp_path / "uploads",
        seed_demo=True,
        clock_start="2026-12-10T00:00:00+00:00",
        max_login_attempts=5,
        lockout_minutes=5,
        max_upload_bytes=5 * 1024 * 1024,
        scheduler_enabled=False,
    )
    application = create_app(settings, database_url=settings.database_url)
    with TestClient(application) as client:
        yield client, application


def token(client, email=INSTITUTION_EMAIL, password=INSTITUTION_PASSWORD, role="institution"):
    response = client.post("/api/auth/login", json={"email": email, "password": password, "role": role})
    assert response.status_code == 200, response.text
    return response.json()["access_token"]


def auth(token_value):
    return {"Authorization": f"Bearer {token_value}"}


def make_fdr(client, auth_header, number="DEMO-FDR-1", maturity="2027-01-15", **overrides):
    payload = {
        "fdr_number": number,
        "account_holder": "Demo Institution",
        "bank_name": "Example Bank",
        "principal": "125000.00",
        "interest_rate": "6.250",
        "start_date": "2026-01-15",
        "maturity_date": maturity,
    }
    payload.update(overrides)
    return client.post("/api/fdrs", headers=auth_header, json=payload)


def transition(client, header, fdr_id, status, comment="Reviewed with a recorded comment.", **dates):
    return client.post(
        f"/api/fdrs/{fdr_id}/transition",
        headers=header,
        json={"status": status, "comment": comment, **dates},
    )


def test_login_role_check_lockout_and_revocation(api):
    client, application = api
    valid_token = token(client)
    assert client.post(
        "/api/auth/login",
        json={"email": INSTITUTION_EMAIL, "password": INSTITUTION_PASSWORD, "role": "admin"},
    ).status_code == 403
    for _ in range(5):
        response = client.post("/api/auth/login", json={"email": INSTITUTION_EMAIL, "password": "wrong"})
    assert response.status_code == 423
    assert client.post(
        "/api/auth/login",
        json={"email": INSTITUTION_EMAIL, "password": INSTITUTION_PASSWORD},
    ).status_code == 423
    assert client.post("/api/auth/logout", headers=auth(valid_token)).status_code == 204
    assert client.get("/api/auth/me", headers=auth(valid_token)).status_code == 401
    with application.state.session_factory() as db:
        attempts = db.query(LoginAttempt).filter_by(email=INSTITUTION_EMAIL).all()
        assert db.query(AuthSession).filter(AuthSession.revoked_at.is_not(None)).count() == 1
        assert len(attempts) == 8
        assert db.query(AuditEvent).count() >= 7


def test_role_isolation_lifecycle_renewal_release_and_escalation(api):
    client, _ = api
    institution = auth(token(client))
    officer = auth(token(client, OFFICER_EMAIL, OFFICER_PASSWORD, "officer"))
    senior = auth(token(client, "senior.officer@sanchay.demo", OFFICER_PASSWORD, "officer"))
    admin = auth(token(client, ADMIN_EMAIL, ADMIN_PASSWORD, "admin"))
    assert set(TRANSITIONS) == {
        "Submitted", "Under Verification", "Active", "Expiring",
        "Matured", "Renewed", "Release Requested", "Released",
    }

    created = make_fdr(client, institution)
    assert created.status_code == 201, created.text
    fdr_id = created.json()["id"]
    assert created.json()["status"] == "Submitted"
    assert client.get("/api/fdrs", headers=auth(token(client, "institution2@sanchay.demo", INSTITUTION_PASSWORD, "institution"))).json() == []
    assert client.get(f"/api/fdrs/{fdr_id}", headers=auth(token(client, "institution2@sanchay.demo", INSTITUTION_PASSWORD, "institution"))).status_code == 404
    assert client.get(f"/api/fdrs/{fdr_id}", headers=officer).status_code == 200
    assert transition(client, institution, fdr_id, "Under Verification").status_code == 403
    assert transition(client, officer, fdr_id, "Under Verification").status_code == 200

    mismatch = client.post(
        f"/api/fdrs/{fdr_id}/verify",
        headers=officer,
        json={
            "bank_reference": "WRONG",
            "bank_name": "Wrong Bank",
            "principal": "125001.00",
            "maturity_date": "2027-01-16",
            "comment": "The simulated registry values do not match.",
        },
    )
    assert mismatch.status_code == 200
    assert mismatch.json()["matched"] is False
    assert set(mismatch.json()["discrepancies"]) == {
        "Bank reference does not match FDR number",
        "Bank name does not match",
        "Principal amount does not match",
        "Maturity date does not match",
    }
    assert mismatch.json()["fdr"]["status"] == "Under Verification"

    matched = client.post(
        f"/api/fdrs/{fdr_id}/verify",
        headers=officer,
        json={
            "bank_reference": "DEMO-FDR-1",
            "bank_name": "Example Bank",
            "principal": "125000.00",
            "maturity_date": "2027-01-15",
            "comment": "Compared against the fictional local registry.",
        },
    )
    assert matched.json()["matched"] is True
    assert matched.json()["fdr"]["verification_source"] == "Bank-Confirmed"
    assert matched.json()["fdr"]["status"] == "Active"

    advanced = client.put("/api/clock", headers=admin, json={"frozen_at": "2026-12-20T12:00:00Z"})
    assert advanced.status_code == 200
    reminders = client.get("/api/notifications", headers=institution).json()
    assert reminders and reminders[0]["message"].startswith("FDR DEMO-FDR-1")
    assert client.get(f"/api/fdrs/{fdr_id}", headers=institution).json()["status"] == "Expiring"

    client.put("/api/clock", headers=admin, json={"frozen_at": "2027-01-23T12:00:00Z"})
    assert client.get(f"/api/fdrs/{fdr_id}", headers=institution).json()["status"] == "Matured"
    escalations = client.get("/api/notifications", headers=senior).json()
    assert any(item["escalated"] for item in escalations)

    renewed = transition(
        client, institution, fdr_id, "Renewed",
        start_date="2027-01-16", maturity_date="2028-01-15",
    )
    assert renewed.status_code == 200, renewed.text
    chain = client.get(f"/api/fdrs/{fdr_id}/history", headers=institution).json()
    assert len(chain) == 2
    next_instrument = next(item for item in chain if item["previous_instrument_id"] == fdr_id)
    release_request = transition(client, institution, next_instrument["id"], "Release Requested")
    assert release_request.status_code == 409  # New renewal must mature before release.
    release_request = transition(client, institution, fdr_id, "Release Requested")
    assert release_request.status_code == 200
    released = transition(client, officer, fdr_id, "Released")
    assert released.status_code == 200
    assert released.json()["status"] == "Released"
    assert client.get("/api/audit/verify", headers=admin).json()["valid"] is True


def test_discrepancy_rules_and_validation(api):
    client, _ = api
    institution = auth(token(client))
    first = make_fdr(client, institution, "DUP-1")
    assert first.status_code == 201
    duplicate = make_fdr(client, institution, "DUP-1")
    assert duplicate.status_code == 201
    assert "Duplicate FDR number within this institution" in duplicate.json()["discrepancy_flags"]
    assert "Duplicate FDR number within this institution" in client.get(
        f"/api/fdrs/{first.json()['id']}", headers=institution
    ).json()["discrepancy_flags"]
    missing = client.post(
        "/api/fdrs",
        headers=institution,
        json={"fdr_number": "INCOMPLETE", "bank_name": "Example Bank"},
    )
    assert missing.status_code == 422
    invalid_dates = make_fdr(client, institution, "INVALID-DATE", start_date="2027-01-01", maturity_date="2026-01-01")
    assert invalid_dates.status_code == 422


def test_encrypted_upload_download_and_tenant_boundary(api):
    client, application = api
    institution = auth(token(client))
    other_institution = auth(token(client, "institution2@sanchay.demo", INSTITUTION_PASSWORD, "institution"))
    fdr = make_fdr(client, institution).json()
    plaintext = b"%PDF-1.4\nfictional certificate contents"
    response = client.post(
        f"/api/fdrs/{fdr['id']}/uploads",
        headers=institution,
        files={"file": ("certificate.pdf", plaintext, "application/pdf")},
    )
    assert response.status_code == 201, response.text
    upload_id = response.json()["id"]
    with application.state.session_factory() as db:
        upload = db.get(Upload, upload_id)
        encrypted_data = (application.state.uploads_root / upload.encrypted_path).read_bytes()
        assert plaintext not in encrypted_data
        assert len(encrypted_data) > len(plaintext)
    assert client.get(f"/api/uploads/{upload_id}/download", headers=institution).content == plaintext
    assert client.get(f"/api/uploads/{upload_id}/download", headers=other_institution).status_code == 404
    invalid = client.post(
        f"/api/fdrs/{fdr['id']}/uploads",
        headers=institution,
        files={"file": ("fake.pdf", b"not actually a pdf", "application/pdf")},
    )
    assert invalid.status_code == 415
