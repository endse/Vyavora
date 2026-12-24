export interface RegistryEntry {
  id: string;
  version: string;
  category: "intelligence" | "commerce" | "finance" | "inventory" | "interaction";
  description: string;
  states: string[];
}

/**
 * Vyavora's agent can only request these predefined, typed React components.
 * There is intentionally no HTML, JavaScript or arbitrary code renderer.
 */
export const componentRegistry: Record<string, RegistryEntry> = {
  BusinessKPI: { id: "BusinessKPI", version: "1.2", category: "intelligence", description: "A typed business metric with trend and comparison states.", states: ["default", "loading", "empty", "error"] },
  AIInsightCard: { id: "AIInsightCard", version: "1.1", category: "intelligence", description: "Explainable insight with optional safe actions.", states: ["default", "loading", "error"] },
  AgentActivityTimeline: { id: "AgentActivityTimeline", version: "1.0", category: "interaction", description: "Expandable, inspectable agent execution steps.", states: ["active", "expanded", "complete", "waiting"] },
  CustomerLedger: { id: "CustomerLedger", version: "1.3", category: "finance", description: "Filterable customer balances, aging and ledger actions.", states: ["default", "filtered", "empty", "error"] },
  CustomerProfile: { id: "CustomerProfile", version: "1.1", category: "commerce", description: "Customer identity, ledger and purchase history.", states: ["ledger", "purchases", "details", "empty"] },
  PaymentConfirmation: { id: "PaymentConfirmation", version: "1.0", category: "finance", description: "Explicit review and allocation before a prototype entry.", states: ["review", "invalid", "recorded", "error"] },
  InventoryTable: { id: "InventoryTable", version: "1.2", category: "inventory", description: "Sortable stock, reorder status and stock movements.", states: ["default", "filtered", "empty", "error"] },
  StockAlert: { id: "StockAlert", version: "1.0", category: "inventory", description: "Reorder-level warnings with product context.", states: ["alert", "healthy", "loading"] },
  InvoiceReview: { id: "InvoiceReview", version: "1.1", category: "finance", description: "Source-backed extraction review and discrepancy controls.", states: ["review", "approved", "correction", "error"] },
  PurchaseOrderDraft: { id: "PurchaseOrderDraft", version: "1.0", category: "inventory", description: "Editable, explainable purchase order draft.", states: ["draft", "saved", "empty", "error"] },
  SupplierProfile: { id: "SupplierProfile", version: "1.0", category: "commerce", description: "Supplier terms, payables and purchase activity.", states: ["default", "empty", "error"] },
  SalesChart: { id: "SalesChart", version: "1.2", category: "intelligence", description: "Sales, purchase and profit trends with accessible tooltips.", states: ["weekly", "monthly", "loading", "error"] },
  ExpenseSummary: { id: "ExpenseSummary", version: "1.0", category: "finance", description: "Categorical expense composition and totals.", states: ["default", "empty", "error"] },
  ApprovalCard: { id: "ApprovalCard", version: "1.1", category: "interaction", description: "Explicit approval and rejection with confirmation.", states: ["pending", "approved", "rejected"] },
  BusinessScopeSelector: { id: "BusinessScopeSelector", version: "1.0", category: "interaction", description: "Isolated current, selected or consolidated business scope.", states: ["current", "selected", "all"] },
  VoiceOrb: { id: "VoiceOrb", version: "1.0", category: "interaction", description: "Full-duplex voice state and interruption control.", states: ["idle", "listening", "processing", "speaking", "interrupted"] },
  VoiceWaveform: { id: "VoiceWaveform", version: "1.0", category: "interaction", description: "Visual audio activity tied to assistant state.", states: ["idle", "listening", "processing", "speaking"] },
  AgentComposer: { id: "AgentComposer", version: "1.2", category: "interaction", description: "Text, voice, camera and attachment input with safe submission.", states: ["idle", "typing", "busy", "attachment", "error"] },
};

export const registryList = Object.values(componentRegistry);
