import assert from "node:assert/strict";
import test from "node:test";
import type { DraftCart, DraftCartLine, OrderCart, OrderLine, OrderSummary } from "../src/api/orders.js";
import { classifyApiError } from "../src/api/client.js";
import {
  assessOrderEditability,
  buildOrderDiff,
  calculateEnsureMinimumPlan,
  findOrderMatches,
  getOrderPresence,
  inspectDraftConsistency,
  normalizeDraftOrderLines,
  restoreSavedSourcesForFallbackLines,
  normalizeSavedOrderLines,
  validateOrderSave,
  type LoadedOrderState,
  type LineCollectionSummary,
} from "../src/order-state.js";

const SYNTHETIC_ORDER_ID = 99004001;
const SYNTHETIC_ADDRESS_ID = 99014001;

function makeSavedLine(
  productId: string,
  displayName: string,
  quantity: number,
  unitPrice: string,
  id: number
): OrderLine {
  return {
    id,
    product_id: productId,
    quantity,
    sources: Array(quantity).fill("+NA"),
    product: {
      id: productId,
      display_name: displayName,
      price_instructions: {
        unit_price: unitPrice,
      },
    },
  };
}

function makeDraftLine(
  productId: string,
  quantity: number,
  displayName?: string,
  unitPrice?: string
): DraftCartLine {
  return {
    product_id: productId,
    quantity,
    sources: Array(quantity).fill("+NA"),
    product: displayName
      ? {
          id: productId,
          display_name: displayName,
          price_instructions: unitPrice ? { unit_price: unitPrice } : undefined,
        }
      : undefined,
  };
}

function makeSummary(subtotal: number | null, lineCount: number, totalQuantity: number): LineCollectionSummary {
  return {
    lineCount,
    totalQuantity,
    subtotal,
    subtotalText: subtotal === null ? null : `${subtotal.toFixed(2)}€`,
    subtotalKnown: subtotal !== null,
  };
}

function makeOrderSummary(productsSubtotal: string): OrderSummary {
  return {
    id: SYNTHETIC_ORDER_ID,
    order_id: SYNTHETIC_ORDER_ID,
    price: productsSubtotal,
    products_count: 4,
    status: 1,
    status_ui: "confirmed",
    changes_until: "2026-04-12T18:59:59Z",
    timezone: "Europe/Madrid",
    final_price: false,
    slot: {
      id: "slot-1",
      start: "2026-04-12T08:00:00.000Z",
      end: "2026-04-12T10:00:00.000Z",
      price: "7.21",
      cutoff_time: "2026-04-12T18:59:59Z",
      timezone: "Europe/Madrid",
      available: true,
    },
    address: {
      id: SYNTHETIC_ADDRESS_ID,
      address: "Example Street 2",
      town: "Sample City",
      postal_code: "99999",
    },
    summary: {
      products: productsSubtotal,
      slot: "7.21",
      total: subtotalToTotal(productsSubtotal, "7.21"),
    },
  };
}

function subtotalToTotal(products: string, slot: string): string {
  return (Number.parseFloat(products) + Number.parseFloat(slot)).toFixed(2);
}

function makeState(
  savedLines: ReturnType<typeof normalizeSavedOrderLines>,
  draftLines: ReturnType<typeof normalizeDraftOrderLines>,
  savedSummary: LineCollectionSummary,
  draftSummary: LineCollectionSummary,
  draftSource: LoadedOrderState["draft"]["source"] = "draft",
  orderOverrides: Partial<OrderSummary> = {}
): LoadedOrderState {
  const rawSaved: OrderCart = { id: "saved-cart", lines: [] };
  const rawDraft: DraftCart = { id: "draft-cart", lines: [] };
  const baseOrder = makeOrderSummary(savedSummary.subtotal?.toFixed(2) ?? "65.00");
  const order: OrderSummary = {
    ...baseOrder,
    ...orderOverrides,
    slot: {
      ...baseOrder.slot,
      ...(orderOverrides.slot ?? {}),
    },
    address: {
      ...baseOrder.address,
      ...(orderOverrides.address ?? {}),
    },
    summary: {
      ...baseOrder.summary,
      ...(orderOverrides.summary ?? {}),
    },
  };

  return {
    orderId: SYNTHETIC_ORDER_ID,
    order,
    saved: {
      cartId: rawSaved.id,
      raw: rawSaved,
      lines: savedLines,
      summary: savedSummary,
    },
    draft: {
      cartId: rawDraft.id,
      raw: rawDraft,
      lines: draftLines,
      summary: draftSummary,
      source: draftSource,
    },
    diff: {
      ...buildOrderDiff(savedLines, draftLines),
      delta: {
        lineCount: draftSummary.lineCount - savedSummary.lineCount,
        totalQuantity: draftSummary.totalQuantity - savedSummary.totalQuantity,
        subtotal: savedSummary.subtotal !== null && draftSummary.subtotal !== null
          ? Number.parseFloat((draftSummary.subtotal - savedSummary.subtotal).toFixed(2))
          : null,
        subtotalText: savedSummary.subtotal !== null && draftSummary.subtotal !== null
          ? `${(draftSummary.subtotal - savedSummary.subtotal).toFixed(2)}€`
          : null,
        subtotalKnown: savedSummary.subtotal !== null && draftSummary.subtotal !== null,
      },
    },
    editability: assessOrderEditability(order, new Date("2026-04-12T12:00:00Z")),
    consistency: inspectDraftConsistency({
      order,
      saved: {
        cartId: rawSaved.id,
        raw: rawSaved,
        lines: savedLines,
        summary: savedSummary,
      },
      draft: {
        cartId: rawDraft.id,
        raw: rawDraft,
        lines: draftLines,
        summary: draftSummary,
        source: draftSource,
      },
      diff: buildOrderDiff(savedLines, draftLines),
    }),
  };
}

test("normalizeDraftOrderLines reuses saved metadata when the draft line omits product details", () => {
  const saved = normalizeSavedOrderLines([
    makeSavedLine("100", "Leche Entera", 2, "1.10", 1),
  ]);
  const savedMap = new Map(saved.map((line) => [line.productId, line]));

  const draft = normalizeDraftOrderLines([
    makeDraftLine("100", 3),
  ], savedMap);

  assert.equal(draft[0].productName, "Leche Entera");
  assert.equal(draft[0].unitPriceText, "1.10€");
  assert.equal(draft[0].subtotalText, "3.30€");
});

test("buildOrderDiff classifies added, removed, quantity-changed, and unchanged lines", () => {
  const saved = normalizeSavedOrderLines([
    makeSavedLine("100", "Leche Entera", 2, "1.10", 1),
    makeSavedLine("200", "Pan", 1, "0.80", 2),
    makeSavedLine("300", "Huevos", 1, "2.00", 3),
  ]);
  const savedMap = new Map(saved.map((line) => [line.productId, line]));

  const draft = normalizeDraftOrderLines([
    makeDraftLine("100", 3, "Leche Entera", "1.10"),
    makeDraftLine("300", 1),
    makeDraftLine("400", 2, "Manzanas", "1.50"),
  ], savedMap);

  const diff = buildOrderDiff(saved, draft);

  assert.equal(diff.counts.added, 1);
  assert.equal(diff.counts.removed, 1);
  assert.equal(diff.counts.quantityChanged, 1);
  assert.equal(diff.counts.unchanged, 1);
  assert.equal(diff.added[0].productId, "400");
  assert.equal(diff.removed[0].productId, "200");
  assert.equal(diff.quantityChanged[0].productId, "100");
  assert.equal(diff.unchanged[0].productId, "300");
  assert.equal(diff.delta.lineCount, 0);
  assert.equal(diff.delta.totalQuantity, 2);
  assert.equal(diff.delta.subtotalText, "3.30€");
});

test("validateOrderSave marks the draft invalid when it drops below Mercadona's minimum", () => {
  const saved = normalizeSavedOrderLines([
    makeSavedLine("100", "Leche Entera", 10, "7.00", 1),
  ]);
  const draft = normalizeDraftOrderLines([
    makeDraftLine("100", 9, "Leche Entera", "7.00"),
  ]);
  const state = makeState(
    saved,
    draft,
    makeSummary(65, 1, 10),
    makeSummary(58.5, 1, 9),
  );

  const result = validateOrderSave(state);

  assert.equal(result.status, "invalid");
  assert.equal(result.canSave, false);
  assert.equal(result.minimumOrder.passed, false);
  assert.match(result.issues.join("\n"), /below Mercadona's 60.00€ minimum/);
});

test("validateOrderSave becomes unknown when projected subtotal cannot be computed", () => {
  const saved = normalizeSavedOrderLines([
    makeSavedLine("100", "Leche Entera", 10, "6.50", 1),
  ]);
  const draft = normalizeDraftOrderLines([
    makeDraftLine("500", 1),
  ]);
  const state = makeState(
    saved,
    draft,
    makeSummary(65, 1, 10),
    makeSummary(null, 1, 1),
    "draft"
  );

  const result = validateOrderSave(state);

  assert.equal(result.status, "unknown");
  assert.equal(result.canSave, null);
  assert.equal(result.minimumOrder.passed, null);
  assert.match(result.warnings.join("\n"), /Projected subtotal is incomplete/);
});

test("validateOrderSave becomes a no-op when no editable draft exists and there are no pending changes", () => {
  const saved = normalizeSavedOrderLines([
    makeSavedLine("100", "Leche Entera", 10, "6.50", 1),
  ]);
  const draft = normalizeDraftOrderLines([
    makeDraftLine("100", 10),
  ], new Map(saved.map((line) => [line.productId, line])));
  const state = makeState(
    saved,
    draft,
    makeSummary(65, 1, 10),
    makeSummary(65, 1, 10),
    "saved_fallback"
  );

  const result = validateOrderSave(state);

  assert.equal(result.status, "noop");
  assert.equal(result.canSave, false);
  assert.match(result.warnings.join("\n"), /No pending draft changes exist right now/);
});

test("validateOrderSave becomes invalid when fallback inspection shows changes without a real draft", () => {
  const saved = normalizeSavedOrderLines([
    makeSavedLine("100", "Leche Entera", 10, "6.50", 1),
  ]);
  const draft = normalizeDraftOrderLines([
    makeDraftLine("100", 9, "Leche Entera", "6.50"),
  ], new Map(saved.map((line) => [line.productId, line])));
  const state = makeState(
    saved,
    draft,
    makeSummary(70, 1, 10),
    makeSummary(63, 1, 9),
    "saved_fallback"
  );

  const result = validateOrderSave(state);

  assert.equal(result.status, "invalid");
  assert.equal(result.canSave, false);
  assert.match(result.issues.join("\n"), /saved-cart fallback even though the draft appears to contain changes/);
});

test("validateOrderSave becomes invalid when the order is already locked", () => {
  const saved = normalizeSavedOrderLines([
    makeSavedLine("100", "Leche Entera", 10, "6.50", 1),
  ]);
  const draft = normalizeDraftOrderLines([
    makeDraftLine("100", 10),
  ], new Map(saved.map((line) => [line.productId, line])));
  const state = makeState(
    saved,
    draft,
    makeSummary(65, 1, 10),
    makeSummary(65, 1, 10),
    "saved_fallback",
    {
      status_ui: "preparing",
      changes_until: "2026-04-12T10:59:59Z",
      slot: {
        cutoff_time: "2026-04-12T10:59:59Z",
      },
    }
  );

  const result = validateOrderSave(state);

  assert.equal(result.status, "invalid");
  assert.equal(result.canSave, false);
  assert.equal(result.editability.editable, false);
  assert.match(result.issues.join("\n"), /no longer editable/);
  assert.match(result.warnings.join("\n"), /draft mutations are blocked/);
});

test("assessOrderEditability marks orders as locked after the cutoff time", () => {
  const editability = assessOrderEditability(
    makeOrderSummary("65.00"),
    new Date("2026-04-12T19:00:00Z")
  );

  assert.equal(editability.editable, false);
  assert.equal(editability.reasonCode, "cutoff_passed");
  assert.equal(editability.source, "changes_until");
  assert.equal(editability.changesUntil, "2026-04-12T18:59:59Z");
  assert.equal(editability.cutoffPassed, true);
  assert.match(editability.message, /20:59/);
});

test("getOrderPresence reports saved-vs-draft quantities and diff status", () => {
  const saved = normalizeSavedOrderLines([
    makeSavedLine("100", "Leche Entera", 2, "1.10", 1),
  ]);
  const draft = normalizeDraftOrderLines([
    makeDraftLine("100", 3, "Leche Entera", "1.10"),
  ]);
  const state = makeState(
    saved,
    draft,
    makeSummary(2.2, 1, 2),
    makeSummary(3.3, 1, 3),
  );

  const presence = getOrderPresence(state, "100");

  assert.equal(presence.saved.present, true);
  assert.equal(presence.saved.quantity, 2);
  assert.equal(presence.draft.present, true);
  assert.equal(presence.draft.quantity, 3);
  assert.equal(presence.diffStatus, "quantity_changed");
});

test("findOrderMatches returns saved-only, draft-only, and both matches", () => {
  const saved = normalizeSavedOrderLines([
    makeSavedLine("100", "Mayonesa Hacendado", 1, "2.50", 1),
    makeSavedLine("200", "Pan Integral", 1, "0.90", 2),
  ]);
  const savedMap = new Map(saved.map((line) => [line.productId, line]));
  const draft = normalizeDraftOrderLines([
    makeDraftLine("100", 2),
    makeDraftLine("300", 1, "Salsa Mayo Sriracha", "3.00"),
  ], savedMap);
  const state = makeState(
    saved,
    draft,
    makeSummary(3.4, 2, 2),
    makeSummary(8, 2, 3),
  );

  const matches = findOrderMatches(state, "mayo");

  assert.equal(matches.length, 2);
  assert.equal(matches[0].productId, "100");
  assert.equal(matches[0].location, "both");
  assert.equal(matches[1].productId, "300");
  assert.equal(matches[1].location, "draft");
});

test("calculateEnsureMinimumPlan computes the filler quantity needed to clear the gap", () => {
  const plan = calculateEnsureMinimumPlan(58.5, 1.25);

  assert.equal(plan.feasible, true);
  assert.equal(plan.alreadySatisfied, false);
  assert.equal(plan.quantityNeeded, 2);
  assert.equal(plan.projectedSubtotalText, "61.00€");
});

test("restoreSavedSourcesForFallbackLines drops stale +NA/-NA markers when fallback quantities match the saved order", () => {
  const saved = normalizeSavedOrderLines([
    makeSavedLine("100", "Leche Entera", 2, "1.10", 1),
  ]);
  const savedByProductId = new Map(saved.map((line) => [line.productId, line]));
  const fallback = normalizeDraftOrderLines([
    {
      product_id: "100",
      quantity: 2,
      sources: ["+NA", "-NA", "+NA"],
    },
  ], savedByProductId);

  const restored = restoreSavedSourcesForFallbackLines(fallback, savedByProductId);

  assert.deepEqual(restored[0].sources, saved[0].sources);
  assert.equal(restored[0].lineId, saved[0].lineId);
});

test("inspectDraftConsistency flags empty editable drafts with saved lines as suspicious", () => {
  const saved = normalizeSavedOrderLines([
    makeSavedLine("100", "Leche Entera", 2, "1.10", 1),
  ]);
  const state = makeState(
    saved,
    [],
    makeSummary(2.2, 1, 2),
    makeSummary(0, 0, 0),
    "draft"
  );

  assert.equal(state.consistency.suspicious, true);
  assert.deepEqual(
    state.consistency.errors.map((finding) => finding.code),
    ["EMPTY_DRAFT_WITH_SAVED_LINES"]
  );
});

test("inspectDraftConsistency flags duplicate draft product ids as suspicious", () => {
  const saved = normalizeSavedOrderLines([
    makeSavedLine("100", "Leche Entera", 1, "1.10", 1),
  ]);
  const savedMap = new Map(saved.map((line) => [line.productId, line]));
  const draft = normalizeDraftOrderLines([
    makeDraftLine("100", 1),
    makeDraftLine("100", 2),
  ], savedMap);
  const state = makeState(
    saved,
    draft,
    makeSummary(1.1, 1, 1),
    makeSummary(3.3, 2, 3),
    "draft"
  );

  assert.equal(state.consistency.suspicious, true);
  assert.match(
    state.consistency.errors.map((finding) => finding.code).join(","),
    /DUPLICATE_DRAFT_PRODUCT_ID/
  );
});

test("classifyApiError maps missing draft, locked-order, and minimum-order failures into structured codes", () => {
  const missingDraft = classifyApiError(
    `/customers/uuid/orders/${SYNTHETIC_ORDER_ID}/cart/draft/`,
    404,
    "{\"detail\":\"Not found\"}"
  );
  const lockedOrder = classifyApiError(
    `/customers/uuid/orders/${SYNTHETIC_ORDER_ID}/cart/draft/`,
    403,
    "{\"detail\":\"Order is no longer editable because it is in preparing status.\"}"
  );
  const minimumOrder = classifyApiError(
    `/customers/uuid/orders/${SYNTHETIC_ORDER_ID}/cart/`,
    400,
    "{\"errors\":[{\"detail\":\"Pedido minimo 60 €\"}]}"
  );

  assert.equal(missingDraft.code, "DRAFT_NOT_FOUND");
  assert.match(missingDraft.hint ?? "", /Create or rebuild a draft/);
  assert.equal(lockedOrder.code, "ORDER_NOT_EDITABLE");
  assert.match(lockedOrder.hint ?? "", /read-only commands/);
  assert.equal(minimumOrder.code, "MINIMUM_ORDER_NOT_REACHED");
  assert.match(minimumOrder.hint ?? "", /save --dry-run/);
});
