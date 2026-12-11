import hashlib
import json
from datetime import datetime, timezone
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from .models import AuditEvent

GENESIS_HASH = "0" * 64


def append_audit(
    db: Session,
    *,
    action: str,
    entity_type: str,
    entity_id: int | str | None,
    institution_id: int | None,
    actor_user_id: int | None,
    details: dict[str, Any] | None = None,
) -> AuditEvent:
    previous = db.scalar(select(AuditEvent).order_by(AuditEvent.id.desc()).limit(1))
    previous_hash = previous.event_hash if previous else GENESIS_HASH
    details_json = json.dumps(details or {}, sort_keys=True, separators=(",", ":"), default=str)
    occurred_at = datetime.now(timezone.utc)
    hash_payload = {
        "action": action,
        "actor_user_id": actor_user_id,
        "details_json": details_json,
        "entity_id": str(entity_id) if entity_id is not None else None,
        "entity_type": entity_type,
        "institution_id": institution_id,
        "occurred_at": occurred_at.isoformat(),
        "previous_hash": previous_hash,
    }
    event_hash = hashlib.sha256(
        (previous_hash + ":" + json.dumps(hash_payload, sort_keys=True, separators=(",", ":"))).encode("utf-8")
    ).hexdigest()
    event = AuditEvent(
        action=action,
        actor_user_id=actor_user_id,
        details_json=details_json,
        entity_id=hash_payload["entity_id"],
        entity_type=entity_type,
        institution_id=institution_id,
        occurred_at=occurred_at,
        previous_hash=previous_hash,
        event_hash=event_hash,
    )
    db.add(event)
    db.flush()
    return event


def verify_audit_chain(db: Session) -> tuple[bool, int | None, int]:
    previous_hash = GENESIS_HASH
    events = db.scalars(select(AuditEvent).order_by(AuditEvent.id)).all()
    for event in events:
        occurred_at = event.occurred_at
        if occurred_at.tzinfo is None:
            occurred_at = occurred_at.replace(tzinfo=timezone.utc)
        payload = {
            "action": event.action,
            "actor_user_id": event.actor_user_id,
            "details_json": event.details_json,
            "entity_id": event.entity_id,
            "entity_type": event.entity_type,
            "institution_id": event.institution_id,
            "occurred_at": occurred_at.isoformat(),
            "previous_hash": event.previous_hash,
        }
        expected = hashlib.sha256(
            (previous_hash + ":" + json.dumps(payload, sort_keys=True, separators=(",", ":"))).encode("utf-8")
        ).hexdigest()
        if event.previous_hash != previous_hash or event.event_hash != expected:
            return False, event.id, len(events)
        previous_hash = event.event_hash
    return True, None, len(events)
