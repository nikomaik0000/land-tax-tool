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
  const exemptionStatus = normalizeTaxExemptionStatus(land?.taxExemptionStatus);
  const exempt = exemptionStatus === "exempt";
  return {
    calculatedSelfUseTax,
    calculatedGeneralTax,
    finalSelfUseTax: calculationValid ? (exempt ? 0 : calculatedSelfUseTax) : null,
    finalGeneralTax: calculationValid ? (exempt ? 0 : calculatedGeneralTax) : null,
    calculationValid,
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
