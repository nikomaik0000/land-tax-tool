import assert from "node:assert/strict";
import test from "node:test";
import { calculateLandValueIncrementTaxes } from "../js/land-value-increment-tax.js";
import { parseNormalizedTextItems } from "../js/pdf-parser.js";

const item = (text, x, y, page = 1) => ({
  text,
  normalizedText: text.normalize("NFKC").replace(/\s/g, ""),
  x,
  y,
  width: Math.max(10, text.length * 9),
  height: 10,
  page
});

function newTaipeiStep3Fixture() {
  return [
    item("Step3 取得土地增值稅試算結果", 40, 795),
    item("行政區", 47, 750), item("地段", 210, 750), item("地號", 373, 750),
    item("三重區", 47, 718), item("[1732]忠孝段", 210, 718), item("1633", 373, 718),
    item("公告現值", 47, 675), item("公告地價", 210, 675), item("登記面積", 373, 675),
    item("175,000", 47, 642), item("35,000", 210, 642), item("52", 373, 642),
    item("前次移轉年月", 47, 599), item("物價指數", 169, 599), item("原規定地價或前次移轉現值", 291, 599), item("持分", 413, 599),
    item("100年10月", 47, 567), item("122.9", 169, 567), item("71500", 291, 567), item("1/9", 413, 567),
    item("持分合計：1/9", 49, 504),
    item("土地漲價總數額", 47, 465), item("一般/工業用地稅額", 210, 465), item("自用稅額", 373, 465),
    item("503397.55", 47, 432), item("100679.51", 210, 432), item("50339.75", 373, 432),
    item("[總計]", 55, 369),
    item("Step4土地所在位置", 43, 795, 2), item("1732 9999 35,000", 60, 710, 2)
  ];
}

function taipeiFixture() {
  return [
    item("臺北地政雲", 10, 800), item("臺北市(02)大安區", 10, 780),
    item("(0223)學府段三小段", 10, 760), item("0436-0000地號", 160, 760),
    item("土地面積", 10, 740), item("30", 251, 740), item("公告現值", 10, 720), item("448000", 251, 720),
    item("前次移轉現值(元/平方公尺)", 36, 680), item("120000", 251, 680),
    item("原地價年月", 36, 660), item("081年09月", 251, 660),
    item("歷次權利範圍", 36, 640), item("14400分之112", 251, 640),
    item("物價指數", 36, 620), item("159.7", 251, 620),
    item("自用住宅用地應納稅額", 36, 600), item("5896", 251, 600),
    item("一般土地應納稅額", 36, 580), item("12835", 251, 580)
  ];
}

test("匿名化新北 Step3 PDF 依標籤欄位解析，排除段代碼、公告地價與地圖頁干擾", () => {
  const parsed = parseNormalizedTextItems(newTaipeiStep3Fixture(), "anonymous-new-taipei.pdf");
  const land = parsed.lands[0];
  assert.equal(parsed.meta.template, "new-taipei-step3");
  assert.deepEqual(parsed.meta.missingFields, []);
  assert.deepEqual({ district: land.district, section: land.section, landNumber: land.landNumber }, { district: "三重區", section: "忠孝", landNumber: "1633" });
  assert.deepEqual({ announcedValue: land.announcedValue, announcedLandPrice: land.announcedLandPrice, area: land.area }, { announcedValue: 175000, announcedLandPrice: 35000, area: 52 });
  assert.deepEqual(land.previousTransfers.map(({ date, previousValue, priceIndex, shareNumerator, shareDenominator }) => ({ date, previousValue, priceIndex, shareNumerator, shareDenominator })), [
    { date: "100年10月", previousValue: 71500, priceIndex: 122.9, shareNumerator: 1, shareDenominator: 9 }
  ]);
  const transfer = land.previousTransfers[0];
  assert.deepEqual([transfer.sourceAppreciationAmount, transfer.sourceGeneralTax, transfer.sourceSelfUseTax], [503397.55, 100679.51, 50339.75]);
  assert.deepEqual([transfer.generalTax, transfer.selfUseTax], [null, null], "來源站試算稅額不得直接成為本站結果");
  const [calculated] = calculateLandValueIncrementTaxes(land, "2026-12-18");
  assert.equal(calculated.taxCalculation.valid, true);
  assert.notEqual(calculated.generalTax, null);
  assert.notEqual(calculated.selfUseTax, null);
});

test("匿名化臺北既有格式仍可解析", () => {
  const parsed = parseNormalizedTextItems(taipeiFixture(), "anonymous-taipei.pdf");
  const land = parsed.lands[0];
  assert.equal(parsed.meta.template, "taipei");
  assert.deepEqual({ city: land.city, district: land.district, section: land.section, subsection: land.subsection, landNumber: land.landNumber }, {
    city: "臺北市", district: "大安", section: "學府", subsection: "三", landNumber: "436"
  });
  assert.deepEqual(land.previousTransfers.map(({ date, previousValue, priceIndex, shareNumerator, shareDenominator }) => ({ date, previousValue, priceIndex, shareNumerator, shareDenominator })), [
    { date: "081年09月", previousValue: 120000, priceIndex: 159.7, shareNumerator: 112, shareDenominator: 14400 }
  ]);
});

test("新北 Step3 欄位不明時回報缺漏，不以地圖頁數字猜值", () => {
  const items = newTaipeiStep3Fixture().filter((entry) => entry.text !== "1633");
  const parsed = parseNormalizedTextItems(items, "anonymous-missing-land-number.pdf");
  assert.equal(parsed.lands[0].landNumber, "");
  assert.ok(parsed.meta.missingFields.includes("landNumber"));
  assert.notEqual(parsed.meta.confidence, "high");
});

test("新北 Step3 公告現值缺漏時不拿公告地價代填", () => {
  const items = newTaipeiStep3Fixture().filter((entry) => entry.text !== "175,000");
  const parsed = parseNormalizedTextItems(items, "anonymous-missing-announced-value.pdf");
  assert.equal(parsed.lands[0].announcedValue, null);
  assert.equal(parsed.lands[0].announcedLandPrice, 35000);
  assert.ok(parsed.meta.missingFields.includes("announcedValue"));
});
