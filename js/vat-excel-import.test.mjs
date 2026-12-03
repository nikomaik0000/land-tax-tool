import assert from "node:assert/strict";
import test from "node:test";
import { detectVatExcelHeader, fillMissingVatExcelCpi, normalizeVatExcel, normalizeVatExcelSheet, parseVatExcelTitleLocation, validateVatExcelReadyForCalculation, vatExcelHeaderMap, VatExcelImportError } from "./vat-excel-import.js";

const ids = (() => { let value = 0; return (prefix) => `${prefix}-${++value}`; })();

test("VAT Excel detects a non-first header and groups Taipei 436 transfers", () => {
  const rows = [
    ["土地增值稅匯入範例"], [],
    ["縣市", "行政區", "段名", "小段名", "地號", "土地面積", "所有權人", "當期公告現值", "持分", "前次移轉年月", "原規定地價", "CPI"],
    ["臺北市", "大安區", "學府段", "三小段", "0436-0000", 30, "黃某", 448000, "112/14400", "81年9月", 120000, 159.7],
    ["台北市", "大安", "學府", "三", "436", 30, "黃某", 448000, "112 / 72000", "113年12月", 432000, 103.2]
  ];
  assert.equal(detectVatExcelHeader(rows).index, 2);
  const result = normalizeVatExcel(rows, { idFactory: ids });
  assert.equal(result.lands.length, 1); assert.equal(result.transferCount, 2);
  assert.deepEqual(result.lands[0].previousTransfers.map(({ date, previousValue, shareNumerator, shareDenominator, priceIndex }) => ({ date, previousValue, shareNumerator, shareDenominator, priceIndex })), [
    { date: "81年9月", previousValue: 120000, shareNumerator: 112, shareDenominator: 14400, priceIndex: 159.7 },
    { date: "113年12月", previousValue: 432000, shareNumerator: 112, shareDenominator: 72000, priceIndex: 103.2 }
  ]);
});

test("explicit share columns win and mixed owners receive distinct ownerIds", () => {
  const rows = [["區", "段", "地號", "姓名", "持分", "持分分子", "持分分母", "前次移轉現值"], ["大安", "學府", "1", "甲", "1/2", 3, 5, 100], ["內湖", "碧湖", "2", "乙", "1/4", "", "", 200]];
  const result = normalizeVatExcel(rows, { idFactory: ids });
  assert.deepEqual(result.owners.map((owner) => owner.name), ["甲", "乙"]);
  assert.notEqual(result.lands[0].ownerId, result.lands[1].ownerId);
  assert.deepEqual([result.lands[0].previousTransfers[0].shareNumerator, result.lands[0].previousTransfers[0].shareDenominator], [3, 5]);
  assert.deepEqual([result.lands[1].previousTransfers[0].shareNumerator, result.lands[1].previousTransfers[0].shareDenominator], [1, 4]);
});

test("manual zoning is preserved and invalid rows or conflicts produce warnings", () => {
  const rows = [["城市", "區", "段", "地號", "面積", "土地使用分區", "前次移轉現值"], ["臺北市", "大安", "學府", "436", 30, "道路用地(公共設施用地)", 100], ["臺北市", "大安", "學府", "436", 31, "道路用地(公共設施用地)", 200], ["臺北市", "大安", "學府", "", 1, "", 300]];
  const result = normalizeVatExcel(rows, { idFactory: ids });
  assert.equal(result.lands[0].zoningManual, true); assert.equal(result.lands[0].area, 30);
  assert.equal(result.skippedRows, 1); assert.equal(result.warnings.length, 2);
});

test("unrecognized workbooks fail clearly", () => assert.throws(() => normalizeVatExcel([["foo", "bar"], [1, 2]]), /找不到可辨識的土地資料欄位/));

test("CPI fallback fills only missing values from the shared CPI lookup", () => {
  const lands = [{ previousTransfers: [{ date: "81年9月", priceIndex: null }, { date: "113年12月", priceIndex: 103.2, cpiSource: "manual" }] }];
  fillMissingVatExcelCpi(lands, { values: new Map([["81-9", 159.7], ["113-12", 999]]) });
  assert.deepEqual(lands[0].previousTransfers.map(({ priceIndex, cpiSource }) => ({ priceIndex, cpiSource })), [{ priceIndex: 159.7, cpiSource: "lookup" }, { priceIndex: 103.2, cpiSource: "manual" }]);
});

test("unresolved CPI is a blocking error after fallback and identifies its source cell", () => {
  const imported = {
    sheetName: "89", headerRow: 1, sourceColumns: { priceIndex: 13 }, warnings: [],
    lands: [{ importSourceRows: [12], previousTransfers: [{ importSourceRow: 12, date: "104.3", priceIndex: null }] }]
  };
  assert.throws(() => validateVatExcelReadyForCalculation(imported), /工作表 89，第12列：物價指數缺漏且無法由既有物價指數資料補入，請檢查 N12/);
  fillMissingVatExcelCpi(imported.lands, { values: new Map([["104-3", 120.9]]) });
  assert.equal(validateVatExcelReadyForCalculation(imported), imported);
});

test("legacy headers recognize units, ROC year, percent, and reversed zoning label", () => {
  const map = vatExcelHeaderMap(["面積〈㎡〉", "115年\n公告現值", "物價\n指數%", "分區使用"]);
  assert.deepEqual([map.area, map.announcedValue, map.priceIndex, map.zoning], [0, 1, 2, 3]);
});

test("merged owners and H/I/J shares preserve each owner and transfer", () => {
  const rows = [
    ["區", "段", "小段", "地號", "面積〈㎡〉", "115年公告現值", "所有權人", "持分", "", "", "前次移轉日期", "前次移轉現值", "物價指數%", "分區使用"],
    ["大同", "玉泉", "二", 535, 122, 44900, "甲", 1, "/", 2, "104.3", 369000, 120, "道路用地"],
    ["大同", "玉泉", "二", 535, 122, 44900, "乙", 3, "/", 10, "73.2", 86000, 200, ""],
    ["大同", "玉泉", "二", 535, 122, 44900, "", 1, "/", 10, "105.2", 389000, 150, ""]
  ];
  const merges = [
    { s: { r: 0, c: 7 }, e: { r: 0, c: 9 } },
    { s: { r: 2, c: 6 }, e: { r: 3, c: 6 } }
  ];
  assert.throws(() => normalizeVatExcelSheet(rows, { merges, sheetName: "89", idFactory: ids }), /城市欄缺漏.*請先在匯入區選擇縣市/);
  const result = normalizeVatExcelSheet(rows, { merges, sheetName: "89", idFactory: ids, fallbackCity: "臺北市" });
  assert.equal(result.lands.length, 2);
  assert.equal(result.transferCount, 3);
  assert.deepEqual(result.lands.map((land) => [land.owner, land.previousTransfers.length]), [["甲", 1], ["乙", 2]]);
  assert.deepEqual(result.lands[1].previousTransfers.map((transfer) => [transfer.shareNumerator, transfer.shareDenominator]), [[3, 10], [1, 10]]);
  assert.equal(result.lands[0].city, "臺北市");
  assert.match(result.warnings.join(" "), /城市欄缺漏.*已使用匯入時指定的「臺北市」/);
});

test("strict sheet validation reports sheet, row, field, and cell without coercing missing shares to zero", () => {
  const rows = [
    ["縣市", "區", "段", "地號", "面積", "公告現值", "所有權人", "持分分子", "持分分母", "前次移轉日期", "前次移轉現值"],
    ["臺北市", "大同", "玉泉", 535, 122, 44900, "甲", 1, "", "104.3", 369000]
  ];
  assert.throws(
    () => normalizeVatExcelSheet(rows, { sheetName: "89", idFactory: ids }),
    (error) => error instanceof VatExcelImportError
      && error.errors.length === 1
      && error.message === "工作表 89，第2列：持分分母缺漏，請檢查 I2。"
  );
});

test("an unmerged blank owner is not filled or combined with another owner", () => {
  const rows = [
    ["縣市", "區", "段", "地號", "面積", "公告現值", "所有權人", "持分", "前次移轉日期", "前次移轉現值", "物價指數"],
    ["臺北市", "大同", "玉泉", 535, 122, 44900, "甲", "1/2", "104.3", 369000, 120],
    ["臺北市", "大同", "玉泉", 535, 122, 44900, "", "1/3", "105.2", 389000, 118]
  ];
  assert.throws(() => normalizeVatExcelSheet(rows, { sheetName: "89", idFactory: ids }), /第3列：所有權人缺漏.*G3/);
});

test("strict validation blocks missing land inputs while formula cache warnings remain non-blocking", () => {
  const validRows = [
    ["縣市", "區", "段", "地號", "面積", "公告現值", "所有權人", "持分", "前次移轉日期", "前次移轉現值", "物價指數"],
    ["臺北市", "大同", "玉泉", 535, 122, 44900, "甲", "1/2", "104.3", 369000, 120]
  ];
  const result = normalizeVatExcelSheet(validRows, {
    sheetName: "標準", idFactory: ids,
    cellAt: (row, column) => row === 1 && column === 5 ? { f: "1+44899", v: 44900 } : null
  });
  assert.equal(result.lands[0].announcedValue, 44900);
  assert.match(result.warnings.join(" "), /公式快取值.*F2/);

  const invalidRows = validRows.map((row) => [...row]);
  invalidRows[1][4] = "";
  assert.throws(() => normalizeVatExcelSheet(invalidRows, { sheetName: "標準", idFactory: ids }), /面積缺漏.*E2/);
});

test("calculated output columns are ignored even when populated", () => {
  const rows = [
    ["縣市", "區", "段", "地號", "面積", "公告現值", "所有權人", "持分", "前次移轉日期", "前次移轉現值", "總現值", "自用增值稅", "一般增值稅"],
    ["臺北市", "大同", "玉泉", 535, 122, 44900, "甲", "1/2", "104.3", 369000, 999999, 888888, 777777]
  ];
  const result = normalizeVatExcelSheet(rows, { sheetName: "標準", idFactory: ids });
  const transfer = result.lands[0].previousTransfers[0];
  assert.equal(result.lands[0].announcedValue, 44900);
  assert.equal(transfer.previousValue, 369000);
  assert.equal(transfer.selfUseTax, undefined);
  assert.equal(transfer.generalTax, undefined);
});

test("a complete title location is parsed without inventing a city", () => {
  assert.deepEqual(parseVatExcelTitleLocation("大同區玉泉段二小段535地號"), {
    city: "", district: "大同", section: "玉泉", subsection: "2", landNumbers: ["535"], sourceText: "大同區玉泉段二小段535地號"
  });
  assert.deepEqual(parseVatExcelTitleLocation("臺北市大同區玉泉段二小段535及536-1地號")?.landNumbers, ["535", "536-1"]);
});

test("an unambiguous title supplies missing location fields but row values take priority", () => {
  const rows = [
    ["大同區玉泉段二小段535地號"],
    ["縣市", "區", "段", "小段", "地號", "面積", "公告現值", "所有權人", "持分", "前次移轉日期", "前次移轉現值", "物價指數"],
    ["", "", "", "", "", 122, 449000, "甲", "1/2", "104.3", 369000, 120],
    ["新北市", "板橋區", "文化段", "一小段", "99", 2, 100000, "乙", "1/3", "105.2", 86000, 118]
  ];
  const result = normalizeVatExcelSheet(rows, { sheetName: "標題", idFactory: ids, fallbackCity: "臺北市" });
  assert.deepEqual(result.lands.map(({ city, district, section, subsection, landNumber }) => ({ city, district, section, subsection, landNumber })), [
    { city: "臺北市", district: "大同", section: "玉泉", subsection: "2", landNumber: "535" },
    { city: "新北市", district: "板橋", section: "文化", subsection: "1", landNumber: "99" }
  ]);
});

test("a single land number may come only from the title when the data header has no land-number column", () => {
  const rows = [
    ["臺北市大同區玉泉段二小段535地號"],
    ["面積", "公告現值", "所有權人", "持分", "前次移轉日期", "前次移轉現值", "物價指數"],
    [122, 449000, "甲", "1/2", "104.3", 369000, 120]
  ];
  const result = normalizeVatExcelSheet(rows, { sheetName: "標題地號", idFactory: ids });
  assert.deepEqual([result.lands[0].city, result.lands[0].district, result.lands[0].section, result.lands[0].subsection, result.lands[0].landNumber], ["臺北市", "大同", "玉泉", "2", "535"]);
});

test("multiple title land numbers cannot be applied blindly to a row without a land number", () => {
  const rows = [
    ["臺北市大同區玉泉段二小段535及536地號"],
    ["面積", "公告現值", "所有權人", "持分", "前次移轉日期", "前次移轉現值", "物價指數"],
    [122, 449000, "甲", "1/2", "104.3", 369000, 120]
  ];
  assert.throws(() => normalizeVatExcelSheet(rows, { sheetName: "多地號", idFactory: ids }), /地號在標題有多筆候選，無法確認資料列對應/);
});

test("previous-transfer total headers are rejected instead of being treated as unit prices", () => {
  const rows = [
    ["縣市", "區", "段", "地號", "面積", "公告現值", "所有權人", "持分", "前次移轉日期", "前次移轉現值總額", "物價指數"],
    ["臺北市", "大同", "玉泉", 535, 122, 449000, "甲", "1/2", "104.3", 369000, 120]
  ];
  assert.throws(() => normalizeVatExcelSheet(rows, { sheetName: "總額", idFactory: ids }), /前次移轉現值為移轉總額，試算需要每平方公尺單價.*J1/);
});

test("an anonymized legacy block sheet preserves explicit merges and ignores result formulas", () => {
  const rows = [
    ["大同區 玉泉段 二小段 預估移轉稅賦試算表"],
    ["地號", "面積〈㎡〉", "115年公告現值", "所有權人", "持分", "", "", "總現值", "前次移轉日期", "前次移轉現值", "物價指數%", "自用增值稅", "一般增值稅"],
    [535, 122, 449000, "甲", 1, "/", 2, 27389000, "104.3", 369000, "", 999, 999],
    ["", "", "", "", 1, "/", 4, 13694500, "105.2", 389000, "", 999, 999],
    ["535-1", 2, 449000, "乙", 3, "/", 10, 269400, "73.2", 86000, "", 999, 999],
    ["合計", "", "", "", "", "", "", 41352900, "", "", "", 999, 999]
  ];
  const merges = [
    { s: { r: 0, c: 0 }, e: { r: 0, c: 12 } },
    { s: { r: 1, c: 4 }, e: { r: 1, c: 6 } },
    { s: { r: 2, c: 0 }, e: { r: 3, c: 0 } },
    { s: { r: 2, c: 1 }, e: { r: 3, c: 1 } },
    { s: { r: 2, c: 2 }, e: { r: 3, c: 2 } },
    { s: { r: 2, c: 3 }, e: { r: 3, c: 3 } }
  ];
  const result = normalizeVatExcelSheet(rows, {
    merges, sheetName: "匿名舊表", idFactory: ids, fallbackCity: "臺北市",
    cellAt: (row, column) => column === 7 && row >= 2 && row <= 4 ? { f: `$C$3*$B$3*E${row + 1}/G${row + 1}`, v: rows[row][column] } : null
  });
  assert.equal(result.lands.length, 2);
  assert.equal(result.transferCount, 3);
  assert.deepEqual(result.lands.map((land) => [land.landNumber, land.owner, land.previousTransfers.length]), [["535", "甲", 2], ["535-1", "乙", 1]]);
  assert.deepEqual(result.lands.map((land) => [land.district, land.section, land.subsection]), [["大同", "玉泉", "2"], ["大同", "玉泉", "2"]]);
  assert.ok(result.lands.every((land) => land.previousTransfers.every((transfer) => transfer.selfUseTax === undefined && transfer.generalTax === undefined)));
});
