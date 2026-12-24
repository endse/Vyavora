import type { Activity, Approval, Business, Customer, Invoice, InvoiceAttachment, Product, SaleRecord } from "@/types";

export const businesses: Business[] = [
  { id: "sharma", name: "Sharma General Store", shortName: "Sharma", kind: "Retail · Kirana", location: "Karol Bagh, Delhi", owner: "Arjun Sharma", gstin: "07AAACS1234A1Z5", monthlySales: 482650, salesDelta: 12.4, profit: 86420, profitMargin: 17.9, receivables: 128400, payables: 64200, lowStock: 6, pendingApprovals: 3, cash: 214800 },
  { id: "northstar", name: "Northstar Wholesale", shortName: "Northstar", kind: "Wholesale · FMCG", location: "Okhla, Delhi", owner: "Arjun Sharma", gstin: "07AAACN9821B1Z2", monthlySales: 1284500, salesDelta: 8.7, profit: 218900, profitMargin: 17.0, receivables: 342800, payables: 186500, lowStock: 4, pendingApprovals: 2, cash: 586200 },
  { id: "city", name: "City Retail Traders", shortName: "City Retail", kind: "Retail · General trade", location: "Lajpat Nagar, Delhi", owner: "Arjun Sharma", gstin: "07AAACC4410C1Z8", monthlySales: 736200, salesDelta: -2.1, profit: 124800, profitMargin: 16.9, receivables: 196500, payables: 92300, lowStock: 8, pendingApprovals: 1, cash: 318600 },
];

const ledger = (balance: number) => [
  { id: "l1", date: "18 Jun 2026", description: "Sales invoice · INV-1048", type: "invoice" as const, debit: balance + 2500, credit: 0, balance: balance + 2500, reference: "INV-1048" },
  { id: "l2", date: "12 Jun 2026", description: "Payment received · UPI", type: "payment" as const, debit: 0, credit: 5000, balance, reference: "UPI-88291" },
  { id: "l3", date: "02 Jun 2026", description: "Sales invoice · INV-1021", type: "invoice" as const, debit: 8000, credit: 0, balance: balance + 5000, reference: "INV-1021" },
  { id: "l4", date: "28 May 2026", description: "Payment received · Cash", type: "payment" as const, debit: 0, credit: 3000, balance: balance - 3000, reference: "RCPT-442" },
];

export const initialCustomers: Customer[] = [
  { id: "ramesh", code: "CUST-1001", businessId: "sharma", name: "Ramesh Kumar", initials: "RK", phone: "+91 98110 42318", email: "ramesh.kumar@example.in", gstin: "07BNZPK2318F1Z6", outstanding: 12500, overdue: 4200, dueDate: "12 Jun 2026", lastPayment: "12 Jun 2026", creditLimit: 25000, since: "Mar 2021", purchases: [{ id: "INV-1048", date: "18 Jun 2026", items: 8, amount: 12500, status: "Unpaid" }, { id: "INV-1021", date: "02 Jun 2026", items: 5, amount: 8000, status: "Part paid" }, { id: "INV-0984", date: "21 May 2026", items: 11, amount: 6400, status: "Paid" }], ledger: ledger(12500) },
  { id: "sunita", code: "CUST-1002", businessId: "sharma", name: "Sunita Devi", initials: "SD", phone: "+91 98992 11084", email: "sunita@example.in", outstanding: 4800, overdue: 0, dueDate: "28 Jun 2026", lastPayment: "20 Jun 2026", creditLimit: 15000, since: "Aug 2022", purchases: [{ id: "INV-1051", date: "20 Jun 2026", items: 4, amount: 4800, status: "Unpaid" }], ledger: ledger(4800) },
  { id: "gupta", code: "CUST-1003", businessId: "sharma", name: "Gupta & Sons", initials: "GS", phone: "+91 98104 77201", email: "accounts@guptaandsons.in", gstin: "07AAAFG9910K1Z3", outstanding: 28600, overdue: 12600, dueDate: "04 Jun 2026", lastPayment: "28 May 2026", creditLimit: 40000, since: "Jan 2019", purchases: [{ id: "INV-1039", date: "15 Jun 2026", items: 16, amount: 28600, status: "Overdue" }, { id: "INV-0992", date: "28 May 2026", items: 9, amount: 14200, status: "Paid" }], ledger: ledger(28600) },
  { id: "asha", code: "CUST-1004", businessId: "sharma", name: "Asha Enterprises", initials: "AE", phone: "+91 98681 30492", email: "asha.enterprises@example.in", outstanding: 7600, overdue: 7600, dueDate: "09 Jun 2026", lastPayment: "02 Jun 2026", creditLimit: 20000, since: "Nov 2020", purchases: [{ id: "INV-1044", date: "16 Jun 2026", items: 7, amount: 7600, status: "Overdue" }], ledger: ledger(7600) },
  { id: "mehta", code: "CUST-1005", businessId: "sharma", name: "Mehta Provision Store", initials: "MP", phone: "+91 98107 66520", email: "mehta.store@example.in", outstanding: 16300, overdue: 0, dueDate: "30 Jun 2026", lastPayment: "18 Jun 2026", creditLimit: 30000, since: "Feb 2023", purchases: [{ id: "INV-1055", date: "19 Jun 2026", items: 12, amount: 16300, status: "Unpaid" }], ledger: ledger(16300) },
  { id: "verma", code: "CUST-2001", businessId: "northstar", name: "Verma Distributors", initials: "VD", phone: "+91 98991 22840", email: "verma.dist@example.in", outstanding: 84200, overdue: 22000, dueDate: "08 Jun 2026", lastPayment: "01 Jun 2026", creditLimit: 100000, since: "Jun 2018", purchases: [{ id: "NS-2201", date: "17 Jun 2026", items: 32, amount: 84200, status: "Part paid" }], ledger: ledger(84200) },
  { id: "khan", code: "CUST-2002", businessId: "northstar", name: "Khan Trading Co.", initials: "KT", phone: "+91 98103 90127", email: "khan.trading@example.in", outstanding: 56900, overdue: 0, dueDate: "02 Jul 2026", lastPayment: "19 Jun 2026", creditLimit: 90000, since: "Oct 2020", purchases: [{ id: "NS-2208", date: "19 Jun 2026", items: 24, amount: 56900, status: "Unpaid" }], ledger: ledger(56900) },
  { id: "shah", code: "CUST-3001", businessId: "city", name: "Shah Retail Mart", initials: "SR", phone: "+91 98118 55302", email: "shah.mart@example.in", outstanding: 32400, overdue: 9400, dueDate: "10 Jun 2026", lastPayment: "30 May 2026", creditLimit: 50000, since: "Apr 2021", purchases: [{ id: "CT-881", date: "16 Jun 2026", items: 18, amount: 32400, status: "Overdue" }], ledger: ledger(32400) },
];

export const products: Product[] = [
  { id: "p1", businessId: "sharma", name: "Aashirvaad Atta", sku: "FMCG-ATT-010", category: "Staples", stock: 8, unit: "10 kg bags", reorderAt: 20, purchaseRate: 425, saleRate: 495, supplier: "Krishna Trading Co.", updated: "Today, 10:42" },
  { id: "p2", businessId: "sharma", name: "Tata Salt", sku: "FMCG-SLT-001", category: "Staples", stock: 42, unit: "1 kg packets", reorderAt: 30, purchaseRate: 24, saleRate: 28, supplier: "North Star FMCG", updated: "Today, 09:18" },
  { id: "p3", businessId: "sharma", name: "Fortune Sunflower Oil", sku: "FMCG-OIL-015", category: "Edible oil", stock: 14, unit: "1 L pouches", reorderAt: 24, purchaseRate: 122, saleRate: 139, supplier: "Krishna Trading Co.", updated: "Yesterday" },
  { id: "p4", businessId: "sharma", name: "Amul Taaza Milk", sku: "DRY-MLK-500", category: "Dairy", stock: 64, unit: "500 ml packets", reorderAt: 40, purchaseRate: 26, saleRate: 28, supplier: "Delhi Dairy Suppliers", updated: "Today, 08:05" },
  { id: "p5", businessId: "sharma", name: "India Gate Basmati Rice", sku: "FMCG-RCE-005", category: "Staples", stock: 18, unit: "5 kg bags", reorderAt: 15, purchaseRate: 510, saleRate: 575, supplier: "Punjab Grain House", updated: "18 Jun 2026" },
  { id: "p6", businessId: "sharma", name: "Parle-G Gold", sku: "FMCG-BSC-120", category: "Biscuits", stock: 120, unit: "Packs", reorderAt: 48, purchaseRate: 42, saleRate: 50, supplier: "North Star FMCG", updated: "18 Jun 2026" },
  { id: "p7", businessId: "sharma", name: "Surf Excel Easy Wash", sku: "HPC-SRF-001", category: "Home care", stock: 6, unit: "1 kg packs", reorderAt: 18, purchaseRate: 112, saleRate: 130, supplier: "Krishna Trading Co.", updated: "17 Jun 2026" },
  { id: "p8", businessId: "sharma", name: "Colgate Strong Teeth", sku: "HPC-CLG-100", category: "Personal care", stock: 36, unit: "100 g tubes", reorderAt: 20, purchaseRate: 82, saleRate: 95, supplier: "North Star FMCG", updated: "17 Jun 2026" },
  { id: "p9", businessId: "northstar", name: "Aashirvaad Atta", sku: "NS-ATT-010", category: "Staples", stock: 180, unit: "10 kg bags", reorderAt: 100, purchaseRate: 418, saleRate: 470, supplier: "Krishna Trading Co.", updated: "Today, 11:20" },
  { id: "p10", businessId: "northstar", name: "Fortune Sunflower Oil", sku: "NS-OIL-015", category: "Edible oil", stock: 32, unit: "1 L pouches", reorderAt: 80, purchaseRate: 119, saleRate: 134, supplier: "Krishna Trading Co.", updated: "Today, 09:40" },
  { id: "p11", businessId: "city", name: "Tata Salt", sku: "CT-SLT-001", category: "Staples", stock: 12, unit: "1 kg packets", reorderAt: 25, purchaseRate: 24, saleRate: 28, supplier: "North Star FMCG", updated: "Today, 10:02" },
];

export const initialSales: SaleRecord[] = initialCustomers
  .flatMap((customer) =>
    customer.purchases.map((purchase, purchaseIndex) => {
      const id = `sale-${purchase.id.toLowerCase()}`;
      const status: SaleRecord["status"] =
        purchase.status === "Paid"
          ? "paid"
          : purchase.status === "Part paid"
            ? "part-paid"
            : purchase.status === "Overdue"
              ? "overdue"
              : "unpaid";
      const attachments: SaleRecord["attachments"] = [];
      if (customer.id === "ramesh" && purchase.id === "INV-1048") {
        attachments.push(
          {
            id: `${id}-bill-photo`,
            name: "counter-sale-bill.jpg",
            kind: "image",
            mimeType: "image/jpeg",
            sizeLabel: "1.4 MB",
            addedAt: purchase.date,
            src: "/bills/counter-sale-bill.jpg",
            local: false,
          },
          {
            id: `${id}-handwritten-photo`,
            name: "handwritten-sale-bill.jpg",
            kind: "image",
            mimeType: "image/jpeg",
            sizeLabel: "980 KB",
            addedAt: purchase.date,
            src: "/bills/handwritten-sale-bill.jpg",
            local: false,
          }
        );
      }
      if (purchaseIndex === 0 && customer.id === "sunita") {
        attachments.push({
          id: `${id}-bill-photo`,
          name: "counter-sale-bill.jpg",
          kind: "image",
          mimeType: "image/jpeg",
          sizeLabel: "1.4 MB",
          addedAt: purchase.date,
          src: "/bills/counter-sale-bill.jpg",
          local: false,
        });
      }
      return {
        id,
        number: purchase.id,
        businessId: customer.businessId,
        customer: {
          id: customer.id,
          code: customer.code ?? customer.id.toUpperCase(),
          businessId: customer.businessId,
          name: customer.name,
          phone: customer.phone,
        },
        items: [
          {
            id: `${id}-summary`,
            productId: `summary-${purchase.id}`,
            businessId: customer.businessId,
            sku: `SUMMARY-${purchase.id}`,
            productName: `Assorted grocery items · ${purchase.items} lines`,
            quantity: 1,
            unit: "summarized sale",
            rate: purchase.amount,
            amount: purchase.amount,
          },
        ],
        total: purchase.amount,
        description: `Summarized from ${customer.name}’s fictional purchase history. Original item-level detail is not available for this legacy record.`,
        attachments,
        status,
        createdAt: purchase.date,
        updatedAt: purchase.date,
      };
    })
  );

const attachment = (
  invoiceId: string,
  id: string,
  name: string,
  kind: InvoiceAttachment["kind"],
  sizeLabel: string,
  src?: string,
  preview?: InvoiceAttachment["preview"],
  addedAt = "20 Jun 2026"
): InvoiceAttachment => ({
  id,
  invoiceId,
  name,
  kind,
  mimeType: kind === "image" ? "image/jpeg" : kind === "pdf" ? "application/pdf" : "application/octet-stream",
  sizeLabel,
  addedAt,
  src,
  preview,
  local: false,
});

export const invoices: Invoice[] = [
  {
    id: "inv-krishna-88",
    businessId: "sharma",
    number: "KTC/26-27/0884",
    supplier: "Krishna Trading Co.",
    date: "20 Jun 2026",
    dueDate: "20 Jul 2026",
    items: [
      { name: "Aashirvaad Atta · 10 kg", quantity: 20, unit: "bags", rate: 438, expectedRate: 425, amount: 8760 },
      { name: "Fortune Sunflower Oil · 1 L", quantity: 48, unit: "pouches", rate: 122, expectedRate: 122, amount: 5856 },
      { name: "Surf Excel Easy Wash · 1 kg", quantity: 24, unit: "packs", rate: 112, expectedRate: 112, amount: 2688 },
    ],
    subtotal: 17304,
    tax: 1038,
    total: 18342,
    status: "review",
    attachments: [
      attachment("inv-krishna-88", "ktc-88-bill-photo", "KTC-0884-bill-photo.jpg", "image", "1.8 MB", "/bills/krishna-tax-invoice.jpg"),
      attachment("inv-krishna-88", "ktc-88-pod", "KTC-0884-delivery-challan.jpg", "image", "1.2 MB", "/bills/delivery-challan.jpg"),
      attachment("inv-krishna-88", "ktc-88-source-pdf", "KTC-0884-source.pdf", "pdf", "246 KB", undefined, "invoice"),
    ],
  },
  {
    id: "inv-krishna-79",
    businessId: "sharma",
    number: "KTC/26-27/0879",
    supplier: "Krishna Trading Co.",
    date: "12 Jun 2026",
    dueDate: "12 Jul 2026",
    items: [
      { name: "Aashirvaad Atta · 10 kg", quantity: 30, unit: "bags", rate: 415, expectedRate: 425, amount: 12450 },
      { name: "Fortune Sunflower Oil · 1 L", quantity: 65, unit: "pouches", rate: 125, expectedRate: 122, amount: 8125 },
      { name: "Surf Excel Easy Wash · 1 kg", quantity: 20, unit: "packs", rate: 112, expectedRate: 112, amount: 2240 },
    ],
    subtotal: 22815,
    tax: 1385,
    total: 24200,
    status: "approved",
    attachments: [
      attachment("inv-krishna-79", "ktc-79-bill-photo", "KTC-0879-bill-photo.jpg", "image", "1.7 MB", "/bills/krishna-tax-invoice.jpg", undefined, "12 Jun 2026"),
      attachment("inv-krishna-79", "ktc-79-receipt", "KTC-0879-payment-receipt.jpg", "image", "684 KB", "/bills/payment-receipt.jpg", undefined, "14 Jun 2026"),
      attachment("inv-krishna-79", "ktc-79-source-pdf", "KTC-0879-source.pdf", "pdf", "238 KB", undefined, "invoice", "12 Jun 2026"),
    ],
  },
  {
    id: "inv-krishna-41",
    businessId: "sharma",
    number: "KTC/26-27/0841",
    supplier: "Krishna Trading Co.",
    date: "28 May 2026",
    dueDate: "27 Jun 2026",
    items: [
      { name: "Tata Salt · 1 kg", quantity: 150, unit: "packets", rate: 24, expectedRate: 24, amount: 3600 },
      { name: "Parle-G Gold · 120 pack", quantity: 120, unit: "packs", rate: 42, expectedRate: 42, amount: 5040 },
      { name: "India Gate Basmati Rice · 5 kg", quantity: 16, unit: "bags", rate: 510, expectedRate: 510, amount: 8160 },
    ],
    subtotal: 16800,
    tax: 1800,
    total: 18600,
    status: "approved",
    attachments: [
      attachment("inv-krishna-41", "ktc-41-source-pdf", "KTC-0841-source.pdf", "pdf", "222 KB", undefined, "invoice", "28 May 2026"),
      attachment("inv-krishna-41", "ktc-41-pod", "KTC-0841-delivery-challan.jpg", "image", "1.1 MB", "/bills/delivery-challan.jpg", undefined, "28 May 2026"),
    ],
  },
  {
    id: "inv-northstar-2210",
    businessId: "sharma",
    number: "NSF/26-27/2210",
    supplier: "North Star FMCG",
    date: "19 Jun 2026",
    dueDate: "03 Jul 2026",
    items: [
      { name: "Tata Salt · 1 kg", quantity: 200, unit: "packets", rate: 24, expectedRate: 24, amount: 4800 },
      { name: "Colgate Strong Teeth · 100 g", quantity: 120, unit: "tubes", rate: 82, expectedRate: 82, amount: 9840 },
      { name: "Parle-G Gold · 120 pack", quantity: 200, unit: "packs", rate: 43.8, expectedRate: 42, amount: 8760 },
    ],
    subtotal: 23400,
    tax: 1400,
    total: 24800,
    status: "review",
    attachments: [
      attachment("inv-northstar-2210", "nsf-2210-photo", "NSF-2210-bill-photo.jpg", "image", "1.5 MB", "/bills/krishna-tax-invoice.jpg", undefined, "19 Jun 2026"),
      attachment("inv-northstar-2210", "nsf-2210-source-pdf", "NSF-2210-source.pdf", "pdf", "201 KB", undefined, "invoice", "19 Jun 2026"),
      attachment("inv-northstar-2210", "nsf-2210-receipt", "NSF-2210-advance-receipt.jpg", "image", "620 KB", "/bills/payment-receipt.jpg", undefined, "19 Jun 2026"),
    ],
  },
  {
    id: "inv-punjab-0118",
    businessId: "sharma",
    number: "PGH/26-27/0118",
    supplier: "Punjab Grain House",
    date: "18 Jun 2026",
    dueDate: "18 Jul 2026",
    items: [
      { name: "India Gate Basmati Rice · 5 kg", quantity: 40, unit: "bags", rate: 510, expectedRate: 510, amount: 20400 },
      { name: "Aashirvaad Atta · 10 kg", quantity: 24, unit: "bags", rate: 425, expectedRate: 425, amount: 10200 },
    ],
    subtotal: 30600,
    tax: 1800,
    total: 32400,
    status: "approved",
    attachments: [
      attachment("inv-punjab-0118", "pgh-118-source-pdf", "PGH-0118-source.pdf", "pdf", "188 KB", undefined, "invoice", "18 Jun 2026"),
      attachment("inv-punjab-0118", "pgh-118-delivery", "PGH-0118-delivery-note.jpg", "image", "940 KB", "/bills/delivery-challan.jpg", undefined, "18 Jun 2026"),
    ],
  },
];

export const invoice: Invoice = invoices[0];

export const initialApprovals: Approval[] = [
  { id: "a1", businessId: "sharma", type: "Purchase invoice", title: "Review invoice KTC/26-27/0884", entity: "Krishna Trading Co.", amount: 18342, requestedBy: "Vyavora Purchase Agent", time: "8 min ago", detail: "One rate differs from the agreed purchase rate. Three bill files are attached for comparison.", status: "pending", invoiceId: "inv-krishna-88" },
  { id: "a2", businessId: "sharma", type: "Payment draft", title: "Supplier payment to North Star FMCG", entity: "North Star FMCG", amount: 24800, requestedBy: "Vyavora Accounting Agent", time: "42 min ago", detail: "Prepared against two due purchase invoices. No payment has been initiated.", status: "pending" },
  { id: "a3", businessId: "sharma", type: "Stock adjustment", title: "Adjust damaged stock · Amul Taaza", entity: "12 × 500 ml packets", amount: 312, requestedBy: "Inventory Agent", time: "2 hr ago", detail: "Damaged units reported during cycle count. Confirmation required.", status: "pending" },
  { id: "a4", businessId: "northstar", type: "Purchase order", title: "Restock Aashirvaad Atta", entity: "Krishna Trading Co.", amount: 83600, requestedBy: "Procurement Draft", time: "1 hr ago", detail: "Suggested order based on current stock and sales velocity.", status: "pending" },
  { id: "a5", businessId: "city", type: "Expense", title: "Shop maintenance expense", entity: "City Retail Traders", amount: 4200, requestedBy: "Arjun Sharma", time: "Yesterday", detail: "Receipt attached. Awaiting expense category confirmation.", status: "pending" },
];

export const salesTrend = [
  { label: "14 Jun", sales: 42000, purchases: 25000, profit: 7200 },
  { label: "15 Jun", sales: 51000, purchases: 31000, profit: 9100 },
  { label: "16 Jun", sales: 46000, purchases: 22000, profit: 8400 },
  { label: "17 Jun", sales: 68000, purchases: 38000, profit: 12600 },
  { label: "18 Jun", sales: 59000, purchases: 29000, profit: 10800 },
  { label: "19 Jun", sales: 74000, purchases: 41000, profit: 13900 },
  { label: "20 Jun", sales: 82500, purchases: 36000, profit: 15200 },
];

export const monthlyTrend = [
  { label: "Jan", sales: 310000, purchases: 208000, profit: 52000 }, { label: "Feb", sales: 348000, purchases: 226000, profit: 61000 },
  { label: "Mar", sales: 392000, purchases: 249000, profit: 69000 }, { label: "Apr", sales: 376000, purchases: 238000, profit: 64000 },
  { label: "May", sales: 428000, purchases: 266000, profit: 78000 }, { label: "Jun", sales: 482650, purchases: 301000, profit: 86420 },
];

export const defaultActivities: Activity[] = [
  { id: "ac1", title: "Understanding your request", detail: "Identified customers, invoices and outstanding balances", status: "done", time: "0.4s" },
  { id: "ac2", title: "Queried customer ledger", detail: "Sharma General Store · 5 customer accounts inspected", status: "done", time: "1.2s" },
  { id: "ac3", title: "Composed receivables workspace", detail: "CustomerLedger + outstanding summary + overdue filters", status: "active", time: "Now" },
];

export const expenseData = [
  { name: "Purchases", value: 301000, color: "#A3E635" },
  { name: "Rent & utilities", value: 42000, color: "#60A5FA" },
  { name: "Salaries", value: 68000, color: "#FBBF24" },
  { name: "Transport", value: 18500, color: "#F87171" },
  { name: "Other", value: 14500, color: "#9CA3AF" },
];
