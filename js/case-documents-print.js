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

export function segmentPrintLandTable(root, maximumTableHeight = 250 * 96 / 25.4) {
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
  if (previousStyle === null) root.removeAttribute("style");
  else root.setAttribute("style", previousStyle);

  const groups = [];
  let current = [];
  let currentHeight = headerHeight;
  rows.forEach((row, index) => {
    const rowHeight = rowHeights[index];
    if (current.length && currentHeight + rowHeight > maximumTableHeight) {
      groups.push(current);
      current = [];
      currentHeight = headerHeight;
    }
    current.push(row);
    currentHeight += rowHeight;
  });
  if (current.length) groups.push(current);
  if (groups.length <= 1) {
    table.classList.add("case-card-print-table-chunk");
    section.classList.add("case-card-segmented-section");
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
  return chunks;
}

