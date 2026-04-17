import type { OrderSummary } from "./api/orders.js";

export interface OrderSlotUpdateResponse {
  orderId: number;
  action: "slot";
  changed: boolean;
  noop: boolean;
  requestedSlotId: string;
  previousSlot: OrderSummary["slot"] | null;
  slot: OrderSummary["slot"] | null;
  changesUntil: string | null;
  status: string;
  summary: OrderSummary["summary"] | null;
  address: OrderSummary["address"] | null;
  order: OrderSummary;
}

export function hasRequestedOrderSlot(
  order: Pick<OrderSummary, "slot">,
  slotId: string
): boolean {
  return order.slot?.id === slotId;
}

export function buildOrderSlotUpdateResponse(
  orderId: number,
  previousOrder: Pick<OrderSummary, "slot">,
  updatedOrder: OrderSummary,
  requestedSlotId: string
): OrderSlotUpdateResponse {
  const previousSlot = previousOrder.slot ?? null;
  const nextSlot = updatedOrder.slot ?? null;
  const changed = previousSlot?.id !== nextSlot?.id;

  return {
    orderId,
    action: "slot",
    changed,
    noop: !changed && previousSlot?.id === requestedSlotId,
    requestedSlotId,
    previousSlot,
    slot: nextSlot,
    changesUntil: updatedOrder.changes_until ?? null,
    status: updatedOrder.status_ui,
    summary: updatedOrder.summary ?? null,
    address: updatedOrder.address ?? null,
    order: updatedOrder,
  };
}
