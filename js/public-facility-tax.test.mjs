import assert from "node:assert/strict";
import test from "node:test";
import { calculateTaxSummaryByOwner, calculateTransferTaxTotals } from "./calculations.js";
import { getReportRowCount, renderA4Report } from "./a4-report-renderer.js";
import { buildCaseFile, parseCaseFile } from "./case-file.js";
import { mainTransferValues } from "./excel-export.js";
import { applyTaxExemptionStatusToGroups, getFinalTransferTaxes, groupLandsForTaxExemption, isPublicFacilityLand, setTaxExemptionStatus, taxExemptionLandKey } from "./land-zoning.js";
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
  assert.doesNotMatch(html, /道路用地／免課增值稅/);
  assert.doesNotMatch(html, /使用分區：道路用地\(公共設施用地\)/);
  assert.equal((html.match(/report-tax-exempt/g) ?? []).length, 1);
  assert.match(html, /colspan="2" rowspan="2">免課增值稅<\/td>/);
});

test("batch exemption groups by complete land identity and keeps other sections isolated", () => {
  const location = { city: "臺北市", district: "大同區", section: "玉泉段", subsection: "二小段" };
  const lands = [
    { id: "535-a", ...location, landNumber: "535", ownerId: "a", taxExemptionStatus: "pending" },
    { id: "535-b", ...location, landNumber: "535", ownerId: "b", taxExemptionStatus: "pending" },
    { id: "535-1-a", ...location, landNumber: "535-1", ownerId: "a", taxExemptionStatus: "pending" },
    { id: "535-1-b", ...location, landNumber: "535-1", ownerId: "b", taxExemptionStatus: "pending" },
    { id: "536-a", ...location, landNumber: "536", ownerId: "a", taxExemptionStatus: "pending" },
    { id: "536-1-a", ...location, landNumber: "536-1", ownerId: "a", taxExemptionStatus: "pending" },
    { id: "other-section", ...location, section: "蓬萊段", landNumber: "535-1", ownerId: "c", taxExemptionStatus: "pending" },
    { id: "other-subsection", ...location, subsection: "三小段", landNumber: "535-1", ownerId: "d", taxExemptionStatus: "pending" },
    { id: "other-city", ...location, city: "新北市", landNumber: "535-1", ownerId: "e", taxExemptionStatus: "pending" }
  ];
  const grouped = groupLandsForTaxExemption(lands);
  assert.equal(grouped.groups.length, 7);
  assert.equal(grouped.groups.find((group) => group.key === taxExemptionLandKey(lands[0])).landCount, 2);

  const result = applyTaxExemptionStatusToGroups(lands, [taxExemptionLandKey(lands[2]), taxExemptionLandKey(lands[5])], "exempt");
  assert.deepEqual([result.groupCount, result.landCount], [2, 3]);
  assert.deepEqual(lands.map((item) => item.taxExemptionStatus), ["pending", "pending", "exempt", "exempt", "pending", "exempt", "pending", "pending", "pending"]);

  setTaxExemptionStatus(lands[2], "taxable");
  assert.deepEqual([lands[2].taxExemptionStatus, lands[3].taxExemptionStatus], ["taxable", "exempt"]);
});

test("batch exemption results survive case-file save and reload", () => {
  const data = { lands: [{ id: "535-1-a", taxExemptionStatus: "exempt" }, { id: "536-1-a", taxExemptionStatus: "exempt" }, { id: "535-a", taxExemptionStatus: "taxable" }] };
  const restored = parseCaseFile(JSON.stringify(buildCaseFile("land-tax", data)), "land-tax").data;
  assert.deepEqual(restored.lands.map((item) => item.taxExemptionStatus), ["exempt", "exempt", "taxable"]);
});

test("A4 exemption tax cell works in zoning row, zoning column, and without zoning", () => {
  const configuration = createDefaultReportConfiguration();
  const target = setTaxExemptionStatus(land("道路用地(公共設施用地)"), "exempt");
  const base = { caseName: "test", lands: [target], owners: [{ id: "owner", name: "甲" }], houses: [], caseCurrentValue: 0, ...configuration };

  const rowHtml = renderA4Report({ ...base, displayOptions: { ...base.displayOptions, showLandZoning: true, zoningPrintLayout: "row", zoningTextMode: "short" } }).html;
  assert.equal(getReportRowCount([target], true, "row"), 3);
  assert.match(rowHtml, /report-zoning-row/);
  assert.match(rowHtml, /使用分區：道路用地/);
  assert.match(rowHtml, /report-tax-exempt[^>]*colspan="2" rowspan="2">免課增值稅/);
  assert.doesNotMatch(rowHtml, /道路用地／免課增值稅/);

  const columnHtml = renderA4Report({ ...base, displayOptions: { ...base.displayOptions, showLandZoning: true, zoningPrintLayout: "column", zoningTextMode: "full" } }).html;
  assert.equal(getReportRowCount([target], true, "column"), 2);
  assert.match(columnHtml, /report-zoning-column" rowspan="2">道路用地\(公共設施用地\)<\/td>/);
  assert.match(columnHtml, /report-tax-exempt[^>]*rowspan="2">免課增值稅/);

  const hiddenZoningHtml = renderA4Report({ ...base, displayOptions: { ...base.displayOptions, showLandZoning: false } }).html;
  assert.equal(getReportRowCount([target], false, "row"), 2);
  assert.match(hiddenZoningHtml, /report-tax-exempt[^>]*rowspan="2">免課增值稅/);
  assert.doesNotMatch(hiddenZoningHtml, /report-zoning|免稅註記/);

  setTaxExemptionStatus(target, "taxable");
  const taxableHtml = renderA4Report({ ...base, lands: [target], displayOptions: { ...base.displayOptions, showLandZoning: false } }).html;
  assert.doesNotMatch(taxableHtml, /免課增值稅|report-tax-exempt/);
  assert.match(taxableHtml, /class="report-money">110<\/td>/);
  assert.match(taxableHtml, /class="report-money">310<\/td>/);
});

test("A4 distinguishes exempt, genuine zero, and invalid tax results", () => {
  const configuration = createDefaultReportConfiguration();
  configuration.displayOptions.showLandZoning = false;
  const target = setTaxExemptionStatus(land("道路用地"), "exempt");
  target.previousTransfers[1].taxCalculation = { valid: false, missingLabels: ["前次移轉現值"] };
  const base = { caseName: "test", owners: [{ id: "owner", name: "甲" }], houses: [], caseCurrentValue: 0, ...configuration };
  const mixedHtml = renderA4Report({ ...base, lands: [target] }).html;
  assert.equal((mixedHtml.match(/report-tax-exempt/g) ?? []).length, 1);
  assert.equal((mixedHtml.match(/report-tax-pending/g) ?? []).length, 1);
  assert.match(mixedHtml, /report-tax-pending[^>]*colspan="2">資料待補<\/td>/);
  assert.doesNotMatch(mixedHtml, /前次移轉現值/);

  const zeroLand = land("");
  zeroLand.taxExemptionStatus = "taxable";
  zeroLand.previousTransfers = [{ date: "113年12月", calculatedSelfUseTax: 0, calculatedGeneralTax: 0 }];
  const zeroHtml = renderA4Report({ ...base, lands: [zeroLand] }).html;
  assert.equal((zeroHtml.match(/class="report-money">0<\/td>/g) ?? []).length >= 2, true);
  assert.doesNotMatch(zeroHtml, /資料待補|免課增值稅/);
});

test("A4 resolves complete tiny-share confirmations to zero without clearing diagnostics", () => {
  const configuration = createDefaultReportConfiguration();
  configuration.displayOptions.showLandZoning = false;
  const tinyLand = ({ id, landNumber, ownerId, dates }) => {
    const target = {
      id, city: "臺北市", district: "大同區", section: "匿名段", subsection: "一小段",
      landNumber, ownerId, area: 2, announcedValue: 449000, taxExemptionStatus: "exempt",
      previousTransfers: dates.map((date) => ({
        date, previousValue: 86000, priceIndex: 199.7, shareNumerator: 556, shareDenominator: 700000
      }))
    };
    target.previousTransfers = calculateLandValueIncrementTaxes(target, "2026-12-04");
    return target;
  };
  const lands = [
    tinyLand({ id: "535-1-a", landNumber: "535-1", ownerId: "owner-a", dates: ["73.2", "104.3"] }),
    tinyLand({ id: "535-1-b", landNumber: "535-1", ownerId: "owner-b", dates: ["73.2"] }),
    tinyLand({ id: "536-1-b", landNumber: "536-1", ownerId: "owner-b", dates: ["73.2", "104.3"] })
  ];
  const originalDiagnostics = lands.flatMap((item) => item.previousTransfers).map((transfer) => structuredClone(transfer.taxCalculation));
  for (const [index, transfer] of lands.flatMap((item) => item.previousTransfers).entries()) {
    assert.equal(transfer.taxCalculation.valid, false);
    assert.equal(transfer.taxCalculation.confirmationRequired, true);
    assert.equal(transfer.taxCalculation.missingFields.length, 0);
    assert.equal(transfer.taxCalculation.fullTransferArea > 0, true);
    assert.equal(transfer.taxCalculation.taxableTransferArea, 0);
    const landItem = lands.find((item) => item.previousTransfers.includes(transfer));
    const taxes = getFinalTransferTaxes(landItem, transfer);
    assert.equal(taxes.calculationValid, false);
    assert.equal(taxes.finalTaxResolved, true);
    assert.equal(taxes.taxableAreaTooSmall, true);
    assert.deepEqual([taxes.finalSelfUseTax, taxes.finalGeneralTax], [0, 0]);
    assert.deepEqual(transfer.taxCalculation, originalDiagnostics[index]);
  }

  const html = renderA4Report({
    caseName: "test", lands,
    owners: [{ id: "owner-a", name: "甲" }, { id: "owner-b", name: "乙" }],
    houses: [], caseCurrentValue: 0, ...configuration
  }).html;
  assert.equal((html.match(/report-land-group report-land-group-merged/g) ?? []).length, 3);
  assert.equal((html.match(/report-tax-exempt/g) ?? []).length, 3);
  assert.equal((html.match(/report-tax-exempt[^>]*rowspan="2"/g) ?? []).length, 2);
  assert.doesNotMatch(html, /report-tax-pending|資料待補|計稅面積過小/);
  assert.deepEqual(calculateTransferTaxTotals(lands), { selfUseTax: 0, generalTax: 0 });
  assert.deepEqual(calculateTaxSummaryByOwner({ lands, owners: [{ id: "owner-a", name: "甲" }, { id: "owner-b", name: "乙" }], houses: [] })
    .map(({ ownerId, selfUseTax, generalTax }) => ({ ownerId, selfUseTax, generalTax })), [
    { ownerId: "owner-a", selfUseTax: 0, generalTax: 0 },
    { ownerId: "owner-b", selfUseTax: 0, generalTax: 0 }
  ]);

  for (const item of lands) item.taxExemptionStatus = "taxable";
  const taxableHtml = renderA4Report({
    caseName: "test", lands,
    owners: [{ id: "owner-a", name: "甲" }, { id: "owner-b", name: "乙" }],
    houses: [], caseCurrentValue: 0, ...configuration
  }).html;
  assert.equal((taxableHtml.match(/class="report-money">0<\/td>/g) ?? []).length >= 10, true);
  assert.doesNotMatch(taxableHtml, /report-tax-exempt|免課增值稅|report-tax-pending|資料待補|計稅面積過小/);
  assert.deepEqual(lands.flatMap((item) => item.previousTransfers).map((transfer) => transfer.taxCalculation), originalDiagnostics);
});

test("A4 never merges exemption cells across owners", () => {
  const configuration = createDefaultReportConfiguration();
  configuration.displayOptions.showLandZoning = false;
  const first = setTaxExemptionStatus({ ...land("道路用地"), id: "first", ownerId: "owner-a" }, "exempt");
  const second = setTaxExemptionStatus({ ...land("道路用地"), id: "second", ownerId: "owner-b" }, "exempt");
  const html = renderA4Report({
    caseName: "test", lands: [first, second], owners: [{ id: "owner-a", name: "甲" }, { id: "owner-b", name: "乙" }], houses: [], caseCurrentValue: 0, ...configuration
  }).html;
  assert.equal((html.match(/report-land-group report-land-group-merged/g) ?? []).length, 2);
  assert.equal((html.match(/report-tax-exempt[^>]*rowspan="2"/g) ?? []).length, 2);
});

test("A4 repeats shared cells for oversized land groups so page splits keep tax labels and borders", () => {
  const configuration = createDefaultReportConfiguration();
  configuration.displayOptions.showLandZoning = true;
  configuration.displayOptions.zoningPrintLayout = "column";
  const target = setTaxExemptionStatus(land("道路用地"), "exempt");
  target.previousTransfers = Array.from({ length: 7 }, (_, index) => ({ ...transfers[index % transfers.length], date: `11${index}年1月` }));
  const html = renderA4Report({ caseName: "test", lands: [target], owners: [{ id: "owner", name: "甲" }], houses: [], caseCurrentValue: 0, ...configuration }).html;
  assert.match(html, /report-land-group-repeated/);
  assert.equal((html.match(/report-tax-exempt/g) ?? []).length, 7);
  assert.equal((html.match(/report-zoning-column/g) ?? []).length, 7);
  assert.doesNotMatch(html, /report-tax-exempt[^>]*rowspan=/);
  assert.doesNotMatch(html, /report-zoning-column[^>]*rowspan=/);
});

test("A4 exemption and pending labels use the remaining tax column when self-use tax is hidden", () => {
  const configuration = createDefaultReportConfiguration();
  configuration.displayOptions.showSelfUseTax = false;
  const target = setTaxExemptionStatus(land("道路用地"), "exempt");
  const base = { caseName: "test", lands: [target], owners: [{ id: "owner", name: "甲" }], houses: [], caseCurrentValue: 0, ...configuration };
  const exemptHtml = renderA4Report(base).html;
  assert.match(exemptHtml, /report-tax-exempt[^>]*colspan="1" rowspan="2">免課增值稅/);
  target.previousTransfers[0].taxCalculation = { valid: false };
  const pendingHtml = renderA4Report(base).html;
  assert.match(pendingHtml, /report-tax-pending[^>]*colspan="1">資料待補/);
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
