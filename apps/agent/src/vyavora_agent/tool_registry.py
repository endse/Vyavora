"""Typed tool registry manifest for the Vyavora agent service (ADR-002).

All tools call typed backend API endpoints on the NestJS modular monolith.
This service holds ZERO PostgreSQL write credentials and never exposes
arbitrary SQL, shell execution, or unrestricted HTTP request tools.
"""

from __future__ import annotations

from collections.abc import Mapping
from enum import StrEnum

from pydantic import BaseModel, Field

DB_WRITE_CREDENTIAL_ENV_VARS: tuple[str, ...] = (
    "DATABASE_URL",
    "POSTGRES_PASSWORD",
    "PGPASSWORD",
    "DB_WRITE_URL",
)


class ToolAccessMode(StrEnum):
    READ = "READ"
    DRAFT_WRITE = "DRAFT_WRITE"


class AgentToolSpec(BaseModel):
    tool_id: str = Field(min_length=1)
    version: str = Field(pattern=r"^v\d+$")
    description: str = Field(min_length=1)
    access_mode: ToolAccessMode
    requires_business_scope: bool = True
    requires_idempotency_key: bool = False
    default_approval_required: bool = False
    uses_db_write_credentials: bool = False


_PHASE_1_TOOL_REGISTRY: tuple[AgentToolSpec, ...] = (
    AgentToolSpec(
        tool_id="search_customers",
        version="v1",
        description="Search customers within the active business scope via NestJS API.",
        access_mode=ToolAccessMode.READ,
    ),
    AgentToolSpec(
        tool_id="get_customer_ledger",
        version="v1",
        description="Read customer subledger balance and ageing in paise via NestJS API.",
        access_mode=ToolAccessMode.READ,
    ),
    AgentToolSpec(
        tool_id="get_sales_summary",
        version="v1",
        description="Retrieve period sales summary totals in paise via NestJS API.",
        access_mode=ToolAccessMode.READ,
    ),
    AgentToolSpec(
        tool_id="stage_customer_receipt",
        version="v1",
        description="Stage a draft customer receipt awaiting policy approval via NestJS API.",
        access_mode=ToolAccessMode.DRAFT_WRITE,
        requires_idempotency_key=True,
        default_approval_required=True,
    ),
    AgentToolSpec(
        tool_id="submit_action_for_approval",
        version="v1",
        description="Submit a staged action payload hash for human maker-checker approval.",
        access_mode=ToolAccessMode.DRAFT_WRITE,
        requires_idempotency_key=True,
        default_approval_required=True,
    ),
)


def get_tool_registry() -> list[AgentToolSpec]:
    return list(_PHASE_1_TOOL_REGISTRY)


def has_db_write_credentials(env: Mapping[str, str]) -> bool:
    return any(bool(env.get(var, "").strip()) for var in DB_WRITE_CREDENTIAL_ENV_VARS)
