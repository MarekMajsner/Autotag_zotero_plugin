// src/modules/ui/resultsDialog.ts

import { openChromeDialog } from "./dialogWindow";

export type ResultsRowInput = {
  key: string;
  title: string;
  creators: string[];
  date: string;
  publicationTitle: string;
  existingTags: string[];
  proposedTags: string[];
};

export type ApplySelection = {
  key: string;
  tags: string[];
};

export type ApplyItemOutcome = {
  key: string;
  status: "added" | "unchanged" | "skipped" | "error";
  addedTags: string[];
  errorMessage?: string;
};

export type ApplyTagsReport = {
  updatedItemsCount: number;
  totalAddedTagsCount: number;
  skippedItemsCount: number;
  errorItemsCount: number;
  outcomes: Record<string, ApplyItemOutcome>;
};

export type OpenResultsDialogOptions = {
  providerLabel: string;
  model: string;
  elapsedMs: number;
  rows: ResultsRowInput[];
  onApply: (selections: ApplySelection[]) => Promise<ApplyTagsReport>;
};

type RowState = ResultsRowInput & {
  selected: boolean;
  tags: string[];
  existingLower: Set<string>;
};

const STRICT_TAG_REGEX = /^[A-Za-z0-9-]+$/;

function formatDuration(ms: number): string {
  if (ms < 1000) return `${ms} ms`;
  return `${(ms / 1000).toFixed(1)}s`;
}

function formatPaperMeta(row: ResultsRowInput): string {
  const parts: string[] = [];
  if (row.creators.length === 1) {
    parts.push(row.creators[0]);
  } else if (row.creators.length > 1) {
    parts.push(`${row.creators[0]} et al.`);
  }
  const yearMatch = String(row.date || "").match(/\b(19|20)\d{2}\b/);
  if (yearMatch) {
    parts.push(yearMatch[0]);
  } else if (row.date.trim()) {
    parts.push(row.date.trim());
  }
  if (row.publicationTitle.trim()) {
    parts.push(row.publicationTitle.trim());
  }
  return parts.join(" · ");
}

function countNewTagsForRow(row: RowState): number {
  const seen = new Set<string>();
  let count = 0;
  for (const tag of row.tags) {
    const lower = tag.toLowerCase();
    if (!row.existingLower.has(lower) && !seen.has(lower)) {
      seen.add(lower);
      count++;
    }
  }
  return count;
}

function mountResultsDialog(
  dialogWin: Window,
  options: OpenResultsDialogOptions,
): void {
  const doc = dialogWin.document;

  const byId = <T extends HTMLElement>(id: string): T => {
    const el = doc.getElementById(id);
    if (!el) throw new Error(`Missing results element #${id}`);
    return el as T;
  };

  const titleEl = byId<HTMLHeadingElement>("at-results-title");
  const subtitleEl = byId<HTMLParagraphElement>("at-results-subtitle");
  const modelBadge = byId<HTMLSpanElement>("at-results-model-badge");
  const timeBadge = byId<HTMLSpanElement>("at-results-time-badge");
  const selectAllCheckbox = byId<HTMLInputElement>("at-select-all");
  const toolbarHint = byId<HTMLSpanElement>("at-toolbar-hint");
  const filterInput = byId<HTMLInputElement>("at-filter-input");
  const summaryBanner = byId<HTMLDivElement>("at-summary-banner");
  const summaryText = byId<HTMLSpanElement>("at-summary-text");
  const summaryBadge = byId<HTMLSpanElement>("at-summary-badge");
  const paperList = byId<HTMLDivElement>("at-paper-list");
  const footerStatus = byId<HTMLDivElement>("at-results-footer-status");
  const cancelBtn = byId<HTMLButtonElement>("at-results-cancel-btn");
  const applyBtn = byId<HTMLButtonElement>("at-results-apply-btn");
  const doneBtn = byId<HTMLButtonElement>("at-results-done-btn");

  let appliedReport: ApplyTagsReport | null = null;
  let isApplying = false;

  const rows: RowState[] = options.rows.map((r) => {
    const existingLower = new Set(
      (r.existingTags || []).map((t) => t.trim().toLowerCase()).filter(Boolean),
    );
    const dedupProposed: string[] = [];
    const seen = new Set<string>();
    for (const rawTag of r.proposedTags || []) {
      const clean = String(rawTag || "").trim();
      if (!clean) continue;
      const lower = clean.toLowerCase();
      if (!seen.has(lower)) {
        seen.add(lower);
        dedupProposed.push(clean);
      }
    }

    const row: RowState = {
      ...r,
      tags: dedupProposed,
      existingLower,
      selected: false,
    };
    row.selected = countNewTagsForRow(row) > 0;
    return row;
  });

  modelBadge.textContent = `${options.providerLabel} · ${options.model}`;
  timeBadge.textContent = `Generated in ${formatDuration(options.elapsedMs)}`;
  subtitleEl.textContent = `${rows.length} paper${rows.length === 1 ? "" : "s"} analyzed`;

  function updateSummaryControls(): void {
    if (appliedReport) {
      return;
    }

    let selectedPapers = 0;
    let totalNewTags = 0;

    for (const row of rows) {
      if (row.selected) {
        const newCount = countNewTagsForRow(row);
        if (newCount > 0) {
          selectedPapers++;
          totalNewTags += newCount;
        }
      }
    }

    const checkedCount = rows.filter((r) => r.selected).length;
    selectAllCheckbox.checked = checkedCount === rows.length && rows.length > 0;
    selectAllCheckbox.indeterminate =
      checkedCount > 0 && checkedCount < rows.length;

    if (totalNewTags === 0) {
      footerStatus.textContent = "No new tags selected to apply.";
      footerStatus.classList.remove("is-error");
      applyBtn.disabled = true;
      applyBtn.textContent = "Apply Tags";
    } else {
      footerStatus.textContent = `Ready to add ${totalNewTags} new tag${totalNewTags === 1 ? "" : "s"} to ${selectedPapers} of ${rows.length} paper${rows.length === 1 ? "" : "s"}.`;
      footerStatus.classList.remove("is-error");
      applyBtn.disabled = isApplying;
      applyBtn.textContent = `Apply ${totalNewTags} Tag${totalNewTags === 1 ? "" : "s"}`;
    }
  }

  function addTagsToRow(row: RowState, rawInput: string): boolean {
    const candidates = rawInput
      .split(",")
      .map((t) => t.trim())
      .filter(Boolean);

    if (!candidates.length) return false;

    const existingInRow = new Set(row.tags.map((t) => t.toLowerCase()));
    let changed = false;

    for (const tag of candidates) {
      const lower = tag.toLowerCase();
      if (!existingInRow.has(lower)) {
        row.tags.push(tag);
        existingInRow.add(lower);
        changed = true;
      }
    }

    if (changed && countNewTagsForRow(row) > 0) {
      row.selected = true;
    }
    return changed;
  }

  function matchesFilter(row: RowState, query: string): boolean {
    if (!query) return true;
    const q = query.toLowerCase();
    if (row.title.toLowerCase().includes(q)) return true;
    if (row.creators.some((c) => c.toLowerCase().includes(q))) return true;
    if (row.tags.some((t) => t.toLowerCase().includes(q))) return true;
    if (row.existingTags.some((t) => t.toLowerCase().includes(q))) return true;
    return false;
  }

  function renderPaperList(): void {
    const query = filterInput.value.trim();
    paperList.textContent = "";

    const visibleRows = rows.filter((r) => matchesFilter(r, query));

    if (!visibleRows.length) {
      const empty = doc.createElement("div");
      empty.className = "at-empty-state";
      empty.textContent = query
        ? `No papers match "${query}".`
        : "No papers returned from LLM.";
      paperList.appendChild(empty);
      updateSummaryControls();
      return;
    }

    for (const row of visibleRows) {
      const card = doc.createElement("article");
      card.className = "at-paper-card";
      if (!appliedReport && !row.selected) {
        card.classList.add("is-unchecked");
      }

      // Top row: checkbox + title/meta + status badge
      const top = doc.createElement("div");
      top.className = "at-paper-top";

      const checkWrap = doc.createElement("div");
      checkWrap.className = "at-paper-check-wrap";

      const cb = doc.createElement("input");
      cb.type = "checkbox";
      cb.checked = row.selected;
      cb.disabled = isApplying || !!appliedReport;
      cb.addEventListener("change", () => {
        row.selected = cb.checked;
        card.classList.toggle("is-unchecked", !row.selected);
        updateSummaryControls();
      });

      const titleBlock = doc.createElement("div");
      const titleDiv = doc.createElement("div");
      titleDiv.className = "at-paper-title";
      titleDiv.textContent = row.title || "[Untitled item]";
      titleBlock.appendChild(titleDiv);

      const metaText = formatPaperMeta(row);
      if (metaText) {
        const metaDiv = doc.createElement("div");
        metaDiv.className = "at-paper-meta";
        metaDiv.textContent = metaText;
        titleBlock.appendChild(metaDiv);
      }

      checkWrap.appendChild(cb);
      checkWrap.appendChild(titleBlock);
      top.appendChild(checkWrap);

      // Right badge: either outcome after apply, or new-tag count before apply
      const rightBadge = doc.createElement("span");
      rightBadge.className = "at-badge";
      if (appliedReport) {
        const outcome = appliedReport.outcomes[row.key];
        if (!outcome || outcome.status === "skipped") {
          rightBadge.textContent = "Skipped";
        } else if (outcome.status === "error") {
          rightBadge.textContent = outcome.errorMessage
            ? `Error: ${outcome.errorMessage}`
            : "Error";
          rightBadge.classList.add("at-badge-danger");
        } else if (outcome.status === "unchanged") {
          rightBadge.textContent = "No new tags";
        } else {
          const n = outcome.addedTags.length;
          rightBadge.textContent = `Added ${n} tag${n === 1 ? "" : "s"}`;
          rightBadge.classList.add("at-badge-success");
        }
      } else {
        const newCount = countNewTagsForRow(row);
        rightBadge.textContent =
          newCount > 0 ? `+${newCount} new` : "0 new tags";
        if (newCount > 0) {
          rightBadge.classList.add("at-badge-accent");
        }
      }
      top.appendChild(rightBadge);
      card.appendChild(top);

      // Tag section
      const tagSection = doc.createElement("div");
      tagSection.className = "at-tag-section";

      // Existing tags (if any)
      if (row.existingTags.length > 0) {
        const existingRow = doc.createElement("div");
        existingRow.className = "at-tag-row";

        const label = doc.createElement("span");
        label.className = "at-tag-row-label";
        label.textContent = "Existing:";
        existingRow.appendChild(label);

        for (const tag of row.existingTags) {
          const pill = doc.createElement("span");
          pill.className = "at-chip-existing";
          pill.textContent = tag;
          existingRow.appendChild(pill);
        }
        tagSection.appendChild(existingRow);
      }

      // Proposed tags row
      const proposedRow = doc.createElement("div");
      proposedRow.className = "at-tag-row";

      const propLabel = doc.createElement("span");
      propLabel.className = "at-tag-row-label";
      propLabel.textContent = appliedReport ? "Tags:" : "Proposed:";
      proposedRow.appendChild(propLabel);

      if (!row.tags.length && appliedReport) {
        const none = doc.createElement("span");
        none.className = "at-hint";
        none.style.margin = "0";
        none.textContent = "(none)";
        proposedRow.appendChild(none);
      }

      for (let idx = 0; idx < row.tags.length; idx++) {
        const tag = row.tags[idx];
        const isDup = row.existingLower.has(tag.toLowerCase());
        const hasFormatWarning = !isDup && !STRICT_TAG_REGEX.test(tag);

        const chip = doc.createElement("span");
        chip.className = "at-chip";
        if (isDup) {
          chip.classList.add("is-existing-dup");
          chip.title = "Already exists on this Zotero item";
        } else if (hasFormatWarning) {
          chip.classList.add("is-format-warn");
          chip.title =
            "Contains characters outside [A-Za-z0-9-] (recommended: Title-Case-With-Hyphens)";
        }

        const textSpan = doc.createElement("span");
        textSpan.textContent = tag;
        chip.appendChild(textSpan);

        if (!appliedReport && !isApplying) {
          const removeBtn = doc.createElement("button");
          removeBtn.type = "button";
          removeBtn.className = "at-chip-remove";
          removeBtn.textContent = "×";
          removeBtn.title = `Remove "${tag}"`;
          removeBtn.addEventListener("click", () => {
            row.tags.splice(idx, 1);
            if (countNewTagsForRow(row) === 0) {
              row.selected = false;
            }
            renderPaperList();
          });
          chip.appendChild(removeBtn);
        }

        proposedRow.appendChild(chip);
      }

      if (!appliedReport && !isApplying) {
        const addInput = doc.createElement("input");
        addInput.type = "text";
        addInput.className = "at-add-tag-input";
        addInput.placeholder = "+ Add tag...";
        addInput.setAttribute("aria-label", `Add tag for ${row.title}`);

        const commitAdd = () => {
          const val = addInput.value.trim();
          if (!val) return;
          addInput.value = "";
          if (addTagsToRow(row, val)) {
            renderPaperList();
          }
        };

        addInput.addEventListener("keydown", (e: KeyboardEvent) => {
          if (e.key === "Enter" || e.key === ",") {
            e.preventDefault();
            commitAdd();
          }
        });
        addInput.addEventListener("blur", commitAdd);

        proposedRow.appendChild(addInput);
      }

      tagSection.appendChild(proposedRow);
      card.appendChild(tagSection);
      paperList.appendChild(card);
    }

    updateSummaryControls();
  }

  selectAllCheckbox.addEventListener("change", () => {
    const checked = selectAllCheckbox.checked;
    for (const row of rows) {
      row.selected = checked;
    }
    renderPaperList();
  });

  filterInput.addEventListener("input", () => {
    renderPaperList();
  });

  cancelBtn.addEventListener("click", () => {
    if (!isApplying) {
      dialogWin.close();
    }
  });

  doneBtn.addEventListener("click", () => {
    dialogWin.close();
  });

  applyBtn.addEventListener("click", async () => {
    if (isApplying || appliedReport) return;

    const selections: ApplySelection[] = rows
      .filter((r) => r.selected)
      .map((r) => ({ key: r.key, tags: [...r.tags] }));

    if (!selections.length) return;

    isApplying = true;
    applyBtn.disabled = true;
    cancelBtn.disabled = true;
    selectAllCheckbox.disabled = true;
    applyBtn.textContent = "Applying...";
    footerStatus.textContent = "Saving tags to Zotero...";
    footerStatus.classList.remove("is-error");
    renderPaperList();

    try {
      const report = await options.onApply(selections);
      appliedReport = report;
      isApplying = false;

      titleEl.textContent = "Tags Applied";
      toolbarHint.textContent = "Summary of changes applied to your library";
      summaryBanner.classList.add("is-visible");

      const parts = [
        `Added ${report.totalAddedTagsCount} new tag${report.totalAddedTagsCount === 1 ? "" : "s"} to ${report.updatedItemsCount} paper${report.updatedItemsCount === 1 ? "" : "s"}`,
      ];
      if (report.skippedItemsCount > 0) {
        parts.push(`${report.skippedItemsCount} skipped`);
      }
      if (report.errorItemsCount > 0) {
        parts.push(`${report.errorItemsCount} error(s)`);
      }
      summaryText.textContent = parts.join(" · ");
      summaryBadge.textContent =
        report.errorItemsCount > 0 ? "Completed with errors" : "Complete";
      if (report.errorItemsCount > 0) {
        summaryBadge.className = "at-badge at-badge-warn";
      }

      footerStatus.textContent = "All changes have been saved to Zotero.";
      cancelBtn.classList.add("is-hidden");
      applyBtn.classList.add("is-hidden");
      doneBtn.classList.remove("is-hidden");
      doneBtn.focus();

      renderPaperList();
    } catch (e: any) {
      isApplying = false;
      cancelBtn.disabled = false;
      selectAllCheckbox.disabled = false;
      const msg = e instanceof Error ? e.message : String(e);
      footerStatus.textContent = `Failed to apply tags: ${msg}`;
      footerStatus.classList.add("is-error");
      renderPaperList();
    }
  });

  dialogWin.addEventListener("keydown", (e: KeyboardEvent) => {
    if (e.key === "Escape" && !isApplying) {
      e.preventDefault();
      dialogWin.close();
    }
  });

  renderPaperList();
}

export function openResultsDialog(
  parentWin: _ZoteroTypes.MainWindow,
  options: OpenResultsDialogOptions,
): Window | null {
  return openChromeDialog(parentWin, {
    url: "chrome://autotag/content/ui/results.xhtml",
    name: `autotag-results-${Date.now()}`,
    width: 840,
    height: 680,
    resizable: true,
    onInit: (dialogWin) => mountResultsDialog(dialogWin, options),
  });
}
