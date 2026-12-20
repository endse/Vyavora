# 12 — Deployment, Infrastructure and Operations

## 1. Deployment objectives

- Start with a cost-aware self-hosted pilot.
- Keep data stores and model runtime private.
- Provide reproducible Docker Compose deployment before complex orchestration.
- Make configuration and provider adapters portable to shared SaaS/dedicated hosting.
- Test backup/restore, upgrades and rollback.

## 2. Initial reference stack

| Layer | Proposed choice | Notes |
|---|---|---|
| OS | Supported Ubuntu LTS | Pin exact supported image at deployment |
| Reverse proxy | Caddy or Nginx | TLS, routing, request limits |
| API | NestJS modular monolith | Public REST/webhook boundary |
| Agent | Python FastAPI worker | Separate internal service |
| LLM | llama.cpp server + GGUF | Benchmark model size/quantization |
| ASR | Whisper-family/local streaming alternative | Hindi/multilingual streaming benchmark |
| TTS | Piper or alternative adapter | Seven-language coverage not yet proven |
| Database | PostgreSQL supported release | Pick version at implementation based on lifecycle/extensions |
| Queue | Redis + BullMQ initially | Durable task truth also stored in PostgreSQL |
| Files | S3-compatible object storage or local encrypted volume for pilot | Backups separate from host |
| Web | React/TypeScript build | CDN/static hosting or proxy |
| Android | Native Kotlin app | Separate release pipeline |
| Observability | Metrics/logs/traces and alerting | Avoid PII/audio in standard logs |

## 3. KVM 4 feasibility

Previously selected Hostinger KVM 4 reference: 4 vCPU, 16 GB RAM, 200 GB NVMe and 16 TB bandwidth; the earlier observed India offer was promotional/long-term prepaid and had a higher renewal price. Reconfirm official current price, renewal, taxes, limits, backup add-ons and terms before purchase.

Treat this server as a constrained development/pilot node. Do not assume it can meet always-on seven-language full-duplex speech, concurrent LLM, OCR, Postgres and queue workloads. Use single/few concurrent generations, CPU quotas, OCR concurrency 1, model memory caps and queue priorities. Measure before choosing 3B/4B/7B models.

## 4. Logical Docker Compose services

- `proxy`
- `api`
- `agent-runtime`
- `agent-worker`
- `llm-server`
- `asr-worker`
- `tts-worker`
- `postgres`
- `redis`
- `object-storage` (optional local S3-compatible service)
- `backup-job`
- `metrics/logging`

Do not expose Postgres, Redis, LLM server or object-store admin directly to the public internet. Use private Docker networks and least-privileged service accounts. Health checks, resource limits, secrets and persistent volumes are mandatory before production.

## 5. Environment separation

- Local development: synthetic/test data only.
- CI: ephemeral services and migration tests.
- Staging: provider sandbox, masked/anonymized data, test tenants.
- Pilot: limited real businesses with signed terms, backups, monitoring and manual operations fallback.
- Production: HA/backup/DR, security review, support process and provider/legal approvals.

## 6. CI/CD and release

- Build immutable versioned images.
- Run unit/integration/contract/security/migration tests.
- Generate SBOM and vulnerability scan.
- Migrations are forward-compatible and reviewed; no destructive deploy with active client versions.
- Canary/limited rollout and rollback procedure.
- Database backup before risky migration.
- Mobile app version compatibility for API/component/AG-UI schema.

## 7. Backup and disaster recovery

- PostgreSQL base backup + WAL archive/PITR where supported.
- Encrypted object-store versioning and independent backup.
- Backup destination must be isolated from production credentials/account where practical.
- Integrity checks and automated restore tests.
- Business-level export is not a substitute for full system backup.
- Define RPO/RTO by service tier and recovery test; values remain open.

## 8. Monitoring

### Platform
CPU/RAM/disk, PostgreSQL connections/locks/replication/WAL, Redis memory/queue age, HTTP latency/error rate, job retries/dead letters, object storage capacity and certificate expiry.

### Agent
Model load/unload, tokens/sec, queue wait, tool latency/error, task age, approval wait, cost/resource usage, task correction and escalation rates.

### Voice
ASR first partial/final latency, TTS first chunk, barge-in stop latency, disconnects, false wake, VAD errors, WER/amount extraction accuracy per language, battery and memory metrics.

### Accounting
Unbalanced journal attempt count (must remain zero posted), duplicate idempotency conflict, unmatched reconciliation age, stock negative/shortage cases, tax validation failures, period-close blockers.

## 9. Operational runbooks required

- Database unavailable/recovery.
- Redis/queue unavailable; recover from persisted tasks.
- Model unavailable; fallback to manual UI.
- ASR/TTS degraded or unsupported language.
- Provider payment webhook delayed; reconcile unknown states.
- Duplicate/ambiguous payout response.
- Offline sync backlog.
- Tenant data access incident.
- Backup restore and site recovery.
- Android background audio/wake feature disabled by OS/OEM/policy.

## 10. Scale triggers

Scale or separate services when measured queue age, latency, memory/CPU pressure, database contention or outage SLO breaches occur. Likely first separations: inference GPU/CPU node, ASR/TTS worker pool, DB host and durable workflow service. Do not split for theoretical microservice purity.
