import { apiGet, apiPost, apiPut, getContext } from "./client.js";
import { getCart } from "./cart.js";

export interface CheckoutSummary {
  products: string;
  slot: string;
  slot_bonus: string | null;
  total: string;
  volume_extra_cost: {
    threshold: number;
    total: string;
  };
}

export interface Checkout {
  id: number;
  phone_country_code: string;
  phone_national_number: string;
  customer_phone: string;
  order_id: number | null;
  slot_size: number;
  price: string;
  timezone: string;
  click_and_collect: boolean;
  slot: {
    id: string;
    start: string;
    end: string;
    price: string;
  } | null;
  payment_method: {
    id: number;
    credit_card_type: number;
    credit_card_number: string;
    default_card: boolean;
  } | null;
  address: {
    id: number;
    address: string;
    town: string;
    postal_code: string;
  } | null;
  summary: CheckoutSummary;
  requires_age_check: boolean;
}

export interface ConfirmResult {
  order_id?: number;
  status?: string;
  payload?: unknown;
  authentication_mode?: string;
  authentication_uuid?: string | null;
  exemption?: string | null;
}

export interface CheckoutStatus {
  state: string;
  authentication_uuid?: string | null;
}

export async function createCheckout(): Promise<Checkout> {
  const { customerUuid } = getContext();
  const cart = await getCart();

  if (cart.lines.length === 0) {
    throw new Error("Cart is empty. Add products before creating a checkout.");
  }

  const body = {
    cart: {
      id: cart.id,
      version: cart.version,
      lines: cart.lines.map((l) => ({
        product_id: l.product.id,
        quantity: l.quantity,
      })),
    },
  };

  return apiPost<Checkout>(`/customers/${customerUuid}/checkouts/`, body);
}

export async function getCheckout(checkoutId: number): Promise<Checkout> {
  const { customerUuid } = getContext();
  return apiGet<Checkout>(`/customers/${customerUuid}/checkouts/${checkoutId}/`);
}

export async function selectSlot(
  checkoutId: number,
  slotId: string,
  address: Checkout["address"]
): Promise<Checkout> {
  const { customerUuid } = getContext();
  return apiPut<Checkout>(
    `/customers/${customerUuid}/checkouts/${checkoutId}/delivery-info/`,
    { address, slot: { id: slotId } }
  );
}

export async function confirmCheckout(checkoutId: number): Promise<ConfirmResult> {
  const { customerUuid } = getContext();
  return apiPost<ConfirmResult>(
    `/customers/${customerUuid}/checkouts/${checkoutId}/confirm/`,
    {}
  );
}

export async function getCheckoutStatus(checkoutId: number): Promise<CheckoutStatus> {
  const { customerUuid } = getContext();
  return apiGet<CheckoutStatus>(
    `/customers/${customerUuid}/checkouts/${checkoutId}/status/`
  );
}
