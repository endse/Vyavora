# 13 — UX, Interaction and Design System

## 1. Product UX identity

**Vyavora:** agent-first business operating system. A warm paper light look is default with electric lime buttons; a complete dark graphite theme is offered. `reports/UX update plan.md` holds the look and navigation agreed for the shop screens on 26 December 2026 and wins where it differs from this document. Visual personality is premium, calm, information-rich and distinctly AI-native—not a generic chatbot.

## 2. Design tokens (initial)

| Token | Initial value / intent |
|---|---|
| `color.bg.canvas` | `#15191D` deep graphite |
| `color.bg.surface` | layered charcoal such as `#252B31` |
| `color.accent.primary` | `#A3E635` electric lime |
| `color.text.primary` | high-contrast warm white |
| `color.text.secondary` | muted neutral gray |
| `color.status.success` | accessible green distinct from accent |
| `color.status.warning` | amber |
| `color.status.danger` | red |
| Radius | balanced rounded surfaces; use lower radius for dense data grids |
| Typography | readable sans-serif, tabular numerals for financial values |
| Density | adaptive: balanced default, compact tables/POS, spacious voice/approval |
| Motion | purposeful transitions; reduced-motion support |

Final color contrast, type scale, spacing, elevations and states must be formalized in Figma/design tokens and tested against accessibility criteria.

## 3. Core navigation

### Android bottom navigation
- Today.
- Sell.
- Add (the + button).
- Stock.
- Books.

Global voice control is available across primary surfaces. Deep modules use contextual drawer/navigation. Active agent tasks live in Workspace.

### Desktop web
- Persistent business/sidebar navigation.
- Header with business scope selector.
- Central adaptive canvas/workspace.
- Agent dock/assistant panel.
- Task tabs and resizable panels.

## 4. Adaptive home

Role/context-aware home content:
- Owner: consolidated or current-business revenue, collections, profit, cash/working capital, risks, AI briefing and approvals.
- Manager: operational activity, orders, stock and approvals.
- Accountant: cash/bank reconciliation, AR/AP, GST, journals and close.
- Sales: POS, customers and recent transactions.
- Inventory: stock, expiry, purchase and counts.

Owners can choose current business, selected businesses or all businesses. Scope is visibly reflected in reports and agent composer. Cross-business views identify source entities.

## 5. Agent workspace

Workspace mode selection is adaptive:
- Single canvas for small answers.
- Multi-panel for comparisons and reports.
- Task workspace for concurrent long-running jobs.

User can resize, move, pin, reorder, close, save, restore and share authorized templates. Personal workspace and shared business templates are separate. Workspace state is not accounting state.

## 6. Agent interaction

Central assistant supports:
- Voice orb/full-duplex state and waveform.
- Text composer.
- Camera/document attachment.
- Live transcription with hide/edit settings.
- Conversation timeline.
- Tool and specialist-agent activity, progressively disclosed.
- Approval cards and action results.
- Switch between voice/text/visual without losing context.

Presentation adapts: small results inline, large data in workspace, complex task side-by-side on desktop; Android uses full-screen or bottom sheet as appropriate.

## 7. Approval UX

- Routine action: inline approval card.
- High-value/unusual: full-screen review.
- All pending: central Approval Centre.
- Show amount, business, counterparty, beneficiary, source docs, risk flags, policy reason, payload version and expiration.
- Approve/reject/request changes with step-up authentication where required.
- Any changed field invalidates approval.
- Show pending vs submitted vs confirmed vs reconciled.

## 8. Android voice UI states

`Standby`, `Wake detected`, `Listening`, `Processing`, `Speaking`, `Interrupted`, `Paused`, `Reconnecting`, `Muted`, `Ended`. Full-screen immersive view on wake/lock-screen activation; compact voice dock in workspace; background notification/mini-panel during explicit session.

## 9. Customer portal (AI-free)

- Mobile-first responsive PWA, English/Hindi.
- Navigation: home/shops, purchases, payments, orders, invoices/statements, profile/settings.
- Clear per-shop boundaries and outstanding totals.
- OTP login; optional linked Google identity.
- No agent button, chatbot, generative AI content or voice assistant.
- Ordering/catalogue and methods visible only if shop enables them.

## 10. Supplier portal

- Organization switch/user role.
- Buyer/business relationship view.
- Quotes, purchase orders, invoices, dispatch/delivery, payments, returns/disputes.
- Supplier users see only assigned scope and business relationship.
- Conventional UI; future communication may arrive by portal/email/WhatsApp adapter.

## 11. Accessibility

- Screen reader semantics and focus order.
- Keyboard support on web.
- Text scaling and larger controls.
- High contrast and reduced motion.
- Adjustable speech rate/repeat and visible transcript.
- Haptic/visual feedback where appropriate.
- Accessible charts with data/table alternatives.
- Explain errors and recovery, not just codes.
- Test bilingual UI overflow, script rendering and number/date formatting.

## 12. Responsive and platform parity

Share design tokens, component IDs, schemas and interaction intent. Do not force identical controls between Android Compose and React. Native Android voice/background features need native surfaces; desktop supports denser multi-panel workspaces. Customer/supplier portals use restricted simpler navigation and no agent dock.
