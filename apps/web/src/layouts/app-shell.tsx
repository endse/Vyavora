"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import {
  ArrowLeft,
  BarChart3,
  Bell,
  BookOpenText,
  Boxes,
  CheckCheck,
  ChevronDown,
  ChevronRight,
  CircleDollarSign,
  Command,
  LayoutDashboard,
  Menu,
  Mic,
  Package,
  PanelLeftClose,
  PanelLeftOpen,
  Search,
  Settings,
  ShoppingCart,
  Sparkles,
  Truck,
  UsersRound,
  WalletCards,
} from "lucide-react";
import {
  Badge,
  BusinessScopeSelector,
  Button,
  ConceptSwitcher,
  IconButton,
  Logo,
  Modal,
  ThemeToggle,
  Toasts,
} from "@/components/ui";
import { BusinessStatus } from "@/components/business-components";
import { useVyavora } from "@/components/vyavora-provider";
import { showDemo } from "@/lib/demo";
import { cn } from "@/lib/utils";
import type { ModuleId } from "@/types";

export const moduleItems: {
  id: ModuleId;
  label: string;
  icon: typeof LayoutDashboard;
  group?: string;
}[] = [
  { id: "overview", label: "Overview", icon: LayoutDashboard, group: "OS" },
  { id: "workspace", label: "Workspace", icon: Command },
  { id: "sales", label: "Sales", icon: CircleDollarSign, group: "OPERATIONS" },
  { id: "customers", label: "Customers", icon: UsersRound },
  { id: "inventory", label: "Inventory", icon: Package },
  { id: "purchases", label: "Purchases", icon: ShoppingCart },
  { id: "suppliers", label: "Suppliers", icon: Truck },
  { id: "expenses", label: "Expenses", icon: WalletCards },
  { id: "accounting", label: "Accounting", icon: BookOpenText },
  { id: "analytics", label: "Analytics", icon: BarChart3, group: "INTELLIGENCE" },
  { id: "approvals", label: "Approvals", icon: CheckCheck },
  { id: "settings", label: "Settings", icon: Settings, group: "SYSTEM" },
];

interface AppShellProps {
  children: ReactNode;
  activeModule: ModuleId;
  onModuleChange: (module: ModuleId) => void;
  onVoice?: () => void;
  navigation?: boolean;
  agentOpen?: boolean;
}

export function AppShell({
  children,
  activeModule,
  onModuleChange,
  onVoice,
  navigation = true,
}: AppShellProps) {
  const router = useRouter();
  const pathname = usePathname();
  const { session, activeBusiness, isConsolidated, visibleApprovals, pushToast } = useVyavora();
  const [collapsed, setCollapsed] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [mobileMore, setMobileMore] = useState(false);
  const [read, setRead] = useState(false);

  const currentConcept = pathname?.startsWith("/command") ? "command" : "agent";
  const pending = visibleApprovals.filter((item) => item.status === "pending").length;
  const activeItem = moduleItems.find((item) => item.id === activeModule) ?? moduleItems[0];
  const filteredModules = moduleItems.filter((item) =>
    item.label.toLowerCase().includes(search.toLowerCase())
  );

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setSearchOpen((current) => !current);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const navigate = (id: ModuleId) => {
    onModuleChange(id);
    setSearchOpen(false);
    setMobileMore(false);
    setNotificationsOpen(false);
  };

  const voice = () => {
    if (onVoice) onVoice();
    else router.push("/voice");
  };

  const sidebar = (
    <aside
      className={cn(
        "hidden h-full shrink-0 flex-col border-r border-linesoft bg-surface transition-[width] duration-300 ease-out lg:flex",
        navigation ? (collapsed ? "w-[72px]" : "w-[228px]") : "w-0 overflow-hidden border-r-0"
      )}
    >
      <div
        className={cn(
          "flex h-16 shrink-0 items-center border-b border-linesoft",
          collapsed ? "justify-center px-3" : "justify-between px-4.5"
        )}
      >
        <Link href="/" aria-label="Back to design explorations">
          <Logo compact={collapsed} />
        </Link>
        {!collapsed && (
          <IconButton
            label="Collapse navigation"
            className="h-7.5 w-7.5"
            onClick={() => setCollapsed(true)}
          >
            <PanelLeftClose size={15} />
          </IconButton>
        )}
      </div>

      {collapsed && (
        <IconButton
          label="Expand navigation"
          className="mx-auto mt-3"
          onClick={() => setCollapsed(false)}
        >
          <PanelLeftOpen size={16} />
        </IconButton>
      )}

      <nav className="no-scrollbar min-h-0 flex-1 overflow-y-auto px-3 py-4">
        {moduleItems.map((item, index) => {
          const showGroup =
            item.group && (collapsed || index === 0 || moduleItems[index - 1].group !== item.group);
          const isActive = activeModule === item.id;
          return (
            <div key={item.id}>
              {showGroup && (
                <p
                  className={cn(
                    "mb-1.5 mt-4 font-mono text-[10px] font-medium uppercase tracking-[0.14em] text-faint first:mt-0",
                    collapsed ? "text-center" : "px-3"
                  )}
                >
                  {collapsed ? "···" : item.group}
                </p>
              )}
              <button
                title={collapsed ? item.label : undefined}
                onClick={() => navigate(item.id)}
                className={cn(
                  "group relative mb-0.5 flex h-9.5 w-full items-center rounded-lg text-[13px] font-medium transition-all duration-150",
                  collapsed ? "justify-center" : "gap-3 px-3",
                  isActive
                    ? "bg-lime/[0.1] text-ink shadow-[inset_0_1px_0_rgba(255,255,255,0.04)]"
                    : "text-muted hover:bg-surface2/75 hover:text-ink"
                )}
              >
                <item.icon
                  size={16}
                  strokeWidth={isActive ? 2.1 : 1.75}
                  className={cn(
                    "shrink-0 transition-colors",
                    isActive ? "text-lime" : "text-faint group-hover:text-ink"
                  )}
                />
                {!collapsed && <span className="flex-1 truncate text-left">{item.label}</span>}
                {!collapsed && item.id === "approvals" && pending > 0 && (
                  <span className="flex h-5 min-w-5 items-center justify-center rounded-full border border-warning/25 bg-warning/12 px-1.5 font-mono text-[10.5px] font-medium tabular text-warning">
                    {pending}
                  </span>
                )}
                {isActive && (
                  <span className="absolute -left-3 h-5 w-[2.5px] rounded-r-full bg-limefill" />
                )}
              </button>
            </div>
          );
        })}
      </nav>

      <div className={cn("border-t border-linesoft p-3", collapsed && "flex justify-center")}>
        {collapsed ? (
          <button
            onClick={voice}
            title="Talk to Vyavora"
            className="focus-ring flex h-10 w-10 items-center justify-center rounded-xl bg-limefill text-limeink shadow-[0_4px_14px_color-mix(in_srgb,var(--lime)_20%,transparent)]"
          >
            <Mic size={16} />
          </button>
        ) : (
          <button
            onClick={voice}
            className="ai-surface group flex w-full items-center gap-3 rounded-xl p-3 text-left transition-all duration-200 hover:border-lime/45"
          >
            <span className="flex h-8.5 w-8.5 shrink-0 items-center justify-center rounded-lg bg-limefill text-limeink shadow-[inset_0_1px_0_rgba(255,255,255,0.4)]">
              <Mic size={15} />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-[12.5px] font-semibold text-ink">Talk to Vyavora</span>
              <span className="mt-0.5 flex items-center gap-1.5 text-[11px] text-muted">
                <span className="h-1.5 w-1.5 rounded-full bg-positive" />
                Full-duplex ready
              </span>
            </span>
            <ChevronRight
              size={14}
              className="text-faint transition-transform duration-200 group-hover:translate-x-0.5 group-hover:text-lime"
            />
          </button>
        )}
      </div>
    </aside>
  );

  return (
    <div className="flex h-dvh min-h-[600px] overflow-hidden bg-canvas text-ink">
      {sidebar}

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="relative z-40 flex h-16 shrink-0 items-center gap-2.5 border-b border-linesoft bg-surface/95 px-3 backdrop-blur-md sm:px-4 lg:px-5">
          <div className="flex items-center lg:hidden">
            <Link href="/">
              <Logo compact />
            </Link>
          </div>
          {!navigation && (
            <div className="hidden lg:block">
              <Link href="/">
                <Logo />
              </Link>
            </div>
          )}

          {navigation && (
            <button
              onClick={() => setSearchOpen(true)}
              className="hidden min-w-28 items-center gap-1.5 rounded-lg px-2 py-1 text-left transition-colors hover:bg-surface2 md:flex"
            >
              <div>
                <p className="font-mono text-[10px] font-medium uppercase tracking-[0.12em] text-faint">
                  Module
                </p>
                <p className="mt-0.5 flex items-center gap-1 text-[13px] font-semibold text-ink">
                  {activeItem.label}
                  <ChevronDown size={12} className="text-faint" />
                </p>
              </div>
            </button>
          )}

          <div className="min-w-0 flex-1 sm:flex-none">
            <div className="[&_button]:w-full sm:[&_button]:w-auto">
              <BusinessScopeSelector />
            </div>
          </div>

          <div className="hidden xl:block">
            <ConceptSwitcher current={currentConcept} compact />
          </div>

          <div className="flex-1" />

          <div className="hidden 2xl:block">
            <BusinessStatus business={activeBusiness} consolidated={isConsolidated} />
          </div>

          <button
            onClick={() => setSearchOpen(true)}
            className="os-well focus-ring hidden h-9 items-center gap-2.5 rounded-lg px-3 text-[12px] text-muted transition-colors hover:border-line hover:text-ink md:inline-flex"
          >
            <Search size={14} className="text-faint" />
            <span>Jump to…</span>
            <kbd className="os-kbd">⌘K</kbd>
          </button>

          <IconButton
            label="Search modules"
            className="md:hidden"
            onClick={() => setSearchOpen(true)}
          >
            <Search size={17} />
          </IconButton>

          <div className="relative">
            <IconButton
              label="Notifications"
              onClick={() => {
                setNotificationsOpen(!notificationsOpen);
                setProfileOpen(false);
              }}
              className="relative"
            >
              <Bell size={17} />
              {!read && pending > 0 && (
                <span className="absolute right-1.5 top-1.5 h-2 w-2 rounded-full bg-limefill ring-2 ring-surface" />
              )}
            </IconButton>

            {notificationsOpen && (
              <div className="os-elevated animate-slide-up absolute right-0 top-12 w-[min(380px,calc(100vw-24px))] rounded-xl">
                <div className="flex items-center justify-between border-b border-linesoft px-4 py-3.5">
                  <div>
                    <p className="display-type text-[13.5px] font-semibold text-ink">
                      Notifications
                    </p>
                    <p className="mt-0.5 text-[11.5px] text-muted">
                      Agent drafts & approvals in this scope
                    </p>
                  </div>
                  <button
                    onClick={() => setRead(true)}
                    className="text-[11.5px] font-medium text-lime hover:underline"
                  >
                    Mark all read
                  </button>
                </div>
                <div className="divide-y divide-linesoft">
                  {visibleApprovals.slice(0, 3).map((item) => (
                    <button
                      key={item.id}
                      onClick={() => navigate("approvals")}
                      className="flex w-full gap-3 px-4 py-3.5 text-left transition-colors hover:bg-surface2"
                    >
                      <span
                        className={cn(
                          "mt-1.5 h-2 w-2 shrink-0 rounded-full",
                          read
                            ? "bg-line"
                            : item.type.toLowerCase().includes("invoice")
                              ? "bg-warning"
                              : "bg-limefill"
                        )}
                      />
                      <span className="min-w-0 flex-1">
                        <span className="block text-[12.5px] font-medium leading-snug text-ink">
                          {item.title}
                        </span>
                        <span className="mt-1 block text-[11px] text-muted">
                          {item.requestedBy} · {item.time}
                        </span>
                      </span>
                    </button>
                  ))}
                  {visibleApprovals.length === 0 && (
                    <p className="p-6 text-center text-[12.5px] text-muted">
                      No notifications in this scope.
                    </p>
                  )}
                </div>
                <button
                  onClick={() => navigate("approvals")}
                  className="flex w-full items-center justify-center gap-1.5 border-t border-linesoft py-3 text-[12px] font-medium text-lime transition-colors hover:bg-surface2/50"
                >
                  Open approval centre
                  <ArrowLeft size={12} className="rotate-180" />
                </button>
              </div>
            )}
          </div>

          <div className="hidden sm:block">
            <ThemeToggle />
          </div>

          <div className="relative">
            <button
              onClick={() => {
                setProfileOpen(!profileOpen);
                setNotificationsOpen(false);
              }}
              className="focus-ring flex items-center gap-2 rounded-lg p-1 transition-colors hover:bg-surface2"
            >
              <span className="flex h-8 w-8 items-center justify-center rounded-lg border border-black/10 bg-[#d7c5a5] text-[11px] font-semibold text-[#282319] shadow-[inset_0_1px_0_rgba(255,255,255,0.4)]">
                {(session?.userName || "V").slice(0, 1).toUpperCase()}
              </span>
              <ChevronDown size={12} className="hidden text-faint md:block" />
            </button>

            {profileOpen && (
              <div className="os-elevated animate-slide-up absolute right-0 top-12 w-68 rounded-xl p-2">
                <div className="px-3 py-3">
                  <p className="text-[13px] font-semibold text-ink">{session?.userName || "Not signed in"}</p>
                  <p className="mt-0.5 text-[11.5px] text-muted">{session?.userEmail}</p>
                </div>
                <div className="my-1 h-px bg-linesoft" />
                <button
                  onClick={() => {
                    router.push("/");
                    setProfileOpen(false);
                  }}
                  className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2.5 text-left text-[12.5px] text-muted transition-colors hover:bg-surface2 hover:text-ink"
                >
                  <ArrowLeft size={14} />
                  Design explorations
                </button>
                <button
                  onClick={() => {
                    navigate("settings");
                    setProfileOpen(false);
                  }}
                  className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2.5 text-left text-[12.5px] text-muted transition-colors hover:bg-surface2 hover:text-ink"
                >
                  <Settings size={14} />
                  Settings & registry
                </button>
                <div className="my-1 h-px bg-linesoft" />
                <div className="flex items-center justify-between px-3 py-2">
                  <span className="text-[12px] text-muted">Appearance</span>
                  <ThemeToggle />
                </div>
              </div>
            )}
          </div>
        </header>

        <div className="relative flex min-h-0 flex-1 flex-col pb-[70px] lg:pb-0">{children}</div>
      </div>

      {/* Mobile OS Dock */}
      <nav className="fixed inset-x-0 bottom-0 z-50 flex h-[70px] items-start justify-around border-t border-line bg-surface/95 px-2 pt-2 backdrop-blur-md lg:hidden">
        {(
          [
            { id: "overview", label: "Home", icon: LayoutDashboard },
            { id: "sales", label: "Sales", icon: CircleDollarSign },
            { id: "customers", label: "Customers", icon: UsersRound },
            { id: "inventory", label: "Stock", icon: Boxes },
          ] as const
        ).map((item) => (
          <button
            key={item.id}
            onClick={() => navigate(item.id)}
            className={cn(
              "flex h-12 w-15 flex-col items-center justify-center gap-1 rounded-lg text-[10.5px] font-medium transition-colors",
              activeModule === item.id ? "text-lime" : "text-muted"
            )}
          >
            <item.icon size={19} />
            {item.label}
          </button>
        ))}

        <button
          onClick={voice}
          className="relative -top-4 flex h-12.5 w-12.5 items-center justify-center rounded-2xl bg-limefill text-limeink shadow-[inset_0_1px_0_rgba(255,255,255,0.45),0_8px_22px_rgba(0,0,0,0.34)] transition-transform active:scale-95"
          aria-label="Open Vyavora voice agent"
        >
          <Mic size={20} />
          <span className="absolute -bottom-4.5 font-mono text-[9.5px] font-medium text-lime">
            Ask AI
          </span>
        </button>

        <button
          onClick={() => setMobileMore(true)}
          className={cn(
            "flex h-12 w-15 flex-col items-center justify-center gap-1 rounded-lg text-[10.5px] font-medium",
            activeModule === "approvals" || activeModule === "settings" ? "text-lime" : "text-muted"
          )}
        >
          <Menu size={19} />
          More
        </button>
      </nav>

      {/* Command Palette / Workspace Switcher */}
      <Modal
        open={searchOpen}
        onClose={() => setSearchOpen(false)}
        title="Jump to workspace or mode"
      >
        <div className="p-4 sm:p-5">
          <label className="relative block">
            <Search size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-faint" />
            <input
              autoFocus
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search sales, customers, inventory, approvals…"
              className="os-well h-11 w-full rounded-xl pl-10 pr-4 text-[13.5px] text-ink outline-none transition-colors focus:border-lime/55"
            />
          </label>

          <div className="mt-4">
            <p className="mb-2 px-2 font-mono text-[10.5px] uppercase tracking-[0.12em] text-faint">
              Design explorations
            </p>
            <div className="mb-3 px-1">
              <ConceptSwitcher current={currentConcept} />
            </div>
          </div>

          <p className="mb-1.5 px-2 font-mono text-[10.5px] uppercase tracking-[0.12em] text-faint">
            Business modules
          </p>
          <div className="max-h-72 overflow-auto">
            {filteredModules.map((item) => (
              <button
                key={item.id}
                onClick={() => navigate(item.id)}
                className="flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left transition-colors hover:bg-surface2"
              >
                <span className="flex h-8 w-8 items-center justify-center rounded-lg border border-linesoft bg-surface2 text-muted">
                  <item.icon size={15} />
                </span>
                <span className="flex-1 text-[13px] font-medium text-ink">{item.label}</span>
                {activeModule === item.id && <Badge tone="lime">Active</Badge>}
                <ChevronRight size={14} className="text-faint" />
              </button>
            ))}
            {filteredModules.length === 0 && (
              <p className="py-8 text-center text-[13px] text-muted">
                No workspaces match “{search}”.
              </p>
            )}
          </div>
        </div>
      </Modal>

      {/* Mobile Navigation Sheet */}
      <Modal open={mobileMore} onClose={() => setMobileMore(false)} title="Vyavora OS navigation">
        <div className="p-4">
          <div className="mb-4 flex justify-center">
            <ConceptSwitcher current={currentConcept} compact />
          </div>
          <div className="grid grid-cols-2 gap-2.5">
            {moduleItems.map((item) => (
              <button
                key={item.id}
                onClick={() => navigate(item.id)}
                className={cn(
                  "flex items-center gap-3 rounded-xl border p-3.5 text-left transition-colors",
                  activeModule === item.id
                    ? "border-lime/35 bg-lime/[0.08] text-lime"
                    : "border-linesoft bg-surface2/40 text-ink"
                )}
              >
                <item.icon size={17} />
                <span className="flex-1 text-[12.5px] font-medium">{item.label}</span>
                {item.id === "approvals" && pending > 0 && <Badge tone="amber">{pending}</Badge>}
              </button>
            ))}
          </div>
        </div>
        <div className="border-t border-linesoft p-4">
          {showDemo && (
            <Link href="/" onClick={() => setMobileMore(false)}>
              <Button variant="ghost" className="w-full justify-start">
                <ArrowLeft size={14} />
                Compare design explorations
              </Button>
            </Link>
          )}
        </div>
      </Modal>

      <Toasts />
    </div>
  );
}
