import {
  getDraftCartWithSource,
  getOrder,
  getOrderCart,
  type DraftCart,
  type DraftCartLine,
  type DraftCartResult,
  type DraftCartSource,
  type OrderCart,
  type OrderLine,
  type OrderSummary,
} from "./api/orders.js";

export const MINIMUM_ORDER_SUBTOTAL_EUR = 60;

export interface NormalizedOrderLine {
  lineId: number | null;
  productId: string;
  productName: string;
  quantity: number;
  sources: string[];
  unitPrice: number | null;
  unitPriceText: string | null;
  subtotal: number | null;
  subtotalText: string | null;
  hasProductMetadata: boolean;
}

export interface LineCollectionSummary {
  lineCount: number;
  totalQuantity: number;
  subtotal: number | null;
  subtotalText: string | null;
  subtotalKnown: boolean;
}

export interface OrderCollectionState<TRaw> {
  cartId: string;
  raw: TRaw;
  lines: NormalizedOrderLine[];
  summary: LineCollectionSummary;
}

export interface DraftCollectionState extends OrderCollectionState<DraftCart> {
  source: DraftCartSource;
  fallbackError?: DraftCartResult["fallbackError"];
}

export interface OrderDiffEntry {
  change: "added" | "removed" | "quantity_changed" | "unchanged";
  productId: string;
  productName: string;
  savedLineId: number | null;
  draftLineId: number | null;
  savedQuantity: number;
  draftQuantity: number;
  deltaQuantity: number;
  unitPrice: number | null;
  unitPriceText: string | null;
  savedSubtotal: number | null;
  draftSubtotal: number | null;
  savedSources: string[];
  draftSources: string[];
}

export interface OrderDiffResult {
  added: OrderDiffEntry[];
  removed: OrderDiffEntry[];
  quantityChanged: OrderDiffEntry[];
  unchanged: OrderDiffEntry[];
  counts: {
    added: number;
    removed: number;
    quantityChanged: number;
    unchanged: number;
  };
  delta: {
    lineCount: number;
    totalQuantity: number;
    subtotal: number | null;
    subtotalText: string | null;
    subtotalKnown: boolean;
  };
  hasChanges: boolean;
}

export interface OrderPresenceResult {
  orderId: number;
  productId: string;
  productName: string | null;
  saved: {
    present: boolean;
    quantity: number;
    lineId: number | null;
  };
  draft: {
    present: boolean;
    quantity: number;
    lineId: number | null;
    source: DraftCartSource;
  };
  diffStatus: OrderDiffEntry["change"] | "missing";
}

export interface OrderFindMatchResult {
  productId: string;
  productName: string;
  saved: {
    present: boolean;
    quantity: number;
    lineId: number | null;
  };
  draft: {
    present: boolean;
    quantity: number;
    lineId: number | null;
  };
  location: "saved" | "draft" | "both";
  diffStatus: OrderDiffEntry["change"] | "missing";
}

export interface EnsureMinimumPlan {
  threshold: number;
  thresholdText: string;
  currentSubtotal: number | null;
  currentSubtotalText: string | null;
  gap: number | null;
  gapText: string | null;
  unitPrice: number | null;
  unitPriceText: string | null;
  quantityNeeded: number | null;
  projectedSubtotal: number | null;
  projectedSubtotalText: string | null;
  alreadySatisfied: boolean;
  feasible: boolean;
  reason: string | null;
}

export interface DraftConsistencyFinding {
  code: string;
  severity: "error" | "warning";
  message: string;
  productIds?: string[];
}

export interface DraftConsistencyReport {
  suspicious: boolean;
  errors: DraftConsistencyFinding[];
  warnings: DraftConsistencyFinding[];
}

export interface OrderEditabilityAssessment {
  editable: boolean | null;
  reasonCode: "editable" | "cutoff_passed" | "status_locked" | "unknown";
  message: string;
  source: "changes_until" | "slot_cutoff_time" | "status" | "unknown";
  changesUntil: string | null;
  cutoffPassed: boolean | null;
  evaluatedAt: string;
  statusUi: string;
  statusCode: number | null;
}

export interface OrderSaveDryRun {
  orderId: number;
  dryRun: true;
  status: "valid" | "invalid" | "unknown" | "noop";
  canSave: boolean | null;
  draftSource: DraftCartSource;
  projected: {
    lineCount: number;
    productsCount: number;
    subtotal: number | null;
    subtotalText: string | null;
    subtotalKnown: boolean;
    deliveryFee: number | null;
    deliveryFeeText: string | null;
    deliveryFeeKnown: boolean;
    total: number | null;
    totalText: string | null;
    totalKnown: boolean;
  };
  minimumOrder: {
    threshold: number;
    thresholdText: string;
    subtotal: number | null;
    subtotalText: string | null;
    subtotalKnown: boolean;
    passed: boolean | null;
  };
  availability: {
    detectable: boolean;
    passed: boolean | null;
    message: string;
  };
  editability: OrderEditabilityAssessment;
  consistency: DraftConsistencyReport;
  issues: string[];
  warnings: string[];
}

export interface LoadedOrderState {
  orderId: number;
  order: OrderSummary;
  saved: OrderCollectionState<OrderCart>;
  draft: DraftCollectionState;
  diff: OrderDiffResult;
  editability: OrderEditabilityAssessment;
  consistency: DraftConsistencyReport;
}

function roundMoney(amount: number): number {
  return Math.round(amount * 100) / 100;
}

export function parseMoney(value?: string | null): number | null {
  if (!value) {
    return null;
  }

  const normalized = value.replace(",", ".").replace(/[^0-9.-]/g, "").trim();
  if (!normalized) {
    return null;
  }

  const parsed = Number.parseFloat(normalized);
  return Number.isFinite(parsed) ? roundMoney(parsed) : null;
}

export function formatMoneyValue(amount: number | null): string | null {
  if (amount === null) {
    return null;
  }
  return `${amount.toFixed(2)}€`;
}

export function restoreSavedSourcesForFallbackLines(
  draftLines: NormalizedOrderLine[],
  savedByProductId: Map<string, NormalizedOrderLine>
): NormalizedOrderLine[] {
  let changed = false;
  const restored = draftLines.map((line) => {
    const saved = savedByProductId.get(line.productId);
    if (!saved || saved.quantity !== line.quantity) {
      return line;
    }

    const sameLineId = saved.lineId === line.lineId;
    const sameSources = saved.sources.length === line.sources.length
      && saved.sources.every((source, index) => line.sources[index] === source);
    if (sameLineId && sameSources) {
      return line;
    }

    changed = true;
    return {
      ...line,
      lineId: saved.lineId,
      sources: [...saved.sources],
    };
  });

  return changed ? restored : draftLines;
}

function summarizeNormalizedLines(
  lines: NormalizedOrderLine[],
  subtotalOverride?: number | null
): LineCollectionSummary {
  const lineCount = lines.length;
  const totalQuantity = lines.reduce((sum, line) => sum + line.quantity, 0);

  if (subtotalOverride !== undefined && subtotalOverride !== null) {
    return {
      lineCount,
      totalQuantity,
      subtotal: subtotalOverride,
      subtotalText: formatMoneyValue(subtotalOverride),
      subtotalKnown: true,
    };
  }

  if (lines.length === 0) {
    return {
      lineCount,
      totalQuantity,
      subtotal: 0,
      subtotalText: formatMoneyValue(0),
      subtotalKnown: true,
    };
  }

  if (lines.some((line) => line.subtotal === null)) {
    return {
      lineCount,
      totalQuantity,
      subtotal: null,
      subtotalText: null,
      subtotalKnown: false,
    };
  }

  const subtotal = roundMoney(lines.reduce((sum, line) => sum + (line.subtotal ?? 0), 0));
  return {
    lineCount,
    totalQuantity,
    subtotal,
    subtotalText: formatMoneyValue(subtotal),
    subtotalKnown: true,
  };
}

function normalizeProductName(productId: string, displayName?: string | null): string {
  const cleanName = displayName?.trim();
  return cleanName && cleanName.length > 0 ? cleanName : `Product ${productId}`;
}

function getUnitPriceText(value?: string | null): string | null {
  const parsed = parseMoney(value);
  return parsed === null ? null : formatMoneyValue(parsed);
}

function normalizeSavedLine(line: OrderLine): NormalizedOrderLine {
  const unitPrice = parseMoney(line.product.price_instructions?.unit_price);
  const subtotal = unitPrice === null ? null : roundMoney(unitPrice * line.quantity);
  return {
    lineId: line.id,
    productId: line.product_id,
    productName: normalizeProductName(line.product_id, line.product.display_name),
    quantity: line.quantity,
    sources: line.sources,
    unitPrice,
    unitPriceText: getUnitPriceText(line.product.price_instructions?.unit_price),
    subtotal,
    subtotalText: formatMoneyValue(subtotal),
    hasProductMetadata: true,
  };
}

function normalizeDraftLine(
  line: DraftCartLine,
  fallback?: NormalizedOrderLine
): NormalizedOrderLine {
  const unitPrice = parseMoney(line.product?.price_instructions?.unit_price) ?? fallback?.unitPrice ?? null;
  const subtotal = unitPrice === null ? null : roundMoney(unitPrice * line.quantity);

  return {
    lineId: line.id ?? fallback?.lineId ?? null,
    productId: line.product_id,
    productName: normalizeProductName(line.product_id, line.product?.display_name ?? fallback?.productName),
    quantity: line.quantity,
    sources: line.sources,
    unitPrice,
    unitPriceText: formatMoneyValue(unitPrice),
    subtotal,
    subtotalText: formatMoneyValue(subtotal),
    hasProductMetadata: Boolean(line.product?.display_name ?? fallback?.productName),
  };
}

export function normalizeSavedOrderLines(lines: OrderLine[]): NormalizedOrderLine[] {
  return lines.map(normalizeSavedLine);
}

export function normalizeDraftOrderLines(
  lines: DraftCartLine[],
  savedByProductId?: Map<string, NormalizedOrderLine>
): NormalizedOrderLine[] {
  return lines.map((line) => normalizeDraftLine(line, savedByProductId?.get(line.product_id)));
}

function compareEntries(a: OrderDiffEntry, b: OrderDiffEntry): number {
  return a.productName.localeCompare(b.productName, "es", { sensitivity: "base" })
    || a.productId.localeCompare(b.productId, "es", { sensitivity: "base" });
}

export function buildOrderDiff(
  savedLines: NormalizedOrderLine[],
  draftLines: NormalizedOrderLine[]
): OrderDiffResult {
  const savedMap = new Map(savedLines.map((line) => [line.productId, line]));
  const draftMap = new Map(draftLines.map((line) => [line.productId, line]));
  const productIds = new Set<string>([...savedMap.keys(), ...draftMap.keys()]);

  const entries: OrderDiffEntry[] = [];

  for (const productId of productIds) {
    const saved = savedMap.get(productId);
    const draft = draftMap.get(productId);

    let change: OrderDiffEntry["change"];
    if (saved && draft) {
      change = saved.quantity === draft.quantity ? "unchanged" : "quantity_changed";
    } else if (draft) {
      change = "added";
    } else {
      change = "removed";
    }

    entries.push({
      change,
      productId,
      productName: draft?.productName ?? saved?.productName ?? normalizeProductName(productId),
      savedLineId: saved?.lineId ?? null,
      draftLineId: draft?.lineId ?? null,
      savedQuantity: saved?.quantity ?? 0,
      draftQuantity: draft?.quantity ?? 0,
      deltaQuantity: (draft?.quantity ?? 0) - (saved?.quantity ?? 0),
      unitPrice: draft?.unitPrice ?? saved?.unitPrice ?? null,
      unitPriceText: draft?.unitPriceText ?? saved?.unitPriceText ?? null,
      savedSubtotal: saved?.subtotal ?? null,
      draftSubtotal: draft?.subtotal ?? null,
      savedSources: saved?.sources ?? [],
      draftSources: draft?.sources ?? [],
    });
  }

  const added = entries.filter((entry) => entry.change === "added").sort(compareEntries);
  const removed = entries.filter((entry) => entry.change === "removed").sort(compareEntries);
  const quantityChanged = entries.filter((entry) => entry.change === "quantity_changed").sort(compareEntries);
  const unchanged = entries.filter((entry) => entry.change === "unchanged").sort(compareEntries);

  const savedSummary = summarizeNormalizedLines(savedLines);
  const draftSummary = summarizeNormalizedLines(draftLines);
  const subtotal = savedSummary.subtotal !== null && draftSummary.subtotal !== null
    ? roundMoney(draftSummary.subtotal - savedSummary.subtotal)
    : null;

  return {
    added,
    removed,
    quantityChanged,
    unchanged,
    counts: {
      added: added.length,
      removed: removed.length,
      quantityChanged: quantityChanged.length,
      unchanged: unchanged.length,
    },
    delta: {
      lineCount: draftLines.length - savedLines.length,
      totalQuantity: draftLines.reduce((sum, line) => sum + line.quantity, 0)
        - savedLines.reduce((sum, line) => sum + line.quantity, 0),
      subtotal,
      subtotalText: formatMoneyValue(subtotal),
      subtotalKnown: subtotal !== null,
    },
    hasChanges: added.length > 0 || removed.length > 0 || quantityChanged.length > 0,
  };
}

export function getOrderPresence(state: LoadedOrderState, productId: string): OrderPresenceResult {
  const savedLine = state.saved.lines.find((line) => line.productId === productId);
  const draftLine = state.draft.lines.find((line) => line.productId === productId);
  const diffEntry = [
    ...state.diff.added,
    ...state.diff.removed,
    ...state.diff.quantityChanged,
    ...state.diff.unchanged,
  ].find((entry) => entry.productId === productId);

  return {
    orderId: state.orderId,
    productId,
    productName: draftLine?.productName ?? savedLine?.productName ?? null,
    saved: {
      present: Boolean(savedLine),
      quantity: savedLine?.quantity ?? 0,
      lineId: savedLine?.lineId ?? null,
    },
    draft: {
      present: Boolean(draftLine),
      quantity: draftLine?.quantity ?? 0,
      lineId: draftLine?.lineId ?? null,
      source: state.draft.source,
    },
    diffStatus: diffEntry?.change ?? "missing",
  };
}

function normalizeSearchText(value: string): string {
  return value
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLocaleLowerCase("es-ES")
    .trim();
}

export function findOrderMatches(state: LoadedOrderState, matchText: string): OrderFindMatchResult[] {
  const normalizedMatch = normalizeSearchText(matchText);
  if (!normalizedMatch) {
    return [];
  }

  const productIds = new Set<string>([
    ...state.saved.lines.map((line) => line.productId),
    ...state.draft.lines.map((line) => line.productId),
  ]);

  const results: OrderFindMatchResult[] = [];

  for (const productId of productIds) {
    const presence = getOrderPresence(state, productId);
    const searchableName = normalizeSearchText(presence.productName ?? `Product ${productId}`);

    if (!searchableName.includes(normalizedMatch) && !productId.includes(matchText.trim())) {
      continue;
    }

    results.push({
      productId,
      productName: presence.productName ?? `Product ${productId}`,
      saved: presence.saved,
      draft: {
        present: presence.draft.present,
        quantity: presence.draft.quantity,
        lineId: presence.draft.lineId,
      },
      location: presence.saved.present && presence.draft.present
        ? "both"
        : presence.saved.present
          ? "saved"
          : "draft",
      diffStatus: presence.diffStatus,
    });
  }

  return results.sort((a, b) =>
    a.productName.localeCompare(b.productName, "es", { sensitivity: "base" })
      || a.productId.localeCompare(b.productId, "es", { sensitivity: "base" })
  );
}

export function calculateEnsureMinimumPlan(
  currentSubtotal: number | null,
  unitPrice: number | null,
  threshold: number = MINIMUM_ORDER_SUBTOTAL_EUR
): EnsureMinimumPlan {
  const thresholdText = formatMoneyValue(threshold) ?? "60.00€";

  if (currentSubtotal === null) {
    return {
      threshold,
      thresholdText,
      currentSubtotal: null,
      currentSubtotalText: null,
      gap: null,
      gapText: null,
      unitPrice,
      unitPriceText: formatMoneyValue(unitPrice),
      quantityNeeded: null,
      projectedSubtotal: null,
      projectedSubtotalText: null,
      alreadySatisfied: false,
      feasible: false,
      reason: "Current draft subtotal is unknown, so the minimum-order gap cannot be calculated.",
    };
  }

  const gap = roundMoney(Math.max(0, threshold - currentSubtotal));
  if (gap <= 0) {
    return {
      threshold,
      thresholdText,
      currentSubtotal,
      currentSubtotalText: formatMoneyValue(currentSubtotal),
      gap,
      gapText: formatMoneyValue(gap),
      unitPrice,
      unitPriceText: formatMoneyValue(unitPrice),
      quantityNeeded: 0,
      projectedSubtotal: currentSubtotal,
      projectedSubtotalText: formatMoneyValue(currentSubtotal),
      alreadySatisfied: true,
      feasible: true,
      reason: null,
    };
  }

  if (unitPrice === null || unitPrice <= 0) {
    return {
      threshold,
      thresholdText,
      currentSubtotal,
      currentSubtotalText: formatMoneyValue(currentSubtotal),
      gap,
      gapText: formatMoneyValue(gap),
      unitPrice,
      unitPriceText: formatMoneyValue(unitPrice),
      quantityNeeded: null,
      projectedSubtotal: null,
      projectedSubtotalText: null,
      alreadySatisfied: false,
      feasible: false,
      reason: "The selected filler product does not have a usable unit price.",
    };
  }

  const quantityNeeded = Math.ceil(gap / unitPrice);
  const projectedSubtotal = roundMoney(currentSubtotal + quantityNeeded * unitPrice);

  return {
    threshold,
    thresholdText,
    currentSubtotal,
    currentSubtotalText: formatMoneyValue(currentSubtotal),
    gap,
    gapText: formatMoneyValue(gap),
    unitPrice,
    unitPriceText: formatMoneyValue(unitPrice),
    quantityNeeded,
    projectedSubtotal,
    projectedSubtotalText: formatMoneyValue(projectedSubtotal),
    alreadySatisfied: false,
    feasible: true,
    reason: null,
  };
}

export function inspectDraftConsistency(state: {
  order: OrderSummary;
  saved: LoadedOrderState["saved"];
  draft: LoadedOrderState["draft"];
  diff: LoadedOrderState["diff"];
}): DraftConsistencyReport {
  const errors: DraftConsistencyFinding[] = [];
  const warnings: DraftConsistencyFinding[] = [];
  const savedProductIds = new Set(state.saved.lines.map((line) => line.productId));

  if (state.draft.source === "draft" && state.saved.summary.lineCount > 0 && state.draft.summary.lineCount === 0) {
    errors.push({
      code: "EMPTY_DRAFT_WITH_SAVED_LINES",
      severity: "error",
      message: "The editable draft is empty even though the saved order still has line items.",
    });
  }

  const nonPositiveProductIds = state.draft.lines
    .filter((line) => line.quantity <= 0)
    .map((line) => line.productId);
  if (nonPositiveProductIds.length > 0) {
    errors.push({
      code: "NON_POSITIVE_DRAFT_QUANTITY",
      severity: "error",
      message: "One or more draft lines have a zero or negative quantity.",
      productIds: nonPositiveProductIds,
    });
  }

  const duplicateProductIds = findDuplicateProductIds(state.draft.lines);
  if (duplicateProductIds.length > 0) {
    errors.push({
      code: "DUPLICATE_DRAFT_PRODUCT_ID",
      severity: "error",
      message: `Draft contains duplicate product IDs: ${duplicateProductIds.join(", ")}`,
      productIds: duplicateProductIds,
    });
  }

  const missingLineMappingProductIds = state.draft.lines
    .filter((line) => savedProductIds.has(line.productId) && line.lineId === null)
    .map((line) => line.productId);
  if (missingLineMappingProductIds.length > 0) {
    errors.push({
      code: "MISSING_SAVED_LINE_MAPPING",
      severity: "error",
      message: `Existing order lines are missing saved line IDs for: ${missingLineMappingProductIds.join(", ")}`,
      productIds: missingLineMappingProductIds,
    });
  }

  const incompleteSourceProductIds = state.draft.lines
    .filter((line) => line.quantity > 0 && line.sources.length === 0)
    .map((line) => line.productId);
  if (incompleteSourceProductIds.length > 0) {
    warnings.push({
      code: "EMPTY_DRAFT_SOURCES",
      severity: "warning",
      message: `Draft lines without sources were detected: ${incompleteSourceProductIds.join(", ")}`,
      productIds: incompleteSourceProductIds,
    });
  }

  if (state.draft.source === "saved_fallback" && state.diff.hasChanges) {
    errors.push({
      code: "FALLBACK_DRAFT_WITH_CHANGES",
      severity: "error",
      message: "The CLI is showing a saved-cart fallback even though the draft appears to contain changes.",
    });
  }

  if (!state.diff.hasChanges && state.saved.summary.subtotalKnown && state.draft.summary.subtotalKnown) {
    const subtotalDelta = Math.abs((state.saved.summary.subtotal ?? 0) - (state.draft.summary.subtotal ?? 0));
    if (subtotalDelta > 0.01) {
      errors.push({
        code: "UNCHANGED_TOTAL_MISMATCH",
        severity: "error",
        message: "The saved order and draft appear unchanged, but their subtotals do not match.",
      });
    }
  }

  const missingMetadataProductIds = state.draft.lines
    .filter((line) => !line.hasProductMetadata)
    .map((line) => line.productId);
  if (missingMetadataProductIds.length > 0) {
    warnings.push({
      code: "MISSING_DRAFT_PRODUCT_METADATA",
      severity: "warning",
      message: `Draft lines without product metadata were detected: ${missingMetadataProductIds.join(", ")}`,
      productIds: missingMetadataProductIds,
    });
  }

  return {
    suspicious: errors.length > 0,
    errors,
    warnings,
  };
}

function findDuplicateProductIds(lines: NormalizedOrderLine[]): string[] {
  const seen = new Set<string>();
  const duplicates = new Set<string>();

  for (const line of lines) {
    if (seen.has(line.productId)) {
      duplicates.add(line.productId);
    }
    seen.add(line.productId);
  }

  return Array.from(duplicates).sort((a, b) => a.localeCompare(b, "es"));
}


function normalizeStatusText(value?: string | null): string {
  return value
    ?.normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLocaleLowerCase("es-ES")
    .trim() ?? "";
}

function isLockedOrderStatus(statusUi: string): boolean {
  const normalized = normalizeStatusText(statusUi);
  return ["prepar", "delivered", "entreg", "cancel", "refund", "devuelt"].some((token) =>
    normalized.includes(token)
  );
}

function formatAssessmentTimestamp(value: string, timeZone?: string | null): string {
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) {
    return value;
  }

  return parsed.toLocaleString("es-ES", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: timeZone ?? "Europe/Madrid",
  });
}

export function assessOrderEditability(
  order: OrderSummary,
  now: Date = new Date()
): OrderEditabilityAssessment {
  const changesUntil = order.changes_until ?? order.slot?.cutoff_time ?? null;
  const statusUi = order.status_ui;
  const statusCode = order.status ?? null;
  const evaluatedAt = now.toISOString();
  const timeZone = order.timezone ?? order.slot?.timezone ?? null;
  const formattedChangesUntil = changesUntil ? formatAssessmentTimestamp(changesUntil, timeZone) : null;

  if (changesUntil) {
    const cutoffTime = Date.parse(changesUntil);
    if (Number.isFinite(cutoffTime)) {
      const cutoffPassed = now.getTime() > cutoffTime;
      if (cutoffPassed) {
        return {
          editable: false,
          reasonCode: "cutoff_passed",
          message: `Order is no longer editable because changes closed at ${formattedChangesUntil ?? changesUntil}.`,
          source: order.changes_until ? "changes_until" : "slot_cutoff_time",
          changesUntil,
          cutoffPassed: true,
          evaluatedAt,
          statusUi,
          statusCode,
        };
      }

      if (!isLockedOrderStatus(statusUi)) {
        return {
          editable: true,
          reasonCode: "editable",
          message: `Order is still editable until ${formattedChangesUntil ?? changesUntil}.`,
          source: order.changes_until ? "changes_until" : "slot_cutoff_time",
          changesUntil,
          cutoffPassed: false,
          evaluatedAt,
          statusUi,
          statusCode,
        };
      }
    }
  }

  if (isLockedOrderStatus(statusUi)) {
    return {
      editable: false,
      reasonCode: "status_locked",
      message: `Order is not editable in its current status: ${statusUi}.`,
      source: "status",
      changesUntil,
      cutoffPassed: null,
      evaluatedAt,
      statusUi,
      statusCode,
    };
  }

  return {
    editable: null,
    reasonCode: "unknown",
    message: "Order editability could not be determined confidently.",
    source: "unknown",
    changesUntil,
    cutoffPassed: null,
    evaluatedAt,
    statusUi,
    statusCode,
  };
}

export function validateOrderSave(state: LoadedOrderState): OrderSaveDryRun {
  const projectedSubtotal = state.draft.summary.subtotal;
  const deliveryFee = parseMoney(state.order.summary?.slot ?? state.order.slot?.price);
  const projectedTotal = projectedSubtotal !== null && deliveryFee !== null
    ? roundMoney(projectedSubtotal + deliveryFee)
    : null;
  const minimumPassed = projectedSubtotal === null
    ? null
    : projectedSubtotal >= MINIMUM_ORDER_SUBTOTAL_EUR;
  const hasEditableDraft = state.draft.source === "draft";
  const noPendingDraftChanges = !hasEditableDraft
    && !state.diff.hasChanges
    && state.editability.editable === true;

  const issues: string[] = [];
  const warnings: string[] = [];

  if (state.editability.editable === false) {
    issues.push(state.editability.message);
  } else if (state.editability.editable === null) {
    warnings.push(state.editability.message);
  }

  for (const finding of state.consistency.errors) {
    issues.push(finding.message);
  }
  for (const finding of state.consistency.warnings) {
    warnings.push(finding.message);
  }

  if (minimumPassed === false) {
    issues.push(
      `Projected products subtotal ${formatMoneyValue(projectedSubtotal)} is below Mercadona's ${formatMoneyValue(MINIMUM_ORDER_SUBTOTAL_EUR)} minimum.`
    );
  }

  if (!state.draft.summary.subtotalKnown) {
    warnings.push("Projected subtotal is incomplete because one or more draft lines are missing unit prices.");
  }

  if (!hasEditableDraft) {
    warnings.push("No editable draft was returned; inspection is currently based on the saved order cart fallback.");
    if (noPendingDraftChanges) {
      warnings.push("No pending draft changes exist right now. Save would be a no-op until a new draft is created.");
    } else if (state.editability.editable === false) {
      warnings.push("This order appears locked, so draft mutations are blocked before hitting the API.");
    } else {
      warnings.push("Save is blocked by default until a real draft exists. Rebuild the draft or pass --force to override.");
    }
  }

  const status = issues.length > 0
    ? "invalid"
    : noPendingDraftChanges
      ? "noop"
      : !hasEditableDraft || minimumPassed === null || state.editability.editable === null
        ? "unknown"
        : "valid";

  return {
    orderId: state.orderId,
    dryRun: true,
    status,
    canSave: status === "valid" ? true : status === "invalid" || status === "noop" ? false : null,
    draftSource: state.draft.source,
    projected: {
      lineCount: state.draft.summary.lineCount,
      productsCount: state.draft.summary.totalQuantity,
      subtotal: projectedSubtotal,
      subtotalText: state.draft.summary.subtotalText,
      subtotalKnown: state.draft.summary.subtotalKnown,
      deliveryFee,
      deliveryFeeText: formatMoneyValue(deliveryFee),
      deliveryFeeKnown: deliveryFee !== null,
      total: projectedTotal,
      totalText: formatMoneyValue(projectedTotal),
      totalKnown: projectedTotal !== null,
    },
    minimumOrder: {
      threshold: MINIMUM_ORDER_SUBTOTAL_EUR,
      thresholdText: formatMoneyValue(MINIMUM_ORDER_SUBTOTAL_EUR) ?? "60.00€",
      subtotal: projectedSubtotal,
      subtotalText: state.draft.summary.subtotalText,
      subtotalKnown: state.draft.summary.subtotalKnown,
      passed: minimumPassed,
    },
    availability: {
      detectable: false,
      passed: null,
      message: "Availability is not directly detectable from the current order endpoints.",
    },
    editability: state.editability,
    consistency: state.consistency,
    issues,
    warnings,
  };
}

function cloneNormalizedSummaryWithSubtotal(
  summary: LineCollectionSummary,
  subtotal: number | null
): LineCollectionSummary {
  return {
    ...summary,
    subtotal,
    subtotalText: formatMoneyValue(subtotal),
    subtotalKnown: subtotal !== null,
  };
}

export async function loadOrderState(orderId: number): Promise<LoadedOrderState> {
  const [order, savedCart, draftResult] = await Promise.all([
    getOrder(orderId),
    getOrderCart(orderId),
    getDraftCartWithSource(orderId),
  ]);

  const editability = assessOrderEditability(order);
  const savedLines = normalizeSavedOrderLines(savedCart.lines);
  const savedSubtotalOverride = parseMoney(order.summary?.products);
  const savedSummary = summarizeNormalizedLines(savedLines, savedSubtotalOverride);
  const savedByProductId = new Map(savedLines.map((line) => [line.productId, line]));

  let draftLines = normalizeDraftOrderLines(draftResult.cart.lines, savedByProductId);
  if (draftResult.source === "saved_fallback") {
    draftLines = restoreSavedSourcesForFallbackLines(draftLines, savedByProductId);
  }
  let draftSummary = summarizeNormalizedLines(draftLines);
  const diff = buildOrderDiff(savedLines, draftLines);

  if (!draftSummary.subtotalKnown && !diff.hasChanges && savedSummary.subtotalKnown) {
    draftSummary = cloneNormalizedSummaryWithSubtotal(draftSummary, savedSummary.subtotal);
  }

  const state: LoadedOrderState = {
    orderId,
    order,
    saved: {
      cartId: savedCart.id,
      raw: savedCart,
      lines: savedLines,
      summary: savedSummary,
    },
    draft: {
      cartId: draftResult.cart.id,
      raw: draftResult.cart,
      lines: draftLines,
      summary: draftSummary,
      source: draftResult.source,
      fallbackError: draftResult.fallbackError,
    },
    diff: {
      ...diff,
      delta: {
        ...diff.delta,
        subtotal: savedSummary.subtotal !== null && draftSummary.subtotal !== null
          ? roundMoney(draftSummary.subtotal - savedSummary.subtotal)
          : null,
        subtotalText: savedSummary.subtotal !== null && draftSummary.subtotal !== null
          ? formatMoneyValue(roundMoney(draftSummary.subtotal - savedSummary.subtotal))
          : null,
        subtotalKnown: savedSummary.subtotal !== null && draftSummary.subtotal !== null,
      },
    },
    editability,
    consistency: {
      suspicious: false,
      errors: [],
      warnings: [],
    },
  };

  state.consistency = inspectDraftConsistency(state);
  return state;
}
