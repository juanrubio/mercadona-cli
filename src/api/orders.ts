import { ApiError, apiDelete, apiGet, apiPut, apiPutVoid, getContext } from "./client.js";

export interface OrderLineProduct {
  id: string;
  display_name: string;
  price_instructions?: {
    unit_price: string;
    unit_name?: string;
    unit_size?: number | string;
    size_format?: string;
    selling_method?: number;
  };
}

export interface OrderLine {
  id: number;
  quantity: number;
  product_id: string;
  product: OrderLineProduct;
  sources: string[];
}

export interface DraftCartLine {
  id?: number;
  product_id: string;
  quantity: number;
  sources: string[];
  product?: OrderLineProduct;
}

export interface DraftCart {
  id: string;
  lines: DraftCartLine[];
}

export interface OrderCart {
  id: string;
  lines: OrderLine[];
}

export interface RepeatOrderLineProduct extends OrderLineProduct {
  [key: string]: unknown;
}

export interface RepeatOrderLine {
  product_id: string;
  quantity: number;
  product: RepeatOrderLineProduct;
  selling_method?: number;
  sources: string[];
}

export interface RepeatOrderPreview {
  next_page: string | null;
  results: RepeatOrderLine[];
}

export type DraftCartSource = "draft" | "saved_fallback";

export interface DraftCartResult {
  cart: DraftCart;
  source: DraftCartSource;
  fallbackError?: {
    status: number | null;
    message: string;
  };
}

export interface DraftCartFetchOptions {
  fallbackOnDraftError?: boolean;
}

export interface OrderSummary {
  id: number;
  order_id: number;
  price: string;
  products_count: number;
  status?: number;
  status_ui: string;
  changes_until?: string | null;
  last_edit_message?: string | null;
  timezone?: string;
  final_price?: boolean;
  slot: {
    id: string;
    start: string;
    end: string;
    price: string;
    cutoff_time?: string;
    timezone?: string;
    available?: boolean;
  };
  address: {
    id?: number;
    address: string;
    town: string;
    postal_code: string;
  };
  summary?: {
    products: string;
    slot: string;
    slot_bonus?: string | null;
    total: string;
    taxes?: string;
    tax_type?: string;
    tax_base?: string;
  };
}

interface OrdersResponse {
  next_page: string | null;
  results: OrderSummary[];
}

export async function getOrders(): Promise<OrderSummary[]> {
  const { customerUuid } = getContext();
  const data = await apiGet<OrdersResponse>(`/customers/${customerUuid}/orders/`);
  return data.results;
}

export async function getOrder(orderId: number): Promise<OrderSummary> {
  const { customerUuid } = getContext();
  return apiGet<OrderSummary>(`/customers/${customerUuid}/orders/${orderId}/`);
}

export async function getRepeatOrderPreview(orderId: number): Promise<RepeatOrderPreview> {
  const { customerUuid } = getContext();
  return apiGet<RepeatOrderPreview>(`/customers/${customerUuid}/orders/${orderId}/repeat/`);
}

export async function updateOrderDeliveryInfo(
  orderId: number,
  slotId: string,
  address: Pick<OrderSummary["address"], "id" | "address" | "town" | "postal_code">
): Promise<OrderSummary> {
  const { customerUuid } = getContext();
  return apiPut<OrderSummary>(
    `/customers/${customerUuid}/orders/${orderId}/delivery-info/`,
    { address, slot: { id: slotId } }
  );
}

export async function getOrderLines(orderId: number): Promise<OrderLine[]> {
  const { customerUuid } = getContext();
  const data = await apiGet<OrderCart>(`/customers/${customerUuid}/orders/${orderId}/cart/`);
  return data.lines;
}

export async function getOrderCart(orderId: number): Promise<OrderCart> {
  const { customerUuid } = getContext();
  return apiGet<OrderCart>(`/customers/${customerUuid}/orders/${orderId}/cart/`);
}

/** Get the current editable cart for an order: draft if it exists, else optionally fall back to the confirmed cart */
export async function getDraftCartWithSource(
  orderId: number,
  options: DraftCartFetchOptions = {}
): Promise<DraftCartResult> {
  const { customerUuid } = getContext();
  const { fallbackOnDraftError = false } = options;
  try {
    const cart = await apiGet<DraftCart>(`/customers/${customerUuid}/orders/${orderId}/cart/draft/`);
    return { cart, source: "draft" };
  } catch (error) {
    const status = error instanceof ApiError ? error.status : null;
    if (status !== 404 && !fallbackOnDraftError) {
      throw error;
    }
    if (status === null && !fallbackOnDraftError) {
      throw error;
    }

    const fallbackError = error instanceof Error
      ? {
          status,
          message: error.message,
        }
      : {
          status: null,
          message: String(error),
        };

    // No draft yet; fall back to the confirmed order cart as the starting point.
    const cart = await apiGet<DraftCart>(`/customers/${customerUuid}/orders/${orderId}/cart/`);
    return { cart, source: "saved_fallback", fallbackError };
  }
}

export async function getDraftCart(orderId: number): Promise<DraftCart> {
  return (await getDraftCartWithSource(orderId)).cart;
}

/**
 * Save (commit) the draft cart to the confirmed order.
 * Mirrors what the web app does when clicking "Guardar cambios":
 *   PUT /customers/{uuid}/orders/{id}/cart/ with {cart: {id, lines: [...]}}
 * New items (id=null in draft) are submitted without an id field.
 * Existing items must include their orderLineId from the confirmed cart.
 */
export async function saveOrderDraft(orderId: number): Promise<{ products_count: number; price: string }> {
  const { customerUuid } = getContext();

  // Fetch both confirmed cart (for line IDs) and draft (for changes)
  const [confirmedCart, draft] = await Promise.all([
    getOrderCart(orderId),
    getDraftCart(orderId),
  ]);

  // Map product_id -> orderLineId from confirmed cart
  const lineIdMap = new Map(confirmedCart.lines.map((l) => [l.product_id, l.id]));

  const lines = draft.lines.map((l) => {
    const lineId = lineIdMap.get(l.product_id);
    const entry: Record<string, unknown> = {
      quantity: l.quantity,
      product_id: l.product_id,
      sources: l.sources,
    };
    if (lineId !== undefined) {
      entry.id = lineId;
    }
    return entry;
  });

  const result = await apiPut<{ products_count: number; price: string }>(
    `/customers/${customerUuid}/orders/${orderId}/cart/`,
    { cart: { id: draft.id, lines } }
  );
  return result;
}

/** PUT to /cart/draft/ to commit order modifications. Returns void (API returns empty body). */
export async function updateDraftCart(orderId: number, draft: DraftCart): Promise<void> {
  const { customerUuid } = getContext();
  await apiPutVoid(`/customers/${customerUuid}/orders/${orderId}/cart/draft/`, {
    id: draft.id,
    lines: draft.lines.map((l) => ({
      product_id: l.product_id,
      quantity: l.quantity,
      sources: l.sources,
    })),
  });
}

export async function deleteDraftCart(orderId: number): Promise<void> {
  const { customerUuid } = getContext();
  await apiDelete(`/customers/${customerUuid}/orders/${orderId}/cart/draft/`);
}

export async function rebuildDraftFromSavedOrder(orderId: number): Promise<DraftCart> {
  const savedCart = await getOrderCart(orderId);
  const draft: DraftCart = {
    id: savedCart.id,
    lines: savedCart.lines.map((line) => ({
      product_id: line.product_id,
      quantity: line.quantity,
      sources: [...line.sources],
      product: line.product,
    })),
  };

  await updateDraftCart(orderId, draft);
  return draft;
}
