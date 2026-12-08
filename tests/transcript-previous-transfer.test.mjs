import assert from "node:assert/strict";
import test from "node:test";
import { synchronizeLandCurrentValues } from "../js/calculations.js";
import { renderA4Report } from "../js/a4-report-renderer.js";
import { createDefaultReportConfiguration } from "../js/report-settings.js";
import { parseTranscriptTextItems, transcriptResultToLands } from "../js/transcript-parser.js";

const item = (text, y) => ({ text, x: 20, y, width: text.length * 10, height: 12, page: 1 });

function anonymousTranscriptRows() {
  return [
    item("土地標示部", 800),
    item("範例區匿名段0001-0000地號", 780),
    item("面積：100.00平方公尺", 760),
    item("民國115年01月公告土地現值：20,000元", 740),
    item("土地所有權部", 700),
    item("(1)登記次序：0001", 680),
    item("登記日期：民國115年01月01日 登記原因：買賣", 660),
    item("所有權人：匿名甲", 640),
    item("權利範圍：100000分之500", 620),
    item("當期申報地價：", 600),
    item("115年01月", 580),
    item("***11,265.0元／平方公尺", 560),
    item("前次移轉現值或原規定地價：", 540),
    item("099年09月", 520),
    item("***50,655.0元／平方公尺", 500),
    item("歷次取得權利範圍：", 480),
    item("****100000分之332********", 460),
    item("前次移轉現值或原規定地價：", 440),
    item("105年02月", 420),
    item("***60,000.0元／平方公尺", 400),
    item("歷次取得權利範圍：100000分之168", 380),
    item("其他登記事項：(空白)", 360)
  ];
}

test("完整標籤分行解析會區分當期申報地價與逐筆前次移轉資料", () => {
  const parsed = parseTranscriptTextItems(anonymousTranscriptRows(), "anonymous.pdf");
  const ownership = parsed.records[0].ownerships[0];

  assert.equal(ownership.declaredLandValue, 11265);
  assert.deepEqual(ownership.previousTransfers, [
    { date: "099年09月", previousValue: 50655, shareType: "", shareNumerator: 332, shareDenominator: 100000 },
    { date: "105年02月", previousValue: 60000, shareType: "", shareNumerator: 168, shareDenominator: 100000 }
  ]);

  const land = transcriptResultToLands(parsed)[0];
  assert.deepEqual(land.previousTransfers.map(({ date, previousValue, shareNumerator, shareDenominator }) => ({ date, previousValue, shareNumerator, shareDenominator })), [
    { date: "099年09月", previousValue: 50655, shareNumerator: 332, shareDenominator: 100000 },
    { date: "105年02月", previousValue: 60000, shareNumerator: 168, shareDenominator: 100000 }
  ]);
  assert.equal(land.sourceMeta.declaredLandValue, 11265);
});

test("沒有完整前次移轉標籤時不會以當期申報地價代填", () => {
  const rows = anonymousTranscriptRows().filter((row) => row.y > 540 || row.y < 360);
  const parsed = parseTranscriptTextItems(rows, "anonymous-missing-previous.pdf");
  const land = transcriptResultToLands(parsed)[0];

  assert.equal(parsed.records[0].ownerships[0].declaredLandValue, 11265);
  assert.equal(land.previousTransfers[0].previousValue, null);
  assert.equal(land.previousTransfers[0].date, "");
});

test("謄本匯入後立即同步逐筆總現值並輸出 PDF 明細", () => {
  const land = transcriptResultToLands(parseTranscriptTextItems(anonymousTranscriptRows(), "anonymous.pdf"))[0];
  Object.assign(land, { area: 2757, announcedValue: 127373 });
  Object.assign(land.previousTransfers[0], { shareNumerator: 332, shareDenominator: 100000, selfUseTax: 58517, generalTax: 117521 });
  land.previousTransfers = [land.previousTransfers[0]];

  synchronizeLandCurrentValues(land);
  assert.equal(land.previousTransfers[0].currentValue, 1165876);
  assert.equal(land.currentValue, 1165876);
  assert.deepEqual([land.previousTransfers[0].selfUseTax, land.previousTransfers[0].generalTax], [58517, 117521]);

  const configuration = createDefaultReportConfiguration();
  const state = {
    ...configuration,
    caseName: "匿名驗收案例",
    lands: [land], owners: [], houses: [], house: {},
    totalLandCurrentValue: land.currentValue,
    caseCurrentValue: land.currentValue,
    giftTax: { ...configuration.giftTax, enabled: false }
  };
  const html = renderA4Report(state).html;
  assert.match(html, /report-current-value">1,165,876<\/td>/);
  assert.match(html, /report-total-row[\s\S]*1,165,876/);
});
