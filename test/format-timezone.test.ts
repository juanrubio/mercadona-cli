import assert from "node:assert/strict";
import test from "node:test";
import type { DeliverySlot } from "../src/api/addresses.js";
import type { DraftCart, OrderCart, OrderSummary } from "../src/api/orders.js";
import type { LoadedOrderState } from "../src/order-state.js";
import {
  formatOrders,
  formatOrderSummary,
  formatSlotRange,
  formatSlots,
} from "../src/utils/format.js";

const SYNTHETIC_ORDER_ID = 99001001;
const SYNTHETIC_SLOT_ID = "slot-example-1";
const SYNTHETIC_ADDRESS_ID = 99011001;

function makeOrder(slotStart: string, slotEnd: string): OrderSummary {
  return {
    id: SYNTHETIC_ORDER_ID,
    order_id: SYNTHETIC_ORDER_ID,
    price: "63.72",
    products_count: 31,
    status: 1,
    status_ui: "confirmed",
    changes_until: "2026-04-20T17:59:59Z",
    timezone: "Europe/Madrid",
    final_price: false,
    slot: {
      id: SYNTHETIC_SLOT_ID,
      start: slotStart,
      end: slotEnd,
      price: "8.20",
      cutoff_time: "2026-04-20T17:59:59Z",
      timezone: "Europe/Madrid",
      available: true,
    },
    address: {
      id: SYNTHETIC_ADDRESS_ID,
      address: "Example Street 1",
      town: "Sampletown",
      postal_code: "99999",
    },
    summary: {
      products: "63.72",
      slot: "8.20",
      total: "71.92",
    },
  };
}

function makeState(order: OrderSummary): LoadedOrderState {
  const savedRaw: OrderCart = { id: "saved-cart", lines: [] };
  const draftRaw: DraftCart = { id: "draft-cart", lines: [] };

  return {
    orderId: order.id,
    order,
    saved: {
      cartId: savedRaw.id,
      raw: savedRaw,
      lines: [],
      summary: {
        lineCount: 16,
        totalQuantity: 31,
        subtotal: 63.72,
        subtotalText: "63.72€",
        subtotalKnown: true,
      },
    },
    draft: {
      cartId: draftRaw.id,
      raw: draftRaw,
      lines: [],
      summary: {
        lineCount: 16,
        totalQuantity: 31,
        subtotal: 63.72,
        subtotalText: "63.72€",
        subtotalKnown: true,
      },
      source: "draft",
    },
    diff: {
      added: [],
      removed: [],
      quantityChanged: [],
      unchanged: [],
      counts: {
        added: 0,
        removed: 0,
        quantityChanged: 0,
        unchanged: 0,
      },
      delta: {
        lineCount: 0,
        totalQuantity: 0,
        subtotal: 0,
        subtotalText: "0.00€",
        subtotalKnown: true,
      },
      hasChanges: false,
    },
    editability: {
      editable: true,
      reasonCode: "editable",
      message: "Order is still editable until 2026-04-20T17:59:59Z.",
      source: "changes_until",
      changesUntil: order.changes_until ?? null,
      cutoffPassed: false,
      evaluatedAt: "2026-04-14T12:00:00Z",
      statusUi: order.status_ui,
      statusCode: order.status ?? null,
    },
    consistency: {
      suspicious: false,
      errors: [],
      warnings: [],
    },
  };
}

test("formatSlotRange renders UTC slot timestamps in the supplied local timezone", () => {
  const formatted = formatSlotRange(
    new Date("2026-04-21T09:00:00Z"),
    new Date("2026-04-21T11:00:00Z"),
    "Europe/Madrid"
  );

  assert.equal(formatted, "21/04/2026 11:00-13:00");
});

test("formatSlots groups and labels slot windows in the slot timezone", () => {
  const slots: DeliverySlot[] = [
    {
      id: "late-utc-slot",
      start: "2026-04-20T23:30:00Z",
      end: "2026-04-21T01:00:00Z",
      timezone: "Europe/Madrid",
      price: "7.21",
      available: true,
      open: true,
    },
  ];

  const formatted = formatSlots(slots);

  assert.match(formatted, /late-utc-slot/);
  assert.match(formatted, /21\/04/);
  assert.match(formatted, /01:30 - 03:00/);
});

test("formatOrders uses the order slot timezone when deriving the delivery date", () => {
  const order = makeOrder("2026-04-20T23:30:00Z", "2026-04-21T01:00:00Z");
  const formatted = formatOrders([order]);

  assert.match(formatted, /21\/04\/2026/);
  assert.doesNotMatch(formatted, /20\/04\/2026/);
});

test("formatOrderSummary shows the saved delivery window in the order timezone", () => {
  const state = makeState(makeOrder("2026-04-21T09:00:00Z", "2026-04-21T11:00:00Z"));
  const formatted = formatOrderSummary(state, "short");

  assert.match(formatted, /Delivery: 21\/04\/2026 11:00-13:00/);
});
