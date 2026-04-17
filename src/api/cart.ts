import { apiGet, apiPut, getContext } from "./client.js";

// Cart GET response types
export interface CartProduct {
  id: string;
  slug: string;
  display_name: string;
  packaging: string;
  thumbnail: string;
  price_instructions?: {
    unit_price: string;
    unit_name: string;
    unit_size: number;
    size_format: string;
    selling_method: number;
  };
}

export interface CartLine {
  quantity: number;
  sources: string[];
  version: number;
  product: CartProduct;
}

export interface Cart {
  id: string;
  version: number;
  lines: CartLine[];
  open_order_id: string | null;
  summary: { total: string };
  products_count: number;
}

// Cart PUT body types
export interface CartPutLine {
  quantity: number;
  product_id: string;
  sources: string[];
}

interface CartPutBody {
  id: string;
  version: number;
  lines: CartPutLine[];
}

export async function getCart(): Promise<Cart> {
  const { customerUuid } = getContext();
  return apiGet<Cart>(`/customers/${customerUuid}/cart/`);
}

export async function updateCart(cartData: CartPutBody): Promise<Cart> {
  const { customerUuid } = getContext();
  return apiPut<Cart>(`/customers/${customerUuid}/cart/`, cartData);
}

export async function addToCart(productId: string, qty: number = 1): Promise<Cart> {
  const cart = await getCart();

  const existingLine = cart.lines.find((l) => l.product.id === productId);
  const currentQty = existingLine ? existingLine.quantity : 0;
  const currentSources = existingLine ? [...existingLine.sources] : [];

  const newQty = currentQty + qty;
  for (let i = 0; i < qty; i++) {
    currentSources.push("+NA");
  }

  // Build full lines array with all existing products
  const lines: CartPutLine[] = cart.lines
    .filter((l) => l.product.id !== productId)
    .map((l) => ({
      quantity: l.quantity,
      product_id: l.product.id,
      sources: l.sources,
    }));

  lines.push({
    quantity: newQty,
    product_id: productId,
    sources: currentSources,
  });

  return updateCart({ id: cart.id, version: cart.version, lines });
}

export async function removeFromCart(productId: string, qty?: number): Promise<Cart> {
  const cart = await getCart();

  const existingLine = cart.lines.find((l) => l.product.id === productId);
  if (!existingLine) {
    throw new Error(`Product ${productId} not found in cart`);
  }

  const removeQty = qty ?? existingLine.quantity;
  const newQty = existingLine.quantity - removeQty;

  const lines: CartPutLine[] = cart.lines
    .filter((l) => l.product.id !== productId)
    .map((l) => ({
      quantity: l.quantity,
      product_id: l.product.id,
      sources: l.sources,
    }));

  if (newQty > 0) {
    const sources = [...existingLine.sources];
    for (let i = 0; i < removeQty; i++) {
      sources.push("-NA");
    }
    lines.push({
      quantity: newQty,
      product_id: productId,
      sources,
    });
  }

  return updateCart({ id: cart.id, version: cart.version, lines });
}

export async function clearCart(): Promise<Cart> {
  const cart = await getCart();
  return updateCart({ id: cart.id, version: cart.version, lines: [] });
}

export async function replaceCartLines(lines: CartPutLine[]): Promise<Cart> {
  const cart = await getCart();
  return updateCart({ id: cart.id, version: cart.version, lines });
}
