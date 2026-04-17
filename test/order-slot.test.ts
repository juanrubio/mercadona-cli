import assert from "node:assert/strict";
import test from "node:test";
import type { OrderSummary } from "../src/api/orders.js";
import {
  buildOrderSlotUpdateResponse,
  hasRequestedOrderSlot,
} from "../src/order-slot.js";
import { formatOrderSlotUpdate } from "../src/utils/format.js";

const SYNTHETIC_ORDER_ID = 99003001;
const SYNTHETIC_ADDRESS_ID = 99013001;

function makeOrder(slotId: string, start: string, end: string, total: string): OrderSummary {
  return {
    id: SYNTHETIC_ORDER_ID,
    order_id: SYNTHETIC_ORDER_ID,
    price: "63.72",
    products_count: 16,
    status: 1,
    status_ui: "confirmed",
    changes_until: "2026-04-16T17:59:59Z",
    timezone: "Europe/Madrid",
    final_price: false,
    slot: {
      id: slotId,
      start,
      end,
      price: "8.20",
      cutoff_time: "2026-04-16T17:59:59Z",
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
      total,
    },
  };
}

test("hasRequestedOrderSlot detects whether the saved order already uses the requested slot", () => {
  const order = makeOrder("slot-1", "2026-04-21T09:00:00Z", "2026-04-21T11:00:00Z", "71.92");

  assert.equal(hasRequestedOrderSlot(order, "slot-1"), true);
  assert.equal(hasRequestedOrderSlot(order, "slot-2"), false);
});

test("buildOrderSlotUpdateResponse captures a real slot change with local slot windows", () => {
  const previousOrder = makeOrder("slot-1", "2026-04-21T09:00:00Z", "2026-04-21T11:00:00Z", "71.92");
  const updatedOrder = makeOrder("slot-2", "2026-04-22T09:00:00Z", "2026-04-22T11:00:00Z", "71.92");

  const result = buildOrderSlotUpdateResponse(SYNTHETIC_ORDER_ID, previousOrder, updatedOrder, "slot-2");
  const formatted = formatOrderSlotUpdate(result);

  assert.equal(result.changed, true);
  assert.equal(result.noop, false);
  assert.equal(result.previousSlot?.id, "slot-1");
  assert.equal(result.slot?.id, "slot-2");
  assert.equal(result.requestedSlotId, "slot-2");
  assert.match(formatted, /delivery updated/i);
  assert.match(formatted, /21\/04\/2026 11:00-13:00/);
  assert.match(formatted, /22\/04\/2026 11:00-13:00/);
  assert.match(formatted, /Slot ID: slot-2/);
  assert.match(formatted, /Status: confirmed/);
  assert.match(formatted, /Editable until: .*19:59/);
});

test("buildOrderSlotUpdateResponse marks same-slot requests as a no-op", () => {
  const order = makeOrder("slot-1", "2026-04-21T09:00:00Z", "2026-04-21T11:00:00Z", "71.92");

  const result = buildOrderSlotUpdateResponse(SYNTHETIC_ORDER_ID, order, order, "slot-1");
  const formatted = formatOrderSlotUpdate(result);

  assert.equal(result.changed, false);
  assert.equal(result.noop, true);
  assert.match(formatted, /already uses slot slot-1/i);
  assert.match(formatted, /21\/04\/2026 11:00-13:00/);
  assert.match(formatted, /Total: 71.92€/);
});
