import assert from "node:assert/strict";
import test from "node:test";
import { renderA4Report } from "../js/a4-report-renderer.js";
import { createDefaultReportConfiguration } from "../js/report-settings.js";

const configuration = createDefaultReportConfiguration();
const owners = ["owner-a", "owner-b", "owner-c"].map((id) => ({ id, name: id }));

function renderHouse(overrides) {
  const house = {
    id: "house-1",
    address: "測試路 1 號",
    assessedValue: 1,
    currentValue: 1,
    shareNumerator: 1,
    shareDenominator: 1,
    ownerIds: ["owner-a"],
    ...overrides
  };
  return renderA4Report({
    ...configuration,
    caseName: "房屋持分顯示測試",
    owners,
    lands: [],
    houses: [house],
    caseCurrentValue: 1,
    selectedClauses: [],
    customNotes: [],
    giftTax: { ...configuration.giftTax, enabled: false }
  }).html;
}

test("A4 房屋列三人各 1/3 顯示各字", () => {
  assert.match(renderHouse({ ownerIds: ["owner-a", "owner-b", "owner-c"], shareNumerator: 1, shareDenominator: 3 }), /report-house-share[\s\S]*各 1 \/ 3/);
});

test("A4 房屋列兩人各 1/2 顯示各字", () => {
  assert.match(renderHouse({ ownerIds: ["owner-a", "owner-b"], shareNumerator: 1, shareDenominator: 2 }), /report-house-share[\s\S]*各 1 \/ 2/);
});

test("A4 房屋列單人 1/1 維持原格式", () => {
  const html = renderHouse({ ownerIds: ["owner-a"], shareNumerator: 1, shareDenominator: 1 });
  assert.match(html, /report-house-share[\s\S]*1 \/ 1/);
  assert.doesNotMatch(html, /各 1 \/ 1/);
});

test("A4 房屋列多人持分不一致或待確認時不加各字", () => {
  const html = renderHouse({ ownerIds: ["owner-a", "owner-b"], shareNumerator: 2, shareDenominator: 3, shareNeedsReview: false });
  assert.match(html, /report-house-share[\s\S]*2 \/ 3/);
  assert.doesNotMatch(html, /各 2 \/ 3/);
});

test("A4 房屋列持分未知或缺少所有權人關聯時不加各字", () => {
  const unknown = renderHouse({ ownerIds: ["owner-a", "owner-b"], shareNumerator: null, shareDenominator: null, shareNeedsReview: true });
  const missingRelation = renderHouse({ ownerIds: ["owner-a", "missing-owner"], shareNumerator: 1, shareDenominator: 2 });
  assert.doesNotMatch(unknown, /report-house-share[\s\S]*各 /);
  assert.doesNotMatch(missingRelation, /report-house-share[\s\S]*各 /);
});
