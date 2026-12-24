"""RED-FIRST E2E tests for the Vyavora internal FastAPI agent service.

Verifies:
1. GET /health returns 200 with service metadata.
2. GET /internal/v1/status returns 200 with zero DB write credential guarantee (ADR-002).
3. Typed tool registry exposes read and draft/stage tools with explicit metadata
   and zero arbitrary SQL / shell / unrestricted HTTP / DB write tools.
"""

from __future__ import annotations

import os

from fastapi.testclient import TestClient

from vyavora_agent.main import app
from vyavora_agent.tool_registry import (
    ToolAccessMode,
    get_tool_registry,
    has_db_write_credentials,
)


def test_health_endpoint_returns_ok() -> None:
    client = TestClient(app)
    response = client.get("/health")
    assert response.status_code == 200
    body = response.json()
    assert body["status"] == "ok"
    assert body["service"] == "vyavora-agent"
    assert body["version"] == "0.1.0"


def test_internal_status_enforces_adr_002_no_db_write_credentials() -> None:
    client = TestClient(app)
    response = client.get("/internal/v1/status")
    assert response.status_code == 200
    body = response.json()
    assert body["status"] == "ready"
    assert body["adr"] == "ADR-002"
    assert body["hasDbWriteCredentials"] is False
    assert body["toolCount"] >= 4
    assert isinstance(body["environment"], str)


def test_tool_registry_declares_typed_tools_with_zero_db_write_access() -> None:
    registry = get_tool_registry()
    assert len(registry) >= 4

    forbidden_substrings = ("sql", "shell", "exec", "postgres", "psycopg", "drop_table")
    for tool in registry:
        assert tool.tool_id
        assert tool.version.startswith("v")
        assert tool.access_mode in (ToolAccessMode.READ, ToolAccessMode.DRAFT_WRITE)
        assert tool.requires_business_scope is True
        assert tool.uses_db_write_credentials is False
        lowered = f"{tool.tool_id} {tool.description}".lower()
        for banned in forbidden_substrings:
            assert banned not in lowered, f"Forbidden capability '{banned}' in tool {tool.tool_id}"

        if tool.access_mode == ToolAccessMode.DRAFT_WRITE:
            assert tool.requires_idempotency_key is True
            assert tool.default_approval_required is True


def test_runtime_environment_has_zero_db_write_credentials(monkeypatch) -> None:
    for var in ("DATABASE_URL", "POSTGRES_PASSWORD", "PGPASSWORD", "DB_WRITE_URL"):
        monkeypatch.delenv(var, raising=False)
    assert has_db_write_credentials(dict(os.environ)) is False

    monkeypatch.setenv("DATABASE_URL", "postgres://user:pass@localhost/db")
    assert has_db_write_credentials(dict(os.environ)) is True


def test_route_intent_classifies_english_and_hinglish_read_only() -> None:
    client = TestClient(app)
    for text, expected in [
        ("Show overdue customers", "customers"),
        ("Kitna udhar baki hai", "customers"),
        ("Low stock alert", "stock"),
        ("Pending approvals", "approvals"),
        ("Aaj ka kharcha", "expenses"),
        ("Review supplier invoice", "invoices"),
        ("Show trial balance", "accounting"),
        ("Today's sales", "sales"),
    ]:
        res = client.post("/internal/v1/route-intent", json={"text": text})
        assert res.status_code == 200
        body = res.json()
        assert body["intent"] == expected
        assert body["readOnly"] is True
        assert body["hasDbWriteCredentials"] is False
