"""Vyavora internal AI agent orchestration service (ADR-002).

This service communicates exclusively through typed API tools against the
NestJS backend and holds zero PostgreSQL write credentials.
"""

__version__ = "0.1.0"
