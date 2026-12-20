"""Internal FastAPI service entrypoint for Vyavora AI agent orchestration."""

from __future__ import annotations

import os
from typing import Any

from fastapi import FastAPI

from vyavora_agent import __version__
from vyavora_agent.tool_registry import get_tool_registry, has_db_write_credentials

app = FastAPI(
    title="Vyavora Agent Service",
    version=__version__,
    description="Internal AI orchestration service (ADR-002: zero DB write credentials).",
)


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
