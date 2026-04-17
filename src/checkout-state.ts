import type { ConfirmResult, CheckoutStatus } from "./api/checkout.js";

export interface CommandOptionsReader {
  optsWithGlobals?: () => Record<string, unknown>;
}

export function mergeCommandOptions<T extends Record<string, unknown>>(
  opts: T,
  command?: CommandOptionsReader | null
): T {
  const merged = command?.optsWithGlobals?.() ?? {};
  return {
    ...merged,
    ...opts,
  } as T;
}

export interface CheckoutConfirmInterpretation {
  kind: "confirmed" | "authentication_required" | "pending";
  clearStoredCheckoutId: boolean;
  keepStoredCheckoutId: boolean;
  message: string;
  detail?: string;
}

export function interpretCheckoutConfirmResult(
  checkoutId: number,
  result: ConfirmResult
): CheckoutConfirmInterpretation {
  if (result.order_id) {
    return {
      kind: "confirmed",
      clearStoredCheckoutId: true,
      keepStoredCheckoutId: false,
      message: `Order #${result.order_id} confirmed!`,
    };
  }

  if (result.authentication_uuid || result.authentication_mode === "redirection" || result.authentication_mode === "rest") {
    return {
      kind: "authentication_required",
      clearStoredCheckoutId: false,
      keepStoredCheckoutId: true,
      message: `Checkout #${checkoutId} requires payment authentication before the order is created.`,
      detail: result.authentication_mode === "redirection"
        ? `Complete the Mercadona payment authentication flow, then run 'mercadona checkout status --checkout-id ${checkoutId}'.`
        : `Run 'mercadona checkout status --checkout-id ${checkoutId}' to monitor the authentication result.`,
    };
  }

  return {
    kind: "pending",
    clearStoredCheckoutId: false,
    keepStoredCheckoutId: true,
    message: `Checkout #${checkoutId} confirmation was accepted, but Mercadona has not returned an order ID yet.`,
    detail: `Run 'mercadona checkout status --checkout-id ${checkoutId}' to monitor progress.`,
  };
}

export interface CheckoutStatusInterpretation {
  hint?: string;
}

export function interpretCheckoutStatus(
  checkoutId: number,
  status: CheckoutStatus
): CheckoutStatusInterpretation {
  if (status.state === "authentication_failed") {
    return {
      hint: `Run 'mercadona checkout confirm --checkout-id ${checkoutId} --yes' to request a new payment authentication attempt.`,
    };
  }

  return {};
}
