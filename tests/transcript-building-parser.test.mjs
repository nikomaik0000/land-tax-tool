import assert from "node:assert/strict";
import test from "node:test";
import { parseBuildingTranscriptTextItems, parseTranscriptTextItems } from "../js/transcript-parser.js";

const item = (text, y, page = 1) => ({ text, x: 20, y, width: text.length * 10, height: 12, page });

function anonymousBuildingRows({ ownerships = ["全部"], location = "臺中市南屯區" } = {}) {
  return [
    item("建物登記第一類謄本", 820),
    item("臺中市南屯區匿名段99080-00建號", 800),
    item("******** 建物標示部 ********", 780),
    item("登記日期：民國090年10月29日 登記原因：第一次登記", 760),
    item("建物門牌：大墩十一街301號三樓之3", 740),
    item(`建物所在地：${location}`, 720),
    item("主要用途：住家用", 700),
    item("共有部分：匿名公設001建號17.00平方公尺", 680),
    item("權利範圍：10000分之291", 660),
    item("******** 建物所有權部 ********", 620),
    ...ownerships.flatMap((share, index) => [
      item(`(${index + 1})登記次序：${String(index + 1).padStart(4, "0")}`, 600 - index * 80),
      item(`所有權人：匿名${index + 1}`, 580 - index * 80),
      item(`權利範圍：${share}`, 560 - index * 80)
    ])
  ];
}

test("建物標示部門牌與明確所在地組合，所有權部全部轉為 1/1", () => {
  const result = parseBuildingTranscriptTextItems(anonymousBuildingRows(), "anonymous-building.pdf");
  const record = result.records[0];
  assert.equal(record.buildingNumber, "99080-00");
  assert.equal(record.doorplate, "大墩十一街301號三樓之3");
  assert.equal(record.address, "臺中市南屯區大墩十一街301號三樓之3");
  assert.deepEqual([record.shareNumerator, record.shareDenominator], [1, 1]);
  assert.equal(record.shareNeedsReview, false);
});

test("標示部共有部分持分不會取代建物所有權部持分", () => {
  const record = parseBuildingTranscriptTextItems(anonymousBuildingRows({ ownerships: ["5分之2"] })).records[0];
  assert.deepEqual([record.shareNumerator, record.shareDenominator], [2, 5]);
  assert.notDeepEqual([record.shareNumerator, record.shareDenominator], [291, 10000]);
});

test("缺少或有多筆所有權紀錄時持分保持空白並提示確認", () => {
  for (const ownerships of [[], ["全部", "5分之2"]]) {
    const record = parseBuildingTranscriptTextItems(anonymousBuildingRows({ ownerships })).records[0];
    assert.deepEqual([record.shareNumerator, record.shareDenominator], [null, null]);
    assert.equal(record.shareNeedsReview, true);
    assert.match(record.warnings.join(" "), /人工確認/);
  }
});

test("沒有完整行政區時只保留門牌，不從住址或公設資料猜測所在地", () => {
  const rows = anonymousBuildingRows({ location: "" })
    .filter((row) => !row.text.startsWith("建物所在地："))
    .map((row) => row.text.includes("99080-00建號") ? { ...row, text: "匿名段99080-00建號" } : row);
  rows.push(item("住址：臺中市南屯區匿名路1號", 540));
  const record = parseBuildingTranscriptTextItems(rows).records[0];
  assert.equal(record.address, "大墩十一街301號三樓之3");
});

test("同一 PDF 的土地與建物頁可分開解析而不互相覆蓋", () => {
  const landRows = [
    item("土地登記第一類謄本", 820, 1), item("範例區匿名段0001-0000地號", 800, 1), item("土地標示部", 780, 1),
    item("面積：100平方公尺", 760, 1), item("民國115年01月公告土地現值：20,000元", 740, 1), item("土地所有權部", 700, 1),
    item("(1)登記次序：0001", 680, 1), item("所有權人：土地匿名人", 660, 1), item("權利範圍：全部", 640, 1)
  ];
  const buildingRows = anonymousBuildingRows().map((row) => ({ ...row, page: 2 }));
  const items = [...landRows, ...buildingRows];
  assert.equal(parseTranscriptTextItems(items).records.length, 1);
  assert.equal(parseBuildingTranscriptTextItems(items).records.length, 1);
});
