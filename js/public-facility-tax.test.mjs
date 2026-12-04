import assert from "node:assert/strict";
import test from "node:test";
import { calculateTaxSummaryByOwner, calculateTransferTaxTotals } from "./calculations.js";
import { renderA4Report } from "./a4-report-renderer.js";
import { mainTransferValues } from "./excel-export.js";
import { getFinalTransferTaxes, isPublicFacilityLand, setTaxExemptionStatus } from "./land-zoning.js";
import { calculateLandValueIncrementTaxes } from "./land-value-increment-tax.js";
import { createDefaultReportConfiguration } from "./report-settings.js";

const transfers = [
  { date: "81年9月", selfUseTax: 100, generalTax: 300, calculatedSelfUseTax: 110, calculatedGeneralTax: 310 },
  { date: "113年12月", selfUseTax: 200, generalTax: 600, calculatedSelfUseTax: 210, calculatedGeneralTax: 610 }
];
const land = (zoning = "") => ({
  id: "land", district: "", section: "", subsection: "", landNumber: "436", area: 1, announcedValue: 1,
  ownerId: "owner", zoning, zonings: zoning ? [zoning] : [], previousTransfers: transfers.map((transfer) => ({ ...transfer }))
});

test("full zoning text detects public facility land in either zoning source", () => {
  assert.equal(isPublicFacilityLand(land("道路用地(公共設施用地)")), true);
  assert.equal(isPublicFacilityLand(land("公園用地（公共設施用地）")), true);
  assert.equal(isPublicFacilityLand({ zoning: "第三種住宅區", zonings: ["第三種住宅區", "道路用地(公共設施用地)"] }), true);
  assert.equal(isPublicFacilityLand(land("第三種住宅區")), false);
  assert.equal(isPublicFacilityLand(land("")), false);
});

test("public-facility zoning is only a suggestion until exemption is explicitly confirmed", () => {
  const target = land("公共設施用地");
  for (const transfer of target.previousTransfers) {
    const pending = getFinalTransferTaxes(target, transfer);
    assert.deepEqual([pending.finalSelfUseTax, pending.finalGeneralTax, pending.exemptionStatus, pending.zoningSuggestsPublicFacility], [transfer.calculatedSelfUseTax, transfer.calculatedGeneralTax, "pending", true]);
  }
  setTaxExemptionStatus(target, "exempt");
  const exempt = getFinalTransferTaxes(target, target.previousTransfers[0]);
  assert.deepEqual([exempt.calculatedSelfUseTax, exempt.calculatedGeneralTax, exempt.finalSelfUseTax, exempt.finalGeneralTax], [110, 310, 0, 0]);
  assert.equal(target.previousTransfers[0].calculatedGeneralTax, 310);
  setTaxExemptionStatus(target, "taxable");
  const taxable = getFinalTransferTaxes(target, target.previousTransfers[0]);
  assert.deepEqual([taxable.finalSelfUseTax, taxable.finalGeneralTax, taxable.exemptionStatus], [110, 310, "taxable"]);
});

test("an exemption setting never hides an invalid calculation as a valid zero", () => {
  const target = setTaxExemptionStatus(land("公共設施用地"), "exempt");
  target.previousTransfers[0].taxCalculation = { valid: false, errors: ["缺少輸入"] };
  const taxes = getFinalTransferTaxes(target, target.previousTransfers[0]);
  assert.equal(taxes.calculationValid, false);
  assert.equal(taxes.finalSelfUseTax, null);
  assert.equal(taxes.finalGeneralTax, null);

  const blank = getFinalTransferTaxes({ taxExemptionStatus: "exempt" }, { selfUseTax: 0, generalTax: 0 });
  assert.equal(blank.calculationValid, false);
  assert.equal(blank.finalSelfUseTax, null);
  assert.equal(blank.finalGeneralTax, null);
});

test("totals, owner summary, and Excel all consume final tax", () => {
  const target = setTaxExemptionStatus(land("道路用地(公共設施用地)"), "exempt");
  assert.deepEqual(calculateTransferTaxTotals([target]), { selfUseTax: 0, generalTax: 0 });
  const groups = calculateTaxSummaryByOwner({ lands: [target], owners: [{ id: "owner", name: "甲" }], houses: [] });
  assert.deepEqual([groups[0].selfUseTax, groups[0].generalTax], [0, 0]);
  assert.deepEqual([mainTransferValues(target, target.previousTransfers[0]).selfUseTax, mainTransferValues(target, target.previousTransfers[0]).generalTax], [0, 0]);
});

test("short A4 zoning display does not change an explicit exemption", () => {
  const configuration = createDefaultReportConfiguration();
  configuration.displayOptions.showLandZoning = true;
  configuration.displayOptions.zoningTextMode = "short";
  const target = setTaxExemptionStatus(land("道路用地(公共設施用地)"), "exempt");
  const html = renderA4Report({ caseName: "test", lands: [target], owners: [{ id: "owner", name: "甲" }], houses: [], caseCurrentValue: 0, ...configuration }).html;
  assert.match(html, /使用分區：道路用地/);
  assert.doesNotMatch(html, /使用分區：道路用地\(公共設施用地\)/);
  assert.equal((html.match(/class="report-money">0<\/td>/g) ?? []).length >= 4, true);
});

function calculatedLand({ id, landNumber, area, ownerId, transfer, exempt = false }) {
  const target = {
    id, landNumber, area, announcedValue: 449000, ownerId, zoning: exempt ? "公共設施用地" : "",
    taxExemptionStatus: exempt ? "exempt" : "taxable", previousTransfers: [transfer]
  };
  target.previousTransfers = calculateLandValueIncrementTaxes(target, "2026-12-04");
  return target;
}

test("calculated tax, exemption, owner subtotals, and case totals stay reconciled", () => {
  const lands = [
    calculatedLand({ id: "535-a", landNumber: "535", area: 122, ownerId: "owner-a", transfer: { date: "73.2", previousValue: 86000, priceIndex: 199.7, shareNumerator: 556, shareDenominator: 100000 } }),
    calculatedLand({ id: "535-b", landNumber: "535", area: 122, ownerId: "owner-b", transfer: { date: "104.3", previousValue: 369000, priceIndex: 120.9, shareNumerator: 556, shareDenominator: 100000 } }),
    calculatedLand({ id: "536-a", landNumber: "536", area: 125, ownerId: "owner-a", transfer: { date: "73.2", previousValue: 86000, priceIndex: 199.7, shareNumerator: 556, shareDenominator: 100000 } }),
    calculatedLand({ id: "536-b", landNumber: "536", area: 125, ownerId: "owner-b", transfer: { date: "104.3", previousValue: 369000, priceIndex: 120.9, shareNumerator: 556, shareDenominator: 100000 } }),
    calculatedLand({ id: "535-1-exempt", landNumber: "535-1", area: 122, ownerId: "owner-a", exempt: true, transfer: { date: "73.2", previousValue: 86000, priceIndex: 199.7, shareNumerator: 556, shareDenominator: 100000 } }),
    calculatedLand({ id: "536-1-exempt", landNumber: "536-1", area: 125, ownerId: "owner-b", exempt: true, transfer: { date: "73.2", previousValue: 86000, priceIndex: 199.7, shareNumerator: 556, shareDenominator: 100000 } })
  ];

  const exempt535 = lands[4].previousTransfers[0];
  const exempt536 = lands[5].previousTransfers[0];
  assert.deepEqual([exempt535.selfUseTax, exempt535.generalTax], [18854, 42012]);
  assert.deepEqual([exempt536.selfUseTax, exempt536.generalTax], [19408, 43248]);
  assert.deepEqual([getFinalTransferTaxes(lands[4], exempt535).finalSelfUseTax, getFinalTransferTaxes(lands[4], exempt535).finalGeneralTax], [0, 0]);
  assert.deepEqual([getFinalTransferTaxes(lands[5], exempt536).finalSelfUseTax, getFinalTransferTaxes(lands[5], exempt536).finalGeneralTax], [0, 0]);

  assert.deepEqual(calculateTransferTaxTotals(lands), { selfUseTax: 38660, generalTax: 86055 });
  const groups = calculateTaxSummaryByOwner({ lands, owners: [{ id: "owner-a", name: "Owner A" }, { id: "owner-b", name: "Owner B" }], houses: [] });
  assert.deepEqual(groups.map(({ ownerId, selfUseTax, generalTax }) => ({ ownerId, selfUseTax, generalTax })), [
    { ownerId: "owner-a", selfUseTax: 38262, generalTax: 85260 },
    { ownerId: "owner-b", selfUseTax: 398, generalTax: 795 }
  ]);
});
