import { normalizeCity, normalizeDistrict, normalizeLandNumber, splitSectionAndSubsection } from "./land-value-normalization.js";

export function zoningDisplayText(values) {
  return [...new Set((values ?? []).map((value) => String(value ?? "").trim()).filter(Boolean))].join("、");
}

export function isPublicFacilityLand(land) {
  const values = [land?.zoning, ...(Array.isArray(land?.zonings) ? land.zonings : [])];
  return values.some((value) => String(value ?? "").includes("公共設施用地"));
}

export const TAX_EXEMPTION_STATUSES = Object.freeze(["pending", "exempt", "taxable"]);

export function normalizeTaxExemptionStatus(value) {
  return TAX_EXEMPTION_STATUSES.includes(value) ? value : "pending";
}

export function setTaxExemptionStatus(land, value) {
  land.taxExemptionStatus = normalizeTaxExemptionStatus(value);
  return land;
}

function normalizedLandIdentity(land) {
  const { section, subsection } = splitSectionAndSubsection(land?.section, land?.subsection);
  return {
    city: normalizeCity(land?.city),
    district: normalizeDistrict(land?.district),
    section,
    subsection,
    landNumber: normalizeLandNumber(land?.landNumber)
  };
}

export function taxExemptionLandKey(land) {
  const identity = normalizedLandIdentity(land);
  const values = [identity.city, identity.district, identity.section, identity.subsection, identity.landNumber];
  return values.every(Boolean) ? values.join("|") : null;
}

export function taxExemptionLandLabel(land) {
  const identity = normalizedLandIdentity(land);
  return `${identity.city} ${identity.district}區 ${identity.section}段 ${identity.subsection}小段 ${identity.landNumber}地號`;
}

export function groupLandsForTaxExemption(lands) {
  const groups = new Map();
  let incompleteCount = 0;
  for (const land of Array.isArray(lands) ? lands : []) {
    const key = taxExemptionLandKey(land);
    if (!key) { incompleteCount += 1; continue; }
    const group = groups.get(key) ?? { key, label: taxExemptionLandLabel(land), landIds: [], statuses: new Set() };
    group.landIds.push(land.id);
    group.statuses.add(normalizeTaxExemptionStatus(land.taxExemptionStatus));
    groups.set(key, group);
  }
  return {
    groups: [...groups.values()].map((group) => ({
      key: group.key,
      label: group.label,
      landIds: group.landIds,
      landCount: group.landIds.length,
      status: group.statuses.size === 1 ? [...group.statuses][0] : "mixed"
    })),
    incompleteCount
  };
}

export function applyTaxExemptionStatusToGroups(lands, groupKeys, value) {
  const selectedKeys = new Set(groupKeys ?? []);
  const status = normalizeTaxExemptionStatus(value);
  const affected = [];
  for (const land of Array.isArray(lands) ? lands : []) {
    const key = taxExemptionLandKey(land);
    if (!key || !selectedKeys.has(key)) continue;
    setTaxExemptionStatus(land, status);
    affected.push(land);
  }
  const selectedGroups = groupLandsForTaxExemption(affected).groups;
  return {
    status,
    groupCount: selectedGroups.length,
    landCount: affected.length,
    labels: selectedGroups.map((group) => group.label),
    landIds: affected.map((land) => land.id)
  };
}

export function getFinalTransferTaxes(land, transfer) {
  const calculatedSelfUseTax = transfer?.calculatedSelfUseTax ?? transfer?.selfUseTax ?? null;
  const calculatedGeneralTax = transfer?.calculatedGeneralTax ?? transfer?.generalTax ?? null;
  const hasCalculatedTax = transfer?.calculatedSelfUseTax != null && transfer?.calculatedGeneralTax != null;
  const hasSourceTax = transfer?.sourceSelfUseTax != null && transfer?.sourceGeneralTax != null;
  const positive = (value) => value !== "" && value != null && Number.isFinite(Number(value)) && Number(value) > 0;
  const hasCompleteInputs = positive(land?.area) && positive(land?.announcedValue)
    && positive(transfer?.shareNumerator ?? land?.shareNumerator) && positive(transfer?.shareDenominator ?? land?.shareDenominator)
    && positive(transfer?.previousValue) && positive(transfer?.priceIndex) && Boolean(String(transfer?.date ?? "").trim());
  const hasCalculationEvidence = transfer?.taxCalculation?.valid === true || hasCalculatedTax || hasSourceTax || hasCompleteInputs;
  const calculationValid = transfer?.taxCalculation?.valid !== false && hasCalculationEvidence
    && calculatedSelfUseTax !== null && calculatedGeneralTax !== null
    && Number.isFinite(Number(calculatedSelfUseTax)) && Number.isFinite(Number(calculatedGeneralTax));
  const fullTransferArea = Number(transfer?.taxCalculation?.fullTransferArea);
  const taxableTransferArea = Number(transfer?.taxCalculation?.taxableTransferArea);
  const missingFields = Array.isArray(transfer?.taxCalculation?.missingFields) ? transfer.taxCalculation.missingFields : [];
  const taxableAreaTooSmall = transfer?.taxCalculation?.valid === false
    && transfer.taxCalculation.confirmationRequired === true
    && missingFields.length === 0
    && Number.isFinite(fullTransferArea) && fullTransferArea > 0
    && Number.isFinite(taxableTransferArea) && taxableTransferArea === 0;
  const finalTaxResolved = calculationValid || taxableAreaTooSmall;
  const exemptionStatus = normalizeTaxExemptionStatus(land?.taxExemptionStatus);
  const exempt = exemptionStatus === "exempt";
  return {
    calculatedSelfUseTax,
    calculatedGeneralTax,
    finalSelfUseTax: finalTaxResolved ? (exempt || taxableAreaTooSmall ? 0 : calculatedSelfUseTax) : null,
    finalGeneralTax: finalTaxResolved ? (exempt || taxableAreaTooSmall ? 0 : calculatedGeneralTax) : null,
    calculationValid,
    finalTaxResolved,
    taxableAreaTooSmall,
    confirmationRequired: transfer?.taxCalculation?.confirmationRequired === true,
    exemptionStatus,
    exempt,
    zoningSuggestsPublicFacility: isPublicFacilityLand(land)
  };
}

export function applyLandZoningResults(lands, results, { overwriteManual = false } = {}) {
  results.forEach((result, index) => {
    const land = lands[index];
    if (!land || (land.zoningManual && !overwriteManual)) return;
    const zonings = [...new Set((result.matches ?? []).map((match) => match.zoning).filter(Boolean))];
    land.zonings = zonings;
    land.zoning = zoningDisplayText(zonings);
    land.zoningStatus = result.status;
    if (overwriteManual) land.zoningManual = false;
  });
  return lands;
}

export function setManualLandZoning(land, value) {
  land.zoning = String(value ?? "");
  land.zonings = land.zoning.split(/[、,，\n]+/).map((item) => item.trim()).filter(Boolean);
  land.zoningStatus = "manual";
  land.zoningManual = true;
  return land;
}
