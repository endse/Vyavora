# 07 — AG-UI and Generative UI Component Platform

## 1. Decision

Adopt **AG-UI 1.0** as the agent-to-frontend event protocol. Start with HTTP/SSE for web and Android-compatible API streaming. AG-UI is not the raw voice media channel, durable workflow engine, authorization engine or system of record.

## 2. Responsibilities

AG-UI transports:
- Run lifecycle events.
- Assistant/user message events and streaming content.
- Tool-call lifecycle/arguments/results as exposed to the client.
- Agent state snapshots/deltas.
- Activity and specialist/subagent progress events.
- Versioned custom events for workspace composition and business UI commands.

Do not use AG-UI state as a substitute for domain records. The client renders events; NestJS and domain services authorize/commit business data.

## 3. Standard event usage

Use standard AG-UI events where the protocol provides the required semantics:
- `RUN_STARTED`, `RUN_FINISHED`, `RUN_ERROR`.
- `TEXT_MESSAGE_START`, `TEXT_MESSAGE_CONTENT`, `TEXT_MESSAGE_END`.
- `TOOL_CALL_START`, `TOOL_CALL_ARGS`, `TOOL_CALL_END`.
- `STATE_SNAPSHOT`, `STATE_DELTA`.
- `ACTIVITY_SNAPSHOT`, `ACTIVITY_DELTA`.
- Subagent lifecycle/events supported by the selected SDK/protocol version.
- `CUSTOM` for versioned Vyavora workspace instructions only when no standard event fits.

Pin the protocol/schema/SDK version and maintain compatibility tests. Never invent incompatible standard event names.

## 4. Custom workspace event envelope (proposed)

Example only; adapt to the precise AG-UI `CUSTOM` payload shape used by the selected SDK:

```json
{
  "name": "vyavora.workspace.component.requested.v1",
  "value": {
    "workspaceId": "ws_...",
    "componentId": "customer.ledger",
    "componentVersion": "1.2.0",
    "instanceId": "cmp_...",
    "placement": {"mode": "inline", "region": "main"},
    "props": {"customerRef": "cus_..."},
    "dataBinding": {"resource": "customer.ledger", "queryRef": "q_..."}
  }
}
```

The payload requests a registry component; it does not contain arbitrary UI code or privileged data. Client fetches authorized data through API and validates schema.

## 5. Component manifest

Every component MUST have:
- `component_id` (namespaced and immutable).
- semantic version and supported schema version.
- description, category and supported platform renderers.
- input props JSON Schema.
- output/action schema.
- permissions/capabilities required.
- data sensitivity and offline support flags.
- dependencies and lazy-load entrypoint.
- package signature/provenance for external extensions.
- error/fallback and accessibility metadata.

### Example manifest (illustrative)

```json
{
  "component_id": "vyavora.customer.ledger",
  "version": "1.0.0",
  "platforms": ["web", "android"],
  "permissions": ["customer.read", "ledger.read"],
  "sensitivity": "financial",
  "props_schema": "schemas/customer-ledger-props.v1.json",
  "actions": ["customer.payment.prepare", "customer.statement.export"],
  "offline_mode": "read_cached"
}
```

## 6. Component registry and runtime

Registry services:
- Register first-party and later verified external components.
- Resolve version and platform renderer.
- Validate schemas and compatibility.
- Check actor/business permissions before data binding and actions.
- Load approved package from trusted origin/store.
- Track component instance state and cleanup.
- Revoke a package/version immediately if compromised.

The LLM chooses a component ID from allowed candidates. The runtime does not eval LLM output, import arbitrary URLs or execute remote scripts supplied in model text.

## 7. Component composition

Workspace modes:
1. Single canvas for simple requests.
2. Multi-panel for comparison/analysis.
3. Task workspace for concurrent work.

Layout operations include open, close, move, resize, pin, tab, refresh and restore. Workspace state is distinct from business state. Personal layouts and shared business templates are stored separately with role checks.

## 8. Interactions and write actions

Components may support read interactions (sort, search, filters, pagination) and typed business actions. A component action emits a request to the frontend gateway; NestJS reauthenticates actor/business/object and invokes domain service. Never trust that a visible button proves permission.

For financial actions:
- Show a canonical preview.
- Include amount, counterparty, account, invoice and allocation.
- Require approval/authentication according to policy.
- Bind approval to payload hash/version.
- Update UI only after verified server result.

## 9. Renderer strategy

### React web
- Registry of lazy-loaded React components.
- Shadcn/ui + design tokens, TanStack Query/read models.
- Component error boundary and telemetry.

### Android native
- Registry maps same component IDs/schema to Jetpack Compose implementations.
- Android renderer is not a WebView wrapper.
- Platform-specific interaction but shared business action contracts.

### Customer and supplier portal
- Separate limited registries, no customer-facing agent or arbitrary generative UI.
- Portal components are static/product-owned and business-policy controlled.

## 10. Third-party extension roadmap

Marketplace later, after security foundation:
- Verified developer accounts.
- Signed package manifests.
- Sandboxed iframe/isolated runtime for web where possible; Android extensions should use restricted declarative/rendering contracts, not arbitrary native code downloaded at runtime.
- Capability-based permissions, CSP/network restrictions, quotas, reviews, version pinning and emergency revocation.
- Private enterprise registries.

## 11. AG-UI state ownership

The agent may send transient UI state such as active task progress or a proposed workspace layout. Durable workspace preferences are saved by a workspace service. Financial data always comes from authorized domain API/read models. Reconnect flow rehydrates durable task/workspace snapshots before resuming stream.

## 12. Required test cases

- Unknown component ID is rejected safely.
- Invalid props fail schema validation.
- Unsupported component version falls back gracefully.
- User lacks permission → no data fetch/action.
- Tenant/business mismatch → rejected at API and data layer.
- Compromised extension revoked and cache invalidated.
- Client reconnects to active task and rehydrates correct state.
- AG-UI disconnect does not cancel a durable task unless user explicitly cancels it.
