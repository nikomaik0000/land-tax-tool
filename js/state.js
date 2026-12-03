import { createDefaultReportConfiguration } from "./report-settings.js";
import { loadSessionState } from "./session-state.js";
import { migrateRelationshipState } from "./relationships.js";
import { normalizeTaxExemptionStatus } from "./land-zoning.js";

const reportConfiguration = createDefaultReportConfiguration();
reportConfiguration.displayOptions.noteTextSize = "medium";
export const LAND_TAX_STORAGE_KEY = "landTool.landTaxState";
const restored = loadSessionState(LAND_TAX_STORAGE_KEY) ?? {};
const defaultHouse = { address: "", assessedValue: null, shareNumerator: 1, shareDenominator: 1, currentValue: 0, deedTax: 0, annualHouseTax: "", reverseTaxRate: "", estimatedHouseValue: null };

export const state = {
  caseName: "土地增值稅試算",
  owner: "",
  owners: [], houses: [], house: { address: "", assessedValue: null, shareNumerator: 1, shareDenominator: 1, currentValue: 0, deedTax: 0, annualHouseTax: "", reverseTaxRate: "", estimatedHouseValue: null },
  files: [],
  documentOrderMode: "auto",
  lands: [],
  totalLandCurrentValue: 0,
  caseCurrentValue: 0,
  ...reportConfiguration
};

Object.assign(state, restored, {
  files: [],
  house: { ...defaultHouse, ...(restored.house ?? {}) },
  displayOptions: {
    ...reportConfiguration.displayOptions,
    ...(restored.displayOptions ?? {}),
    taxSummaryItems: { ...reportConfiguration.displayOptions.taxSummaryItems, ...(restored.displayOptions?.taxSummaryItems ?? {}) },
    noticeItems: { ...reportConfiguration.displayOptions.noticeItems, ...(restored.displayOptions?.noticeItems ?? {}) },
    printLandColumns: { ...reportConfiguration.displayOptions.printLandColumns, ...(restored.displayOptions?.printLandColumns ?? {}) }
  },
  giftTax: { ...reportConfiguration.giftTax, ...(restored.giftTax ?? {}) },
  selectedClauses: restored.selectedClauses ?? reportConfiguration.selectedClauses
});
state.customNotices = Array.isArray(restored.customNotices) ? restored.customNotices : reportConfiguration.customNotices;
if (!["small", "medium", "large"].includes(state.displayOptions.noteTextSize)) state.displayOptions.noteTextSize = "medium";
state.documentOrderMode = restored.documentOrderMode === "manual" ? "manual" : "auto";
migrateRelationshipState(state);

export function createId() {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();
  return `item-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

export function createEmptyTransfer() {
  return { date: "", previousValue: 0, shareNumerator: null, shareDenominator: null, sourcePriceIndex: null, priceIndex: 0, currentValue: null, sourceAppreciationAmount: null, sourceSelfUseTax: null, sourceGeneralTax: null, calculatedSelfUseTax: null, calculatedGeneralTax: null, selfUseTax: 0, generalTax: 0 };
}

export function createEmptyLand(overrides = {}) {
  const land = {
    id: createId(), sourceFileId: null, city: "臺北市", district: "", section: "", subsection: "",
    landNumber: "", rawLandNumber: "", area: 0, owner: state.owner, ownerId: state.owners[0]?.id ?? null, houseId: null, announcedValue: 0,
    shareNumerator: 1, shareDenominator: 1, previousTransfers: [],
    currentValue: 0, zoning: "", zonings: [], zoningStatus: "", zoningManual: false, taxExemptionStatus: "pending", ...overrides
  };
  return { ...land, ...migrateTransferShares(land) };
}

state.lands = (state.lands ?? []).map((land) => ({
  ...land,
  zoning: String(land.zoning ?? ""),
  zonings: Array.isArray(land.zonings) ? land.zonings : (land.zoning ? [String(land.zoning)] : []),
  zoningStatus: String(land.zoningStatus ?? ""),
  zoningManual: Boolean(land.zoningManual),
  taxExemptionStatus: normalizeTaxExemptionStatus(land.taxExemptionStatus),
  ...migrateTransferShares(land)
}));

export function migrateTransferShares(land) {
  const transfers = Array.isArray(land.previousTransfers) ? land.previousTransfers.map((transfer) => ({ ...createEmptyTransfer(), ...transfer })) : [];
  if (transfers.length === 1 && (transfers[0].shareNumerator == null || transfers[0].shareDenominator == null)) {
    transfers[0].shareNumerator = land.shareNumerator;
    transfers[0].shareDenominator = land.shareDenominator;
  }
  const shareNeedsReview = transfers.length > 1 && transfers.some((transfer) => transfer.shareNumerator == null || transfer.shareDenominator == null);
  for (const transfer of transfers) {
    const denominator = Number(transfer.shareDenominator);
    if (denominator) transfer.currentValue = Math.round(Number(land.area) * Number(land.announcedValue) * Number(transfer.shareNumerator) / denominator);
  }
  return { previousTransfers: transfers, shareNeedsReview };
}
