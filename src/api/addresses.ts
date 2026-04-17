import { apiGet, getContext } from "./client.js";

export interface Address {
  id: number;
  address: string;
  address_detail: string;
  town: string;
  comments: string;
  postal_code: string;
  latitude: string;
  longitude: string;
  permanent_address: boolean;
}

interface AddressesResponse {
  count: number;
  results: Address[];
}

export interface DeliverySlot {
  id: string;
  start: string;
  end: string;
  timezone: string;
  price: string;
  available: boolean;
  open: boolean;
}

interface SlotsResponse {
  next_page: string | null;
  results: DeliverySlot[];
}

export async function getAddresses(): Promise<Address[]> {
  const { customerUuid } = getContext();
  const data = await apiGet<AddressesResponse>(`/customers/${customerUuid}/addresses/`);
  return data.results;
}

export async function getSlots(addressId: number, size: number = 7): Promise<DeliverySlot[]> {
  const { customerUuid } = getContext();
  const data = await apiGet<SlotsResponse>(
    `/customers/${customerUuid}/addresses/${addressId}/slots/?size=${size}`
  );
  return data.results;
}
