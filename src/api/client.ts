import chalk from "chalk";
import { getActiveProfile, getToken } from "../config/accounts.js";
import { getTokenInfo } from "../utils/token.js";

const BASE_URL = "https://tienda.mercadona.es/api";

export interface StructuredErrorData {
  code: string;
  hint?: string;
  status?: number | null;
  apiCode?: string | null;
  detail?: string | null;
}

interface ParsedApiBody {
  apiCode: string | null;
  detail: string | null;
}

export class CliError extends Error {
  code: string;
  hint?: string;
  status?: number | null;
  apiCode?: string | null;
  detail?: string | null;

  constructor(message: string, data: StructuredErrorData) {
    super(message);
    this.name = "CliError";
    this.code = data.code;
    this.hint = data.hint;
    this.status = data.status ?? null;
    this.apiCode = data.apiCode ?? null;
    this.detail = data.detail ?? null;
  }
}

export class ApiError extends CliError {
  path: string;
  status: number;
  body: string;

  constructor(path: string, status: number, body: string, data: StructuredErrorData) {
    const truncatedBody = body.slice(0, 200);
    super(data.detail ?? `API error ${status}: ${truncatedBody}`, {
      ...data,
      status,
      detail: data.detail ?? truncatedBody,
    });
    this.name = "ApiError";
    this.path = path;
    this.status = status;
    this.body = truncatedBody;
  }
}

function parseApiBody(body: string): ParsedApiBody {
  try {
    const parsed = JSON.parse(body) as {
      errors?: Array<{ detail?: string; code?: string }>;
      detail?: string;
      code?: string;
      message?: string;
      error?: string;
    };

    const firstError = parsed.errors?.[0];
    return {
      apiCode: firstError?.code ?? parsed.code ?? null,
      detail: firstError?.detail ?? parsed.detail ?? parsed.message ?? parsed.error ?? null,
    };
  } catch {
    return {
      apiCode: null,
      detail: body.trim() || null,
    };
  }
}

export function classifyApiError(path: string, status: number, body: string): StructuredErrorData {
  const { apiCode, detail } = parseApiBody(body);
  const normalized = `${detail ?? ""} ${body}`.toLocaleLowerCase("es-ES");

  if (path.includes("/cart/draft/") && status === 404) {
    return {
      code: "DRAFT_NOT_FOUND",
      status,
      apiCode,
      detail: detail ?? "No editable draft exists for this order yet.",
      hint: "Create or rebuild a draft before relying on draft-only operations.",
    };
  }

  if (status === 401) {
    return {
      code: "AUTH_UNAUTHORIZED",
      status,
      apiCode,
      detail: detail ?? "Mercadona rejected the current session.",
      hint: "Refresh the browser token and run 'mercadona login --token <jwt>'.",
    };
  }

  if ((status === 400 || status === 403 || status === 409)
    && (normalized.includes("editable")
      || normalized.includes("modific")
      || normalized.includes("changes_until")
      || normalized.includes("cutoff")
      || normalized.includes("preparacion")
      || normalized.includes("preparing"))) {
    return {
      code: "ORDER_NOT_EDITABLE",
      status,
      apiCode,
      detail: detail ?? "This order is no longer editable.",
      hint: "Use read-only commands such as lines, summary, and export instead of draft mutations.",
    };
  }

  if (status === 403) {
    return {
      code: "AUTH_FORBIDDEN",
      status,
      apiCode,
      detail: detail ?? "Mercadona rejected the current session.",
      hint: "Refresh the browser token and retry.",
    };
  }

  if (normalized.includes("minimum") || normalized.includes("mínim") || normalized.includes("minimo") || normalized.includes("60€") || normalized.includes("60 €")) {
    return {
      code: "MINIMUM_ORDER_NOT_REACHED",
      status,
      apiCode,
      detail: detail ?? "The order does not meet Mercadona's minimum basket amount.",
      hint: "Run 'mercadona order <id> save --dry-run' or 'mercadona order <id> ensure-minimum --product <id>' before saving.",
    };
  }

  if (normalized.includes("unavailable") || normalized.includes("not available") || normalized.includes("agotado") || normalized.includes("no disponible") || normalized.includes("sin stock")) {
    return {
      code: "PRODUCT_UNAVAILABLE",
      status,
      apiCode,
      detail: detail ?? "One or more products are unavailable.",
      hint: "Inspect the draft diff and replace or remove unavailable items before saving.",
    };
  }

  if (normalized.includes("stale") || normalized.includes("version") || normalized.includes("conflict")) {
    return {
      code: "STALE_DRAFT",
      status,
      apiCode,
      detail: detail ?? "Mercadona rejected the draft because it is stale or conflicted.",
      hint: "Run 'mercadona order <id> draft reset' or 'mercadona order <id> draft rebuild-from-saved' and retry.",
    };
  }

  if ((normalized.includes("line") && normalized.includes("id")) || normalized.includes("mapping")) {
    return {
      code: "INVALID_LINE_MAPPING",
      status,
      apiCode,
      detail: detail ?? "Mercadona rejected the draft because line IDs could not be mapped.",
      hint: "Run 'mercadona order <id> draft rebuild-from-saved' and retry the edit.",
    };
  }

  if (normalized.includes("no order matches") || normalized.includes("order matches the given query")) {
    return {
      code: "ORDER_NOT_FOUND",
      status,
      apiCode,
      detail: detail ?? "No order matches the given query.",
      hint: "Check the order ID and profile, then retry.",
    };
  }

  if (status === 404) {
    return {
      code: "NOT_FOUND",
      status,
      apiCode,
      detail: detail ?? "Mercadona could not find the requested resource.",
    };
  }

  if (status >= 500) {
    return {
      code: "MERCADONA_API_ERROR",
      status,
      apiCode,
      detail: detail ?? "Mercadona returned a server error.",
      hint: "Retry in a moment. If it persists, inspect the draft state before mutating it again.",
    };
  }

  return {
    code: "MERCADONA_API_ERROR",
    status,
    apiCode,
    detail: detail ?? `API error ${status}.`,
  };
}

export function serializeError(error: unknown): Record<string, unknown> {
  if (error instanceof CliError) {
    return {
      error: error.message,
      code: error.code,
      hint: error.hint ?? null,
      status: error.status ?? null,
      apiCode: error.apiCode ?? null,
      detail: error.detail ?? null,
    };
  }

  return {
    error: error instanceof Error ? error.message : String(error),
  };
}

export function formatError(error: unknown): string {
  if (error instanceof CliError) {
    const lines = [error.message];
    if (error.hint) {
      lines.push(chalk.dim(`Hint: ${error.hint}`));
    }
    if (error.code) {
      lines.push(chalk.dim(`Code: ${error.code}`));
    }
    return lines.join("\n");
  }

  return error instanceof Error ? error.message : String(error);
}

function buildApiError(path: string, status: number, body: string): ApiError {
  return new ApiError(path, status, body, classifyApiError(path, status, body));
}

export interface ClientContext {
  customerUuid: string;
  warehouse: string;
  accessToken: string;
}

let _cachedContext: ClientContext | null = null;

export function clearContextCache() {
  _cachedContext = null;
}

export function getContext(): ClientContext {
  if (_cachedContext) return _cachedContext;

  const active = getActiveProfile();
  if (!active) {
    throw new CliError("No active profile. Run: mercadona profile add <name>", {
      code: "NO_ACTIVE_PROFILE",
      hint: "Create a profile or pass -p <name>.",
    });
  }

  const token = getToken(active.name);
  if (!token) {
    throw new CliError("No token found. Run: mercadona login --token <jwt>", {
      code: "TOKEN_MISSING",
      hint: `Log in again for profile "${active.name}".`,
    });
  }

  const info = getTokenInfo(token.accessToken);

  if (info.isExpired) {
    throw new CliError(
      `Token expired on ${info.expiresAt.toLocaleDateString()}. Log in via browser and run: mercadona login --token <jwt>`,
      {
        code: "TOKEN_EXPIRED",
        hint: "Refresh the browser token and retry.",
      }
    );
  }

  if (info.daysUntilExpiry <= 3) {
    console.error(
      chalk.yellow(`Warning: Token expires in ${info.daysUntilExpiry} day(s).`)
    );
  }

  _cachedContext = {
    customerUuid: active.profile.customerUuid,
    warehouse: active.profile.warehouse,
    accessToken: token.accessToken,
  };
  return _cachedContext;
}

function buildUrl(path: string, warehouse: string): string {
  const separator = path.includes("?") ? "&" : "?";
  return `${BASE_URL}${path}${separator}lang=es&wh=${warehouse}`;
}

export async function apiGet<T = unknown>(path: string): Promise<T> {
  const ctx = getContext();
  const url = buildUrl(path, ctx.warehouse);
  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${ctx.accessToken}` },
  });
  if (!res.ok) {
    const body = await res.text().catch(() => "");
    throw buildApiError(path, res.status, body);
  }
  return res.json();
}

export async function apiPut<T = unknown>(path: string, body: unknown): Promise<T> {
  const ctx = getContext();
  const url = buildUrl(path, ctx.warehouse);
  const res = await fetch(url, {
    method: "PUT",
    headers: {
      Authorization: `Bearer ${ctx.accessToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw buildApiError(path, res.status, text);
  }
  return res.json();
}

export async function apiPost<T = unknown>(path: string, body: unknown): Promise<T> {
  const ctx = getContext();
  const url = buildUrl(path, ctx.warehouse);
  const res = await fetch(url, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${ctx.accessToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw buildApiError(path, res.status, text);
  }
  return res.json();
}

/** PUT that expects an empty response body (e.g. draft cart endpoint returns 200 with no body) */
export async function apiPutVoid(path: string, body: unknown): Promise<void> {
  const ctx = getContext();
  const url = buildUrl(path, ctx.warehouse);
  const res = await fetch(url, {
    method: "PUT",
    headers: {
      Authorization: `Bearer ${ctx.accessToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw buildApiError(path, res.status, text);
  }
}

export async function apiDelete(path: string): Promise<void> {
  const ctx = getContext();
  const url = buildUrl(path, ctx.warehouse);
  const res = await fetch(url, {
    method: "DELETE",
    headers: { Authorization: `Bearer ${ctx.accessToken}` },
  });
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw buildApiError(path, res.status, text);
  }
}

/** Public search (no auth needed), uses raw fetch with warehouse param */
export async function publicGet<T = unknown>(path: string, warehouse: string): Promise<T> {
  const url = buildUrl(path, warehouse);
  const res = await fetch(url);
  if (!res.ok) {
    const body = await res.text().catch(() => "");
    throw buildApiError(path, res.status, body);
  }
  return res.json();
}
