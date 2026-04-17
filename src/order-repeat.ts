import type { Cart } from "./api/cart.js";
import type { RepeatOrderLine } from "./api/orders.js";
import { formatMoneyValue, parseMoney, type LineCollectionSummary } from "./order-state.js";

interface RepeatCartLine {
  quantity: number;
  product_id: string;
  sources: string[];
}

export interface MergedRepeatOrderLine {
  productId: string;
  productName: string;
  quantity: number;
  sources: string[];
  unitPrice: number | null;
  unitPriceText: string | null;
  subtotal: number | null;
  subtotalText: string | null;
}

export interface RepeatOrderPlan {
  endpointLineCount: number;
  lines: MergedRepeatOrderLine[];
  summary: LineCollectionSummary;
  cartLines: RepeatCartLine[];
}

export interface CartSnapshot {
  cartId: string;
  version: number;
  openOrderId: string | null;
  lineCount: number;
  totalQuantity: number;
  subtotal: number | null;
  subtotalText: string | null;
  subtotalKnown: boolean;
  total: number | null;
  totalText: string | null;
}

export interface OrderRepeatCommandResult {
  orderId: number;
  action: "repeat";
  changed: boolean;
  noop: boolean;
  semantics: {
    replacesCart: true;
    createsDraft: false;
    mergesIntoOpenOrder: false;
  };
  repeated: {
    nextPage: string | null;
    endpointLineCount: number;
    mergedLineCount: number;
    summary: LineCollectionSummary;
    lines: MergedRepeatOrderLine[];
  };
  cart: {
    replacedExistingLines: boolean;
    before: CartSnapshot;
    after: CartSnapshot;
    openOrderIdPreserved: boolean;
  };
}

function roundMoney(amount: number): number {
  return Math.round(amount * 100) / 100;
}

function normalizeProductName(productId: string, displayName?: string | null): string {
  const cleanName = displayName?.trim();
  return cleanName && cleanName.length > 0 ? cleanName : `Product ${productId}`;
}

export function mergeRepeatOrderLines(lines: RepeatOrderLine[]): MergedRepeatOrderLine[] {
  const merged = new Map<string, {
    productId: string;
    productName: string;
    quantity: number;
    sources: string[];
    unitPrice: number | null;
  }>();

  for (const line of lines) {
    const productId = line.product_id;
    const existing = merged.get(productId);
    const productName = normalizeProductName(productId, line.product?.display_name);
    const unitPrice = parseMoney(line.product?.price_instructions?.unit_price);
    const sources = Array.isArray(line.sources) ? [...line.sources] : [];

    if (existing) {
      existing.quantity += line.quantity;
      existing.sources.push(...sources);
      if (existing.unitPrice === null && unitPrice !== null) {
        existing.unitPrice = unitPrice;
      }
      continue;
    }

    merged.set(productId, {
      productId,
      productName,
      quantity: line.quantity,
      sources,
      unitPrice,
    });
  }

  return Array.from(merged.values()).map((entry) => {
    const subtotal = entry.unitPrice === null ? null : roundMoney(entry.unitPrice * entry.quantity);
    return {
      productId: entry.productId,
      productName: entry.productName,
      quantity: entry.quantity,
      sources: entry.sources,
      unitPrice: entry.unitPrice,
      unitPriceText: formatMoneyValue(entry.unitPrice),
      subtotal,
      subtotalText: formatMoneyValue(subtotal),
    };
  });
}

export function summarizeMergedRepeatLines(lines: MergedRepeatOrderLine[]): LineCollectionSummary {
  const lineCount = lines.length;
  const totalQuantity = lines.reduce((sum, line) => sum + line.quantity, 0);

  if (lineCount === 0) {
    return {
      lineCount,
      totalQuantity,
      subtotal: 0,
      subtotalText: formatMoneyValue(0),
      subtotalKnown: true,
    };
  }

  if (lines.some((line) => line.subtotal === null)) {
    return {
      lineCount,
      totalQuantity,
      subtotal: null,
      subtotalText: null,
      subtotalKnown: false,
    };
  }

  const subtotal = roundMoney(lines.reduce((sum, line) => sum + (line.subtotal ?? 0), 0));
  return {
    lineCount,
    totalQuantity,
    subtotal,
    subtotalText: formatMoneyValue(subtotal),
    subtotalKnown: true,
  };
}

export function buildRepeatOrderPlan(lines: RepeatOrderLine[]): RepeatOrderPlan {
  const mergedLines = mergeRepeatOrderLines(lines);
  return {
    endpointLineCount: lines.length,
    lines: mergedLines,
    summary: summarizeMergedRepeatLines(mergedLines),
    cartLines: mergedLines.map((line) => ({
      product_id: line.productId,
      quantity: line.quantity,
      sources: [...line.sources],
    })),
  };
}

function buildCartLineMap(cart: Cart): Map<string, { quantity: number; sources: string[] }> {
  return new Map(cart.lines.map((line) => [
    line.product.id,
    {
      quantity: line.quantity,
      sources: [...line.sources],
    },
  ]));
}

function sameSources(a: string[], b: string[]): boolean {
  return a.length === b.length && a.every((value, index) => value === b[index]);
}

export function cartMatchesRepeatPlan(cart: Cart, plan: RepeatOrderPlan): boolean {
  if (cart.lines.length !== plan.cartLines.length) {
    return false;
  }

  const cartLines = buildCartLineMap(cart);
  for (const line of plan.cartLines) {
    const current = cartLines.get(line.product_id);
    if (!current) {
      return false;
    }
    if (current.quantity !== line.quantity) {
      return false;
    }
    if (!sameSources(current.sources, line.sources)) {
      return false;
    }
  }

  return true;
}

export function buildCartSnapshot(cart: Cart): CartSnapshot {
  const lineCount = cart.lines.length;
  const totalQuantity = cart.products_count;
  const subtotalKnown = cart.lines.every((line) => parseMoney(line.product.price_instructions?.unit_price) !== null);
  const subtotal = lineCount === 0
    ? 0
    : subtotalKnown
      ? roundMoney(cart.lines.reduce((sum, line) => sum + ((parseMoney(line.product.price_instructions?.unit_price) ?? 0) * line.quantity), 0))
      : null;
  const total = parseMoney(cart.summary?.total ?? null);

  return {
    cartId: cart.id,
    version: cart.version,
    openOrderId: cart.open_order_id,
    lineCount,
    totalQuantity,
    subtotal,
    subtotalText: formatMoneyValue(subtotal),
    subtotalKnown,
    total,
    totalText: total !== null ? formatMoneyValue(total) : cart.summary?.total ? `${cart.summary.total}€` : null,
  };
}
