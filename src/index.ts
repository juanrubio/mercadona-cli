#!/usr/bin/env node
import { Command } from "commander";
import chalk from "chalk";
import { createInterface } from "readline";
import {
  addProfile,
  listProfiles,
  setActiveProfile,
  setProfileOverride,
  saveToken,
  getActiveProfile,
  getToken,
  getState,
  saveCheckoutId,
  clearCheckoutId,
} from "./config/accounts.js";
import { getTokenInfo } from "./utils/token.js";
import { searchProducts, type ProductHit } from "./api/search.js";
import { getCart, addToCart, removeFromCart, clearCart, replaceCartLines } from "./api/cart.js";
import {
  deleteDraftCart,
  getOrders,
  getOrder,
  getOrderLines,
  getRepeatOrderPreview,
  rebuildDraftFromSavedOrder,
  updateDraftCart,
  saveOrderDraft,
  updateOrderDeliveryInfo,
  type DraftCart,
} from "./api/orders.js";
import { getShoppingLists, getShoppingList } from "./api/lists.js";
import { getAddresses, getSlots } from "./api/addresses.js";
import {
  createCheckout,
  getCheckout,
  selectSlot,
  confirmCheckout,
  getCheckoutStatus,
} from "./api/checkout.js";
import { CliError, publicGet, clearContextCache, formatError, serializeError } from "./api/client.js";
import {
  interpretCheckoutConfirmResult,
  interpretCheckoutStatus,
  mergeCommandOptions,
} from "./checkout-state.js";
import {
  buildOrderSlotUpdateResponse,
  hasRequestedOrderSlot,
} from "./order-slot.js";
import {
  buildCartSnapshot,
  buildRepeatOrderPlan,
  cartMatchesRepeatPlan,
  type OrderRepeatCommandResult,
} from "./order-repeat.js";
import {
  calculateEnsureMinimumPlan,
  findOrderMatches,
  getOrderPresence,
  loadOrderState,
  parseMoney,
  validateOrderSave,
  type OrderEditabilityAssessment,
  type LoadedOrderState,
  type OrderFindMatchResult,
  type OrderDiffEntry,
} from "./order-state.js";
import {
  formatProducts,
  formatCart,
  formatOrders,
  formatShoppingLists,
  formatShoppingListProducts,
  formatAddresses,
  formatSlots,
  formatSlotRange,
  formatCheckout,
  formatOrderTimestamp,
  formatOrderLines,
  formatOrderDraft,
  formatOrderDiff,
  formatOrderSaveDryRun,
  formatOrderSlotUpdate,
  formatDraftSummary,
  formatDeltaSummary,
  formatOrderPresence,
  formatOrderMatches,
  formatEnsureMinimumPlan,
  formatOrderRepeat,
  formatOrderSummary,
  formatCartSnapshotSummary,
  formatRepeatPayloadSummary,
  type OrderSummaryMode,
} from "./utils/format.js";

const DEFAULT_WAREHOUSE = "4476";

function die(e: unknown): never {
  if (program.opts().json) {
    console.log(JSON.stringify(serializeError(e), null, 2));
  } else {
    console.error(chalk.red(formatError(e)));
  }
  process.exit(1);
}

/** Output helper: JSON mode prints raw data, otherwise prints formatted string */
function output(data: unknown, formatted: string) {
  if (program.opts().json) {
    console.log(JSON.stringify(data, null, 2));
  } else {
    console.log(formatted);
  }
}

function askConfirmation(prompt: string): Promise<string> {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  return new Promise((resolve) => {
    rl.question(prompt, (answer) => {
      rl.close();
      resolve(answer.trim().toLowerCase());
    });
  });
}

function parseOrderId(id: string): number {
  if (!/^\d+$/.test(id.trim())) {
    throw new Error(`Invalid order id: ${id}`);
  }
  return Number.parseInt(id, 10);
}

function parsePositiveInteger(value: string | undefined, label: string): number | undefined {
  if (value === undefined) {
    return undefined;
  }

  const trimmed = value.trim();
  if (!/^\d+$/.test(trimmed)) {
    throw new Error(`${label} must be a positive integer.`);
  }

  const parsed = Number.parseInt(trimmed, 10);
  if (parsed <= 0) {
    throw new Error(`${label} must be a positive integer.`);
  }

  return parsed;
}

function getSearchWarehouse(): string {
  const active = getActiveProfile();
  return active?.profile.warehouse ?? DEFAULT_WAREHOUSE;
}

function normalizeQueryText(value: string): string {
  return value
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLocaleLowerCase("es-ES")
    .trim();
}

function requireNonEmptyOption(value: string | undefined, label: string): string {
  const trimmed = value?.trim();
  if (!trimmed) {
    throw new Error(`${label} is required.`);
  }
  return trimmed;
}

function describeProductHits(hits: ProductHit[]): string {
  return hits
    .slice(0, 5)
    .map((hit) => `${hit.id} ${hit.display_name}`)
    .join("; ");
}

async function resolveProductById(productId: string): Promise<ProductHit> {
  const { hits } = await searchProducts(productId, getSearchWarehouse(), 10);
  const exactHit = hits.find((hit) => hit.id === productId);
  if (!exactHit) {
    throw new Error(`Product ${productId} was not found in the search index.`);
  }
  return exactHit;
}

async function resolveProductQuery(query: string): Promise<ProductHit> {
  const trimmedQuery = requireNonEmptyOption(query, "Query");
  const { hits } = await searchProducts(trimmedQuery, getSearchWarehouse(), 10);
  if (hits.length === 0) {
    throw new Error(`No products found for query "${trimmedQuery}".`);
  }

  const normalizedQuery = normalizeQueryText(trimmedQuery);
  const exactIdHit = hits.find((hit) => hit.id === trimmedQuery);
  if (exactIdHit) {
    return exactIdHit;
  }

  const exactNameHit = hits.find((hit) => normalizeQueryText(hit.display_name) === normalizedQuery);
  if (exactNameHit) {
    return exactNameHit;
  }

  if (hits.length === 1) {
    return hits[0];
  }

  throw new Error(`Query "${trimmedQuery}" is ambiguous. Top matches: ${describeProductHits(hits)}`);
}

async function tryLoadOrderState(orderId: number): Promise<LoadedOrderState | null> {
  try {
    return await loadOrderState(orderId);
  } catch {
    return null;
  }
}

function getSummaryMode(opts: {
  short?: boolean;
  detailed?: boolean;
  whatsapp?: boolean;
}): OrderSummaryMode {
  const selected = [opts.short, opts.detailed, opts.whatsapp].filter(Boolean).length;
  if (selected > 1) {
    throw new Error("Choose only one summary mode: --short, --detailed, or --whatsapp.");
  }

  if (opts.whatsapp) {
    return "whatsapp";
  }
  if (opts.detailed) {
    return "detailed";
  }
  return "short";
}

async function confirmOrderDraftAction(orderId: number, actionLabel: string, yes?: boolean) {
  if (yes) {
    return;
  }

  if (program.opts().json) {
    throw new CliError(`Pass --yes to ${actionLabel} in JSON mode.`, {
      code: "CONFIRMATION_REQUIRED",
      hint: `Re-run 'mercadona order ${orderId} ${actionLabel} --yes' to confirm the change.`,
    });
  }

  const answer = await askConfirmation(chalk.bold(`Confirm ${actionLabel} for order #${orderId}? (yes/no): `));
  if (answer !== "yes" && answer !== "y") {
    console.log(chalk.dim("Order draft operation cancelled."));
    return false;
  }

  return true;
}

async function confirmOrderRepeatAction(
  orderId: number,
  cartBefore: ReturnType<typeof buildCartSnapshot>,
  repeatPlan: ReturnType<typeof buildRepeatOrderPlan>,
  yes?: boolean,
) {
  if (yes) {
    return;
  }

  if (program.opts().json) {
    throw new CliError(`Pass --yes to repeat order #${orderId} in JSON mode.`, {
      code: "CONFIRMATION_REQUIRED",
      hint: `Re-run 'mercadona order ${orderId} repeat --yes' to replace the current cart.`,
    });
  }

  const repeatSummary = formatRepeatPayloadSummary(repeatPlan);
  const cartSummary = formatCartSnapshotSummary(cartBefore);
  const prompt = repeatPlan.summary.lineCount === 0
    ? `Repeat order #${orderId} returned no repeatable products and will clear the current cart (${cartSummary}). Continue? (yes/no): `
    : cartBefore.lineCount === 0
      ? `Load Mercadona's repeat payload from order #${orderId} into the current cart? ${repeatSummary}. (yes/no): `
      : `Replace the current cart (${cartSummary}) with Mercadona's repeat payload from order #${orderId}? ${repeatSummary}. (yes/no): `;

  const answer = await askConfirmation(chalk.bold(prompt));
  if (answer !== "yes" && answer !== "y") {
    console.log(chalk.dim("Repeat operation cancelled."));
    return false;
  }

  return true;
}

function addDraftProduct(draft: DraftCart, productId: string, qty: number) {
  const existing = draft.lines.find((line) => line.product_id === productId);
  if (existing) {
    existing.quantity += qty;
    existing.sources.push(...Array(qty).fill("+NA"));
    return {
      existedBefore: true,
      line: existing,
    };
  }

  const line: DraftCart["lines"][number] = {
    product_id: productId,
    quantity: qty,
    sources: Array(qty).fill("+NA"),
  };
  draft.lines.push(line);
  return {
    existedBefore: false,
    line,
  };
}

function removeDraftProduct(draft: DraftCart, productId: string, qty?: number) {
  const existing = draft.lines.find((line) => line.product_id === productId);
  if (!existing) {
    throw new Error(`Product ${productId} not found in draft.`);
  }

  const removeQty = qty ?? existing.quantity;
  if (removeQty >= existing.quantity) {
    draft.lines = draft.lines.filter((line) => line.product_id !== productId);
    return {
      existing,
      removedFromDraft: true,
      resultingQuantity: 0,
      removedQty: existing.quantity,
    };
  }

  existing.quantity -= removeQty;
  existing.sources.push(...Array(removeQty).fill("-NA"));
  return {
    existing,
    removedFromDraft: false,
    resultingQuantity: existing.quantity,
    removedQty: removeQty,
  };
}

function cloneDraftCart(draft: DraftCart): DraftCart {
  return {
    id: draft.id,
    lines: draft.lines.map((line) => ({
      ...line,
      sources: [...line.sources],
      product: line.product
        ? {
            ...line.product,
            price_instructions: line.product.price_instructions
              ? { ...line.product.price_instructions }
              : undefined,
          }
        : undefined,
    })),
  };
}

function serializeNormalizedLine(line: LoadedOrderState["saved"]["lines"][number]) {
  return {
    lineId: line.lineId,
    productId: line.productId,
    productName: line.productName,
    quantity: line.quantity,
    sources: line.sources,
    unitPrice: line.unitPrice,
    unitPriceText: line.unitPriceText,
    subtotal: line.subtotal,
    subtotalText: line.subtotalText,
    hasProductMetadata: line.hasProductMetadata,
  };
}

function serializeOrderCollection(collection: {
  cartId: string;
  summary: LoadedOrderState["saved"]["summary"];
  lines: LoadedOrderState["saved"]["lines"];
}) {
  return {
    cartId: collection.cartId,
    summary: collection.summary,
    lines: collection.lines.map(serializeNormalizedLine),
  };
}

function serializeOrderEditability(editability: OrderEditabilityAssessment) {
  return { ...editability };
}

function serializeOrderDetail(order: LoadedOrderState["order"]) {
  return {
    id: order.id,
    status: order.status_ui,
    statusCode: order.status ?? null,
    changesUntil: order.changes_until ?? order.slot?.cutoff_time ?? null,
    lastEditMessage: order.last_edit_message ?? null,
    timezone: order.timezone ?? order.slot?.timezone ?? null,
    finalPrice: order.final_price ?? null,
    productsCount: order.products_count,
    price: order.price,
    summary: order.summary ?? null,
    slot: order.slot ?? null,
    address: order.address ?? null,
  };
}

function serializeDiffEntry(entry: OrderDiffEntry) {
  return {
    change: entry.change,
    productId: entry.productId,
    productName: entry.productName,
    savedLineId: entry.savedLineId,
    draftLineId: entry.draftLineId,
    savedQuantity: entry.savedQuantity,
    draftQuantity: entry.draftQuantity,
    deltaQuantity: entry.deltaQuantity,
    unitPrice: entry.unitPrice,
    unitPriceText: entry.unitPriceText,
    savedSubtotal: entry.savedSubtotal,
    draftSubtotal: entry.draftSubtotal,
    savedSources: entry.savedSources,
    draftSources: entry.draftSources,
  };
}

function serializeOrderLinesView(state: LoadedOrderState) {
  return {
    orderId: state.orderId,
    order: serializeOrderDetail(state.order),
    editability: serializeOrderEditability(state.editability),
    saved: serializeOrderCollection(state.saved),
  };
}

function serializeOrderDraftView(state: LoadedOrderState) {
  return {
    orderId: state.orderId,
    order: serializeOrderDetail(state.order),
    editability: serializeOrderEditability(state.editability),
    consistency: state.consistency,
    draft: {
      source: state.draft.source,
      fallbackError: state.draft.fallbackError ?? null,
      ...serializeOrderCollection(state.draft),
    },
  };
}

function serializeOrderDiffView(state: LoadedOrderState) {
  return {
    orderId: state.orderId,
    order: serializeOrderDetail(state.order),
    editability: serializeOrderEditability(state.editability),
    consistency: state.consistency,
    saved: {
      summary: state.saved.summary,
    },
    draft: {
      source: state.draft.source,
      fallbackError: state.draft.fallbackError ?? null,
      summary: state.draft.summary,
    },
    hasChanges: state.diff.hasChanges,
    counts: state.diff.counts,
    delta: state.diff.delta,
    changes: {
      added: state.diff.added.map(serializeDiffEntry),
      removed: state.diff.removed.map(serializeDiffEntry),
      quantityChanged: state.diff.quantityChanged.map(serializeDiffEntry),
      unchanged: state.diff.unchanged.map(serializeDiffEntry),
    },
  };
}

function findOrderDiffEntry(state: LoadedOrderState, productId: string): OrderDiffEntry | undefined {
  return [
    ...state.diff.added,
    ...state.diff.removed,
    ...state.diff.quantityChanged,
    ...state.diff.unchanged,
  ].find((entry) => entry.productId === productId);
}

interface OrderMutationResponse {
  orderId: number;
  action: "add" | "remove";
  productId: string;
  productName: string;
  requestedQty: number;
  existedBefore: boolean;
  removedFromDraft: boolean;
  resultingQuantity: number;
  diffStatus: OrderDiffEntry["change"] | null;
  draft: {
    source: LoadedOrderState["draft"]["source"];
    cartId: string;
    summary: LoadedOrderState["draft"]["summary"];
  } | null;
  deltaVsSaved: LoadedOrderState["diff"]["delta"] | null;
}

function buildOrderMutationResponse(
  action: OrderMutationResponse["action"],
  orderId: number,
  productId: string,
  requestedQty: number,
  existedBefore: boolean,
  fallbackName: string,
  fallbackResultingQuantity: number,
  fallbackRemovedFromDraft: boolean,
  stateAfter: LoadedOrderState | null
): OrderMutationResponse {
  const targetLine = stateAfter?.draft.lines.find((line) => line.productId === productId);
  const diffEntry = stateAfter ? findOrderDiffEntry(stateAfter, productId) : undefined;
  const resultingQuantity = targetLine?.quantity ?? fallbackResultingQuantity;
  const removedFromDraft = targetLine ? false : fallbackRemovedFromDraft;

  return {
    orderId,
    action,
    productId,
    productName: targetLine?.productName ?? diffEntry?.productName ?? fallbackName,
    requestedQty,
    existedBefore,
    removedFromDraft,
    resultingQuantity,
    diffStatus: diffEntry?.change ?? null,
    draft: stateAfter
      ? {
          source: stateAfter.draft.source,
          cartId: stateAfter.draft.cartId,
          summary: stateAfter.draft.summary,
        }
      : null,
    deltaVsSaved: stateAfter?.diff.delta ?? null,
  };
}

function formatOrderMutationText(result: OrderMutationResponse): string {
  const header = result.action === "add"
    ? chalk.green(
        `Added ${result.requestedQty}x ${result.productName} to order #${result.orderId} (now ${result.resultingQuantity}x total)`
      )
    : result.removedFromDraft
      ? chalk.green(`Removed ${result.productName} from order #${result.orderId}`)
      : chalk.green(
          `Removed ${result.requestedQty}x ${result.productName} from order #${result.orderId} (now ${result.resultingQuantity}x total)`
        );

  if (!result.draft || !result.deltaVsSaved) {
    return header;
  }

  const sourceLabel = result.draft.source === "draft" ? "/cart/draft/" : "/cart/ fallback";
  return [
    header,
    chalk.dim(`Draft: ${formatDraftSummary(result.draft.summary)} (${sourceLabel})`),
    chalk.dim(`Delta vs saved: ${formatDeltaSummary(result.deltaVsSaved)}`),
    chalk.dim(`Product existed before: ${result.existedBefore ? "yes" : "no"}; resulting quantity: ${result.resultingQuantity}`),
  ].join("\n");
}

function serializeOrderPresenceView(state: LoadedOrderState, productId: string) {
  const presence = getOrderPresence(state, productId);
  return {
    ...presence,
    editability: serializeOrderEditability(state.editability),
    draft: {
      ...presence.draft,
      fallbackError: state.draft.fallbackError ?? null,
    },
  };
}

function serializeOrderMatchesView(state: LoadedOrderState, matchText: string, matches: OrderFindMatchResult[]) {
  return {
    orderId: state.orderId,
    match: matchText,
    count: matches.length,
    editability: serializeOrderEditability(state.editability),
    consistency: state.consistency,
    draft: {
      source: state.draft.source,
      fallbackError: state.draft.fallbackError ?? null,
    },
    results: matches,
  };
}

function serializeOrderSummaryView(state: LoadedOrderState, mode: OrderSummaryMode) {
  return {
    orderId: state.orderId,
    mode,
    editability: serializeOrderEditability(state.editability),
    order: serializeOrderDetail(state.order),
    consistency: state.consistency,
    saved: {
      summary: state.saved.summary,
    },
    draft: {
      source: state.draft.source,
      fallbackError: state.draft.fallbackError ?? null,
      summary: state.draft.summary,
      lines: state.draft.lines.map(serializeNormalizedLine),
    },
    diff: {
      hasChanges: state.diff.hasChanges,
      counts: state.diff.counts,
      delta: state.diff.delta,
    },
  };
}

function requireSingleOrderMatch(matches: OrderFindMatchResult[], query: string, label: string): OrderFindMatchResult {
  if (matches.length === 0) {
    throw new Error(`No ${label} lines matched "${query}".`);
  }

  if (matches.length > 1) {
    const candidates = matches
      .slice(0, 5)
      .map((match) => `${match.productId} ${match.productName}`)
      .join("; ");
    throw new Error(`Query "${query}" matched multiple ${label} lines: ${candidates}`);
  }

  return matches[0];
}

function requireEditableOrderForMutation(
  state: LoadedOrderState,
  orderId: number,
  actionLabel: string
) {
  if (state.editability.editable !== false) {
    return;
  }

  const cutoff = state.editability.changesUntil;
  const timeZone = state.order.timezone ?? state.order.slot?.timezone ?? null;
  const formattedCutoff = formatOrderTimestamp(cutoff, timeZone) ?? cutoff;
  throw new CliError(`Cannot ${actionLabel} for order #${orderId}: ${state.editability.message}`, {
    code: "ORDER_NOT_EDITABLE",
    hint: formattedCutoff
      ? `Order changes closed at ${formattedCutoff}. Use read-only commands such as lines, summary, and export.`
      : `Use read-only commands such as lines, summary, and export for order #${orderId}.`,
  });
}

function requireSaveableDraft(validation: ReturnType<typeof validateOrderSave>, orderId: number, force: boolean | undefined) {
  if (force || validation.canSave === true) {
    return;
  }

  if (validation.status === "invalid") {
    throw new CliError(`Refusing to save order #${orderId}: the draft failed local safety checks.`, {
      code: "SAVE_GUARD_BLOCKED",
      hint: `Run 'mercadona order ${orderId} save --dry-run' for details, then fix the draft or pass --force to override.`,
    });
  }

  throw new CliError(`Refusing to save order #${orderId}: the draft could not be validated confidently.`, {
    code: "SAVE_GUARD_UNKNOWN",
    hint: `Run 'mercadona order ${orderId} save --dry-run' for details, or pass --force to override.`,
  });
}

const program = new Command();

program
  .name("mercadona")
  .description("CLI for Mercadona online grocery orders")
  .version("1.0.0")
  .option("--json", "Output as JSON")
  .option("-p, --profile <name>", "Override active profile")
  .hook("preAction", (_thisCommand, _actionCommand) => {
    const opts = program.opts();
    if (opts.profile) {
      setProfileOverride(opts.profile);
      clearContextCache();
    }
  });

// ── Profile commands ──────────────────────────────────────────────
const profile = program.command("profile").description("Manage account profiles");

profile
  .command("list")
  .description("List configured profiles")
  .action(() => {
    const profiles = listProfiles();
    if (profiles.length === 0) {
      output([], chalk.dim("No profiles configured. Run: mercadona profile add <name>"));
      return;
    }
    output(
      profiles,
      profiles
        .map((p) => {
          const marker = p.active ? chalk.green("* ") : "  ";
          return `${marker}${chalk.bold(p.name)} (${p.profile.email}, wh:${p.profile.warehouse})`;
        })
        .join("\n")
    );
  });

profile
  .command("add <name>")
  .description("Add a new profile")
  .requiredOption("--email <email>", "Account email")
  .requiredOption("--postal-code <code>", "Postal code")
  .requiredOption("--warehouse <wh>", "Warehouse code")
  .requiredOption("--uuid <uuid>", "Customer UUID (from JWT)")
  .action((name, opts) => {
    addProfile(name, {
      email: opts.email,
      postalCode: opts.postalCode,
      warehouse: opts.warehouse,
      customerUuid: opts.uuid,
    });
    output({ name, ...opts }, chalk.green(`Profile "${name}" added and set as active.`));
  });

profile
  .command("use <name>")
  .description("Switch active profile")
  .action((name) => {
    try {
      setActiveProfile(name);
      output({ active: name }, chalk.green(`Switched to profile "${name}"`));
    } catch (e) { die(e); }
  });

// ── Login ─────────────────────────────────────────────────────────
program
  .command("login")
  .description("Store JWT token from browser session (use -p to target a specific profile)")
  .requiredOption("--token <jwt>", "JWT access token from browser")
  .action((opts) => {
    try {
      const info = getTokenInfo(opts.token);

      if (info.isExpired) {
        die(new Error("This token is already expired."));
      }

      const active = getActiveProfile();
      if (!active) {
        die(new Error("No active profile. Use -p <name> or run: mercadona profile add <name>"));
      }

      saveToken(active.name, {
        accessToken: opts.token,
        expiresAt: info.expiresAt.toISOString(),
      });

      const data = {
        userId: info.userId,
        uuid: info.customerUuid,
        expiresAt: info.expiresAt.toISOString(),
        daysUntilExpiry: info.daysUntilExpiry,
      };
      output(data, [
        chalk.green(`Token saved for profile "${active.name}".`),
        `  User ID: ${info.userId}`,
        `  UUID: ${info.customerUuid}`,
        `  Expires: ${info.expiresAt.toLocaleString()} (${info.daysUntilExpiry} days)`,
      ].join("\n"));
    } catch (e) { die(e); }
  });

// ── Quick setup ───────────────────────────────────────────────────
program
  .command("setup")
  .description("Quick setup: create profile and store token in one step")
  .requiredOption("--name <name>", "Profile name")
  .requiredOption("--email <email>", "Account email")
  .requiredOption("--postal-code <code>", "Postal code")
  .requiredOption("--warehouse <wh>", "Warehouse code")
  .requiredOption("--token <jwt>", "JWT access token from browser")
  .action((opts) => {
    try {
      const info = getTokenInfo(opts.token);
      if (info.isExpired) {
        die(new Error("This token is already expired."));
      }

      addProfile(opts.name, {
        email: opts.email,
        postalCode: opts.postalCode,
        warehouse: opts.warehouse,
        customerUuid: info.customerUuid,
      });

      saveToken(opts.name, {
        accessToken: opts.token,
        expiresAt: info.expiresAt.toISOString(),
      });

      const data = {
        profile: opts.name,
        uuid: info.customerUuid,
        expiresAt: info.expiresAt.toISOString(),
        daysUntilExpiry: info.daysUntilExpiry,
      };
      output(data, [
        chalk.green(`Profile "${opts.name}" created and token saved.`),
        `  UUID: ${info.customerUuid}`,
        `  Expires: ${info.expiresAt.toLocaleString()} (${info.daysUntilExpiry} days)`,
      ].join("\n"));
    } catch (e) { die(e); }
  });

// ── Whoami ────────────────────────────────────────────────────────
program
  .command("whoami")
  .description("Show current profile and token status")
  .action(() => {
    const active = getActiveProfile();
    if (!active) {
      output(null, chalk.dim("No active profile."));
      return;
    }

    const token = getToken(active.name);
    let tokenStatus: { valid: boolean; expiresAt?: string; daysUntilExpiry?: number } = { valid: false };
    let tokenFormatted = chalk.yellow("  Token: Not set");

    if (token) {
      const info = getTokenInfo(token.accessToken);
      if (info.isExpired) {
        tokenFormatted = chalk.red("  Token: EXPIRED");
      } else {
        tokenStatus = { valid: true, expiresAt: info.expiresAt.toISOString(), daysUntilExpiry: info.daysUntilExpiry };
        tokenFormatted = chalk.green(`  Token: Valid (expires ${info.expiresAt.toLocaleString()}, ${info.daysUntilExpiry} days)`);
      }
    }

    output(
      { name: active.name, ...active.profile, token: tokenStatus },
      [
        chalk.bold(`Profile: ${active.name}`),
        `  Email: ${active.profile.email}`,
        `  Postal Code: ${active.profile.postalCode}`,
        `  Warehouse: ${active.profile.warehouse}`,
        `  UUID: ${active.profile.customerUuid}`,
        tokenFormatted,
      ].join("\n")
    );
  });

// ── Search ────────────────────────────────────────────────────────
program
  .command("search <query>")
  .description("Search for products")
  .option("-l, --limit <n>", "Max results", "10")
  .action(async (query, opts) => {
    try {
      const active = getActiveProfile();
      const warehouse = active?.profile.warehouse ?? DEFAULT_WAREHOUSE;
      const { hits, total } = await searchProducts(query, warehouse, parseInt(opts.limit));
      output(
        { hits, total, query },
        chalk.dim(`Found ${total} results for "${query}":\n`) + "\n" + formatProducts(hits)
      );
    } catch (e) { die(e); }
  });

// ── Categories ────────────────────────────────────────────────────
program
  .command("categories")
  .description("List product categories")
  .action(async () => {
    try {
      const active = getActiveProfile();
      const warehouse = active?.profile.warehouse ?? DEFAULT_WAREHOUSE;
      const data = await publicGet<{ results: Array<{ id: number; name: string; categories: Array<{ id: number; name: string }> }> }>(
        "/categories/",
        warehouse
      );
      const formatted = data.results.map((cat) => {
        const subs = cat.categories.map((sub) => chalk.dim(`  ${sub.name} (${sub.id})`)).join("\n");
        return chalk.bold(`${cat.name} (${cat.id})`) + "\n" + subs;
      }).join("\n");
      output(data.results, formatted);
    } catch (e) { die(e); }
  });

// ── Cart ──────────────────────────────────────────────────────────
const cart = program.command("cart").description("Manage shopping cart");

async function showCart() {
  const data = await getCart();
  output(data, formatCart(data.lines, data.summary.total));
}

cart
  .command("show")
  .description("View current cart")
  .action(async () => {
    try { await showCart(); } catch (e) { die(e); }
  });

cart
  .command("add <productId>")
  .description("Add a product to cart")
  .option("-q, --qty <n>", "Quantity", "1")
  .action(async (productId, opts) => {
    try {
      const qty = parsePositiveInteger(opts.qty, "Quantity") ?? 1;
      const data = await addToCart(productId, qty);
      const line = data.lines.find((l) => l.product.id === productId);
      const name = line ? `${qty}x ${line.product.display_name}` : `product ${productId}`;
      output(data, chalk.green(`Added ${name} to cart`) + "\n" + chalk.dim(`Cart: ${data.products_count} items, ${data.summary.total}€`));
    } catch (e) { die(e); }
  });

cart
  .command("remove <productId>")
  .description("Remove a product from cart")
  .option("-q, --qty <n>", "Quantity to remove (default: all)")
  .action(async (productId, opts) => {
    try {
      const qty = parsePositiveInteger(opts.qty, "Quantity");
      const data = await removeFromCart(productId, qty);
      output(data, chalk.green(`Removed product ${productId} from cart`) + "\n" + chalk.dim(`Cart: ${data.products_count} items, ${data.summary.total}€`));
    } catch (e) { die(e); }
  });

cart
  .command("clear")
  .description("Clear all items from cart")
  .action(async () => {
    try {
      const data = await clearCart();
      output(data, chalk.green("Cart cleared"));
    } catch (e) { die(e); }
  });

cart
  .command("add-from-list <listId>")
  .description("Add all products from a shopping list to cart")
  .action(async (listId) => {
    try {
      const list = await getShoppingList(listId);
      const added: { id: string; name: string }[] = [];
      const failed: { id: string; name: string; error: string }[] = [];

      for (const p of list.products) {
        if (!program.opts().json) {
          process.stdout.write(chalk.dim(`Adding ${p.id} ${p.display_name}... `));
        }
        try {
          await addToCart(p.id, 1);
          added.push({ id: p.id, name: p.display_name });
          if (!program.opts().json) {
            process.stdout.write(chalk.green("done\n"));
          }
        } catch (e) {
          const msg = e instanceof Error ? e.message : String(e);
          failed.push({ id: p.id, name: p.display_name, error: msg });
          if (!program.opts().json) {
            process.stdout.write(chalk.red(`failed: ${msg}\n`));
          }
        }
      }

      if (program.opts().json) {
        output({ added, failed }, "");
      } else {
        console.log(chalk.bold(`\n${added.length} added, ${failed.length} failed`));
      }
    } catch (e) { die(e); }
  });

cart
  .command("add-from-order <orderId>")
  .description("Add all products from a past order to cart")
  .action(async (orderId) => {
    try {
      const lines = await getOrderLines(parseInt(orderId));
      if (lines.length === 0) {
        die(new Error(`Order #${orderId} has no line items`));
      }

      const added: { id: string; name: string; qty: number }[] = [];
      const failed: { id: string; name: string; qty: number; error: string }[] = [];

      for (const l of lines) {
        if (!program.opts().json) {
          process.stdout.write(chalk.dim(`Adding ${l.quantity}x ${l.product.id} ${l.product.display_name}... `));
        }
        try {
          await addToCart(l.product.id, l.quantity);
          added.push({ id: l.product.id, name: l.product.display_name, qty: l.quantity });
          if (!program.opts().json) {
            process.stdout.write(chalk.green("done\n"));
          }
        } catch (e) {
          const msg = e instanceof Error ? e.message : String(e);
          failed.push({ id: l.product.id, name: l.product.display_name, qty: l.quantity, error: msg });
          if (!program.opts().json) {
            process.stdout.write(chalk.red(`failed: ${msg}\n`));
          }
        }
      }

      if (program.opts().json) {
        output({ added, failed }, "");
      } else {
        console.log(chalk.bold(`\n${added.length} added, ${failed.length} failed`));
      }
    } catch (e) { die(e); }
  });

// Default cart action (no subcommand = show)
cart.action(async () => {
  try { await showCart(); } catch (e) { die(e); }
});

// ── Orders ────────────────────────────────────────────────────────
program
  .command("orders")
  .description("View order history")
  .action(async () => {
    try {
      const orders = await getOrders();
      output(orders, formatOrders(orders));
    } catch (e) { die(e); }
  });

program
  .command("order <id>")
  .description("View, inspect, or modify an order and its editable draft")
  .allowExcessArguments()
  .option("-q, --qty <n>", "Quantity (for add/remove/replace)")
  .option("--dry-run", "Validate the current draft without saving")
  .option("--match <text>", "Match text for order find")
  .option("--from-query <text>", "Resolve the replacement source from current order lines")
  .option("--to-query <text>", "Resolve the replacement target from product search")
  .option("--product <productId>", "Filler product for ensure-minimum")
  .option("--format <format>", "Export format (json|md|txt)")
  .option("--force", "Bypass local save safety checks")
  .option("--yes", "Skip confirmation prompts for destructive draft/cart actions")
  .option("--short", "Use short summary output")
  .option("--detailed", "Use detailed summary output")
  .option("--whatsapp", "Use WhatsApp-style summary output")
  .addHelpText("after", [
    "",
    "Subcommands:",
    "  lines                Show the saved order lines",
    "  draft                Show the current editable draft state",
    "  draft reset          Delete the editable draft and fall back to the saved order",
    "  draft rebuild-from-saved  Reconstruct the draft from the saved order cart",
    "  diff                 Compare the saved order with the current draft",
    "  has <productId>      Check whether a product is in the saved order and/or draft",
    "  find --match <text>  Search saved/draft order lines by product name or ID",
    "  repeat               Replace the current cart with Mercadona's repeat-order payload",
    "  add <productId>      Add a product to the editable draft",
    "  remove <productId>   Remove a product from the editable draft",
    "  replace              Replace one draft product with another",
    "  ensure-minimum       Add filler product(s) to reach Mercadona's minimum",
    "  slot <slotId>        Reschedule the order to a different delivery slot",
    "  summary              Print a communication-friendly order summary",
    "  export --format <fmt> Export the current order/draft state as json, md, or txt",
    "  save [--dry-run|--force] Save the draft, or validate it without saving",
  ].join("\n"))
  .action(async (id, opts, cmd) => {
    try {
      const extraArgs = cmd.args.slice(1); // args after <id>
      const subcommand = extraArgs[0];
      const orderId = parseOrderId(id);

      if (subcommand === "lines") {
        const state = await loadOrderState(orderId);
        output(serializeOrderLinesView(state), formatOrderLines(state));
        return;
      }

      if (subcommand === "draft") {
        const draftAction = extraArgs[1];

        if (draftAction === "reset") {
          const stateBefore = await loadOrderState(orderId);
          if (stateBefore.draft.source === "saved_fallback") {
            const response = {
              orderId,
              action: "draft-reset",
              changed: false,
              reason: "no_editable_draft",
              draft: {
                source: stateBefore.draft.source,
                fallbackError: stateBefore.draft.fallbackError ?? null,
                summary: stateBefore.draft.summary,
              },
              consistency: stateBefore.consistency,
            };
            output(response, [
              chalk.dim(`No editable draft exists for order #${orderId}; already using saved order fallback.`),
              "",
              formatOrderDraft(stateBefore),
            ].join("\n"));
            return;
          }

          requireEditableOrderForMutation(stateBefore, orderId, "reset the draft");
          const confirmed = await confirmOrderDraftAction(orderId, "draft reset", opts.yes);
          if (confirmed === false) {
            return;
          }

          let deleted = true;
          try {
            await deleteDraftCart(orderId);
          } catch (error) {
            if (!(error instanceof CliError) || error.code !== "DRAFT_NOT_FOUND") {
              throw error;
            }
            deleted = false;
          }
          const stateAfter = await loadOrderState(orderId);
          const response = {
            orderId,
            action: "draft-reset",
            changed: deleted,
            reason: deleted ? null : "draft_already_missing",
            before: {
              source: stateBefore.draft.source,
              summary: stateBefore.draft.summary,
            },
            after: {
              source: stateAfter.draft.source,
              fallbackError: stateAfter.draft.fallbackError ?? null,
              summary: stateAfter.draft.summary,
            },
            consistency: stateAfter.consistency,
          };
          output(response, [
            deleted
              ? chalk.green(`Draft for order #${orderId} was reset.`)
              : chalk.dim(`Draft for order #${orderId} was already missing; showing saved-order fallback.`),
            "",
            formatOrderDraft(stateAfter),
          ].join("\n"));
          return;
        }

        if (draftAction === "rebuild-from-saved") {
          const stateBefore = await loadOrderState(orderId);
          requireEditableOrderForMutation(stateBefore, orderId, "rebuild the draft");
          const requiresConfirmation = stateBefore.draft.source === "draft" || stateBefore.diff.hasChanges;
          if (requiresConfirmation) {
            const confirmed = await confirmOrderDraftAction(orderId, "draft rebuild-from-saved", opts.yes);
            if (confirmed === false) {
              return;
            }
          }

          await rebuildDraftFromSavedOrder(orderId);
          const stateAfter = await loadOrderState(orderId);
          const response = {
            orderId,
            action: "draft-rebuild-from-saved",
            changed: true,
            before: {
              source: stateBefore.draft.source,
              summary: stateBefore.draft.summary,
            },
            after: {
              source: stateAfter.draft.source,
              summary: stateAfter.draft.summary,
            },
            consistency: stateAfter.consistency,
            diff: serializeOrderDiffView(stateAfter),
          };
          output(response, [
            chalk.green(`Draft for order #${orderId} was rebuilt from the saved order.`),
            "",
            formatOrderDraft(stateAfter),
          ].join("\n"));
          return;
        }

        const state = await loadOrderState(orderId);
        output(serializeOrderDraftView(state), formatOrderDraft(state));
        return;
      }

      if (subcommand === "diff") {
        const state = await loadOrderState(orderId);
        output(serializeOrderDiffView(state), formatOrderDiff(state));
        return;
      }

      if (subcommand === "has") {
        const productId = extraArgs[1];
        if (!productId) {
          die(new Error("Usage: order <id> has <productId>"));
        }

        const state = await loadOrderState(orderId);
        const result = serializeOrderPresenceView(state, productId);
        output(result, formatOrderPresence(result));
        return;
      }

      if (subcommand === "find") {
        const matchText = requireNonEmptyOption(opts.match, "--match");
        const state = await loadOrderState(orderId);
        const matches = findOrderMatches(state, matchText);
        output(serializeOrderMatchesView(state, matchText, matches), formatOrderMatches(matchText, matches, state.editability));
        return;
      }

      if (subcommand === "repeat") {
        const [cartBefore, repeatPreview] = await Promise.all([
          getCart(),
          getRepeatOrderPreview(orderId),
        ]);
        const repeatPlan = buildRepeatOrderPlan(repeatPreview.results);
        const before = buildCartSnapshot(cartBefore);
        const noop = cartMatchesRepeatPlan(cartBefore, repeatPlan);

        if (!noop) {
          const confirmed = await confirmOrderRepeatAction(orderId, before, repeatPlan, opts.yes);
          if (confirmed === false) {
            return;
          }
        }

        const cartAfter = noop
          ? cartBefore
          : await replaceCartLines(repeatPlan.cartLines);
        const after = buildCartSnapshot(cartAfter);
        const result: OrderRepeatCommandResult = {
          orderId,
          action: "repeat",
          changed: !noop,
          noop,
          semantics: {
            replacesCart: true,
            createsDraft: false,
            mergesIntoOpenOrder: false,
          },
          repeated: {
            nextPage: repeatPreview.next_page,
            endpointLineCount: repeatPlan.endpointLineCount,
            mergedLineCount: repeatPlan.summary.lineCount,
            summary: repeatPlan.summary,
            lines: repeatPlan.lines,
          },
          cart: {
            replacedExistingLines: before.lineCount > 0,
            before,
            after,
            openOrderIdPreserved: before.openOrderId === after.openOrderId,
          },
        };

        output(result, formatOrderRepeat(result));
        return;
      }

      if (subcommand === "add") {
        const productId = extraArgs[1];
        if (!productId) die(new Error("Usage: order <id> add <productId> [-q N]"));
        const stateBefore = await loadOrderState(orderId);
        requireEditableOrderForMutation(stateBefore, orderId, "edit the draft");
        const qty = parsePositiveInteger(opts.qty, "Quantity") ?? 1;
        const draft = cloneDraftCart(stateBefore.draft.raw);
        const { existedBefore, line } = addDraftProduct(draft, productId, qty);

        await updateDraftCart(orderId, draft);
        const stateAfter = await tryLoadOrderState(orderId);
        const fallbackName = line.product?.display_name ?? `product ${productId}`;
        const result = buildOrderMutationResponse(
          "add",
          orderId,
          productId,
          qty,
          existedBefore,
          fallbackName,
          line.quantity,
          false,
          stateAfter
        );

        output(result, formatOrderMutationText(result));
        return;

      } else if (subcommand === "remove") {
        const productId = extraArgs[1];
        if (!productId) die(new Error("Usage: order <id> remove <productId> [-q N]"));
        const stateBefore = await loadOrderState(orderId);
        requireEditableOrderForMutation(stateBefore, orderId, "edit the draft");
        const requestedQty = parsePositiveInteger(opts.qty, "Quantity");
        const draft = cloneDraftCart(stateBefore.draft.raw);
        const existing = draft.lines.find((l) => l.product_id === productId);
        if (!existing) die(new Error(`Product ${productId} not found in order #${orderId}`));

        const qty = requestedQty ?? existing.quantity;
        const fallbackName = existing.product?.display_name ?? `product ${productId}`;
        const removal = removeDraftProduct(draft, productId, qty);

        await updateDraftCart(orderId, draft);
        const stateAfter = await tryLoadOrderState(orderId);

        const result = buildOrderMutationResponse(
          "remove",
          orderId,
          productId,
          removal.removedQty,
          true,
          fallbackName,
          removal.resultingQuantity,
          removal.removedFromDraft,
          stateAfter
        );

        output(result, formatOrderMutationText(result));
        return;

      } else if (subcommand === "replace") {
        if (extraArgs[1] && opts.fromQuery) {
          die(new Error("Use either <oldProductId> or --from-query, not both."));
        }
        if (extraArgs[2] && opts.toQuery) {
          die(new Error("Use either <newProductId> or --to-query, not both."));
        }

        const stateBefore = await loadOrderState(orderId);
        requireEditableOrderForMutation(stateBefore, orderId, "replace draft products");
        const fromQuery = opts.fromQuery?.trim();
        const toQuery = opts.toQuery?.trim();

        let oldProductId = extraArgs[1];
        if (!oldProductId) {
          const query = requireNonEmptyOption(fromQuery, "--from-query");
          const draftMatches = findOrderMatches(stateBefore, query).filter((match) => match.draft.present);
          const fromMatch = requireSingleOrderMatch(draftMatches, query, "draft");
          oldProductId = fromMatch.productId;
        }

        let newProductId = extraArgs[2];
        let resolvedTargetHit: ProductHit | null = null;
        if (!newProductId) {
          const query = requireNonEmptyOption(toQuery, "--to-query");
          resolvedTargetHit = await resolveProductQuery(query);
          newProductId = resolvedTargetHit.id;
        }

        if (!oldProductId || !newProductId) {
          die(new Error("Usage: order <id> replace <oldProductId> <newProductId> [-q N] or order <id> replace --from-query <text> --to-query <text>"));
        }

        if (oldProductId === newProductId) {
          die(new Error("Replacement source and target must be different products."));
        }

        const presenceBefore = getOrderPresence(stateBefore, oldProductId);
        if (!presenceBefore.draft.present) {
          die(new Error(`Product ${oldProductId} is not present in the current draft for order #${orderId}.`));
        }

        const replacementQty = parsePositiveInteger(opts.qty, "Quantity") ?? presenceBefore.draft.quantity;
        const draft = cloneDraftCart(stateBefore.draft.raw);
        removeDraftProduct(draft, oldProductId, presenceBefore.draft.quantity);
        addDraftProduct(draft, newProductId, replacementQty);
        await updateDraftCart(orderId, draft);

        const stateAfter = await tryLoadOrderState(orderId);
        const oldName = presenceBefore.productName ?? `product ${oldProductId}`;
        const newName = resolvedTargetHit?.display_name
          ?? stateAfter?.draft.lines.find((line) => line.productId === newProductId)?.productName
          ?? `product ${newProductId}`;
        const response = {
          orderId,
          action: "replace",
          from: {
            productId: oldProductId,
            productName: oldName,
            query: fromQuery ?? null,
            removedQuantity: presenceBefore.draft.quantity,
          },
          to: {
            productId: newProductId,
            productName: newName,
            query: toQuery ?? null,
            addedQuantity: replacementQty,
          },
          draft: stateAfter
            ? {
                source: stateAfter.draft.source,
                cartId: stateAfter.draft.cartId,
                summary: stateAfter.draft.summary,
              }
            : null,
          diff: stateAfter ? serializeOrderDiffView(stateAfter) : null,
          validation: stateAfter ? validateOrderSave(stateAfter) : null,
        };

        const lines: string[] = [
          chalk.green(`Replaced ${oldProductId} ${oldName} with ${newProductId} ${newName} x${replacementQty} in order #${orderId}`),
        ];

        if (stateAfter) {
          const validation = validateOrderSave(stateAfter);
          lines.push(chalk.dim(`Draft: ${formatDraftSummary(stateAfter.draft.summary)} (${stateAfter.draft.source === "draft" ? "/cart/draft/" : "/cart/ fallback"})`));
          lines.push("");
          lines.push(formatOrderDiff(stateAfter));
          lines.push("");
          lines.push(formatOrderSaveDryRun(validation));
        }

        output(response, lines.join("\n"));
        return;

      } else if (subcommand === "ensure-minimum") {
        const fillerProductId = requireNonEmptyOption(opts.product, "--product");
        const stateBefore = await loadOrderState(orderId);
        requireEditableOrderForMutation(stateBefore, orderId, "edit the draft");
        const currentPresence = getOrderPresence(stateBefore, fillerProductId);

        let fillerName = currentPresence.productName ?? `product ${fillerProductId}`;
        let fillerUnitPrice = stateBefore.draft.lines.find((line) => line.productId === fillerProductId)?.unitPrice
          ?? stateBefore.saved.lines.find((line) => line.productId === fillerProductId)?.unitPrice
          ?? null;

        let resolvedFillerHit: ProductHit | null = null;
        if (fillerUnitPrice === null || currentPresence.productName === null) {
          resolvedFillerHit = await resolveProductById(fillerProductId);
          fillerName = currentPresence.productName ?? resolvedFillerHit.display_name;
          fillerUnitPrice = fillerUnitPrice ?? parseMoney(resolvedFillerHit.price_instructions?.unit_price) ?? null;
        }

        const plan = calculateEnsureMinimumPlan(stateBefore.draft.summary.subtotal, fillerUnitPrice);
        if (plan.alreadySatisfied || !plan.feasible || plan.quantityNeeded === null) {
          const validation = validateOrderSave(stateBefore);
          const response = {
            orderId,
            action: "ensure-minimum",
            changed: false,
            product: {
              id: fillerProductId,
              name: fillerName,
              unitPrice: fillerUnitPrice,
              unitPriceText: plan.unitPriceText,
            },
            plan,
            validation,
          };
          output(
            response,
            [
              formatEnsureMinimumPlan(plan),
              "",
              formatOrderSaveDryRun(validation),
            ].join("\n")
          );
          return;
        }

        const draft = cloneDraftCart(stateBefore.draft.raw);
        addDraftProduct(draft, fillerProductId, plan.quantityNeeded);
        await updateDraftCart(orderId, draft);

        const stateAfter = await tryLoadOrderState(orderId);
        const validation = stateAfter ? validateOrderSave(stateAfter) : null;
        const response = {
          orderId,
          action: "ensure-minimum",
          changed: true,
          product: {
            id: fillerProductId,
            name: fillerName,
            unitPrice: fillerUnitPrice,
            unitPriceText: plan.unitPriceText,
          },
          addedQuantity: plan.quantityNeeded,
          plan,
          draft: stateAfter
            ? {
                source: stateAfter.draft.source,
                cartId: stateAfter.draft.cartId,
                summary: stateAfter.draft.summary,
              }
            : null,
          diff: stateAfter ? serializeOrderDiffView(stateAfter) : null,
          validation,
        };

        const lines: string[] = [
          chalk.green(`Added ${plan.quantityNeeded}x ${fillerName} to order #${orderId} to cover a ${plan.gapText} minimum-order gap`),
          formatEnsureMinimumPlan(plan),
        ];

        if (stateAfter && validation) {
          lines.push("");
          lines.push(chalk.dim(`Draft: ${formatDraftSummary(stateAfter.draft.summary)} (${stateAfter.draft.source === "draft" ? "/cart/draft/" : "/cart/ fallback"})`));
          lines.push("");
          lines.push(formatOrderSaveDryRun(validation));
        }

        output(response, lines.join("\n"));
        return;

      } else if (subcommand === "slot") {
        const slotId = requireNonEmptyOption(extraArgs[1], "slotId");
        const stateBefore = await loadOrderState(orderId);
        requireEditableOrderForMutation(stateBefore, orderId, "reschedule delivery");
        if (!stateBefore.order.address?.id) {
          die(new Error(`Order #${orderId} has no delivery address. Cannot update slot.`));
        }

        if (hasRequestedOrderSlot(stateBefore.order, slotId)) {
          const response = buildOrderSlotUpdateResponse(orderId, stateBefore.order, stateBefore.order, slotId);
          output(response, formatOrderSlotUpdate(response));
          return;
        }

        const updatedOrder = await updateOrderDeliveryInfo(orderId, slotId, {
          id: stateBefore.order.address.id,
          address: stateBefore.order.address.address,
          town: stateBefore.order.address.town,
          postal_code: stateBefore.order.address.postal_code,
        });

        const response = buildOrderSlotUpdateResponse(orderId, stateBefore.order, updatedOrder, slotId);
        output(response, formatOrderSlotUpdate(response));
        return;

      } else if (subcommand === "summary") {
        const state = await loadOrderState(orderId);
        const mode = getSummaryMode(opts);
        output(serializeOrderSummaryView(state, mode), formatOrderSummary(state, mode));
        return;

      } else if (subcommand === "save") {
        if (opts.dryRun) {
          const state = await loadOrderState(orderId);
          const result = validateOrderSave(state);
          output(result, formatOrderSaveDryRun(result));
          return;
        }

        const state = await loadOrderState(orderId);
        requireEditableOrderForMutation(state, orderId, "save changes");
        const validation = validateOrderSave(state);
        if (validation.status === "noop") {
          output(
            {
              orderId,
              saved: false,
              noop: true,
              forced: Boolean(opts.force),
              validation,
            },
            chalk.cyan(`Order #${orderId} has no pending draft changes to save.`)
          );
          return;
        }
        requireSaveableDraft(validation, orderId, opts.force);
        const result = await saveOrderDraft(orderId);
        output(
          {
            orderId,
            ...result,
            forced: Boolean(opts.force),
            validation,
          },
          chalk.green(`Order #${orderId} saved: ${result.products_count} products, ${result.price}€`)
        );
        return;

      } else if (subcommand === "export") {
        const format = requireNonEmptyOption(opts.format, "--format").toLocaleLowerCase("es-ES");
        const state = await loadOrderState(orderId);
        const validation = validateOrderSave(state);
        const exportedAt = new Date().toISOString();
        const deliveryFeeText = validation.projected.deliveryFeeText
          ?? (state.order.summary?.slot
            ? `${state.order.summary.slot}€`
            : state.order.slot?.price
              ? `${state.order.slot.price}€`
              : null);
        const totalText = validation.projected.totalText
          ?? (!state.diff.hasChanges && state.order.summary?.total
            ? `${state.order.summary.total}€`
            : null);
        const draftChangesText = state.diff.hasChanges
          ? `${state.diff.counts.added} added, ${state.diff.counts.removed} removed, ${state.diff.counts.quantityChanged} changed`
          : "none";
        const consistencyText = state.consistency.suspicious
          ? `suspicious (${state.consistency.errors.length} issue${state.consistency.errors.length === 1 ? "" : "s"})`
          : "no suspicious draft state detected";
        const warningText = state.consistency.warnings.length > 0
          ? `${state.consistency.warnings.length} warning${state.consistency.warnings.length === 1 ? "" : "s"}`
          : "none";

        if (format === "json") {
          const data = {
            orderId,
            format: "json",
            exportedAt,
            order: serializeOrderDetail(state.order),
            editability: serializeOrderEditability(state.editability),
            saved: serializeOrderCollection(state.saved),
            draft: {
              source: state.draft.source,
              fallbackError: state.draft.fallbackError ?? null,
              ...serializeOrderCollection(state.draft),
            },
            diff: serializeOrderDiffView(state),
            consistency: state.consistency,
            validation,
          };
          if (program.opts().json) {
            output(data, "");
          } else {
            console.log(JSON.stringify(data, null, 2));
          }
          return;
        }

        const markdownLines = [
          `# Order #${orderId}`,
          "",
          `- Draft source: ${state.draft.source}`,
          `- Editable: ${state.editability.message}`,
          `- Products: ${state.draft.summary.totalQuantity} units across ${state.draft.summary.lineCount} lines`,
          `- Subtotal: ${state.draft.summary.subtotalText ?? "unknown"}`,
          `- Delivery fee: ${deliveryFeeText ?? "unknown"}`,
          `- Total: ${totalText ?? "unknown"}`,
          `- Draft changes: ${draftChangesText}`,
          `- Consistency: ${consistencyText}`,
          `- Warnings: ${warningText}`,
          "",
          "## Lines",
          "",
          ...state.draft.lines.map((line) => `- ${line.productId} ${line.productName} x${line.quantity} (${line.subtotalText ?? "N/A"})`),
        ];
        const markdown = markdownLines.join("\n");
        const text = [
          `Order #${orderId}`,
          `Draft source: ${state.draft.source}`,
          `Editable: ${state.editability.message}`,
          `Products: ${state.draft.summary.totalQuantity} units across ${state.draft.summary.lineCount} lines`,
          `Subtotal: ${state.draft.summary.subtotalText ?? "unknown"}`,
          `Delivery fee: ${deliveryFeeText ?? "unknown"}`,
          `Total: ${totalText ?? "unknown"}`,
          `Draft changes: ${draftChangesText}`,
          `Consistency: ${consistencyText}`,
          `Warnings: ${warningText}`,
          "",
          ...state.draft.lines.map((line) => `- ${line.productId} ${line.productName} x${line.quantity} (${line.subtotalText ?? "N/A"})`),
        ].join("\n");

        const content = format === "md" ? markdown : format === "txt" ? text : null;
        if (content === null) {
          throw new CliError(`Unsupported export format: ${format}`, {
            code: "UNSUPPORTED_EXPORT_FORMAT",
            hint: "Use --format json, md, or txt.",
          });
        }

        const data = {
          orderId,
          format,
          exportedAt,
          editability: serializeOrderEditability(state.editability),
          content,
        };
        output(data, content);
        return;

      } else {
        // Default: show order detail
        const order = await getOrder(orderId);
        const lines: string[] = [
          chalk.bold(`Order #${order.id}`),
          `  Status: ${order.status_ui}`,
          `  Items: ${order.products_count}`,
          `  Products: ${order.summary?.products ?? order.price}€`,
        ];
        if (order.slot) {
          lines.push(`  Delivery: ${formatSlotRange(new Date(order.slot.start), new Date(order.slot.end), order.slot.timezone ?? order.timezone)} (${order.slot.price}€)`);
        }
        if (order.address) {
          lines.push(`  Address: ${order.address.address}, ${order.address.town} ${order.address.postal_code}`);
        }
        if (order.summary) {
          lines.push(chalk.bold(`  Total: ${order.summary.total}€`));
        }
        output(order, lines.join("\n"));
      }
    } catch (e) { die(e); }
  });

// ── Shopping Lists ────────────────────────────────────────────────
program
  .command("lists")
  .description("View shopping lists")
  .action(async () => {
    try {
      const lists = await getShoppingLists();
      output(lists, formatShoppingLists(lists));
    } catch (e) { die(e); }
  });

program
  .command("list <id>")
  .description("View products in a shopping list")
  .action(async (id) => {
    try {
      const list = await getShoppingList(id);
      output(
        list,
        chalk.bold(`${list.name} (${list.products_quantity} products):\n`) + "\n" + formatShoppingListProducts(list.products)
      );
    } catch (e) { die(e); }
  });

// ── Addresses ────────────────────────────────────────────────────
program
  .command("addresses")
  .description("List delivery addresses")
  .action(async () => {
    try {
      const addresses = await getAddresses();
      output(addresses, formatAddresses(addresses));
    } catch (e) { die(e); }
  });

// ── Delivery Slots ───────────────────────────────────────────────
program
  .command("slots")
  .description("Show available delivery slots")
  .option("-a, --address <id>", "Address ID (uses first address if omitted)")
  .action(async (opts) => {
    try {
      let addressId = opts.address ? parseInt(opts.address) : undefined;
      if (!addressId) {
        const addresses = await getAddresses();
        if (addresses.length === 0) {
          die(new Error("No delivery addresses found"));
        }
        addressId = addresses[0].id;
        if (!program.opts().json) {
          console.log(chalk.dim(`Using address: ${addresses[0].address}, ${addresses[0].town}\n`));
        }
      }
      const slots = await getSlots(addressId);
      output(slots, formatSlots(slots));
    } catch (e) { die(e); }
  });

// ── Checkout ─────────────────────────────────────────────────────
const checkout = program
  .command("checkout")
  .description("Manage checkout process")
  .option("--checkout-id <id>", "Override stored checkout ID"); // for default action; subcommands re-declare

/** Resolve checkout ID from --checkout-id flag or stored state */
function resolveCheckoutId(opts: { checkoutId?: string }): number {
  if (opts.checkoutId) {
    const id = parseInt(opts.checkoutId, 10);
    if (isNaN(id)) throw new Error(`Invalid checkout ID: "${opts.checkoutId}"`);
    return id;
  }
  const state = getState();
  if (state.lastCheckoutId) return state.lastCheckoutId;
  throw new Error("No active checkout. Run 'mercadona checkout create' first.");
}

// Default: show active checkout
checkout.action(async (opts) => {
  try {
    const id = resolveCheckoutId(opts);
    const co = await getCheckout(id);
    output(co, formatCheckout(co));
  } catch (e) { die(e); }
});

checkout
  .command("create")
  .description("Create a new checkout from current cart")
  .action(async () => {
    try {
      const co = await createCheckout();
      saveCheckoutId(co.id);
      output(co, formatCheckout(co));
    } catch (e) { die(e); }
  });

checkout
  .command("slot <slotId>")
  .description("Assign a delivery slot to the checkout")
  .option("--checkout-id <id>", "Override stored checkout ID")
  .action(async (slotId, opts, command) => {
    try {
      const id = resolveCheckoutId(mergeCommandOptions(opts, command));
      const co = await getCheckout(id);
      if (!co.address) {
        die(new Error("Checkout has no address. Cannot assign slot."));
      }
      const updated = await selectSlot(id, slotId, co.address);
      output(updated, formatCheckout(updated));
    } catch (e) { die(e); }
  });

checkout
  .command("confirm")
  .description("Confirm the order")
  .option("--checkout-id <id>", "Override stored checkout ID")
  .option("--yes", "Skip confirmation prompt")
  .action(async (opts, command) => {
    try {
      const resolvedOpts = mergeCommandOptions(opts, command);
      const id = resolveCheckoutId(resolvedOpts);
      const co = await getCheckout(id);

      if (!program.opts().json) {
        console.log(formatCheckout(co));
        console.log();
      }

      if (!resolvedOpts.yes) {
        if (program.opts().json) {
          die(new Error("Pass --yes to confirm order in JSON mode"));
        }
        const answer = await askConfirmation(chalk.bold("Confirm order? (yes/no): "));
        if (answer !== "yes" && answer !== "y") {
          console.log(chalk.dim("Order cancelled."));
          return;
        }
      }

      const result = await confirmCheckout(id);
      const interpretation = interpretCheckoutConfirmResult(id, result);
      if (interpretation.clearStoredCheckoutId) {
        clearCheckoutId();
      } else if (interpretation.keepStoredCheckoutId) {
        saveCheckoutId(id);
      }

      const lines = [
        interpretation.kind === "confirmed"
          ? chalk.green(interpretation.message)
          : chalk.yellow(interpretation.message),
      ];
      if (interpretation.detail) {
        lines.push(chalk.dim(interpretation.detail));
      }

      output(result, lines.join("\n"));
    } catch (e) { die(e); }
  });

checkout
  .command("status")
  .description("Check checkout status")
  .option("--checkout-id <id>", "Override stored checkout ID")
  .action(async (opts, command) => {
    try {
      const id = resolveCheckoutId(mergeCommandOptions(opts, command));
      const status = await getCheckoutStatus(id);
      const interpretation = interpretCheckoutStatus(id, status);
      const lines = [`Checkout #${id}: ${chalk.bold(status.state)}`];
      if (interpretation.hint) {
        lines.push(chalk.dim(interpretation.hint));
      }
      output(status, lines.join("\n"));
    } catch (e) { die(e); }
  });

program.parse();

