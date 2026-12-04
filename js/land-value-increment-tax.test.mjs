import assert from "node:assert/strict";
import test from "node:test";
import {
  calculateLandValueIncrementTax,
  getHoldingPeriodReduction,
  getLandTaxBracket,
  TAIPEI_LAND_CLOUD_COMPATIBILITY_MODE
} from "./land-value-increment-tax.js";

const closeTo = (actual, expected, tolerance = 1e-6) => assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} != ${expected}`);
const b = 1_000_000;
const holdingCases = [
  { years: 20, rates: [0.20, 0.30, 0.40], factors: [0, 0.10, 0.30] },
  { years: 25, rates: [0.20, 0.28, 0.36], factors: [0, 0.08, 0.24] },
  { years: 35, rates: [0.20, 0.27, 0.34], factors: [0, 0.07, 0.21] },
  { years: 41, rates: [0.20, 0.26, 0.32], factors: [0, 0.06, 0.18] }
];

assert.equal(getLandTaxBracket(0.9999), 1);
assert.equal(getLandTaxBracket(1), 2);
assert.equal(getLandTaxBracket(1.9999), 2);
assert.equal(getLandTaxBracket(2), 3);
assert.deepEqual(getHoldingPeriodReduction(20), { reductionRate: 0, secondLevelProgressiveFactor: 0.10, thirdLevelProgressiveFactor: 0.30 });
assert.equal(getHoldingPeriodReduction(30).reductionRate, 0.20);
assert.equal(getHoldingPeriodReduction(40).reductionRate, 0.30);
assert.equal(getHoldingPeriodReduction(40.0001).reductionRate, 0.40);

for (const { years, rates, factors } of holdingCases) {
  for (const [index, a] of [b * 0.5, b * 1.5, b * 2.5].entries()) {
    const expected = a * rates[index] - b * factors[index];
    const startYear = 2026 - years - 1911;
    const result = calculateLandValueIncrementTax({
      area: 1,
      announcedValue: b + a,
      shareNumerator: 1,
      shareDenominator: 1,
      previousValue: b,
      priceIndex: 100,
      previousTransferDate: `${startYear}年8月`,
      calculationDate: "2026-08-20"
    });
    closeTo(result.assessedTax, expected);
    assert.equal(result.generalTax, Math.round(expected));
  }
}

// reference/土地增值稅試算 PDF 範例.pdf（新北不動產愛連網）
const government = calculateLandValueIncrementTax({
  area: 1093.02,
  announcedValue: 23300,
  shareNumerator: 1,
  shareDenominator: 1,
  previousValue: 1100,
  priceIndex: 178.2,
  previousTransferDate: "79年6月",
  calculationDate: "2026-08-17",
  creditableLandTax: 0
});
assert.equal(government.valid, true);
closeTo(government.currentLandValue, 25467366);
closeTo(government.adjustedPreviousValue, 2142537);
closeTo(government.landIncreaseAmount, 23324829);
assert.equal(government.bracket, 3);
assert.equal(government.selfUseTax, 2332483);
assert.equal(government.generalTax, 7480509);

const cpi321 = calculateLandValueIncrementTax({
  area: 1,
  announcedValue: 5000,
  shareNumerator: 1,
  shareDenominator: 1,
  previousValue: 1000,
  priceIndex: 321,
  previousTransferDate: "66年10月",
  calculationDate: "2026-08-20"
});
assert.equal(cpi321.cpiMultiplier, 3.21);
assert.equal(cpi321.adjustedPreviousValue, 3210);

const incomplete = calculateLandValueIncrementTax({ area: 1 });
assert.equal(incomplete.valid, false);
assert.equal(incomplete.selfUseTax, undefined);
assert.equal(incomplete.generalTax, undefined);

const taipeiLandCloudCases = [
  { id: "535-r3", area: 122, numerator: 556, denominator: 100000, date: "104.3", previousValue: 369000, priceIndex: 120.9, fullArea: 0.67832, taxableArea: 0.68, expected: [305320, 303362, 1958, 196, 392] },
  { id: "535-r4", area: 122, numerator: 2224, denominator: 350000, date: "113.8", previousValue: 424000, priceIndex: 104.2, fullArea: 0.7752228571428571, taxableArea: 0.78, expected: [350220, 344610, 5610, 561, 1122] },
  { id: "535-r5", area: 122, numerator: 556, denominator: 100000, date: "73.2", previousValue: 86000, priceIndex: 199.7, fullArea: 0.67832, taxableArea: 0.68, expected: [305320, 116784, 188536, 18854, 42012] },
  { id: "535-r6", area: 122, numerator: 556, denominator: 200000, date: "104.11", previousValue: 369000, priceIndex: 118.5, fullArea: 0.33916, taxableArea: 0.34, expected: [152660, 148670, 3990, 399, 798] },
  { id: "535-r7", area: 122, numerator: 556, denominator: 700000, date: "105.2", previousValue: 389000, priceIndex: 117.8, fullArea: 0.09690285714285714, taxableArea: 0.10, expected: [44900, 45824, 0, 0, 0] },
  { id: "535-r17", area: 122, numerator: 4448, denominator: 700000, date: "114.4", previousValue: 449000, priceIndex: 103.3, fullArea: 0.7752228571428571, taxableArea: 0.78, expected: [350220, 361777, 0, 0, 0] },
  { id: "536-r32", area: 125, numerator: 556, denominator: 100000, date: "104.3", previousValue: 369000, priceIndex: 120.9, fullArea: 0.695, taxableArea: 0.70, expected: [314300, 312284, 2016, 202, 403] },
  { id: "536-r33", area: 125, numerator: 2224, denominator: 350000, date: "113.8", previousValue: 424000, priceIndex: 104.2, fullArea: 0.7942857142857143, taxableArea: 0.79, expected: [354710, 349028, 5682, 568, 1136] },
  { id: "536-r34", area: 125, numerator: 556, denominator: 100000, date: "73.2", previousValue: 86000, priceIndex: 199.7, fullArea: 0.695, taxableArea: 0.70, expected: [314300, 120219, 194081, 19408, 43248] },
  { id: "536-r35", area: 125, numerator: 556, denominator: 200000, date: "104.11", previousValue: 369000, priceIndex: 118.5, fullArea: 0.3475, taxableArea: 0.35, expected: [157150, 153042, 4108, 411, 822] },
  { id: "536-r36", area: 125, numerator: 556, denominator: 700000, date: "105.2", previousValue: 389000, priceIndex: 117.8, fullArea: 0.09928571428571428, taxableArea: 0.10, expected: [44900, 45824, 0, 0, 0] },
  { id: "536-r46", area: 125, numerator: 4448, denominator: 700000, date: "114.4", previousValue: 449000, priceIndex: 103.3, fullArea: 0.7942857142857143, taxableArea: 0.79, expected: [354710, 366415, 0, 0, 0] }
];

test("535 and 536 representative transfers use Taipei Land Cloud taxable areas", async (t) => {
  for (const item of taipeiLandCloudCases) await t.test(item.id, () => {
    const result = calculateLandValueIncrementTax({
      area: item.area,
      announcedValue: 449000,
      shareNumerator: item.numerator,
      shareDenominator: item.denominator,
      previousValue: item.previousValue,
      priceIndex: item.priceIndex,
      previousTransferDate: item.date,
      calculationDate: "2026-12-04"
    });
    assert.equal(result.calculationMode, TAIPEI_LAND_CLOUD_COMPATIBILITY_MODE.id);
    closeTo(result.fullTransferArea, item.fullArea);
    assert.equal(result.taxableTransferArea, item.taxableArea);
    assert.deepEqual([
      result.currentLandValue,
      result.adjustedPreviousValue,
      result.landIncreaseAmount,
      result.selfUseTax,
      result.generalTax
    ], item.expected);
  });
});

test("whole-dollar floors are exact across floating-point integer boundaries", () => {
  const exactInteger = calculateLandValueIncrementTax({
    area: 0.58,
    announcedValue: 100,
    shareNumerator: 1,
    shareDenominator: 1,
    previousValue: 50,
    priceIndex: 200,
    previousTransferDate: "114.1",
    calculationDate: "2026-12-04"
  });
  assert.equal(0.58 * 100 < 58, true);
  assert.deepEqual([exactInteger.currentLandValue, exactInteger.adjustedPreviousValue], [58, 58]);

  const belowInteger = calculateLandValueIncrementTax({
    area: 0.58,
    announcedValue: 99.999,
    shareNumerator: 1,
    shareDenominator: 1,
    previousValue: 1,
    priceIndex: 100,
    previousTransferDate: "114.1",
    calculationDate: "2026-12-04"
  });
  assert.equal(belowInteger.currentLandValue, 57);
});

test("taxable transfer area uses exact decimal half-up rounding to two places", () => {
  const base = {
    announcedValue: 100,
    shareNumerator: 1,
    shareDenominator: 1,
    previousValue: 50,
    priceIndex: 100,
    previousTransferDate: "114.1",
    calculationDate: "2026-12-04"
  };
  for (const [area, expected] of [[0.674, 0.67], [0.675, 0.68], [1.005, 1.01], [0.579999, 0.58]]) {
    const result = calculateLandValueIncrementTax({ ...base, area });
    assert.equal(result.taxableTransferArea, expected);
  }
});

test("positive tiny shares that round to zero require confirmation", () => {
  const base = {
    area: 1,
    announcedValue: 449000,
    previousValue: 86000,
    priceIndex: 199.7,
    previousTransferDate: "73.2",
    calculationDate: "2026-12-04"
  };
  const tooSmall = calculateLandValueIncrementTax({ ...base, shareNumerator: 4, shareDenominator: 1000 });
  assert.equal(tooSmall.valid, false);
  assert.equal(tooSmall.confirmationRequired, true);
  assert.equal(tooSmall.fullTransferArea, 0.004);
  assert.equal(tooSmall.taxableTransferArea, 0);
  assert.match(tooSmall.missingLabels[0], /請確認持分及面積/);
  assert.equal(tooSmall.selfUseTax, undefined);
  assert.equal(tooSmall.generalTax, undefined);

  const roundsUp = calculateLandValueIncrementTax({ ...base, shareNumerator: 5, shareDenominator: 1000 });
  assert.equal(roundsUp.valid, true);
  assert.equal(roundsUp.fullTransferArea, 0.005);
  assert.equal(roundsUp.taxableTransferArea, 0.01);
});

test("statutory one-times and two-times bracket boundaries use the unrounded ratio", () => {
  const cases = [
    { announcedValue: 199900, bracket: 1, generalTax: 19980 },
    { announcedValue: 200000, bracket: 2, generalTax: 20000 },
    { announcedValue: 299900, bracket: 2, generalTax: 49970 },
    { announcedValue: 300000, bracket: 3, generalTax: 50000 },
    { announcedValue: 300100, bracket: 3, generalTax: 50040 }
  ];
  for (const item of cases) {
    const result = calculateLandValueIncrementTax({
      area: 1,
      announcedValue: item.announcedValue,
      shareNumerator: 1,
      shareDenominator: 1,
      previousValue: 100000,
      priceIndex: 100,
      previousTransferDate: "114.1",
      calculationDate: "2026-12-04"
    });
    assert.deepEqual([result.bracket, result.generalTax], [item.bracket, item.generalTax]);
  }
});

test("missing required inputs never become valid zero tax", () => {
  const complete = {
    area: 122,
    announcedValue: 449000,
    shareNumerator: 556,
    shareDenominator: 100000,
    previousValue: 86000,
    priceIndex: 199.7,
    previousTransferDate: "73.2",
    calculationDate: "2026-12-04"
  };
  for (const patch of [
    { area: "" },
    { announcedValue: null },
    { shareNumerator: undefined },
    { shareDenominator: 0 },
    { previousValue: "" },
    { priceIndex: 0 },
    { previousTransferDate: "" },
    { area: 0 }
  ]) {
    const result = calculateLandValueIncrementTax({ ...complete, ...patch });
    assert.equal(result.valid, false);
    assert.equal(result.selfUseTax, undefined);
    assert.equal(result.generalTax, undefined);
  }
});

console.log("land-value-increment-tax: Taipei Land Cloud compatibility and existing regressions passed");
