"""Internal FastAPI service entrypoint for Vyavora AI agent orchestration."""

from __future__ import annotations

import os
import re
from typing import Any

from fastapi import FastAPI
from pydantic import BaseModel

from vyavora_agent import __version__
from vyavora_agent.tool_registry import get_tool_registry, has_db_write_credentials

app = FastAPI(
    title="Vyavora Agent Service",
    version=__version__,
    description="Internal AI orchestration service (ADR-002: zero DB write credentials).",
)


class RouteIntentRequest(BaseModel):
    text: str


@app.post("/internal/v1/route-intent")
def route_intent(body: RouteIntentRequest) -> dict[str, Any]:
    q = body.text.lower()
    if re.search(r"approv|pending|stocktake|shortage", q):
        intent = "approvals"
    elif re.search(r"stock|inventory|reorder|low|fifo|sku|maal", q):
        intent = "stock"
    elif re.search(r"customer|overdue|receivable|udhar|due|ledger|baki", q):
        intent = "customers"
    elif re.search(r"expense|spend|rent|utility|kharcha", q):
        intent = "expenses"
    elif re.search(r"invoice|supplier|grn|purchase|bill", q):
        intent = "invoices"
    elif re.search(r"trial|balance|p&l|profit|account|gst|hisab", q):
        intent = "accounting"
    else:
        intent = "sales"
    return {
        "intent": intent,
        "readOnly": True,
        "adr": "ADR-002",
        "hasDbWriteCredentials": has_db_write_credentials(os.environ),
    }


@app.get("/health")
def health() -> dict[str, str]:
    return {
        "status": "ok",
        "service": "vyavora-agent",
        "version": __version__,
    }


@app.get("/internal/v1/status")
def internal_status() -> dict[str, Any]:
    tools = get_tool_registry()
    return {
        "status": "ready",
        "service": "vyavora-agent",
        "version": __version__,
        "adr": "ADR-002",
        "environment": os.getenv("VYAVORA_ENV", "development"),
        "hasDbWriteCredentials": has_db_write_credentials(os.environ),
        "toolCount": len(tools),
        "tools": [tool.model_dump(mode="json") for tool in tools],
    }
