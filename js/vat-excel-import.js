import { formatLandNumber } from "./formatters.js";
import { normalizeCity, normalizeDistrict, splitSectionAndSubsection } from "./land-value-normalization.js";
import { compareRocYearMonth } from "./pdf-parser.js";
import { lookupPriceIndex, normalizeRocMonth } from "./cpi-lookup.js";

const SHEETJS_URL = "https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js";
let sheetJsPromise;
const aliases = Object.freeze({
  city: ["縣市", "城市", "市"], district: ["行政區", "區"], section: ["段", "段名"], subsection: ["小段", "小段名"], landNumber: ["地號"],
  area: ["面積", "面積（平方公尺）", "土地面積", "土地面積（平方公尺）", "登記面積"], owner: ["所有權人", "姓名"],
  announcedValue: ["公告現值", "公告現值（元/㎡）", "公告現值（元/平方公尺）", "當期公告現值"], share: ["持分"],
  shareNumerator: ["持分分子"], shareDenominator: ["持分分母"], date: ["前次移轉日期", "前次移轉年月", "原地價年月"],
  previousValue: ["前次移轉現值", "前次移轉現值（元/㎡）", "前次移轉現值（元/平方公尺）", "前次移轉現值總額", "前次移轉現值總價", "原規定地價", "原規定地價（元/㎡）", "原規定地價（元/平方公尺）", "原規定地價總額"],
  priceIndex: ["物價指數", "CPI"], zoning: ["使用分區", "土地使用分區", "分區使用"]
});
const fieldLabels = Object.freeze({
  city: "城市", district: "行政區", section: "段", landNumber: "地號", area: "面積", owner: "所有權人", announcedValue: "公告現值",
  shareNumerator: "持分分子", shareDenominator: "持分分母", date: "前次移轉日期", previousValue: "前次移轉現值", priceIndex: "物價指數"
});
const clean = (value) => String(value ?? "").normalize("NFKC").replace(/m(?:2|²)/gi, "").replace(/[\r\n\s　_()（）〈〉<>㎡%％／/・,，.。:：-]+/g, "").toLowerCase();
const cleanHeader = (field, value) => field === "announcedValue" ? clean(value).replace(/^\d{2,3}年/, "") : clean(value);
const text = (value) => String(value ?? "").trim();
const number = (value) => {
  if (value === "" || value == null) return null;
  const parsed = Number(String(value).normalize("NFKC").replaceAll(",", "").trim());
  return Number.isFinite(parsed) ? parsed : null;
};
const indexOf = (headers, names, field) => headers.findIndex((header) => names.some((name) => cleanHeader(field, header) === cleanHeader(field, name)));
const valueAt = (row, map, field) => map[field] >= 0 ? row[map[field]] : null;
const firstValue = (value) => value !== null && value !== undefined && value !== "";
const columnName = (index) => {
  let value = index + 1; let result = "";
  while (value > 0) { const remainder = (value - 1) % 26; result = String.fromCharCode(65 + remainder) + result; value = Math.floor((value - 1) / 26); }
  return result;
};
const address = (column, row) => column >= 0 ? `${columnName(column)}${row}` : `第${row}列`;
const sheetPrefix = (sheetName) => sheetName ? `工作表 ${sheetName}，` : "";
const issue = (sheetName, row, label, reason, column) => `${sheetPrefix(sheetName)}第${row}列：${label}${reason}，請檢查 ${address(column, row)}。`;

export class VatExcelImportError extends Error {
  constructor(errors, warnings = []) {
    super(errors.join(" "));
    this.name = "VatExcelImportError";
    this.errors = errors;
    this.warnings = warnings;
  }
}

export function vatExcelHeaderMap(headers) {
  return Object.fromEntries(Object.entries(aliases).map(([field, names]) => [field, indexOf(headers, names, field)]));
}

export function detectVatExcelHeader(rows, scanLimit = 20, { allowMissingLandNumber = false } = {}) {
  for (let index = 0; index < Math.min(rows.length, scanLimit); index += 1) {
    const map = vatExcelHeaderMap(rows[index] ?? []);
    const signals = [map.city, map.district, map.section, map.landNumber, map.announcedValue, map.previousValue].filter((value) => value >= 0).length;
    if (map.landNumber >= 0 && signals >= 3) return { index, map };
    const titleOnlyShape = allowMissingLandNumber
      && map.landNumber < 0
      && [map.area, map.owner, map.announcedValue, map.date, map.previousValue].every((value) => value >= 0)
      && (map.share >= 0 || (map.shareNumerator >= 0 && map.shareDenominator >= 0));
    if (titleOnlyShape) return { index, map };
  }
  return null;
}

const taiwanCityPattern = "(?:臺北|台北|新北|桃園|臺中|台中|臺南|台南|高雄|基隆|新竹|嘉義)市|(?:宜蘭|新竹|苗栗|彰化|南投|雲林|嘉義|屏東|臺東|台東|花蓮|澎湖|金門|連江)縣";

export function parseVatExcelTitleLocation(value) {
  const source = String(value ?? "").normalize("NFKC").replace(/[\r\n\s　]+/g, "");
  const location = source.match(new RegExp(`(?:(?<city>${taiwanCityPattern}))?(?<district>[^縣市區鄉鎮]{1,10})(?:區|鄉|鎮|市)(?<section>[^段]{1,12})段(?:(?<subsection>[^小段]{1,6})小段)?`));
  if (!location?.groups) return null;
  const landNumbers = [];
  for (const match of source.matchAll(/((?:\d+(?:-\d+)?[、,，及與和]?)+)地號/g)) {
    for (const numberText of match[1].match(/\d+(?:-\d+)?/g) ?? []) if (!landNumbers.includes(formatLandNumber(numberText))) landNumbers.push(formatLandNumber(numberText));
  }
  return {
    city: normalizeCity(location.groups.city), district: normalizeDistrict(location.groups.district),
    section: splitSectionAndSubsection(location.groups.section, location.groups.subsection).section,
    subsection: splitSectionAndSubsection(location.groups.section, location.groups.subsection).subsection,
    landNumbers,
    sourceText: String(value ?? "").trim()
  };
}

function titleLocationCandidates(rows, limit = 20) {
  const candidates = [];
  rows.slice(0, limit).forEach((row, rowIndex) => (row ?? []).forEach((value, columnIndex) => {
    const parsed = parseVatExcelTitleLocation(value);
    if (parsed) candidates.push({ ...parsed, row: rowIndex + 1, column: columnIndex, address: address(columnIndex, rowIndex + 1) });
  }));
  return candidates;
}

function resolveTitleLocation(rows, headerIndex) {
  const candidates = titleLocationCandidates(rows, Math.max(1, headerIndex));
  if (!candidates.length) return { location: null, errors: [] };
  const keys = new Map(candidates.map((candidate) => [[candidate.city, candidate.district, candidate.section, candidate.subsection, candidate.landNumbers.join("|")].join("|"), candidate]));
  if (keys.size > 1) return { location: null, errors: [`標題區有多筆土地坐落且無法確認資料列對應：${candidates.map((candidate) => candidate.address).join("、")}。`] };
  return { location: candidates[0], errors: [] };
}

function detectVatExcelSheetHeader(rows) {
  const standard = detectVatExcelHeader(rows);
  if (standard) return standard;
  const candidates = titleLocationCandidates(rows);
  return candidates.length === 1 && candidates[0].landNumbers.length
    ? detectVatExcelHeader(rows, 20, { allowMissingLandNumber: true })
    : null;
}

function previousValueUnit(headerValue) {
  const normalized = String(headerValue ?? "").normalize("NFKC").replace(/[\s　〈〉()（）]/g, "");
  if (/總額|合計|總價/.test(normalized)) return "total";
  if (/前次移轉現值|原規定地價|單價|每平方公尺|元\/㎡/.test(normalized)) return "perSquareMeter";
  return "unknown";
}

function shareFromRow(row, map) {
  const explicitNumerator = map.shareNumerator >= 0 ? number(row[map.shareNumerator]) : null;
  const explicitDenominator = map.shareDenominator >= 0 ? number(row[map.shareDenominator]) : null;
  if (explicitNumerator !== null || explicitDenominator !== null) return { numerator: explicitNumerator, denominator: explicitDenominator };
  const match = map.share >= 0 ? text(row[map.share]).normalize("NFKC").match(/^([\d,]+)\s*\/\s*([\d,]+)$/) : null;
  return match ? { numerator: number(match[1]), denominator: number(match[2]) } : { numerator: null, denominator: null };
}

function formulaWarning(cellAt, sheetName, row, column, label) {
  const cell = column >= 0 ? cellAt?.(row - 1, column) : null;
  return cell?.f ? issue(sheetName, row, label, "使用公式快取值；請確認來源檔已重新計算", column) : null;
}

function numericRequiredError(raw, parsed, sheetName, row, column, label) {
  if (parsed === null) return issue(sheetName, row, label, firstValue(raw) ? "格式無法辨識" : "缺漏", column);
  if (parsed <= 0) return issue(sheetName, row, label, "必須大於 0", column);
  return null;
}

export function normalizeVatExcel(rows, {
  idFactory = (prefix) => `${prefix}-${crypto.randomUUID()}`,
  sheetName = "",
  validateRequired = false,
  cellAt = null,
  initialWarnings = [],
  titleLocation = null,
  fallbackCity = "",
  detectedHeader = null
} = {}) {
  const header = detectedHeader ?? detectVatExcelHeader(rows);
  if (!header) throw new Error("找不到可辨識的土地資料欄位");
  const groups = new Map(); const warnings = [...initialWarnings]; const errors = []; let skippedRows = 0; let transferCount = 0;
  const selectedFallbackCity = normalizeCity(fallbackCity);
  if (header.map.city < 0 && !titleLocation?.city && !selectedFallbackCity) {
    const message = `${sheetPrefix(sheetName)}表頭第${header.index + 1}列：城市欄缺漏（Excel 無對應儲存格），請先在匯入區選擇縣市；系統不會依行政區自行推定。`;
    if (validateRequired) errors.push(message); else warnings.push(message);
  }
  if (header.map.city < 0 && !titleLocation?.city && selectedFallbackCity) warnings.push(`${sheetPrefix(sheetName)}表頭第${header.index + 1}列：城市欄缺漏（Excel 無對應儲存格），已使用匯入時指定的「${selectedFallbackCity}」。`);
  const sourcePreviousValueUnit = previousValueUnit(header.map.previousValue >= 0 ? rows[header.index]?.[header.map.previousValue] : "");
  if (validateRequired && sourcePreviousValueUnit !== "perSquareMeter") {
    const reason = sourcePreviousValueUnit === "total" ? "為移轉總額，試算需要每平方公尺單價" : "單位無法確認，試算需要每平方公尺單價";
    errors.push(issue(sheetName, header.index + 1, fieldLabels.previousValue, reason, header.map.previousValue));
  }
  rows.slice(header.index + 1).forEach((row, offset) => {
    const sourceRow = header.index + offset + 2;
    const preliminaryShare = shareFromRow(row, header.map);
    const preliminaryOwner = text(valueAt(row, header.map, "owner"));
    const dataSignalCount = [preliminaryShare.numerator, preliminaryShare.denominator, normalizeRocMonth(valueAt(row, header.map, "date")), number(valueAt(row, header.map, "previousValue"))].filter((value) => value !== null).length;
    if (validateRequired && !preliminaryOwner && dataSignalCount < 2) return;
    const rowLandNumber = text(valueAt(row, header.map, "landNumber"));
    const rawLandNumber = rowLandNumber || (titleLocation?.landNumbers?.length === 1 ? titleLocation.landNumbers[0] : "");
    if (!rawLandNumber) {
      if ((row ?? []).some(firstValue)) {
        if (validateRequired) errors.push(issue(sheetName, sourceRow, fieldLabels.landNumber, titleLocation?.landNumbers?.length > 1 ? "在標題有多筆候選，無法確認資料列對應" : "缺漏", header.map.landNumber));
        else { skippedRows += 1; warnings.push(`${sheetPrefix(sheetName)}第 ${sourceRow} 列缺少地號，已略過。`); }
      }
      return;
    }
    const rowParts = splitSectionAndSubsection(valueAt(row, header.map, "section"), valueAt(row, header.map, "subsection"));
    const normalized = {
      city: normalizeCity(valueAt(row, header.map, "city")) || titleLocation?.city || selectedFallbackCity,
      district: normalizeDistrict(valueAt(row, header.map, "district")) || titleLocation?.district || "",
      section: rowParts.section || titleLocation?.section || "",
      subsection: rowParts.subsection || titleLocation?.subsection || "",
      landNumber: formatLandNumber(rawLandNumber), owner: preliminaryOwner
    };
    if (validateRequired && !normalized.district) errors.push(issue(sheetName, sourceRow, fieldLabels.district, "缺漏", header.map.district));
    if (validateRequired && !normalized.section) errors.push(issue(sheetName, sourceRow, fieldLabels.section, "缺漏", header.map.section));
    if (validateRequired && header.map.city >= 0 && !normalized.city) errors.push(issue(sheetName, sourceRow, fieldLabels.city, "缺漏", header.map.city));
    if (validateRequired && !normalized.owner) errors.push(issue(sheetName, sourceRow, fieldLabels.owner, "缺漏", header.map.owner));
    const key = [normalized.city, normalized.district, normalized.section, normalized.subsection, normalized.landNumber, normalized.owner].join("|");
    const landValues = { area: number(valueAt(row, header.map, "area")), announcedValue: number(valueAt(row, header.map, "announcedValue")), zoning: text(valueAt(row, header.map, "zoning")) };
    let land = groups.get(key);
    if (!land) {
      land = { id: idFactory("excel-land"), ...normalized, rawLandNumber, area: landValues.area, announcedValue: landValues.announcedValue, zoning: landValues.zoning, zonings: landValues.zoning ? [landValues.zoning] : [], zoningManual: Boolean(landValues.zoning), zoningStatus: landValues.zoning ? "manual" : "", previousTransfers: [], importSourceRows: [sourceRow] };
      groups.set(key, land);
    } else {
      land.importSourceRows.push(sourceRow);
      for (const field of ["area", "announcedValue", "zoning"]) if (firstValue(landValues[field]) && firstValue(land[field]) && String(landValues[field]) !== String(land[field])) warnings.push(`${sheetPrefix(sheetName)}第 ${sourceRow} 列的${({ area: "面積", announcedValue: "公告現值", zoning: "使用分區" })[field]}與同一土地首列不同，已保留首列。`);
      for (const field of ["area", "announcedValue", "zoning"]) if (!firstValue(land[field]) && firstValue(landValues[field])) land[field] = landValues[field];
    }
    const share = preliminaryShare;
    if (validateRequired) {
      const shareColumn = header.map.shareNumerator >= 0 ? header.map.shareNumerator : header.map.share;
      const denominatorColumn = header.map.shareDenominator >= 0 ? header.map.shareDenominator : header.map.share;
      const numeratorRaw = header.map.shareNumerator >= 0 ? valueAt(row, header.map, "shareNumerator") : valueAt(row, header.map, "share");
      const denominatorRaw = header.map.shareDenominator >= 0 ? valueAt(row, header.map, "shareDenominator") : valueAt(row, header.map, "share");
      const numeratorError = numericRequiredError(numeratorRaw, share.numerator, sheetName, sourceRow, shareColumn, fieldLabels.shareNumerator);
      const denominatorError = numericRequiredError(denominatorRaw, share.denominator, sheetName, sourceRow, denominatorColumn, fieldLabels.shareDenominator);
      if (numeratorError) errors.push(numeratorError);
      if (denominatorError) errors.push(denominatorError);
    }
    const transfer = { date: text(valueAt(row, header.map, "date")), previousValue: number(valueAt(row, header.map, "previousValue")), shareNumerator: share.numerator, shareDenominator: share.denominator, priceIndex: number(valueAt(row, header.map, "priceIndex")), cpiSource: number(valueAt(row, header.map, "priceIndex")) !== null ? "manual" : "", importSourceRow: sourceRow };
    if (validateRequired) {
      const rawDate = valueAt(row, header.map, "date");
      const rawPreviousValue = valueAt(row, header.map, "previousValue");
      const rawPriceIndex = valueAt(row, header.map, "priceIndex");
      if (!normalizeRocMonth(transfer.date)) errors.push(issue(sheetName, sourceRow, fieldLabels.date, firstValue(rawDate) ? "格式無法辨識" : "缺漏", header.map.date));
      const previousValueError = numericRequiredError(rawPreviousValue, transfer.previousValue, sheetName, sourceRow, header.map.previousValue, fieldLabels.previousValue);
      if (previousValueError) errors.push(previousValueError);
      if (firstValue(rawPriceIndex)) {
        const priceIndexError = numericRequiredError(rawPriceIndex, transfer.priceIndex, sheetName, sourceRow, header.map.priceIndex, fieldLabels.priceIndex);
        if (priceIndexError) errors.push(priceIndexError);
      }
    }
    if ([transfer.date, transfer.previousValue, transfer.shareNumerator, transfer.shareDenominator, transfer.priceIndex].some(firstValue)) { land.previousTransfers.push(transfer); transferCount += 1; }
    for (const field of ["area", "announcedValue", "shareNumerator", "shareDenominator", "date", "previousValue", "priceIndex"]) {
      const column = header.map[field] >= 0 ? header.map[field] : field.startsWith("share") ? header.map.share : -1;
      const warning = formulaWarning(cellAt, sheetName, sourceRow, column, fieldLabels[field]);
      if (warning && !warnings.includes(warning)) warnings.push(warning);
    }
  });
  const lands = [...groups.values()];
  if (validateRequired) for (const land of lands) {
    const sourceRow = land.importSourceRows[0];
    const rawRow = rows[sourceRow - 1] ?? [];
    const areaError = numericRequiredError(valueAt(rawRow, header.map, "area"), land.area, sheetName, sourceRow, header.map.area, fieldLabels.area);
    const announcedError = numericRequiredError(valueAt(rawRow, header.map, "announcedValue"), land.announcedValue, sheetName, sourceRow, header.map.announcedValue, fieldLabels.announcedValue);
    if (areaError) errors.push(areaError);
    if (announcedError) errors.push(announcedError);
  }
  lands.forEach((land) => { land.previousTransfers.sort((a, b) => compareRocYearMonth(a.date, b.date)); land.shareNumerator = land.previousTransfers[0]?.shareNumerator ?? null; land.shareDenominator = land.previousTransfers[0]?.shareDenominator ?? null; });
  if (validateRequired && errors.length) throw new VatExcelImportError(errors, warnings);
  const ownerNames = [...new Set(lands.map((land) => land.owner).filter(Boolean))];
  const owners = ownerNames.map((name) => ({ id: idFactory("owner"), name }));
  const ownerIds = new Map(owners.map((owner) => [owner.name, owner.id]));
  lands.forEach((land) => { land.ownerId = ownerIds.get(land.owner) ?? null; });
  return { lands, owners, houses: [], sheetName, headerRow: header.index + 1, sourceColumns: { ...header.map }, sourceUnits: { previousValue: sourcePreviousValueUnit }, titleLocation, transferCount, skippedRows, warnings, errors: [] };
}

function cloneRows(rows) { return rows.map((row) => Array.isArray(row) ? [...row] : []); }

export function normalizeVatExcelSheet(rows, {
  merges = [], sheetName = "", cellAt = null, idFactory, validateRequired = true, fallbackCity = ""
} = {}) {
  const prepared = cloneRows(rows);
  const originalHeader = detectVatExcelSheetHeader(prepared);
  if (!originalHeader) throw new Error("找不到可辨識的土地資料欄位");
  const title = resolveTitleLocation(prepared, originalHeader.index);
  if (validateRequired && title.errors.length) throw new VatExcelImportError(title.errors.map((message) => `${sheetPrefix(sheetName)}${message}`));
  const inputColumns = new Set(Object.values(originalHeader.map).filter((column) => column >= 0));
  for (const merge of merges) {
    if (merge.s.r <= originalHeader.index || merge.s.c !== merge.e.c || !inputColumns.has(merge.s.c)) continue;
    const source = prepared[merge.s.r]?.[merge.s.c];
    if (!firstValue(source)) continue;
    for (let row = merge.s.r; row <= merge.e.r; row += 1) { prepared[row] ??= []; prepared[row][merge.s.c] = source; }
  }
  const shareMerge = merges.find((merge) => merge.s.r === originalHeader.index && merge.e.r === originalHeader.index && merge.s.c === originalHeader.map.share && merge.e.c - merge.s.c === 2);
  if (shareMerge) {
    const separatorColumn = shareMerge.s.c + 1;
    const separators = prepared.slice(originalHeader.index + 1).map((row) => text(row?.[separatorColumn])).filter(Boolean);
    if (separators.length && separators.every((value) => value === "/" || value === "／")) {
      prepared[originalHeader.index][shareMerge.s.c] = "持分分子";
      prepared[originalHeader.index][shareMerge.e.c] = "持分分母";
    }
  }
  const detectedHeader = detectVatExcelSheetHeader(prepared);
  return normalizeVatExcel(prepared, { idFactory, sheetName, validateRequired, cellAt, titleLocation: title.location, fallbackCity, detectedHeader });
}

async function loadSheetJs() {
  if (globalThis.XLSX) return globalThis.XLSX;
  sheetJsPromise ??= new Promise((resolve, reject) => { const script = document.createElement("script"); script.src = SHEETJS_URL; script.onload = () => resolve(globalThis.XLSX); script.onerror = () => reject(new Error("無法載入 Excel 讀取元件。")); document.head.append(script); });
  return sheetJsPromise;
}

export function parseVatExcelWorkbook(workbook, XLSX, options = {}) {
  let lastError;
  for (const sheetName of workbook.SheetNames) {
    const sheet = workbook.Sheets[sheetName];
    const rows = XLSX.utils.sheet_to_json(sheet, { header: 1, raw: true, defval: "", blankrows: true });
    if (!detectVatExcelSheetHeader(rows)) continue;
    try {
      return normalizeVatExcelSheet(rows, {
        merges: sheet["!merges"] ?? [], sheetName, idFactory: options.idFactory, validateRequired: options.validateRequired ?? true, fallbackCity: options.fallbackCity ?? "",
        cellAt: (row, column) => sheet[XLSX.utils.encode_cell({ r: row, c: column })]
      });
    } catch (error) {
      if (error instanceof VatExcelImportError) throw error;
      lastError = error;
    }
  }
  throw lastError ?? new Error("找不到可辨識的土地資料欄位");
}

export async function readVatExcel(file, options = {}) {
  const XLSX = await loadSheetJs();
  const workbook = XLSX.read(await file.arrayBuffer(), { type: "array", raw: true, cellDates: false, cellFormula: true, cellText: true, cellNF: true });
  return parseVatExcelWorkbook(workbook, XLSX, options);
}

export function fillMissingVatExcelCpi(lands, cpiData) {
  for (const land of lands ?? []) for (const transfer of land.previousTransfers ?? []) {
    if (transfer.priceIndex != null || !transfer.date) continue;
    const date = normalizeRocMonth(transfer.date);
    transfer.priceIndex = date ? lookupPriceIndex(cpiData, date.rocYear, date.month) : null;
    if (transfer.priceIndex != null) transfer.cpiSource = "lookup";
  }
  return lands;
}

export function validateVatExcelReadyForCalculation(imported) {
  const errors = [];
  for (const land of imported?.lands ?? []) for (const transfer of land.previousTransfers ?? []) {
    if (number(transfer.priceIndex) !== null && Number(transfer.priceIndex) > 0) continue;
    const row = transfer.importSourceRow ?? land.importSourceRows?.[0] ?? imported.headerRow + 1;
    errors.push(issue(imported.sheetName, row, fieldLabels.priceIndex, "缺漏且無法由既有物價指數資料補入", imported.sourceColumns?.priceIndex ?? -1));
  }
  if (errors.length) throw new VatExcelImportError(errors, imported?.warnings ?? []);
  return imported;
}
