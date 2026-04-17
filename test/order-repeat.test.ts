import assert from "node:assert/strict";
import test from "node:test";
import type { Cart } from "../src/api/cart.js";
import type { RepeatOrderLine } from "../src/api/orders.js";
import {
  buildCartSnapshot,
  buildRepeatOrderPlan,
  cartMatchesRepeatPlan,
  mergeRepeatOrderLines,
  type OrderRepeatCommandResult,
} from "../src/order-repeat.js";
import { formatOrderRepeat } from "../src/utils/format.js";

const SYNTHETIC_REPEAT_ORDER_ID = 99002001;
const SYNTHETIC_OPEN_ORDER_ID = "99002002";

function makeRepeatLine(
  productId: string,
  displayName: string,
  quantity: number,
  unitPrice: string,
  sources: string[],
): RepeatOrderLine {
  return {
    product_id: productId,
    quantity,
    sources,
    selling_method: 0,
    product: {
      id: productId,
      display_name: displayName,
      price_instructions: {
        unit_price: unitPrice,
      },
    },
  };
}

function makeCart(lines: Array<{
  productId: string;
  displayName: string;
  quantity: number;
  unitPrice: string;
  sources: string[];
}>, total: string, openOrderId: string | null = null): Cart {
  return {
    id: "cart-1",
    version: 3,
    open_order_id: openOrderId,
    summary: { total },
    products_count: lines.reduce((sum, line) => sum + line.quantity, 0),
    lines: lines.map((line) => ({
      quantity: line.quantity,
      sources: [...line.sources],
      version: 1,
      product: {
        id: line.productId,
        slug: `${line.productId}-slug`,
        display_name: line.displayName,
        packaging: "Ud",
        thumbnail: "",
        price_instructions: {
          unit_price: line.unitPrice,
          unit_name: "ud",
          unit_size: 1,
          size_format: "ud",
          selling_method: 0,
        },
      },
    })),
  };
}

test("mergeRepeatOrderLines merges duplicate repeat products and preserves sources", () => {
  const merged = mergeRepeatOrderLines([
    makeRepeatLine("100", "Leche Entera", 1, "1.10", ["+RO"]),
    makeRepeatLine("200", "Pan", 2, "0.80", ["+RO", "+RO"]),
    makeRepeatLine("100", "Leche Entera", 3, "1.10", ["+RO", "+RO", "+RO"]),
  ]);

  assert.equal(merged.length, 2);
  assert.equal(merged[0].productId, "100");
  assert.equal(merged[0].quantity, 4);
  assert.deepEqual(merged[0].sources, ["+RO", "+RO", "+RO", "+RO"]);
  assert.equal(merged[0].subtotalText, "4.40€");
  assert.equal(merged[1].productId, "200");
  assert.equal(merged[1].quantity, 2);
});

test("cartMatchesRepeatPlan requires exact product, quantity, and source matches", () => {
  const plan = buildRepeatOrderPlan([
    makeRepeatLine("100", "Leche Entera", 2, "1.10", ["+RO", "+RO"]),
    makeRepeatLine("200", "Pan", 1, "0.80", ["+RO"]),
  ]);

  const sameCart = makeCart([
    { productId: "100", displayName: "Leche Entera", quantity: 2, unitPrice: "1.10", sources: ["+RO", "+RO"] },
    { productId: "200", displayName: "Pan", quantity: 1, unitPrice: "0.80", sources: ["+RO"] },
  ], "3.00");
  assert.equal(cartMatchesRepeatPlan(sameCart, plan), true);

  const differentSources = makeCart([
    { productId: "100", displayName: "Leche Entera", quantity: 2, unitPrice: "1.10", sources: ["+NA", "+NA"] },
    { productId: "200", displayName: "Pan", quantity: 1, unitPrice: "0.80", sources: ["+RO"] },
  ], "3.00");
  assert.equal(cartMatchesRepeatPlan(differentSources, plan), false);
});

test("formatOrderRepeat explains cart-replacement semantics and preserved open order link", () => {
  const result: OrderRepeatCommandResult = {
    orderId: SYNTHETIC_REPEAT_ORDER_ID,
    action: "repeat",
    changed: true,
    noop: false,
    semantics: {
      replacesCart: true,
      createsDraft: false,
      mergesIntoOpenOrder: false,
    },
    repeated: {
      nextPage: "/next-page/",
      endpointLineCount: 3,
      mergedLineCount: 2,
      summary: buildRepeatOrderPlan([
        makeRepeatLine("100", "Leche Entera", 2, "1.10", ["+RO", "+RO"]),
        makeRepeatLine("200", "Pan", 1, "0.80", ["+RO"]),
      ]).summary,
      lines: mergeRepeatOrderLines([
        makeRepeatLine("100", "Leche Entera", 2, "1.10", ["+RO", "+RO"]),
        makeRepeatLine("200", "Pan", 1, "0.80", ["+RO"]),
      ]),
    },
    cart: {
      replacedExistingLines: true,
      before: buildCartSnapshot(makeCart([
        { productId: "300", displayName: "Huevos", quantity: 1, unitPrice: "2.00", sources: ["+NA"] },
      ], "2.00", SYNTHETIC_OPEN_ORDER_ID)),
      after: buildCartSnapshot(makeCart([
        { productId: "100", displayName: "Leche Entera", quantity: 2, unitPrice: "1.10", sources: ["+RO", "+RO"] },
        { productId: "200", displayName: "Pan", quantity: 1, unitPrice: "0.80", sources: ["+RO"] },
      ], "3.00", SYNTHETIC_OPEN_ORDER_ID)),
      openOrderIdPreserved: true,
    },
  };

  const formatted = formatOrderRepeat(result);

  assert.match(formatted, new RegExp(`Repeated order #${SYNTHETIC_REPEAT_ORDER_ID} into cart\\.`, "i"));
  assert.match(formatted, /Repeat payload: 3 repeat lines -> 2 merged products, 3 units, subtotal 3.00€/i);
  assert.match(formatted, new RegExp(`Open order link: ${SYNTHETIC_OPEN_ORDER_ID} \\(unchanged\\)`, "i"));
  assert.match(formatted, /replaces the cart only/i);
  assert.match(formatted, /paginated repeat payload/i);
});
