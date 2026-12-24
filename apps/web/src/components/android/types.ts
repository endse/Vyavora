import type { ModuleId } from "@/types";

export type AndroidTab = "home" | "insights" | "approvals" | "more";
export type AndroidVoicePhase = "idle" | "listening" | "processing" | "speaking" | "interrupted";
export type AndroidDashboardMode = "priority" | "performance" | "operations";

export type AndroidSheetRequest =
  | { type: "business" }
  | { type: "notifications" }
  | { type: "customer"; customerId: string }
  | { type: "payment"; customerId: string }
  | { type: "sale" }
  | { type: "sales" }
  | { type: "sale-detail"; saleId: string }
  | { type: "expense" }
  | { type: "stock" }
  | { type: "purchase" }
  | { type: "supplier" }
  | { type: "accounting" }
  | { type: "invoice"; invoiceId: string }
  | { type: "settings" }
  | { type: "session" }
  | { type: "language" }
  | { type: "dashboard" }
  | { type: "module"; module: ModuleId };

export interface AndroidVoiceSession {
  active: boolean;
  expanded: boolean;
  phase: AndroidVoicePhase;
  muted: boolean;
  fullDuplex: boolean;
  language: string;
  transcript: string;
  response: string;
  elapsed: number;
  keepContext: boolean;
  showBackgroundCard: boolean;
}
