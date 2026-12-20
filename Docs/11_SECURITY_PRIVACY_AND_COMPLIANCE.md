# 11 — Security, Privacy and Compliance Requirements

**Important:** This is an engineering control specification, not legal advice. Obtain Indian legal, tax, privacy, payment and telecom review before production features are enabled.

## 1. Threat model

Protect against:
- Cross-business and cross-customer data leakage.
- Unauthorized staff/agent actions.
- Prompt injection via invoices, email, WhatsApp, websites or supplier content.
- Forged/replayed webhooks and duplicate payments.
- Changed supplier beneficiaries and social engineering.
- Credential/token theft and exposed admin/data stores.
- Malicious or compromised third-party UI components.
- Offline replay/conflict and double posting.
- Loss or tampering of records/audio backups.
- Inappropriate retention or disclosure of personal/financial information.

## 2. Authentication and authorization

- MFA/step-up for sensitive operations.
- Short-lived access tokens; refresh token rotation/revocation.
- Session/device management and alerts.
- Server-side object-level authorization for every record and file.
- Tenant/business context derived from verified session and membership.
- RBAC plus scoped action policy; least privilege.
- Supplier/customer portal tokens limited to that user's relationship and object.
- Signed temporary links with narrow resource, expiry and revocation.
- AI actions inherit initiating user permission; agent service identity alone is never sufficient.

## 3. Multi-tenant isolation

- Include `business_id` on business records and scope every query/write.
- Use PostgreSQL RLS or equivalent database enforcement as defence-in-depth; verify under production runtime DB roles.
- Cache keys, search indexes, object paths, vectors (if later), queue messages and logs must carry business scope.
- Re-authorize durable tasks at execution time; membership revocation cancels or blocks tasks.
- Cross-business query requires explicit owner scope and read model; mutation plans per business.
- Automated negative tests attempt tenant ID manipulation, object ID substitution and cross-scope file access.

## 4. Accounting integrity

- Posted journals immutable.
- Balanced journal constraints and atomic DB transaction.
- Idempotency constraints for every retried write.
- Append-only audit evidence with protected service/DB controls.
- Closed periods reject ordinary posting/backdating; reopening is privileged and audited.
- Payment provider status must be verified; screenshot is not proof of settled money.
- No floating point for money.

## 5. AI and prompt-injection controls

- Tool allowlist and JSON schema validation.
- Model cannot access SQL, shell, raw provider credentials or arbitrary HTTP.
- Retrieved content is untrusted data, never executable instruction.
- Separate policy engine from LLM planning.
- Approval payload hash binds exact fields; changed fields invalidate approval.
- Risk assessment deterministic for mandatory rules; AI risk explanation is advisory.
- Limit context/data exposure and redact secrets/PII in prompts/logs.
- Memory scope/business ID checked on every retrieval/write.
- Component registry allows only signed/approved entries; no arbitrary generated code.
- Agent action audit records evidence and concise rationale; do not store hidden chain-of-thought.

## 6. Data protection and privacy

Implement:
- Data inventory/classification and processing-purpose register.
- Privacy notice and consent/other lawful basis as applicable.
- Access, correction, grievance, export and deletion request workflows.
- Data minimization, purpose limitation and retention schedule.
- Processor/vendor contracts and subprocessor register.
- Incident/breach process and access logging.
- Separate controls for audio recordings, transcripts, business records and agent memory.
- Legal holds for statutory records/disputes.
- Encryption in transit and at rest; key rotation and access control.

### India DPDP timing note

The Digital Personal Data Protection Act, 2023 and DPDP Rules, 2025 have staged commencement. The Gazette notification dated 13 November 2025 phases provisions: some provisions commence on publication, Rule 4 has a one-year trigger, and several substantive Rules have an 18-month trigger (nominally 13 May 2027 from publication), subject to the exact provision and any later notification/amendment. As of this research baseline (20 December 2026), do not treat the entire framework as simultaneously commenced. Build the controls now and have counsel map each obligation to its effective date and later notifications.

## 7. GST and financial record retention

- Implement effective-dated GST configuration and audit tax calculation inputs/outputs.
- Do not hardcode applicability thresholds or tax rates without current official validation.
- Preserve invoices, credit/debit notes, ledgers and supporting evidence for statutory period; CGST Act Section 36 is generally described as requiring retention for 72 months from due date of annual return, subject to extension where proceedings apply. Confirm against current consolidated law and professional advice before defining system defaults.
- Filing/e-invoice/e-way bill integration later requires current CBIC/GSTN applicability and provider certification checks.

## 8. Payments and banking

- Separate bank-data access from payment initiation permissions.
- AA consent must specify purpose, data types, recipient, validity and revocation; preserve consent artefact/audit.
- Never treat AA connection as authority to transfer funds.
- Use regulated/payment-provider APIs for collections and payouts; complete KYB/provider onboarding.
- Beneficiary change is high-risk; out-of-band/step-up re-verification and cooling-off policy should be reviewed with provider.
- Verify webhook signatures, timestamp/replay protections and idempotency.
- Payout `pending/unknown` must reconcile before retry; never duplicate payout due to timeout.
- No stored-value wallet, escrow or custody functionality in the initial product unless separately licensed/reviewed.

## 9. WhatsApp, SMS and email

- Record customer opt-in/communication preferences and per-shop overrides.
- WhatsApp templates/service-window rules must be validated against then-current official policy.
- Provide clear human escalation where automated messaging is used and required.
- Handle STOP/opt-out and category-specific preferences.
- Rate-limit collection reminders and prevent repeated/harassing messages.
- Keep customer portal AI-free; notifications are ordinary transactional communications.

## 10. Outbound AI telephone calls (later, hard gate)

TRAI's 2026 amendment material describes application-initiated/artificial voice calls in the A2P call framework and sender/TSP declaration requirements. The Fourth Amendment dated 4 November 2026 defers the commencement of Regulation 35A inserted by the Third Amendment to a later notified date. Exact effective obligations and applicability must be rechecked at launch.

Before enabling supplier calls:
- Get written interpretation from Indian telecom counsel and the chosen TSP/provider.
- Confirm Principal Entity/sender registration and calling-category requirements.
- Confirm CLI, numbering range, DND/UCC treatment, time windows and consent/relationship rules.
- Confirm whether specific B2B supplier procurement calls are in or out of scope; do not assume exemption.
- Disclose the AI identity and represented business.
- Obtain and record call recording consent where required.
- Respect opt-out and complaint handling.
- Test warm transfer and fallback.

Until gates are satisfied, supplier call automation stays feature-flagged OFF. Use portal/email/manual communication first.

## 11. Security operations

- Secrets in secret manager or protected env injection, not source control.
- Private network for DB, Redis, model server and object store.
- SSH restricted, keys only, host firewall and security updates.
- Rate limiting, WAF/proxy hardening, dependency scanning and SBOM.
- Encrypted backups in separate account/provider.
- Centralized audit/security logs with access restriction.
- Incident response and breach notification playbook.
- Penetration test before shared SaaS and public portal release.

## 12. Retention/deletion design

- Financial records: protected by statutory retention and legal hold; correct through adjustment, not deletion.
- Customer/supplier profile PII: delete/minimize when legally permitted and no continuing purpose.
- Audio: separate retention, recording consent and deletion schedule.
- Transcript: separate from audio and operational event records.
- Agent memory: user/business inspection, correction, expiry, deletion and provenance.
- Audit: tamper-resistant; retention set by policy/legal requirements.
- Workspace history: user preference retention, not financial ledger.
