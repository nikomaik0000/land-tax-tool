import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import { renderA4Report } from "../js/a4-report-renderer.js";
import { buildCaseFile, parseCaseFile } from "../js/case-file.js";
import { calculateCaseCurrentValue, calculateHouseCurrentValue } from "../js/calculations.js";
import { applyEstimatedHouseValue, updateHouseReverseEstimate } from "../js/house-tax-reverse.js";
import { createHouse } from "../js/relationships.js";
import { createDefaultReportConfiguration } from "../js/report-settings.js";

test("房屋新增資料、反推套用與案件 JSON 往返保留完整欄位", () => {
  const house = createHouse({ address: "臺中市南屯區匿名街1號三樓", shareNumerator: 1, shareDenominator: 2, ownerIds: ["owner-1"] });
  updateHouseReverseEstimate(house, { annualHouseTax: 1910, reverseTaxRate: 0.012 });
  assert.equal(house.estimatedHouseValue, 159167);
  assert.equal(house.assessedValue, null);
  assert.equal(applyEstimatedHouseValue(house), true);
  house.currentValue = calculateHouseCurrentValue(house);
  assert.equal(house.currentValue, 79584);

  const state = { lands: [], houses: [house], owners: [{ id: "owner-1", name: "匿名甲" }] };
  const saved = buildCaseFile("transcript", state, "2026-12-08T00:00:00.000Z");
  const restored = parseCaseFile(JSON.stringify(saved), "transcript").data.houses[0];
  assert.deepEqual({
    address: restored.address,
    assessedValue: restored.assessedValue,
    shareNumerator: restored.shareNumerator,
    shareDenominator: restored.shareDenominator,
    annualHouseTax: restored.annualHouseTax,
    reverseTaxRate: restored.reverseTaxRate,
    estimatedHouseValue: restored.estimatedHouseValue
  }, {
    address: "臺中市南屯區匿名街1號三樓",
    assessedValue: 159167,
    shareNumerator: 1,
    shareDenominator: 2,
    annualHouseTax: 1910,
    reverseTaxRate: 0.012,
    estimatedHouseValue: 159167
  });
});

test("房屋可新增刪除、獨立出現在 A4，且既有 Excel 匯出沿用 houses 資料列", async () => {
  const configuration = createDefaultReportConfiguration();
  const house = createHouse({ address: "臺中市南屯區匿名街1號三樓", assessedValue: 200000, shareNumerator: 1, shareDenominator: 2, currentValue: 100000 });
  const state = {
    ...configuration,
    caseName: "匿名房屋案例", lands: [], houses: [house], house,
    owners: [], totalLandCurrentValue: 0, caseCurrentValue: calculateCaseCurrentValue([], [house]),
    giftTax: { ...configuration.giftTax, enabled: false }
  };
  const html = renderA4Report(state).html;
  assert.match(html, /房屋座落：臺中市南屯區匿名街1號三樓/);
  assert.match(html, /report-house-share[\s\S]*1 \/ 2/);
  assert.match(html, /report-current-value">100,000<\/td>/);

  const excelSource = await readFile(new URL("../js/excel-export.js", import.meta.url), "utf8");
  assert.match(excelSource, /for \(const house of state\.houses/);
  assert.match(excelSource, /房屋座落：\$\{house\.address/);

  const transcriptAppSource = await readFile(new URL("../js/transcript-app.js", import.meta.url), "utf8");
  assert.match(transcriptAppSource, /elements\.addHouse\.addEventListener\("click"[\s\S]*transcriptState\.houses\.push\(createHouse/);
  assert.match(transcriptAppSource, /dataset\.removeHouse[\s\S]*transcriptState\.houses = transcriptState\.houses\.filter/);
});

test("建物謄本自動房屋可保留空持分且不推定評定現值", () => {
  const house = createHouse({ assessedValue: null, shareNumerator: null, shareDenominator: null, shareNeedsReview: true, sourceType: "building-transcript" });
  assert.equal(house.assessedValue, null);
  assert.equal(house.shareNumerator, null);
  assert.equal(house.shareDenominator, null);
});
