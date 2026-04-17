import { apiGet, getContext } from "./client.js";

export interface ShoppingListSummary {
  id: string;
  name: string;
  products_quantity: number;
  thumbnail_images: string[];
}

export interface ShoppingListProduct {
  id: string;
  slug: string;
  display_name: string;
  packaging: string;
  thumbnail: string;
  price_instructions?: {
    unit_price: string;
    unit_size: string;
    is_pack: boolean;
  };
}

export interface ShoppingListDetail {
  id: string;
  name: string;
  products_quantity: number;
  products: ShoppingListProduct[];
}

interface ListsResponse {
  shopping_lists: ShoppingListSummary[];
}

export async function getShoppingLists(): Promise<ShoppingListSummary[]> {
  const { customerUuid } = getContext();
  const data = await apiGet<ListsResponse>(`/customers/${customerUuid}/shopping-lists/`);
  return data.shopping_lists;
}

export async function getShoppingList(listId: string): Promise<ShoppingListDetail> {
  const { customerUuid } = getContext();
  return apiGet<ShoppingListDetail>(`/customers/${customerUuid}/shopping-lists/${listId}/`);
}
