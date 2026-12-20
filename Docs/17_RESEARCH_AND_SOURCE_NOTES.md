# 17 — Research Notes and Source Register

**Research baseline:** 20 December 2026. The links below were reviewed during drafting. Re-check current versions, commencement dates, pricing, API terms and legal applicability before implementation/release.

## 1. AG-UI protocol

- AG-UI event concepts: https://docs.ag-ui.com/concepts/events
  - Relevant to run lifecycle, message, tool, state, activity, subagent and custom event model. The exact SDK/event schema must be pinned in the implementation lockfile.
- AG-UI HttpAgent: https://docs.ag-ui.com/sdk/js/client/http-agent
  - Relevant to HTTP-based agent run and event-stream client configuration.
- AG-UI JavaScript HttpAgent: https://docs.ag-ui.com/sdk/js/client/http-agent
  - Relevant to HTTP-based agent run and event-stream client configuration.
- Decision: AG-UI is a frontend-agent event protocol. It is not the media protocol for full-duplex audio and is not durable task storage or accounting authority.

## 2. Android background audio and assistant integration

- Android 17 background audio changes: https://developer.android.com/about/versions/17/changes/bg-audio
- Foreground service types: https://developer.android.com/develop/background-work/services/fgs/service-types
- Foreground service declaration: https://developer.android.com/develop/background-work/services/fgs/declare
- Android VoiceInteractionService API: https://developer.android.com/reference/android/service/voice/VoiceInteractionService
- Google Play foreground service policy: https://support.google.com/googleplay/android-developer/answer/16559646
- Android AcousticEchoCanceler: https://developer.android.com/reference/android/media/audiofx/AcousticEchoCanceler

Implications: mic foreground services have permissions/while-in-use restrictions; always-on hotword and default assistant are distinct from a user-started background session; Play review needs declarations and acceptable user-beneficial behaviour. Capability/OEM policy gating is required.

## 3. Local AI / speech runtime

- llama.cpp server documentation: https://github.com/ggml-org/llama.cpp/tree/master/tools/server
- whisper.cpp streaming sample: https://github.com/ggml-org/whisper.cpp/tree/master/examples/stream
- Piper voice list: https://github.com/OHF-Voice/piper1-gpl/blob/main/docs/VOICES.md

Implications: CPU quantized model serving can be self-hosted, but concurrency/latency is hardware dependent. whisper.cpp streaming sample is not evidence of production conversational turn-taking by itself. Piper reviewed voice list showed some target Indic voices (Hindi/Gujarati/Marathi/Bengali variants) but did not confirm suitable Haryanvi/Punjabi voice options; use an adapter and validate voice licence/quality. No claim of seven-language production parity until tested.

## 4. India privacy/data protection

- DPDP Rules, 2025 Gazette notification (MeitY): https://www.meity.gov.in/static/uploads/2025/11/53450e6e5dc0bfa85ebd78686cadad39.pdf
- DPDP Act commencement notification (Gazette via IndiaCode copy): https://indiacode.ecourtsindia.com/rules/enforcement-timeline-for-the-dpdp-act-e1be0965/

Implications: commencement is staged. Based on the publication schedule in the Gazette, some provisions commenced on publication, Rule 4 has a one-year trigger, and several provisions have an 18-month trigger (13 May 2027 nominally from 13 Nov 2025), subject to later amendments/notifications. Product should implement privacy by design now and maintain a legal commencement checklist reviewed by counsel.

## 5. GST / tax record retention

- CBIC CGST Act Section 36 page: https://cbic-gst.gov.in/hindi/CGST-bill-e.html
- CBIC Tax Information Portal, CGST Act: https://taxinformation.cbic.gov.in/content-page/explore-act/1000306/1000001
- Older convenience copy (updated through 1 Aug 2021): https://cbic-gst.gov.in/pdf/CGST-Act-Updated-01082021.pdf
- GST portal return guide: https://tutorial.gst.gov.in/userguide/returns/GSTR_1.htm
- CBIC/GSTN official sources should be rechecked for current threshold/rates/format and applicability before implementing e-invoice/e-way bill.

Implications: Section 36 is generally described as requiring retention for 72 months from due date of annual return, with extension where proceedings apply. The cited consolidated copy is old; do not use it as sole current legal authority. A CA/legal professional should verify applicable retention, tax calculations, invoice fields and statutory filing obligations.

## 6. Payments, banking and Account Aggregator

- RBI Account Aggregator Master Directions: https://rbi.org.in/scripts/BS_ViewMasDirections.aspx?id=10598
- RazorpayX Payouts API: https://razorpay.com/docs/api/x/payouts
- RazorpayX Fund Accounts: https://razorpay.com/docs/api/x/fund-accounts
- Razorpay Webhooks: https://razorpay.com/docs/webhooks
- NPCI UPI API guidelines (FY 2025–26): https://www.npci.org.in/uploads/UPI_OC_No_215_A_FY_2025_26_Guidelines_on_usage_of_UPI_AP_Is_51f4521ef0.pdf

Implications: AA data flow depends on explicit consent artefacts and purpose/recipient/validity; AA is not payout permission. Payout provider supports bank/VPA payout patterns and idempotency; check provider onboarding, allowlists, webhook verification, limits, licences and current terms. Customer collections vs supplier payouts are separate provider products/workflows.

## 7. WhatsApp business messaging

- WhatsApp Business Messaging Policy: https://whatsappbusiness.com/policy/

Implications: opt-in/consent and template/service-window constraints must be modeled. Confirm current policy and category/approved template rules with the chosen official provider.

## 8. Telecom and AI-generated voice calls

- TRAI regulation amendments index: https://www.trai.gov.in/release-publication/regulations/amendments-page/7617
- TRAI advice to senders: https://www.trai.gov.in/advice-to-senders
- TRAI Fourth Amendment (4 Nov 2026): https://www.trai.gov.in/sites/default/files/2026-11/Regulation_TCCCPR_04112026.pdf
- PIB summary of 2026 changes: https://www.pib.gov.in/PressReleasePage.aspx?PRID=2311989

Implications: official amendment material describes A2P calls initiated by applications/software, including artificial voice, with sender/TSP declaration and calling controls; Fourth Amendment defers commencement of Regulation 35A inserted by Third Amendment to a later notified date. Supplier calls MUST be legal/provider reviewed before activation. Do not presume B2B calls are exempt. Recording disclosure/consent must be designed in.

## 9. Multi-tenant security

- OWASP Multi-Tenant Security Cheat Sheet: https://cheatsheetseries.owasp.org/cheatsheets/Multi_Tenant_Security_Cheat_Sheet.html
- PostgreSQL explicit locking: https://www.postgresql.org/docs/current/explicit-locking.html
- PostgreSQL constraints: https://www.postgresql.org/docs/current/ddl-constraints.html
- PostgreSQL PITR: https://www.postgresql.org/docs/current/continuous-archiving.html

Implications: isolate tenant data across DB, cache, queue and file store; enforce object-level access; test with actual runtime DB roles; lock contested stock/payment records and maintain recoverable backups.

## 10. Hostinger KVM 4

An earlier Hostinger India KVM 4 page review indicated 4 vCPU, 16 GB RAM, 200 GB NVMe and 16 TB bandwidth. The quoted promotional ₹1,099/month was tied to an upfront 24-month purchase, with a reported higher renewal rate. Recheck current official pricing, total prepaid amount, renewal, taxes, backup options and fair-use conditions before making a purchase. No purchase is authorized or made by this documentation effort.

## 11. Research limitations

- Public web screening is not trademark legal clearance.
- Provider pricing and API availability change.
- Current GST and telecom applicability must be checked at activation date.
- Haryanvi/Punjabi ASR/TTS quality requires native speaker tests.
- Voice transport choice remains an engineering benchmark, not an assumed winner.
