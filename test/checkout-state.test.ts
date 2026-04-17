import assert from "node:assert/strict";
import test from "node:test";
import {
  interpretCheckoutConfirmResult,
  interpretCheckoutStatus,
  mergeCommandOptions,
} from "../src/checkout-state.js";

const SYNTHETIC_CHECKOUT_ID = 99000021;
const SYNTHETIC_CONFIRMED_ORDER_ID = 99000022;

test("mergeCommandOptions pulls inherited checkout-id from Commander", () => {
  const merged = mergeCommandOptions(
    { yes: true },
    { optsWithGlobals: () => ({ checkoutId: String(SYNTHETIC_CHECKOUT_ID), yes: true }) }
  );

  assert.equal(merged.checkoutId, String(SYNTHETIC_CHECKOUT_ID));
  assert.equal(merged.yes, true);
});

test("interpretCheckoutConfirmResult clears stored checkout state only after order creation", () => {
  const confirmed = interpretCheckoutConfirmResult(SYNTHETIC_CHECKOUT_ID, {
    order_id: SYNTHETIC_CONFIRMED_ORDER_ID,
  });
  assert.equal(confirmed.kind, "confirmed");
  assert.equal(confirmed.clearStoredCheckoutId, true);
  assert.equal(confirmed.keepStoredCheckoutId, false);

  const pendingAuth = interpretCheckoutConfirmResult(SYNTHETIC_CHECKOUT_ID, {
    authentication_mode: "redirection",
    authentication_uuid: "auth-uuid",
  });
  assert.equal(pendingAuth.kind, "authentication_required");
  assert.equal(pendingAuth.clearStoredCheckoutId, false);
  assert.equal(pendingAuth.keepStoredCheckoutId, true);
  assert.match(
    pendingAuth.detail ?? "",
    new RegExp(`checkout status --checkout-id ${SYNTHETIC_CHECKOUT_ID}`)
  );
});

test("interpretCheckoutStatus suggests retry when authentication failed", () => {
  const status = interpretCheckoutStatus(SYNTHETIC_CHECKOUT_ID, {
    state: "authentication_failed",
    authentication_uuid: null,
  });

  assert.match(
    status.hint ?? "",
    new RegExp(`checkout confirm --checkout-id ${SYNTHETIC_CHECKOUT_ID} --yes`)
  );
});
