import Table from "cli-table3";
import chalk from "chalk";
import type { ProductHit } from "../api/search.js";
import type { CartLine } from "../api/cart.js";
import type { OrderSummary } from "../api/orders.js";
import type { ShoppingListSummary, ShoppingListProduct } from "../api/lists.js";
import type { Address, DeliverySlot } from "../api/addresses.js";
import type { Checkout } from "../api/checkout.js";
import type { OrderSlotUpdateResponse } from "../order-slot.js";
import {
  type DraftConsistencyReport,
  type EnsureMinimumPlan,
  formatMoneyValue,
  parseMoney,
  type DraftCollectionState,
  type OrderEditabilityAssessment,
  type LineCollectionSummary,
  type LoadedOrderState,
  type NormalizedOrderLine,
  type OrderDiffEntry,
  type OrderFindMatchResult,
  type OrderPresenceResult,
  type OrderSaveDryRun,
} from "../order-state.js";
import type { CartSnapshot, OrderRepeatCommandResult } from "../order-repeat.js";

function resolveDisplayTimeZone(timeZone?: string | null): string {
  return timeZone ?? "Europe/Madrid";
}

function formatDateInTimeZone(
  value: Date,
  timeZone: string | null | undefined,
  options: Intl.DateTimeFormatOptions
): string {
  return value.toLocaleDateString("es-ES", {
    ...options,
    timeZone: resolveDisplayTimeZone(timeZone),
  });
}

const esTime = (d: Date, timeZone?: string | null) =>
  d.toLocaleTimeString("es-ES", {
    hour: "2-digit",
    minute: "2-digit",
    timeZone: resolveDisplayTimeZone(timeZone),
  });

export function formatSlotRange(start: Date, end: Date, timeZone?: string | null): string {
  const startDate = formatDateInTimeZone(start, timeZone, {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });
  const endDate = formatDateInTimeZone(end, timeZone, {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });

  if (startDate === endDate) {
    return `${startDate} ${esTime(start, timeZone)}-${esTime(end, timeZone)}`;
  }

  return `${startDate} ${esTime(start, timeZone)} - ${endDate} ${esTime(end, timeZone)}`;
}

function formatMaybeSlotRange(
  slot: OrderSlotUpdateResponse["slot"] | OrderSlotUpdateResponse["previousSlot"],
  fallbackTimeZone?: string | null
): string {
  if (!slot) {
    return "unknown";
  }

  return formatSlotRange(new Date(slot.start), new Date(slot.end), slot.timezone ?? fallbackTimeZone);
}

export function formatProducts(hits: ProductHit[]): string {
  const table = new Table({
    head: [
      chalk.cyan("ID"),
      chalk.cyan("Product"),
      chalk.cyan("Size"),
      chalk.cyan("Price"),
    ],
    colWidths: [8, 40, 18, 12],
    wordWrap: true,
  });

  for (const h of hits) {
    const pi = h.price_instructions;
    const size = pi ? `${pi.unit_size} ${pi.size_format}` : "";
    const price = pi ? `${pi.unit_price}€` : "N/A";
    table.push([h.id, h.display_name, size, price]);
  }

  return table.toString();
}

export function formatCart(lines: CartLine[], total: string): string {
  if (lines.length === 0) {
    return chalk.dim("Cart is empty");
  }

  const table = new Table({
    head: [
      chalk.cyan("ID"),
      chalk.cyan("Product"),
      chalk.cyan("Qty"),
      chalk.cyan("Unit"),
      chalk.cyan("Total"),
    ],
    colWidths: [8, 35, 6, 10, 10],
    wordWrap: true,
  });

  for (const l of lines) {
    const pi = l.product.price_instructions;
    const unitPrice = pi ? `${pi.unit_price}€` : "N/A";
    const totalPrice = pi
      ? `${(l.quantity * parseFloat(pi.unit_price)).toFixed(2)}€`
      : "N/A";
    table.push([
      l.product.id,
      l.product.display_name,
      String(l.quantity),
      unitPrice,
      totalPrice,
    ]);
  }

  table.push([{ colSpan: 4, content: chalk.bold("Total"), hAlign: "right" }, chalk.bold(`${total}€`)]);

  return table.toString();
}

export function formatOrders(orders: OrderSummary[]): string {
  if (orders.length === 0) {
    return chalk.dim("No orders found");
  }

  const table = new Table({
    head: [
      chalk.cyan("ID"),
      chalk.cyan("Date"),
      chalk.cyan("Items"),
      chalk.cyan("Price"),
      chalk.cyan("Status"),
    ],
  });

  for (const o of orders) {
    const date = o.slot?.start
      ? formatDateInTimeZone(new Date(o.slot.start), o.slot?.timezone ?? o.timezone, {
          day: "2-digit",
          month: "2-digit",
          year: "numeric",
        })
      : "N/A";
    table.push([
      String(o.id),
      date,
      String(o.products_count),
      `${o.price}€`,
      o.status_ui,
    ]);
  }

  return table.toString();
}

export function formatShoppingLists(lists: ShoppingListSummary[]): string {
  if (lists.length === 0) {
    return chalk.dim("No shopping lists found");
  }

  const table = new Table({
    head: [chalk.cyan("ID"), chalk.cyan("Name"), chalk.cyan("Products")],
    colWidths: [38, 30, 12],
  });

  for (const l of lists) {
    table.push([l.id, l.name, String(l.products_quantity)]);
  }

  return table.toString();
}

export function formatShoppingListProducts(products: ShoppingListProduct[]): string {
  const table = new Table({
    head: [
      chalk.cyan("ID"),
      chalk.cyan("Product"),
      chalk.cyan("Size"),
      chalk.cyan("Price"),
    ],
    colWidths: [8, 40, 18, 12],
    wordWrap: true,
  });

  for (const p of products) {
    const pi = p.price_instructions;
    const size = pi ? `${pi.unit_size}` : "";
    const price = pi ? `${pi.unit_price}€` : "N/A";
    table.push([p.id, p.display_name, size, price]);
  }

  return table.toString();
}

export function formatAddresses(addresses: Address[]): string {
  if (addresses.length === 0) {
    return chalk.dim("No addresses found");
  }

  const table = new Table({
    head: [
      chalk.cyan("ID"),
      chalk.cyan("Address"),
      chalk.cyan("Town"),
      chalk.cyan("Postal"),
    ],
  });

  for (const a of addresses) {
    const detail = a.address_detail ? ` (${a.address_detail})` : "";
    table.push([
      String(a.id),
      `${a.address}${detail}`,
      a.town,
      a.postal_code,
    ]);
  }

  return table.toString();
}

export function formatSlots(slots: DeliverySlot[]): string {
  const available = slots.filter((s) => s.available);
  if (available.length === 0) {
    return chalk.dim("No available delivery slots");
  }

  const table = new Table({
    head: [
      chalk.cyan("ID"),
      chalk.cyan("Date"),
      chalk.cyan("Time"),
      chalk.cyan("Price"),
    ],
  });

  // Group by date
  let lastDate = "";
  for (const s of available) {
    const start = new Date(s.start);
    const end = new Date(s.end);
    const date = formatDateInTimeZone(start, s.timezone, {
      weekday: "short",
      day: "2-digit",
      month: "2-digit",
    });
    const time = `${esTime(start, s.timezone)} - ${esTime(end, s.timezone)}`;

    const displayDate = date !== lastDate ? chalk.bold(date) : "";
    lastDate = date;

    table.push([s.id, displayDate, time, `${s.price}€`]);
  }

  return table.toString();
}

export function formatCheckout(co: Checkout): string {
  const lines: string[] = [];
  lines.push(chalk.bold(`Checkout #${co.id}`));
  lines.push(`  Price: ${co.price}€`);
  if (co.address) {
    lines.push(`  Address: ${co.address.address}, ${co.address.town} ${co.address.postal_code}`);
  }
  if (co.payment_method) {
    lines.push(`  Payment: **** ${co.payment_method.credit_card_number}`);
  }
  lines.push(`  Phone: ${co.customer_phone}`);
  if (co.slot) {
    lines.push(
      `  Slot: ${formatSlotRange(new Date(co.slot.start), new Date(co.slot.end), co.timezone)} (${co.slot.price}€)`
    );
  } else {
    lines.push(chalk.yellow("  Slot: Not selected"));
    lines.push(chalk.dim("  Run 'mercadona slots' to view available delivery slots"));
  }
  lines.push(chalk.bold(`\n  Total: ${co.summary.total}€`));
  return lines.join("\n");
}

function formatMaybeMoney(amount: string | null): string {
  return amount ?? "unknown";
}

function formatSignedMoney(amount: number | null): string {
  if (amount === null) {
    return "unknown";
  }

  const prefix = amount > 0 ? "+" : amount < 0 ? "-" : "";
  return `${prefix}${formatMoneyValue(Math.abs(amount))}`;
}

function describeCollectionSummary(summary: LineCollectionSummary): string {
  return `${summary.lineCount} lines, ${summary.totalQuantity} units, subtotal ${formatMaybeMoney(summary.subtotalText)}`;
}

export function formatOrderTimestamp(value: string | null | undefined, timeZone?: string | null): string | null {
  if (!value) {
    return null;
  }

  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) {
    return value;
  }

  return parsed.toLocaleString("es-ES", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: resolveDisplayTimeZone(timeZone),
  });
}

function describeEditability(editability: OrderEditabilityAssessment, timeZone?: string | null): string {
  const deadline = formatOrderTimestamp(editability.changesUntil, timeZone);

  if (editability.editable === true) {
    return deadline ? `yes (changes until ${deadline})` : "yes";
  }

  if (editability.reasonCode === "cutoff_passed") {
    return `no (changes closed at ${deadline ?? editability.changesUntil ?? "unknown time"})`;
  }

  if (editability.editable === false) {
    return `no (status ${editability.statusUi})`;
  }

  return "unknown";
}

function formatEditabilityLine(editability: OrderEditabilityAssessment, timeZone?: string | null): string {
  return `  Editable: ${describeEditability(editability, timeZone)}`;
}

function formatConsistencyReport(report: DraftConsistencyReport, details: boolean = true): string[] {
  const lines: string[] = [];

  if (report.errors.length > 0) {
    lines.push(chalk.red(`  Consistency: suspicious (${report.errors.length} issue${report.errors.length === 1 ? "" : "s"})`));
    if (details) {
      for (const issue of report.errors) {
        lines.push(`  - ${issue.message}`);
      }
    }
  } else {
    lines.push(chalk.green("  Consistency: no suspicious draft state detected"));
  }

  if (report.warnings.length > 0) {
    lines.push(chalk.yellow(`  Warnings: ${report.warnings.length}`));
    if (details) {
      for (const warning of report.warnings) {
        lines.push(`  - ${warning.message}`);
      }
    }
  }

  return lines;
}

function formatDraftSource(draft: DraftCollectionState): string {
  return draft.source === "draft"
    ? "/cart/draft/"
    : "/cart/ fallback (no editable draft returned)";
}

function formatSources(sources: string[]): string {
  return sources.length > 0 ? sources.join(" ") : "-";
}

function formatNormalizedLinesTable(lines: NormalizedOrderLine[], includeLineId: boolean): string {
  if (lines.length === 0) {
    return chalk.dim("No line items");
  }

  const head = includeLineId
    ? [
        chalk.cyan("Line"),
        chalk.cyan("Product"),
        chalk.cyan("Qty"),
        chalk.cyan("Unit"),
        chalk.cyan("Subtotal"),
        chalk.cyan("Sources"),
        chalk.cyan("Name"),
      ]
    : [
        chalk.cyan("Product"),
        chalk.cyan("Qty"),
        chalk.cyan("Unit"),
        chalk.cyan("Subtotal"),
        chalk.cyan("Sources"),
        chalk.cyan("Name"),
      ];

  const table = new Table({
    head,
    colWidths: includeLineId
      ? [8, 9, 6, 10, 11, 18, 34]
      : [9, 6, 10, 11, 18, 42],
    wordWrap: true,
  });

  for (const line of lines) {
    const row = includeLineId
      ? [
          line.lineId === null ? "-" : String(line.lineId),
          line.productId,
          String(line.quantity),
          line.unitPriceText ?? "N/A",
          line.subtotalText ?? "N/A",
          formatSources(line.sources),
          line.productName,
        ]
      : [
          line.productId,
          String(line.quantity),
          line.unitPriceText ?? "N/A",
          line.subtotalText ?? "N/A",
          formatSources(line.sources),
          line.productName,
        ];

    table.push(row);
  }

  return table.toString();
}

function formatDiffEntry(entry: OrderDiffEntry): string {
  const priceLabel = entry.unitPriceText ? ` @ ${entry.unitPriceText}` : "";

  if (entry.change === "added") {
    return `- ${entry.productId} ${entry.productName} x${entry.draftQuantity}${priceLabel}`;
  }

  if (entry.change === "removed") {
    return `- ${entry.productId} ${entry.productName} x${entry.savedQuantity}${priceLabel}`;
  }

  if (entry.change === "quantity_changed") {
    const delta = entry.deltaQuantity > 0 ? `+${entry.deltaQuantity}` : String(entry.deltaQuantity);
    return `- ${entry.productId} ${entry.productName} ${entry.savedQuantity}x -> ${entry.draftQuantity}x (${delta})${priceLabel}`;
  }

  return `- ${entry.productId} ${entry.productName} x${entry.savedQuantity}${priceLabel}`;
}

function formatDiffSection(title: string, entries: OrderDiffEntry[]): string[] {
  if (entries.length === 0) {
    return [chalk.dim(`${title}: none`)];
  }

  return [
    chalk.bold(`${title}:`),
    ...entries.map(formatDiffEntry),
  ];
}

export function formatOrderLines(state: LoadedOrderState): string {
  const lines: string[] = [
    chalk.bold(`Saved order #${state.orderId}`),
    `  Saved cart: ${state.saved.cartId}`,
    `  Summary: ${describeCollectionSummary(state.saved.summary)}`,
    formatEditabilityLine(state.editability, state.order.timezone ?? state.order.slot?.timezone),
  ];

  if (state.order.summary?.total) {
    lines.push(`  Order total: ${state.order.summary.total}€`);
  }

  if (state.order.slot) {
    lines.push(`  Delivery: ${formatSlotRange(new Date(state.order.slot.start), new Date(state.order.slot.end), state.order.slot.timezone ?? state.order.timezone)} (${state.order.slot.price}€)`);
  }

  lines.push("");
  lines.push(formatNormalizedLinesTable(state.saved.lines, true));
  return lines.join("\n");
}

export function formatOrderDraft(state: LoadedOrderState): string {
  const lines: string[] = [
    chalk.bold(`Draft state for order #${state.orderId}`),
    `  Draft cart: ${state.draft.cartId}`,
    `  Source: ${formatDraftSource(state.draft)}`,
    `  Summary: ${describeCollectionSummary(state.draft.summary)}`,
    formatEditabilityLine(state.editability, state.order.timezone ?? state.order.slot?.timezone),
  ];

  if (state.draft.fallbackError?.status != null && state.draft.fallbackError.status !== 404) {
    lines.push(chalk.yellow(`  Draft fallback reason: ${state.draft.fallbackError.message}`));
  }

  lines.push(...formatConsistencyReport(state.consistency));

  lines.push("");
  lines.push(formatNormalizedLinesTable(state.draft.lines, false));
  return lines.join("\n");
}

export function formatOrderDiff(state: LoadedOrderState): string {
  const deltaLabel = formatSignedMoney(state.diff.delta.subtotal);
  const lines: string[] = [
    chalk.bold(`Draft vs saved order #${state.orderId}`),
    `  Saved: ${describeCollectionSummary(state.saved.summary)}`,
    `  Draft: ${describeCollectionSummary(state.draft.summary)} (${formatDraftSource(state.draft)})`,
    `  Delta: ${state.diff.delta.lineCount >= 0 ? "+" : ""}${state.diff.delta.lineCount} lines, ${state.diff.delta.totalQuantity >= 0 ? "+" : ""}${state.diff.delta.totalQuantity} units, ${deltaLabel}`,
    formatEditabilityLine(state.editability, state.order.timezone ?? state.order.slot?.timezone),
  ];

  if (!state.diff.hasChanges) {
    lines.push(chalk.green("  No draft changes detected."));
  }

  lines.push(...formatConsistencyReport(state.consistency));

  lines.push("");
  lines.push(...formatDiffSection("Added", state.diff.added));
  lines.push("");
  lines.push(...formatDiffSection("Removed", state.diff.removed));
  lines.push("");
  lines.push(...formatDiffSection("Quantity Changed", state.diff.quantityChanged));
  lines.push("");
  lines.push(...formatDiffSection("Unchanged", state.diff.unchanged));

  return lines.join("\n");
}

export function formatOrderSlotUpdate(result: OrderSlotUpdateResponse): string {
  const totalText = result.summary?.total
    ? `${result.summary.total}€`
    : result.order.price
      ? `${result.order.price}€`
      : "unknown";
  const timeZone = result.order.timezone ?? result.slot?.timezone ?? result.previousSlot?.timezone ?? null;

  const lines = [
    result.noop
      ? chalk.dim(`Order #${result.orderId} already uses slot ${result.slot?.id ?? result.requestedSlotId}.`)
      : chalk.green(`Order #${result.orderId} delivery updated.`),
    `  From: ${formatMaybeSlotRange(result.previousSlot, timeZone)}`,
    `  To:   ${formatMaybeSlotRange(result.slot, timeZone)}`,
    `  Slot ID: ${result.slot?.id ?? result.requestedSlotId}`,
    `  Status: ${result.status}`,
    `  Total: ${totalText}`,
  ];

  const editableUntil = formatOrderTimestamp(result.changesUntil, timeZone);

  if (result.changesUntil) {
    lines.push(`  Editable until: ${editableUntil ?? result.changesUntil}`);
  }

  return lines.join("\n");
}

export function formatOrderSaveDryRun(result: OrderSaveDryRun): string {
  const title = result.status === "valid"
    ? chalk.green("Draft is valid for save")
    : result.status === "invalid"
      ? chalk.red("Draft would fail save validation")
      : result.status === "noop"
        ? chalk.cyan("No pending draft changes to save")
        : chalk.yellow("Draft save validation is incomplete");

  const minimumLabel = result.minimumOrder.passed === true
    ? chalk.green("PASS")
    : result.minimumOrder.passed === false
      ? chalk.red("FAIL")
      : chalk.yellow("UNKNOWN");

  const lines: string[] = [
    title,
    `  Draft source: ${result.draftSource === "draft" ? "/cart/draft/" : "/cart/ fallback"}`,
    formatEditabilityLine(result.editability),
    `  Projected products: ${result.projected.productsCount} units across ${result.projected.lineCount} lines`,
    `  Projected subtotal: ${formatMaybeMoney(result.projected.subtotalText)}`,
    `  Projected delivery fee: ${formatMaybeMoney(result.projected.deliveryFeeText)}`,
    `  Projected total: ${formatMaybeMoney(result.projected.totalText)}`,
    `  Minimum order (${result.minimumOrder.thresholdText} products): ${minimumLabel}`,
    `  Availability: ${result.availability.message}`,
  ];

  lines.push(...formatConsistencyReport(result.consistency, false));

  if (result.issues.length > 0) {
    lines.push("");
    lines.push(chalk.bold("Issues:"));
    for (const issue of result.issues) {
      lines.push(`- ${issue}`);
    }
  }

  if (result.warnings.length > 0) {
    lines.push("");
    lines.push(chalk.bold("Warnings:"));
    for (const warning of result.warnings) {
      lines.push(`- ${warning}`);
    }
  }

  return lines.join("\n");
}

export function formatDraftSummary(summary: LineCollectionSummary): string {
  return describeCollectionSummary(summary);
}

export function formatDeltaSummary(delta: {
  lineCount: number;
  totalQuantity: number;
  subtotal: number | null;
}): string {
  const subtotalText = formatSignedMoney(delta.subtotal);
  return `${delta.lineCount >= 0 ? "+" : ""}${delta.lineCount} lines, ${delta.totalQuantity >= 0 ? "+" : ""}${delta.totalQuantity} units, ${subtotalText}`;
}

export function formatCartSnapshotSummary(snapshot: CartSnapshot): string {
  return `${snapshot.lineCount} lines, ${snapshot.totalQuantity} units, total ${formatMaybeMoney(snapshot.totalText)}`;
}

export function formatRepeatPayloadSummary(payload: {
  endpointLineCount: number;
  summary: LineCollectionSummary;
}): string {
  return `${payload.endpointLineCount} repeat lines -> ${payload.summary.lineCount} merged products, ${payload.summary.totalQuantity} units, subtotal ${formatMaybeMoney(payload.summary.subtotalText)}`;
}

export function formatOrderRepeat(result: OrderRepeatCommandResult): string {
  const openOrderBefore = result.cart.before.openOrderId ?? "none";
  const openOrderAfter = result.cart.after.openOrderId ?? "none";
  const openOrderText = openOrderBefore === openOrderAfter
    ? `${openOrderAfter} (unchanged)`
    : `${openOrderBefore} -> ${openOrderAfter}`;

  const lines: string[] = [
    result.noop
      ? chalk.cyan(`Cart already matches Mercadona's repeat payload for order #${result.orderId}.`)
      : chalk.green(`Repeated order #${result.orderId} into cart.`),
    `  Repeat payload: ${formatRepeatPayloadSummary(result.repeated)}`,
  ];

  if (result.noop) {
    lines.push(`  Cart: ${formatCartSnapshotSummary(result.cart.after)}`);
  } else {
    lines.push(`  Cart before: ${formatCartSnapshotSummary(result.cart.before)}`);
    lines.push(`  Cart after: ${formatCartSnapshotSummary(result.cart.after)}`);
  }

  lines.push(`  Open order link: ${openOrderText}`);

  if (result.repeated.nextPage) {
    lines.push(chalk.yellow("  Warning: Mercadona returned a paginated repeat payload; the CLI kept the UI's first-page behavior."));
  }

  lines.push(chalk.dim("  Repeat matches the web UI: it replaces the cart only. Any merge into an open order remains a separate Mercadona flow."));
  return lines.join("\n");
}

export function formatOrderPresence(
  result: OrderPresenceResult & { editability?: OrderEditabilityAssessment }
): string {
  const name = result.productName ?? `Product ${result.productId}`;
  const status = result.diffStatus === "missing" ? "missing" : result.diffStatus;
  const lines = [
    chalk.bold(`${result.productId} ${name}`),
    `  Saved order: ${result.saved.present ? `yes (${result.saved.quantity}x)` : "no (0x)"}`,
    `  Draft: ${result.draft.present ? `yes (${result.draft.quantity}x)` : "no (0x)"} (${result.draft.source === "draft" ? "/cart/draft/" : "/cart/ fallback"})`,
    `  Diff status: ${status}`,
  ];

  if (result.editability) {
    lines.splice(1, 0, formatEditabilityLine(result.editability));
  }

  return lines.join("\n");
}

export function formatOrderMatches(
  matchText: string,
  matches: OrderFindMatchResult[],
  editability?: OrderEditabilityAssessment
): string {
  if (matches.length === 0) {
    const suffix = editability ? ` (${describeEditability(editability)})` : "";
    return chalk.dim(`No saved or draft order lines matched "${matchText}"${suffix}`);
  }

  const table = new Table({
    head: [
      chalk.cyan("Product"),
      chalk.cyan("Saved"),
      chalk.cyan("Draft"),
      chalk.cyan("Where"),
      chalk.cyan("Status"),
      chalk.cyan("Name"),
    ],
    colWidths: [9, 7, 7, 8, 18, 42],
    wordWrap: true,
  });

  for (const match of matches) {
    table.push([
      match.productId,
      match.saved.present ? `${match.saved.quantity}x` : "-",
      match.draft.present ? `${match.draft.quantity}x` : "-",
      match.location,
      match.diffStatus,
      match.productName,
    ]);
  }

  return [
    chalk.bold(`Matches for "${matchText}"`),
    editability ? formatEditabilityLine(editability) : null,
    table.toString(),
  ].filter(Boolean).join("\n\n");
}

export function formatEnsureMinimumPlan(plan: EnsureMinimumPlan): string {
  if (plan.alreadySatisfied) {
    return [
      chalk.green("Draft already satisfies the minimum order"),
      `  Current subtotal: ${formatMaybeMoney(plan.currentSubtotalText)}`,
      `  Minimum required: ${plan.thresholdText}`,
    ].join("\n");
  }

  if (!plan.feasible) {
    return [
      chalk.red("Minimum-order plan could not be calculated"),
      `  Current subtotal: ${formatMaybeMoney(plan.currentSubtotalText)}`,
      `  Gap to minimum: ${formatMaybeMoney(plan.gapText)}`,
      `  Reason: ${plan.reason ?? "unknown"}`,
    ].join("\n");
  }

  return [
    chalk.bold("Minimum-order plan"),
    `  Current subtotal: ${formatMaybeMoney(plan.currentSubtotalText)}`,
    `  Gap to minimum: ${formatMaybeMoney(plan.gapText)}`,
    `  Filler unit price: ${formatMaybeMoney(plan.unitPriceText)}`,
    `  Quantity needed: ${plan.quantityNeeded}`,
    `  Projected subtotal: ${formatMaybeMoney(plan.projectedSubtotalText)}`,
  ].join("\n");
}

export type OrderSummaryMode = "short" | "detailed" | "whatsapp";

interface SummaryModel {
  orderId: number;
  mode: OrderSummaryMode;
  sourceLabel: string;
  editability: OrderEditabilityAssessment;
  delivery: string | null;
  productsCount: number;
  lineCount: number;
  subtotalText: string | null;
  deliveryFeeText: string | null;
  totalText: string | null;
  hasDraftChanges: boolean;
  diffCounts: LoadedOrderState["diff"]["counts"];
  lines: NormalizedOrderLine[];
}

export function buildSummaryModel(state: LoadedOrderState, mode: OrderSummaryMode): SummaryModel {
  const sourceLabel = state.draft.source === "draft" ? "draft" : state.editability.editable === false ? "locked saved fallback" : "saved fallback";
  const delivery = state.order.slot
    ? formatSlotRange(new Date(state.order.slot.start), new Date(state.order.slot.end), state.order.slot.timezone ?? state.order.timezone)
    : null;
  const deliveryFeeText = state.order.summary?.slot ? `${state.order.summary.slot}€` : state.order.slot?.price ? `${state.order.slot.price}€` : null;
  const subtotalText = state.draft.summary.subtotalText;
  const subtotal = parseMoney(state.draft.summary.subtotalText);
  const deliveryFee = parseMoney(deliveryFeeText);
  const totalText = subtotal !== null && deliveryFee !== null
    ? formatMoneyValue(subtotal + deliveryFee)
    : !state.diff.hasChanges && state.order.summary?.total ? `${state.order.summary.total}€` : null;

  return {
    orderId: state.orderId,
    mode,
    sourceLabel,
    editability: state.editability,
    delivery,
    productsCount: state.draft.summary.totalQuantity,
    lineCount: state.draft.summary.lineCount,
    subtotalText,
    deliveryFeeText,
    totalText,
    hasDraftChanges: state.diff.hasChanges,
    diffCounts: state.diff.counts,
    lines: state.draft.lines,
  };
}

export function formatOrderSummary(state: LoadedOrderState, mode: OrderSummaryMode): string {
  const model = buildSummaryModel(state, mode);

  if (mode === "whatsapp") {
    const lines = [
      `Pedido #${model.orderId}`,
      model.delivery ? `Entrega: ${model.delivery}` : null,
      `Edicion: ${describeEditability(model.editability)}`,
      `Productos: ${model.productsCount} uds (${model.lineCount} líneas)`,
      `Subtotal: ${formatMaybeMoney(model.subtotalText)}`,
      `Envío: ${formatMaybeMoney(model.deliveryFeeText)}`,
      `Total: ${formatMaybeMoney(model.totalText)}`,
      model.hasDraftChanges ? `Cambios draft: +${model.diffCounts.added} / -${model.diffCounts.removed} / ~${model.diffCounts.quantityChanged}` : "Sin cambios draft",
    ].filter(Boolean);

    return lines.join("\n");
  }

  if (mode === "short") {
    return [
      chalk.bold(`Order #${model.orderId} summary (${model.sourceLabel})`),
      formatEditabilityLine(model.editability),
      `  Delivery: ${model.delivery ?? "not set"}`,
      `  Products: ${model.productsCount} units across ${model.lineCount} lines`,
      `  Subtotal: ${formatMaybeMoney(model.subtotalText)}`,
      `  Delivery fee: ${formatMaybeMoney(model.deliveryFeeText)}`,
      `  Total: ${formatMaybeMoney(model.totalText)}`,
      `  Draft changes: ${model.hasDraftChanges ? `${model.diffCounts.added} added, ${model.diffCounts.removed} removed, ${model.diffCounts.quantityChanged} changed` : "none"}`,
    ].join("\n");
  }

  const header = [
    chalk.bold(`Order #${model.orderId} detailed summary (${model.sourceLabel})`),
    formatEditabilityLine(model.editability),
    `  Delivery: ${model.delivery ?? "not set"}`,
    `  Products: ${model.productsCount} units across ${model.lineCount} lines`,
    `  Subtotal: ${formatMaybeMoney(model.subtotalText)}`,
    `  Delivery fee: ${formatMaybeMoney(model.deliveryFeeText)}`,
    `  Total: ${formatMaybeMoney(model.totalText)}`,
    `  Draft changes: ${model.hasDraftChanges ? `${model.diffCounts.added} added, ${model.diffCounts.removed} removed, ${model.diffCounts.quantityChanged} changed` : "none"}`,
    "",
    formatNormalizedLinesTable(model.lines, false),
  ];

  return header.join("\n");
}
