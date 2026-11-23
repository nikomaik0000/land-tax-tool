import { applyPrintTextSizeClass } from "./print-text-size.js";

export function preparePrintableCaseCard(root, cardHtml, textSize = "medium") {
  root.innerHTML = `<article class="case-card-sheet case-card-print-sheet" aria-label="案件資料卡列印版">${cardHtml}</article>`;
  applyPrintTextSizeClass(root.firstElementChild, textSize, "case-card-font");
  expandPrintRowspans(root);
  segmentPrintLandTable(root);
  return root.firstElementChild;
}

export function findOversizedCaseCardRows(root, maximumHeight = 271 * 96 / 25.4) {
  return [...root.querySelectorAll(".case-card-table tr")].filter((row) => row.offsetHeight > maximumHeight + 1);
}

export function expandPrintRowspans(root) {
  root.querySelectorAll(".case-card-table tbody").forEach((body) => {
    if (body.closest(".common-card-table")) return;
    const carries = [];
    const headerRow = body.closest("table")?.tHead?.rows[body.closest("table").tHead.rows.length - 1];
    const columnCount = headerRow ? [...headerRow.cells].reduce((sum, cell) => sum + (cell.colSpan || 1), 0) : 0;
    [...body.rows].forEach((row) => {
      const originals = [...row.cells];
      const rebuilt = [];
      let sourceIndex = 0;
      let column = 0;
      while (column < columnCount) {
        const carry = carries[column];
        if (carry) {
          const clone = carry.cell.cloneNode(true);
          clone.rowSpan = 1;
          rebuilt.push(clone);
          carry.remaining -= 1;
          if (carry.remaining === 0) carries[column] = null;
          column += clone.colSpan || 1;
          continue;
        }
        const cell = originals[sourceIndex++];
        if (!cell) break;
        const span = cell.rowSpan || 1;
        if (span > 1) carries[column] = { cell: cell.cloneNode(true), remaining: span - 1 };
        cell.rowSpan = 1;
        rebuilt.push(cell);
        column += cell.colSpan || 1;
      }
      row.replaceChildren(...rebuilt);
    });
  });
}

export function segmentPrintLandTable(
  root,
  maximumTableHeight = 250 * 96 / 25.4,
  pageHeight = 271 * 96 / 25.4,
  safetyDistance = 4,
) {
  const table = root.querySelector(".land-card-table");
  const section = table?.closest(".land-card-section");
  if (!table || !section || !table.tHead || !table.tBodies[0]) return [];

  const previousStyle = root.getAttribute("style");
  Object.assign(root.style, {
    display: "block",
    position: "absolute",
    visibility: "hidden",
    width: "210mm",
    left: "-10000px",
    top: "0",
  });
  const headerHeight = table.tHead.getBoundingClientRect().height;
  const rows = [...table.tBodies[0].rows];
  const rowHeights = rows.map((row) => row.getBoundingClientRect().height);
  const article = section.closest(".case-card-print-sheet");
  const flow = measureFlowBefore(article, section, pageHeight, safetyDistance);
  const previous = section.previousElementSibling;
  const sectionGap = previous
    ? Math.max(0, section.offsetTop - (previous.offsetTop + previous.offsetHeight))
    : Math.max(0, section.offsetTop);
  const sectionPrefix = Math.max(0, table.offsetTop - section.offsetTop);
  if (previousStyle === null) root.removeAttribute("style");
  else root.setAttribute("style", previousStyle);

  const firstRowHeight = rowHeights[0] || 0;
  const availableOnCurrentPage = pageHeight - safetyDistance - flow.cursor - sectionGap - sectionPrefix;
  const minimumTableHeight = headerHeight + firstRowHeight;
  const startsNewPage = availableOnCurrentPage < minimumTableHeight;
  const firstTableHeight = startsNewPage
    ? maximumTableHeight
    : Math.min(maximumTableHeight, availableOnCurrentPage);
  const groups = [];
  let current = [];
  let currentHeight = headerHeight;
  let currentLimit = firstTableHeight;
  rows.forEach((row, index) => {
    const rowHeight = rowHeights[index];
    if (current.length && currentHeight + rowHeight > currentLimit) {
      groups.push(current);
      current = [];
      currentHeight = headerHeight;
      currentLimit = maximumTableHeight;
    }
    current.push(row);
    currentHeight += rowHeight;
  });
  if (current.length) groups.push(current);
  if (groups.length <= 1) {
    table.classList.add("case-card-print-table-chunk");
    section.classList.add("case-card-segmented-section");
    section.classList.toggle("case-card-land-starts-new-page", startsNewPage);
    setLandPrintMetrics(section, { flow, availableOnCurrentPage, minimumTableHeight, startsNewPage, chunkCount: 1 });
    return [table];
  }

  const chunks = groups.map((group, index) => {
    const chunk = table.cloneNode(false);
    chunk.classList.add("case-card-print-table-chunk");
    if (index > 0) chunk.classList.add("is-continuation");
    chunk.append(table.tHead.cloneNode(true));
    const body = table.ownerDocument.createElement("tbody");
    group.forEach((row) => body.append(row));
    chunk.append(body);
    return chunk;
  });
  table.replaceWith(...chunks);
  section.classList.add("case-card-segmented-section");
  section.classList.toggle("case-card-land-starts-new-page", startsNewPage);
  setLandPrintMetrics(section, { flow, availableOnCurrentPage, minimumTableHeight, startsNewPage, chunkCount: chunks.length });
  return chunks;
}

function measureFlowBefore(article, target, pageHeight, safetyDistance) {
  const limit = pageHeight - safetyDistance;
  let cursor = 0;
  let previousBottom = 0;
  let pageCount = 1;
  for (const child of article?.children || []) {
    if (child === target) break;
    const gap = Math.max(0, child.offsetTop - previousBottom);
    ({ cursor, pageCount } = placeMeasuredHeight(cursor, gap, limit, pageCount, false));
    const table = child.querySelector?.(".case-card-table");
    if (table?.tHead && table.tBodies[0]) {
      ({ cursor, pageCount } = placeMeasuredTableSection(child, table, cursor, limit, pageCount));
    } else {
      ({ cursor, pageCount } = placeMeasuredHeight(cursor, child.offsetHeight, limit, pageCount, true));
    }
    previousBottom = child.offsetTop + child.offsetHeight;
  }
  return { cursor, pageCount };
}

function placeMeasuredTableSection(section, table, cursor, limit, pageCount) {
  const prefix = Math.max(0, table.offsetTop - section.offsetTop);
  const rows = [...table.tBodies[0].rows];
  const rowHeights = rows.map((row) => row.getBoundingClientRect().height);
  const measuredHeader = table.tHead.getBoundingClientRect().height;
  const measuredRows = rowHeights.reduce((sum, height) => sum + height, 0);
  const borderRemainder = Math.max(0, table.offsetHeight - measuredHeader - measuredRows);
  const header = measuredHeader + borderRemainder;
  const footer = Math.max(0, section.offsetHeight - prefix - table.offsetHeight);
  if (!rows.length) return placeMeasuredHeight(cursor, section.offsetHeight, limit, pageCount, true);

  const first = prefix + header + rowHeights[0];
  ({ cursor, pageCount } = placeMeasuredHeight(cursor, first, limit, pageCount, true));
  for (const height of rowHeights.slice(1)) {
    if (cursor + height > limit) {
      pageCount += 1;
      cursor = header + height;
    } else {
      cursor += height;
    }
  }
  return placeMeasuredHeight(cursor, footer, limit, pageCount, false);
}

function placeMeasuredHeight(cursor, height, limit, pageCount, keepTogether) {
  if (height <= 0) return { cursor, pageCount };
  if (keepTogether && cursor > 0 && cursor + height > limit) return { cursor: height, pageCount: pageCount + 1 };
  if (cursor + height <= limit) return { cursor: cursor + height, pageCount };
  const overflow = cursor + height - limit;
  return { cursor: overflow, pageCount: pageCount + 1 };
}

function setLandPrintMetrics(section, metrics) {
  section.dataset.printStartsNewPage = String(metrics.startsNewPage);
  section.dataset.printAvailableHeight = metrics.availableOnCurrentPage.toFixed(2);
  section.dataset.printMinimumHeight = metrics.minimumTableHeight.toFixed(2);
  section.dataset.printPreviousPages = String(metrics.flow.pageCount);
  section.dataset.printChunkCount = String(metrics.chunkCount);
}

