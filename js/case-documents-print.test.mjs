import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const html = readFileSync(new URL("../case-documents.html", import.meta.url), "utf8");
const css = readFileSync(new URL("../css/case-documents.css", import.meta.url), "utf8");
const app = readFileSync(new URL("./case-documents-app.js", import.meta.url), "utf8");
const printHelper = readFileSync(new URL("./case-documents-print.js", import.meta.url), "utf8");
const model = readFileSync(new URL("./case-documents-model.js", import.meta.url), "utf8");

test("案件資料卡提供列印入口及獨立列印容器", () => {
  assert.match(html, /id="printCaseCard"/);
  assert.match(html, /id="caseCardPrintRoot"/);
  assert.match(app, /window\.print\(\)/);
  assert.match(app, /beforeprint/);
});

test("案件資料卡預覽與列印副本共用列印文字大小且會攔截超高單列", () => {
  assert.match(html, /name="caseCardPrintTextSize"/);
  assert.match(app, /caseCardPrintTextSize/);
  assert.match(printHelper, /applyPrintTextSizeClass\(root\.firstElementChild, textSize, "case-card-font"\)/);
  assert.match(printHelper, /findOversizedCaseCardRows/);
  assert.match(printHelper, /segmentPrintLandTable\(root\)/);
  assert.match(app, /系統不會裁切或省略資料/);
  assert.match(css, /\.case-card-font-small \{ --case-card-base-size: 8\.5pt; --case-card-title-size: 17pt; --case-card-meta-size: 8\.5pt; --case-card-section-size: 10pt; --case-card-subtitle-size: 10pt; --case-card-table-size: 8pt; --case-card-dense-table-size: 7\.5pt; \}/);
  assert.match(css, /\.case-card-font-medium \{ --case-card-base-size: 9\.5pt; --case-card-title-size: 19pt; --case-card-meta-size: 9\.5pt; --case-card-section-size: 11pt; --case-card-subtitle-size: 11pt; --case-card-table-size: 9pt; --case-card-dense-table-size: 8\.5pt; \}/);
  assert.match(css, /\.case-card-font-large \{ --case-card-base-size: 11pt; --case-card-title-size: 21pt; --case-card-meta-size: 11pt; --case-card-section-size: 12pt; --case-card-subtitle-size: 12pt; --case-card-table-size: 10pt; --case-card-dense-table-size: 9\.5pt; \}/);
});

test("土地編輯與列印使用登記總面積，缺漏時保留人工確認提醒", () => {
  assert.match(html, /<th>土地登記總面積<\/th>/);
  assert.match(app, /editorInput\(item, "registeredArea", "", "decimal"\)/);
  assert.match(app, /土地登記總面積缺漏，請手動確認/);
  assert.match(model, /cardNumber\(land\.registeredArea\)/);
  assert.doesNotMatch(model, /cardNumber\(land\.area\)/);
});

test("列印固定 A4 直式並允許表格自動分頁與重複表頭", () => {
  assert.match(css, /@page \{ size: A4 portrait; margin: 12mm 10mm 14mm; \}/);
  assert.match(css, /\.case-card-table thead \{ display: table-header-group; \}/);
  assert.match(css, /\.case-card-table \{ width: 100%; break-inside: auto;/);
  assert.match(css, /\.case-card-table tr \{ break-inside: avoid; page-break-inside: avoid; \}/);
});

test("列印只在資料列禁止分頁，避免 Chrome 儲存格雙層分頁限制造成裁切", () => {
  const printBlock = css.slice(css.indexOf("@media print"));
  assert.match(printBlock, /\.case-card-print-sheet \.case-card-table tr \{ break-inside: avoid; page-break-inside: avoid; \}/);
  assert.match(printBlock, /\.case-card-print-sheet \.case-card-table th,\s*\.case-card-print-sheet \.case-card-table td \{ break-inside: auto; page-break-inside: auto; \}/);
  assert.doesNotMatch(printBlock, /\.case-card-print-sheet \.case-card-table (?:th|td)[^{]*\{[^}]*break-inside:\s*avoid/);
  assert.doesNotMatch(printBlock, /\.case-card-table tr,\s*[\s\S]*?\.case-card-table (?:th|td)[\s\S]*?break-inside:\s*avoid/);
});

test("土地第一段依前置分頁游標與實際剩餘高度決定換頁，後續段重複表頭", () => {
  assert.match(printHelper, /maximumTableHeight = 250 \* 96 \/ 25\.4/);
  assert.match(printHelper, /pageHeight = 271 \* 96 \/ 25\.4/);
  assert.match(printHelper, /safetyDistance = 4/);
  assert.match(printHelper, /measureFlowBefore\(article, section, pageHeight, safetyDistance\)/);
  assert.match(printHelper, /placeMeasuredTableSection/);
  assert.match(printHelper, /availableOnCurrentPage < minimumTableHeight/);
  assert.match(printHelper, /table\.tHead\.cloneNode\(true\)/);
  assert.match(printHelper, /case-card-print-table-chunk/);
  assert.match(printHelper, /case-card-land-starts-new-page/);
  assert.doesNotMatch(css, /\.case-card-print-sheet \.case-card-segmented-section \{[^}]*break-before:/);
  assert.match(css, /\.case-card-print-sheet \.case-card-land-starts-new-page \{ break-before: page; page-break-before: always; \}/);
  assert.match(css, /\.case-card-print-sheet \.case-card-print-table-chunk\.is-continuation \{ break-before: page; page-break-before: always; \}/);
});

test("列印副本只展開可跨頁表格的 rowspan，共有部分保留合併格", () => {
  assert.match(printHelper, /expandPrintRowspans\(root\)/);
  assert.match(printHelper, /if \(body\.closest\("\.common-card-table"\)\) return;/);
  assert.match(printHelper, /clone\.rowSpan = 1/);
  assert.doesNotMatch(printHelper, /print-table-title-row/);
  assert.doesNotMatch(css, /print-table-title-row/);
  assert.match(css, /\.case-card-section > h3,[\s\S]*break-after: avoid/);
});

test("列印時隱藏網站與編輯介面且不使用縮放字體", () => {
  assert.match(css, /body > \*:not\(\.case-card-print-root\) \{ display: none !important; \}/);
  assert.match(css, /transform: none !important/);
  const printBlock = css.slice(css.indexOf("@media print"));
  assert.doesNotMatch(printBlock, /font-size:\s*[0-6](?:\.\d+)?pt/);
});

test("預覽與列印共用黑色外框、內線及字距規則", () => {
  assert.match(css, /\.case-card-meta \{ border: 1\.5px solid #000000;/);
  assert.match(css, /\.case-card-table \{ border: 1\.5px solid #000000;/);
  assert.match(css, /\.tax-progress-table \{[^}]*border: 1\.5px solid #000000;/s);
  assert.match(css, /\.tax-progress-table th,\s*\.tax-progress-table td \{[^}]*border: 1px solid #000000;/s);
  assert.match(css, /\.case-card-table \{ width: 100%; border-collapse: collapse;/);
  assert.match(css, /\.case-card-meta td \{[^}]*border: 1px solid #000000;/s);
  assert.match(css, /\.case-card-table td \{[^}]*border: 1px solid #000000;/s);
  assert.match(css, /\.case-card-sheet \{[^}]*letter-spacing: 0\.02em;/s);
  assert.match(css, /\.case-card-header h2 \{[^}]*letter-spacing: 0\.08em;/s);
  assert.match(css, /\.case-card-table th,[\s\S]*letter-spacing: 0\.03em;/);
  const printBlock = css.slice(css.indexOf("@media print"));
  assert.doesNotMatch(printBlock, /border(?:-color)?:[^;}]*#(?:999|ccc)/i);
});

test("買賣與贈與進度採單一四欄三列表格，遺產稅群組維持兩欄", () => {
  assert.match(css, /\.tax-progress-table \{ width: 100%; table-layout: fixed; border-collapse: collapse;/);
  assert.match(css, /\.tax-progress-table th,\s*\.tax-progress-table td \{ width: 25%;/s);
  assert.match(css, /\.tax-progress-table th \{[^}]*font-weight: 600; text-align: center;/s);
  assert.match(css, /\.tax-progress-table td \{ height: 6\.5mm; padding: 0;/);
  assert.match(css, /\.tax-progress-table \.tax-progress-item \{[^}]*border: 0;/s);
  assert.match(css, /\.tax-progress-grid \{ display: grid; grid-template-columns: repeat\(2, minmax\(0, 1fr\)\); \}/);
});

test("英文副標移除且共有部分維持次層標題", () => {
  assert.doesNotMatch(model, /CASE FILE|case-card-kicker/);
  assert.doesNotMatch(css, /case-card-kicker/);
  assert.match(css, /\.common-part-block \{ margin-top: 2mm; \}/);
  assert.match(css, /\.common-part-block h4 \{[^}]*font-size: var\(--case-card-subtitle-size, 8pt\);[^}]*font-weight: 600;[^}]*letter-spacing: 0\.03em;/s);
  assert.match(css, /\.common-card-table \{ font-size: var\(--case-card-dense-table-size, 7pt\); \}/);
});
