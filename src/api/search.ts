const ALGOLIA_HOST = "https://7uzjkl1dj0-dsn.algolia.net";
const ALGOLIA_APP_ID = "7UZJKL1DJ0";
// Public search-only key from Mercadona's own web frontend — not a secret.
const ALGOLIA_API_KEY = "9d8f2e39e90df472b4f2e559a116fe17";

export interface ProductHit {
  id: string;
  slug: string;
  display_name: string;
  packaging: string;
  price_instructions: {
    unit_price: string;
    unit_size: string;
    size_format: string;
    total_units: number;
    reference_price: string;
    reference_format: string;
    is_pack: boolean;
    pack_size: number | null;
  };
  thumbnail: string;
  categories: Array<{ id: number; name: string }>;
  brand: string | null;
}

interface AlgoliaResponse {
  hits: ProductHit[];
  nbHits: number;
  page: number;
  nbPages: number;
  hitsPerPage: number;
}

export async function searchProducts(
  query: string,
  warehouse: string,
  limit = 20
): Promise<{ hits: ProductHit[]; total: number }> {
  const index = `products_prod_${warehouse}_es`;
  const url = `${ALGOLIA_HOST}/1/indexes/${index}/query`;

  const res = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Algolia-Application-Id": ALGOLIA_APP_ID,
      "X-Algolia-API-Key": ALGOLIA_API_KEY,
    },
    body: JSON.stringify({ query, hitsPerPage: limit }),
  });

  if (!res.ok) {
    const body = await res.text().catch(() => "");
    throw new Error(`Algolia search error ${res.status}: ${body.slice(0, 200)}`);
  }

  const data: AlgoliaResponse = await res.json();
  return { hits: data.hits, total: data.nbHits };
}
