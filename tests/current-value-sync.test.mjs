import assert from "node:assert/strict";
import test from "node:test";
import { calculateTotalLandCurrentValue, synchronizeLandCurrentValues } from "../js/calculations.js";
import { calculateLandValueIncrementTax } from "../js/land-value-increment-tax.js";
import { createEmptyLand } from "../js/state.js";
import { normalizeVatExcelSheet } from "../js/vat-excel-import.js";

test("面積、持分與公告現值修改後逐筆同步，案件重載可重新建立明細值", () => {
  const land = createEmptyLand({
    area: 2757,
    announcedValue: 127373,
    shareNumerator: 332,
    shareDenominator: 100000,
    previousTransfers: [{ date: "099年09月", previousValue: 50655, shareNumerator: 332, shareDenominator: 100000, selfUseTax: 58517, generalTax: 117521 }]
  });
  synchronizeLandCurrentValues(land);
  assert.equal(land.previousTransfers[0].currentValue, 1165876);
  const taxCalculation = calculateLandValueIncrementTax({
    area: 2757, announcedValue: 127373, shareNumerator: 332, shareDenominator: 100000,
    previousValue: 50655, priceIndex: 100, previousTransferDate: "099年09月", calculationDate: "2026-12-08"
  });
  assert.equal(taxCalculation.currentLandValue, 1165462);
  assert.notEqual(land.previousTransfers[0].currentValue, taxCalculation.currentLandValue);

  land.area = 3000;
  land.announcedValue = 130000;
  land.previousTransfers[0].shareNumerator = 400;
  synchronizeLandCurrentValues(land);
  assert.equal(land.previousTransfers[0].currentValue, 1560000);
  assert.equal(land.currentValue, 1560000);
  assert.deepEqual([land.previousTransfers[0].selfUseTax, land.previousTransfers[0].generalTax], [58517, 117521]);

  const restored = structuredClone(land);
  restored.currentValue = null;
  restored.previousTransfers[0].currentValue = null;
  synchronizeLandCurrentValues(restored);
  assert.equal(restored.previousTransfers[0].currentValue, 1560000);
  assert.equal(restored.currentValue, 1560000);
});

test("Excel 匯入資料可使用相同同步規則建立明細總現值", () => {
  const rows = [
    ["縣市", "區", "段", "地號", "面積", "公告現值", "所有權人", "持分", "前次移轉日期", "前次移轉現值", "物價指數"],
    ["臺北市", "範例", "匿名", "1", 2757, 127373, "甲", "332/100000", "099.09", 50655, 100]
  ];
  const imported = normalizeVatExcelSheet(rows, { sheetName: "匿名", idFactory: () => "excel-land" });
  const land = imported.lands[0];
  synchronizeLandCurrentValues(land);
  assert.equal(land.previousTransfers[0].currentValue, 1165876);
  assert.equal(land.currentValue, 1165876);
});

test("多筆移轉各自取整後加總，不以合併持分一次取整", () => {
  const land = {
    area: 1,
    announcedValue: 100,
    shareNumerator: 2,
    shareDenominator: 3,
    previousTransfers: [
      { shareNumerator: 1, shareDenominator: 3 },
      { shareNumerator: 1, shareDenominator: 3 }
    ]
  };
  synchronizeLandCurrentValues(land);
  assert.deepEqual(land.previousTransfers.map((transfer) => transfer.currentValue), [33, 33]);
  assert.equal(land.currentValue, 66);
  assert.notEqual(land.currentValue, Math.round(land.area * land.announcedValue * 2 / 3));
});

test("多位所有權人各自保留明細，多筆缺少持分或必要土地資料時維持空值", () => {
  const lands = [
    { owner: "甲", area: 100, announcedValue: 1000, previousTransfers: [{ shareNumerator: 1, shareDenominator: 2 }] },
    { owner: "乙", area: 100, announcedValue: 1000, previousTransfers: [{ shareNumerator: 1, shareDenominator: 4 }] }
  ];
  lands.forEach(synchronizeLandCurrentValues);
  assert.deepEqual(lands.map((land) => [land.owner, land.previousTransfers[0].currentValue, land.currentValue]), [["甲", 50000, 50000], ["乙", 25000, 25000]]);
  assert.equal(calculateTotalLandCurrentValue(lands), 75000);

  const incomplete = {
    area: null,
    announcedValue: 127373,
    shareNumerator: 332,
    shareDenominator: 100000,
    previousTransfers: [{ shareNumerator: 332, shareDenominator: 100000 }]
  };
  synchronizeLandCurrentValues(incomplete);
  assert.equal(incomplete.previousTransfers[0].currentValue, null);
  assert.equal(incomplete.currentValue, null);

  const incompleteMultiple = {
    area: 2757,
    announcedValue: 127373,
    shareNumerator: 500,
    shareDenominator: 100000,
    previousTransfers: [{ shareNumerator: 332, shareDenominator: 100000 }, { shareNumerator: null, shareDenominator: null }]
  };
  synchronizeLandCurrentValues(incompleteMultiple);
  assert.equal(incompleteMultiple.previousTransfers[0].currentValue, 1165876);
  assert.equal(incompleteMultiple.previousTransfers[1].currentValue, null);
  assert.equal(incompleteMultiple.currentValue, null);
});
