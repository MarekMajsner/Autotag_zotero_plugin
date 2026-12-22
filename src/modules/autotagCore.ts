// src/modules/autotagCore.ts

declare const Zotero: _ZoteroTypes.Zotero;

import {
  getActiveModelDisplay,
  getCustomModelForProvider,
  getFinalPrompt,
  getModelForProvider,
  getPromptContentOptions,
  getProviderConfig,
  getSeedKeywords,
} from "./autotagPrefs";
import { getLLMProvider } from "./llmproviders";
import { resolveParentWindow } from "./ui/dialogWindow";
import { openProgressDialog } from "./ui/progressDialog";
import {
  type ApplyItemOutcome,
  type ApplySelection,
  type ApplyTagsReport,
  type ResultsRowInput,
  openResultsDialog,
} from "./ui/resultsDialog";

export type ItemMetadata = {
  key: string;
  itemType: string;
  title: string;
  abstract: string;
  publicationTitle: string;
  date: string;
  creators: string[];
  tags: string[];
  pdfText?: string;
};

type LLMItemTags = {
  key: string;
  tags: string[];
};

type LLMTagResult = {
  items: LLMItemTags[];
};

/* =========================
   Utilities
   ========================= */

function debug(msg: string): void {
  (Zotero as any).debug?.(msg);
}

function nonEmptyString(value: unknown): string {
  return String(value ?? "").trim();
}

function maybeAddBlock(lines: string[], label: string, value: unknown): void {
  const text = nonEmptyString(value);
  if (text) {
    lines.push(`${label}: ${text}`);
  }
}

function maybeAddMultilineBlock(
  lines: string[],
  label: string,
  value: unknown,
  fallback?: string,
): void {
  const text = nonEmptyString(value);
  if (text) {
    lines.push(`${label}:`);
    lines.push(text);
  } else if (fallback) {
    lines.push(`${label}:`);
    lines.push(fallback);
  }
}

/**
 * Best-effort cleanup for extracted attachment text.
 */
function normalizeExtractedText(text: string): string {
  return String(text || "")
    .split("\x00")
    .join(" ")
    .replace(/\r/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .replace(/[ \t]{2,}/g, " ")
    .trim();
}

/**
 * Truncate extracted text according to current settings.
 */
function truncatePdfText(text: string): string {
  const options = getPromptContentOptions();
  const cleaned = normalizeExtractedText(text);

  if (!cleaned) return "";

  if (options.pdfTextMode === "full_text") {
    return cleaned;
  }

  const limit =
    Number.isFinite(options.pdfTextCharLimit) && options.pdfTextCharLimit > 0
      ? Math.floor(options.pdfTextCharLimit)
      : 4000;

  if (cleaned.length <= limit) return cleaned;
  return cleaned.slice(0, limit).trim();
}

/**
 * Try to get extracted text from the first suitable PDF/HTML attachment.
 */
async function getExtractedAttachmentTextForItem(item: any): Promise<string> {
  try {
    if (item?.isAttachment?.()) {
      const contentType = String(item.attachmentContentType || "").toLowerCase();
      if (contentType === "application/pdf" || contentType === "text/html") {
        const text = await item.attachmentText;
        return truncatePdfText(String(text || ""));
      }
      return "";
    }

    if (!item?.isRegularItem?.()) {
      return "";
    }

    const attachmentIDs = item.getAttachments?.() || [];
    if (!attachmentIDs.length) return "";

    const attachments = attachmentIDs
      .map((id: number) => {
        try {
          return Zotero.Items.get(id);
        } catch {
          return null;
        }
      })
      .filter(Boolean);

    if (!attachments.length) return "";

    const importedPdf = attachments.find((att: any) => {
      const ct = String(att?.attachmentContentType || "").toLowerCase();
      return ct === "application/pdf" && !!att?.isImportedAttachment?.();
    });

    const anyPdf = attachments.find((att: any) => {
      const ct = String(att?.attachmentContentType || "").toLowerCase();
      return ct === "application/pdf";
    });

    const htmlAttachment = attachments.find((att: any) => {
      const ct = String(att?.attachmentContentType || "").toLowerCase();
      return ct === "text/html";
    });

    const chosen = importedPdf || anyPdf || htmlAttachment;
    if (!chosen) return "";

    try {
      const text = await chosen.attachmentText;
      return truncatePdfText(String(text || ""));
    } catch (e) {
      debug(
        `Autotag: failed to read attachment text for item ${item.key}: ${String(e)}`,
      );
      return "";
    }
  } catch (e) {
    debug(
      `Autotag: getExtractedAttachmentTextForItem failed for ${item?.key || "[unknown]"}: ${String(e)}`,
    );
    return "";
  }
}

/**
 * Convert a Zotero item into an ItemMetadata structure.
 */
export async function getItemMetadata(item: any): Promise<ItemMetadata> {
  const creators = (item.getCreators?.() || []).map((c: any) => {
    if (c.lastName && c.firstName) return `${c.lastName}, ${c.firstName}`;
    return c.name || c.lastName || "[unknown creator]";
  });

  const tags = (item.getTags?.() || []).map((t: any) => String(t.tag));
  const options = getPromptContentOptions();

  let pdfText = "";
  if (options.includePdfText) {
    pdfText = await getExtractedAttachmentTextForItem(item);
  }

  return {
    key: String(item.key || ""),
    itemType: String(item.itemType || ""),
    title: String(item.getField?.("title") || ""),
    abstract: String(item.getField?.("abstractNote") || ""),
    publicationTitle: String(item.getField?.("publicationTitle") || ""),
    date: String(item.getField?.("date") || ""),
    creators,
    tags,
    pdfText: pdfText || "",
  };
}

/**
 * Make model output more tolerant before JSON.parse():
 * - strips ```json ... ``` or ``` ... ``` fences
 * - strips a leading standalone "json" line
 * - trims surrounding whitespace
 */
function sanitizeLLMJsonResponse(content: string): string {
  let text = String(content || "").trim();

  const fencedMatch = text.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  if (fencedMatch && fencedMatch[1]) {
    text = fencedMatch[1].trim();
  }

  text = text.replace(/^json\s*\n/i, "").trim();

  return text;
}

/* =========================
   Prompt construction
   ========================= */

function buildPromptFromItems(items: ItemMetadata[]): string {
  const basePrompt = getFinalPrompt();
  const seedKeywords = (getSeedKeywords() || "").trim();
  const contentOptions = getPromptContentOptions();

  const alreadySpecifiesRawJson = /return\s+only\s+raw,?\s+valid\s+json/i.test(
    basePrompt,
  );
  const rawJsonInstruction = alreadySpecifiesRawJson
    ? ""
    : `\n\nReturn only raw JSON.\nDo not wrap the JSON in Markdown, code fences, or explanatory text.`;

  const seedsBlock = seedKeywords
    ? `

The user has provided the following additional preferred tag vocabulary:
seed_keywords = [${seedKeywords}]

- Prefer using these tags when they clearly apply
- Do not force them if irrelevant`
    : "";

  const itemsBlock = items
    .map((item, idx) => {
      const lines: string[] = [];
      const creators = Array.isArray(item.creators) ? item.creators : [];
      const creatorsStr = creators.join("; ");
      const tags = Array.isArray(item.tags) ? item.tags : [];
      const tagsStr = tags.length ? tags.join(", ") : "(none)";

      lines.push(`Paper ${idx + 1}:`);
      lines.push(`key: ${String(item.key ?? "")}`);
      maybeAddBlock(lines, "itemType", item.itemType);

      if (contentOptions.includeTitle) {
        maybeAddBlock(lines, "title", item.title);
      }

      if (contentOptions.includeCreators) {
        maybeAddBlock(lines, "creators", creatorsStr);
      }

      if (contentOptions.includePublicationTitle) {
        maybeAddBlock(lines, "journal", item.publicationTitle);
      }

      if (contentOptions.includeDate) {
        maybeAddBlock(lines, "date", item.date);
      }

      if (contentOptions.includeExistingTags) {
        lines.push(`existing_tags: ${tagsStr}`);
      }

      if (contentOptions.includeAbstract) {
        maybeAddMultilineBlock(
          lines,
          "abstract",
          item.abstract,
          "[no abstract available]",
        );
      }

      if (contentOptions.includePdfText) {
        maybeAddMultilineBlock(
          lines,
          "pdf_text",
          item.pdfText,
          "[no extracted PDF text available]",
        );
      }

      return lines.join("\n");
    })
    .join("\n\n---\n\n");

  return `${basePrompt}${rawJsonInstruction}${seedsBlock}

=== PAPERS ===

${itemsBlock}`.trim();
}

/* =========================
   LLM call
   ========================= */

async function callLLMForTags(
  prompt: string,
  sourceItems: ItemMetadata[],
): Promise<LLMTagResult> {
  const provider = getLLMProvider();
  const customModel = getCustomModelForProvider(provider.name).trim();
  const selectedModel = getModelForProvider(provider.name).trim();
  const model = customModel || selectedModel || "(default)";

  let content = "";

  try {
    content = await provider.generateTags(prompt);
    debug(
      `Autotag raw response from ${provider.name} (${model}):\n${content}`,
    );
  } catch (e: any) {
    const msg = e instanceof Error ? e.message || String(e) : String(e);

    debug(`Autotag provider error from ${provider.name} (${model}): ${msg}`);

    if (msg.includes("API version") && msg.includes("not supported")) {
      const match = msg.match(/API version ([a-zA-Z0-9.-]+)/);
      const apiVersion = match ? match[1] : "your current API version";
      throw new Error(
        `This model is not supported by the current API version (${apiVersion}).\n\n` +
          "Please select a different model in Autotag settings.",
      );
    }

    if (msg.includes("404") && msg.toLowerCase().includes("not found")) {
      throw new Error(
        "This model is not available anymore according to the provider.\n\n" +
          "Please select another model in Autotag settings.\n\n" +
          "Note: If you're using a local model, make sure the model is installed in Ollama.",
      );
    }

    throw new Error(`LLM error using ${provider.name} (${model}): ${msg}`);
  }

  let parsed: any;
  try {
    const sanitized = sanitizeLLMJsonResponse(content);
    debug(
      `Autotag sanitized response from ${provider.name} (${model}):\n${sanitized}`,
    );
    parsed = JSON.parse(sanitized);
  } catch {
    throw new Error(
      `Invalid JSON returned by ${provider.name} (${model}).\n\n` +
        `First 1000 chars of raw response:\n${content.substring(0, 1000)}`,
    );
  }

  if (!parsed?.items || !Array.isArray(parsed.items)) {
    throw new Error(
      `LLM JSON missing items array (${provider.name}, ${model}).\n\n` +
        `Returned JSON:\n${JSON.stringify(parsed, null, 2).substring(0, 1000)}`,
    );
  }

  const validKeys = new Set(
    (sourceItems || []).map((x) => String(x.key || "").trim()),
  );

  const normalized: LLMItemTags[] = (parsed.items || [])
    .map((x: any, i: number) => {
      let key = String(x?.key || "").trim();

      if (!key || !validKeys.has(key)) {
        key = String(sourceItems?.[i]?.key || "").trim();
      }

      const tagsRaw = x?.tags;
      const tags = Array.isArray(tagsRaw)
        ? tagsRaw.map((t: any) => String(t).trim()).filter(Boolean)
        : [];

      return { key, tags };
    })
    .filter((x: LLMItemTags) => !!x.key);

  return { items: normalized };
}

/* =========================
   Apply tags
   ========================= */

async function applyReviewedTagsToZotero(
  selections: ApplySelection[],
  capturedItems: Map<string, any>,
  allMetadata: ItemMetadata[],
): Promise<ApplyTagsReport> {
  const selectionMap = new Map<string, string[]>();
  for (const sel of selections) {
    if (sel?.key) {
      selectionMap.set(sel.key, Array.isArray(sel.tags) ? sel.tags : []);
    }
  }

  const outcomes: Record<string, ApplyItemOutcome> = {};
  let updatedItemsCount = 0;
  let totalAddedTagsCount = 0;
  let skippedItemsCount = 0;
  let errorItemsCount = 0;

  for (const meta of allMetadata) {
    const key = meta.key;
    if (!selectionMap.has(key)) {
      outcomes[key] = { key, status: "skipped", addedTags: [] };
      skippedItemsCount++;
      continue;
    }

    const item = capturedItems.get(key);
    if (!item) {
      outcomes[key] = {
        key,
        status: "error",
        addedTags: [],
        errorMessage: "Item reference unavailable",
      };
      errorItemsCount++;
      continue;
    }

    const proposed = selectionMap.get(key) || [];
    const existingTags = (item.getTags?.() || []).map((t: any) =>
      String(t.tag),
    );
    const existingLower = new Set(
      existingTags.map((t: string) => t.toLowerCase()),
    );

    const addedTags: string[] = [];

    try {
      for (const tag of proposed) {
        const clean = String(tag || "").trim();
        if (!clean) continue;
        const lower = clean.toLowerCase();
        if (!existingLower.has(lower)) {
          item.addTag(clean);
          existingLower.add(lower);
          addedTags.push(clean);
        }
      }

      debug(
        `Autotag item ${key}: proposed=${JSON.stringify(proposed)} added=${JSON.stringify(addedTags)}`,
      );

      if (addedTags.length > 0) {
        if (typeof item.saveTx === "function") {
          await item.saveTx();
        } else if (typeof item.save === "function") {
          await item.save();
        }
        updatedItemsCount++;
        totalAddedTagsCount += addedTags.length;
        outcomes[key] = { key, status: "added", addedTags };
      } else {
        outcomes[key] = { key, status: "unchanged", addedTags: [] };
      }
    } catch (e: any) {
      const msg = e instanceof Error ? e.message : String(e);
      debug(`Autotag failed saving item ${key}: ${msg}`);
      outcomes[key] = {
        key,
        status: "error",
        addedTags: [],
        errorMessage: msg,
      };
      errorItemsCount++;
    }
  }

  return {
    updatedItemsCount,
    totalAddedTagsCount,
    skippedItemsCount,
    errorItemsCount,
    outcomes,
  };
}

function isConfigurationError(message: string): boolean {
  const lower = message.toLowerCase();
  return (
    lower.includes("api key") ||
    lower.includes("not configured") ||
    lower.includes("no ") && lower.includes("model selected") ||
    lower.includes("cannot connect to ollama") ||
    lower.includes("not installed") ||
    lower.includes("autotag settings")
  );
}

/* =========================
   Public entry points
   ========================= */

export async function runAutotagForSelectedItems(
  selectedItems: any[],
  win: _ZoteroTypes.MainWindow,
): Promise<void> {
  const mainWin = resolveParentWindow(win);

  if (!selectedItems?.length) {
    (mainWin as any).alert?.("Autotag: No items selected.");
    return;
  }

  const provider = getLLMProvider();
  const providerCfg = getProviderConfig(provider.name);
  const model = getActiveModelDisplay(provider.name);

  // Capture item references upfront so changing Zotero selection during async
  // LLM calls or review never breaks applying tags.
  const capturedItems = new Map<string, any>();
  for (const item of selectedItems) {
    if (item?.key) {
      capturedItems.set(String(item.key), item);
    }
  }

  const progress = openProgressDialog(mainWin, {
    providerLabel: providerCfg.label,
    model,
    itemCount: selectedItems.length,
  });

  try {
    // Stage 1: Extract metadata & optional PDF text
    const payload: ItemMetadata[] = [];
    const total = selectedItems.length;

    for (let i = 0; i < total; i++) {
      if (progress.isCancelled()) {
        debug("Autotag: cancelled during metadata extraction");
        return;
      }

      const item = selectedItems[i];
      const titlePreview = String(item?.getField?.("title") || "").slice(0, 60);
      progress.update({
        stage: `Extracting metadata (${i + 1} / ${total})...`,
        detail: titlePreview || `Item ${i + 1}`,
        percent: Math.round(((i + 1) / total) * 25),
        indeterminate: false,
      });

      payload.push(await getItemMetadata(item));
    }

    if (progress.isCancelled()) {
      debug("Autotag: cancelled before LLM call");
      return;
    }

    // Stage 2: Build prompt & call LLM
    const prompt = buildPromptFromItems(payload);
    debug(`Autotag prompt sent to ${provider.name} (${model}):\n${prompt}`);

    progress.update({
      stage: `Generating tags with ${providerCfg.label}...`,
      detail: `Waiting for ${model} (${payload.length} paper${payload.length === 1 ? "" : "s"})`,
      indeterminate: true,
    });

    const llmResult = await callLLMForTags(prompt, payload);

    if (progress.isCancelled()) {
      debug("Autotag: cancelled while waiting for LLM response; ignoring result");
      return;
    }

    // Stage 3: Prepare review rows
    progress.update({
      stage: "Preparing results...",
      detail: `Received tags for ${llmResult.items.length} item(s)`,
      percent: 95,
      indeterminate: false,
    });

    debug(`Autotag parsed result:\n${JSON.stringify(llmResult, null, 2)}`);

    const proposedByKey = new Map<string, string[]>();
    for (const entry of llmResult.items || []) {
      if (!entry?.key) continue;
      proposedByKey.set(
        entry.key,
        Array.isArray(entry.tags) ? entry.tags : [],
      );
    }

    const rows: ResultsRowInput[] = payload.map((meta) => ({
      key: meta.key,
      title: meta.title,
      creators: meta.creators,
      date: meta.date,
      publicationTitle: meta.publicationTitle,
      existingTags: meta.tags,
      proposedTags: proposedByKey.get(meta.key) || [],
    }));

    const elapsedMs = progress.getElapsedMs();
    progress.close();

    // Stage 4: Open unified Results & Tag Review window
    const resultsWin = openResultsDialog(mainWin, {
      providerLabel: providerCfg.label,
      model,
      elapsedMs,
      rows,
      onApply: (selections) =>
        applyReviewedTagsToZotero(selections, capturedItems, payload),
    });

    if (!resultsWin) {
      (mainWin as any).alert?.(
        "Autotag: Unable to open the Results review window.",
      );
    }
  } catch (e: unknown) {
    if (progress.isCancelled()) {
      debug("Autotag: error occurred after user cancelled; suppressing UI error");
      return;
    }

    const err = e instanceof Error ? e : new Error(String(e));
    const message = err.message || String(e);
    debug(`Autotag run failed: ${message}\n${err.stack || ""}`);
    try {
      (Zotero as any).logError?.(err);
    } catch {
      // ignore
    }

    progress.showError("Autotag Failed", message, {
      showSettingsButton: isConfigurationError(message),
    });
  }
}

/**
 * Legacy helper kept for compatibility if external callers invoke it directly.
 */
export async function runAutotagForItems(
  items: ItemMetadata[],
  win: _ZoteroTypes.MainWindow,
): Promise<void> {
  const pane = (Zotero as any).getActiveZoteroPane?.();
  const selected = pane?.getSelectedItems?.() || [];
  if (selected.length) {
    await runAutotagForSelectedItems(selected, win);
    return;
  }
  const mainWin = resolveParentWindow(win);
  (mainWin as any).alert?.(
    `Autotag: Unable to locate Zotero items for ${items.length} metadata record(s).`,
  );
}
