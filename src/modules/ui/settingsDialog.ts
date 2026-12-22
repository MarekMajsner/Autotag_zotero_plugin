// src/modules/ui/settingsDialog.ts

import {
  PROVIDER_CONFIGS,
  PROVIDER_ORDER,
  type PdfTextMode,
  type ProviderId,
  getApiKeyForProvider,
  getBaseUrlForProvider,
  getCustomModelForProvider,
  getDefaultPrompt,
  getFinalPrompt,
  getModelForProvider,
  getPromptContentOptions,
  getSeedKeywords,
  getSelectedProvider,
  isProviderId,
  normalizeOllamaBaseUrl,
  setApiKeyForProvider,
  setBaseUrlForProvider,
  setCustomModelForProvider,
  setFinalPrompt,
  setIncludeAbstract,
  setIncludeCreators,
  setIncludeDate,
  setIncludeExistingTags,
  setIncludePdfText,
  setIncludePublicationTitle,
  setIncludeTitle,
  setModelForProvider,
  setPdfTextCharLimit,
  setPdfTextMode,
  setSeedKeywords,
  setSelectedProvider,
} from "../autotagPrefs";
import { openChromeDialog } from "./dialogWindow";

declare const Zotero: _ZoteroTypes.Zotero;

const CUSTOM_MODEL_SENTINEL = "__custom__";

type ProviderDraft = {
  apiKey: string;
  model: string;
  customModel: string;
  useCustomModel: boolean;
  baseUrl: string;
};

type SettingsDraft = {
  selectedProvider: ProviderId;
  providers: Record<ProviderId, ProviderDraft>;
  includeTitle: boolean;
  includeCreators: boolean;
  includePublicationTitle: boolean;
  includeDate: boolean;
  includeExistingTags: boolean;
  includeAbstract: boolean;
  includePdfText: boolean;
  pdfTextMode: PdfTextMode;
  pdfTextCharLimit: number;
  seedKeywords: string;
  finalPrompt: string;
};

function normalizeText(value: string): string {
  return String(value || "")
    .replace(/\r\n/g, "\n")
    .trim();
}

function loadDraftFromPrefs(): SettingsDraft {
  const rawProvider = getSelectedProvider();
  const selectedProvider: ProviderId = isProviderId(rawProvider)
    ? rawProvider
    : "openai";

  const providers = {} as Record<ProviderId, ProviderDraft>;

  for (const pid of PROVIDER_ORDER) {
    const cfg = PROVIDER_CONFIGS[pid];
    const savedModel = getModelForProvider(pid).trim();
    const savedCustom = cfg.supportsCustomModel
      ? getCustomModelForProvider(pid).trim()
      : "";

    let model = savedModel || cfg.defaultModel;
    let useCustomModel = false;
    let customModel = savedCustom;

    if (cfg.supportsCustomModel) {
      if (savedCustom) {
        useCustomModel = true;
      } else if (model && !cfg.presetModels.includes(model)) {
        useCustomModel = true;
        customModel = model;
        model = cfg.defaultModel;
      }
    }

    providers[pid] = {
      apiKey: cfg.supportsApiKey ? getApiKeyForProvider(pid) : "",
      model,
      customModel,
      useCustomModel,
      baseUrl: cfg.supportsBaseUrl ? getBaseUrlForProvider(pid) : "",
    };
  }

  const content = getPromptContentOptions();

  return {
    selectedProvider,
    providers,
    includeTitle: content.includeTitle,
    includeCreators: content.includeCreators,
    includePublicationTitle: content.includePublicationTitle,
    includeDate: content.includeDate,
    includeExistingTags: content.includeExistingTags,
    includeAbstract: content.includeAbstract,
    includePdfText: content.includePdfText,
    pdfTextMode: content.pdfTextMode,
    pdfTextCharLimit: content.pdfTextCharLimit,
    seedKeywords: getSeedKeywords(),
    finalPrompt: getFinalPrompt(),
  };
}

function isProviderConfigured(
  pid: ProviderId,
  draft: ProviderDraft,
): boolean {
  const cfg = PROVIDER_CONFIGS[pid];
  if (pid === "local") {
    return !!draft.model.trim();
  }
  return cfg.supportsApiKey ? !!draft.apiKey.trim() : true;
}

function getEffectiveModel(pid: ProviderId, draft: ProviderDraft): string {
  const cfg = PROVIDER_CONFIGS[pid];
  if (pid === "local") {
    return draft.model.trim() || "(no model)";
  }
  if (cfg.supportsCustomModel && draft.useCustomModel) {
    return draft.customModel.trim() || "(custom model)";
  }
  return draft.model.trim() || cfg.defaultModel || "(default)";
}

async function fetchOllamaModels(baseUrlInput: string): Promise<{
  resolvedBase: string;
  models: string[];
}> {
  const configured = normalizeOllamaBaseUrl(baseUrlInput);
  const candidates = configured
    ? [configured]
    : ["http://127.0.0.1:11434", "http://localhost:11434"];

  let lastError = "Could not reach Ollama server.";

  for (const base of candidates) {
    try {
      const response = await Zotero.HTTP.request("GET", `${base}/api/tags`, {
        headers: { Accept: "application/json" },
        timeout: 8000,
      });
      const raw = String((response as any)?.responseText || "");
      const parsed = raw ? JSON.parse(raw) : {};
      const models = Array.isArray(parsed?.models)
        ? parsed.models
            .map((m: any) => String(m?.name || "").trim())
            .filter(Boolean)
        : [];
      return { resolvedBase: base, models };
    } catch (e: any) {
      lastError = e instanceof Error ? e.message : String(e);
    }
  }

  throw new Error(
    `Cannot reach Ollama at ${configured || "http://127.0.0.1:11434"} (${lastError})`,
  );
}

function mountSettingsDialog(dialogWin: Window): void {
  const doc = dialogWin.document;
  const draft = loadDraftFromPrefs();
  const defaultPromptNormalized = normalizeText(getDefaultPrompt());

  const byId = <T extends HTMLElement>(id: string): T => {
    const el = doc.getElementById(id);
    if (!el) throw new Error(`Missing settings element #${id}`);
    return el as T;
  };

  // Elements
  const activeSummary = byId<HTMLSpanElement>("at-active-summary");
  const providerGrid = byId<HTMLDivElement>("at-provider-grid");
  const providerCardTitle = byId<HTMLHeadingElement>("at-provider-card-title");
  const keyBadge = byId<HTMLSpanElement>("at-key-badge");

  const apiKeyField = byId<HTMLDivElement>("at-apikey-field");
  const apiKeyInput = byId<HTMLInputElement>("at-apikey-input");
  const apiKeyToggle = byId<HTMLButtonElement>("at-apikey-toggle");

  const cloudModelField = byId<HTMLDivElement>("at-cloud-model-field");
  const modelSelect = byId<HTMLSelectElement>("at-model-select");
  const customModelField = byId<HTMLDivElement>("at-custom-model-field");
  const customModelInput = byId<HTMLInputElement>("at-custom-model-input");

  const localModelField = byId<HTMLDivElement>("at-local-model-field");
  const localModelInput = byId<HTMLInputElement>("at-local-model-input");
  const ollamaFetchBtn = byId<HTMLButtonElement>("at-ollama-fetch-btn");
  const ollamaModelPicker = byId<HTMLSelectElement>("at-ollama-model-picker");

  const baseUrlField = byId<HTMLDivElement>("at-baseurl-field");
  const baseUrlLabel = byId<HTMLLabelElement>("at-baseurl-label");
  const baseUrlInput = byId<HTMLInputElement>("at-baseurl-input");
  const baseUrlReset = byId<HTMLButtonElement>("at-baseurl-reset");
  const baseUrlHint = byId<HTMLParagraphElement>("at-baseurl-hint");
  const ollamaTestBtn = byId<HTMLButtonElement>("at-ollama-test-btn");
  const ollamaStatus = byId<HTMLDivElement>("at-ollama-status");

  // Content tab elements
  const incTitle = byId<HTMLInputElement>("at-inc-title");
  const incAbstract = byId<HTMLInputElement>("at-inc-abstract");
  const incCreators = byId<HTMLInputElement>("at-inc-creators");
  const incPub = byId<HTMLInputElement>("at-inc-pub");
  const incDate = byId<HTMLInputElement>("at-inc-date");
  const incTags = byId<HTMLInputElement>("at-inc-tags");
  const incPdf = byId<HTMLInputElement>("at-inc-pdf");
  const pdfOptionsPanel = byId<HTMLDivElement>("at-pdf-options");
  const pdfModeLimit = byId<HTMLInputElement>("at-pdf-mode-limit");
  const pdfModeFull = byId<HTMLInputElement>("at-pdf-mode-full");
  const pdfCharLimit = byId<HTMLInputElement>("at-pdf-char-limit");

  // Prompt tab elements
  const seedKeywordsInput = byId<HTMLInputElement>("at-seed-keywords");
  const promptBadge = byId<HTMLSpanElement>("at-prompt-badge");
  const promptChars = byId<HTMLSpanElement>("at-prompt-chars");
  const promptResetBtn = byId<HTMLButtonElement>("at-prompt-reset");
  const promptTextarea = byId<HTMLTextAreaElement>("at-prompt-textarea");

  // Footer
  const footerStatus = byId<HTMLDivElement>("at-footer-status");
  const cancelBtn = byId<HTMLButtonElement>("at-cancel-btn");
  const saveBtn = byId<HTMLButtonElement>("at-save-btn");

  const tabButtons = Array.from(
    doc.querySelectorAll(".at-tab-btn"),
  ) as HTMLButtonElement[];
  const tabPanels = Array.from(
    doc.querySelectorAll(".at-tab-panel"),
  ) as HTMLElement[];

  function setFooterStatus(message: string, isError = false): void {
    footerStatus.textContent = message;
    footerStatus.classList.toggle("is-error", isError);
  }

  function setOllamaStatus(
    message: string,
    kind: "none" | "info" | "success" | "error",
  ): void {
    ollamaStatus.textContent = message;
    ollamaStatus.className = "at-status-line";
    if (kind !== "none") {
      ollamaStatus.classList.add("is-visible", `is-${kind}`);
    }
  }

  function switchTab(tabName: "provider" | "content" | "prompt"): void {
    for (const btn of tabButtons) {
      btn.classList.toggle("is-active", btn.dataset.tab === tabName);
    }
    for (const panel of tabPanels) {
      panel.classList.toggle("is-active", panel.id === `tab-${tabName}`);
    }
  }

  function updateHeaderSummary(): void {
    const pid = draft.selectedProvider;
    const cfg = PROVIDER_CONFIGS[pid];
    const model = getEffectiveModel(pid, draft.providers[pid]);
    activeSummary.textContent = `${cfg.shortLabel} · ${model}`;
  }

  function renderProviderButtons(): void {
    providerGrid.textContent = "";
    for (const pid of PROVIDER_ORDER) {
      const cfg = PROVIDER_CONFIGS[pid];
      const pDraft = draft.providers[pid];
      const btn = doc.createElement("button");
      btn.type = "button";
      btn.className = "at-provider-btn";
      if (pid === draft.selectedProvider) {
        btn.classList.add("is-selected");
      }

      const dot = doc.createElement("span");
      dot.className = "at-provider-dot";
      if (isProviderConfigured(pid, pDraft)) {
        dot.classList.add("is-ready");
      }

      const label = doc.createElement("span");
      label.textContent = cfg.shortLabel;

      btn.appendChild(dot);
      btn.appendChild(label);
      btn.addEventListener("click", () => {
        draft.selectedProvider = pid;
        setFooterStatus("");
        setOllamaStatus("", "none");
        renderProviderSection();
      });

      providerGrid.appendChild(btn);
    }
  }

  function updateKeyBadge(): void {
    const pid = draft.selectedProvider;
    const cfg = PROVIDER_CONFIGS[pid];
    const pDraft = draft.providers[pid];

    keyBadge.className = "at-badge";
    if (!cfg.supportsApiKey) {
      keyBadge.textContent = "No API key needed";
      keyBadge.classList.add("at-badge-success");
    } else if (pDraft.apiKey.trim()) {
      keyBadge.textContent = "API key set";
      keyBadge.classList.add("at-badge-success");
    } else {
      keyBadge.textContent = "API key missing";
      keyBadge.classList.add("at-badge-warn");
    }
  }

  function renderProviderSection(): void {
    const pid = draft.selectedProvider;
    const cfg = PROVIDER_CONFIGS[pid];
    const pDraft = draft.providers[pid];

    renderProviderButtons();
    providerCardTitle.textContent = `${cfg.label} Configuration`;
    updateKeyBadge();

    // API Key
    apiKeyField.classList.toggle("is-hidden", !cfg.supportsApiKey);
    if (cfg.supportsApiKey) {
      apiKeyInput.type = "password";
      apiKeyToggle.textContent = "Show";
      apiKeyInput.value = pDraft.apiKey;
      apiKeyInput.placeholder = cfg.apiKeyPlaceholder;
    }

    // Model
    const isLocal = pid === "local";
    cloudModelField.classList.toggle("is-hidden", isLocal);
    localModelField.classList.toggle("is-hidden", !isLocal);
    ollamaModelPicker.classList.add("is-hidden");

    if (isLocal) {
      customModelField.classList.add("is-hidden");
      localModelInput.value = pDraft.model;
    } else {
      modelSelect.textContent = "";
      for (const m of cfg.presetModels) {
        const opt = doc.createElement("option");
        opt.value = m;
        opt.textContent = m;
        modelSelect.appendChild(opt);
      }
      if (cfg.supportsCustomModel) {
        const customOpt = doc.createElement("option");
        customOpt.value = CUSTOM_MODEL_SENTINEL;
        customOpt.textContent = "Other (custom model ID)...";
        modelSelect.appendChild(customOpt);
      }

      if (cfg.supportsCustomModel && pDraft.useCustomModel) {
        modelSelect.value = CUSTOM_MODEL_SENTINEL;
        customModelField.classList.remove("is-hidden");
        customModelInput.value = pDraft.customModel;
      } else {
        modelSelect.value = cfg.presetModels.includes(pDraft.model)
          ? pDraft.model
          : cfg.defaultModel;
        pDraft.model = modelSelect.value;
        customModelField.classList.add("is-hidden");
        customModelInput.value = pDraft.customModel;
      }
    }

    // Base URL
    baseUrlField.classList.toggle("is-hidden", !cfg.supportsBaseUrl);
    ollamaTestBtn.classList.toggle("is-hidden", !isLocal);
    if (cfg.supportsBaseUrl) {
      baseUrlLabel.textContent = isLocal
        ? "Ollama Server URL or IP"
        : "API Base URL (Optional)";
      baseUrlInput.value = pDraft.baseUrl;
      baseUrlInput.placeholder = cfg.defaultBaseUrl;
      baseUrlHint.textContent = cfg.baseUrlHint;
    }

    updateHeaderSummary();
  }

  function renderContentSection(): void {
    incTitle.checked = draft.includeTitle;
    incAbstract.checked = draft.includeAbstract;
    incCreators.checked = draft.includeCreators;
    incPub.checked = draft.includePublicationTitle;
    incDate.checked = draft.includeDate;
    incTags.checked = draft.includeExistingTags;
    incPdf.checked = draft.includePdfText;

    pdfModeLimit.checked = draft.pdfTextMode === "first_n_chars";
    pdfModeFull.checked = draft.pdfTextMode === "full_text";
    pdfCharLimit.value = String(draft.pdfTextCharLimit);

    updatePdfSubpanelState();
  }

  function updatePdfSubpanelState(): void {
    pdfOptionsPanel.classList.toggle("is-hidden", !draft.includePdfText);
    pdfCharLimit.disabled = draft.pdfTextMode !== "first_n_chars";
  }

  function renderPromptSection(): void {
    seedKeywordsInput.value = draft.seedKeywords;
    promptTextarea.value = draft.finalPrompt;
    updatePromptMeta();
  }

  function updatePromptMeta(): void {
    const val = promptTextarea.value;
    const isDefault =
      !normalizeText(val) || normalizeText(val) === defaultPromptNormalized;

    promptBadge.className = "at-badge";
    if (isDefault) {
      promptBadge.textContent = "Default prompt";
      promptBadge.classList.add("at-badge-success");
    } else {
      promptBadge.textContent = "Custom prompt";
      promptBadge.classList.add("at-badge-accent");
    }
    promptChars.textContent = `${val.length.toLocaleString()} chars`;
    promptResetBtn.disabled = isDefault;
  }

  // Tab bindings
  for (const btn of tabButtons) {
    btn.addEventListener("click", () => {
      const target = btn.dataset.tab as "provider" | "content" | "prompt";
      if (target) switchTab(target);
    });
  }

  // Provider field bindings
  apiKeyInput.addEventListener("input", () => {
    draft.providers[draft.selectedProvider].apiKey = apiKeyInput.value;
    updateKeyBadge();
    renderProviderButtons();
  });

  apiKeyToggle.addEventListener("click", () => {
    const showing = apiKeyInput.type === "text";
    apiKeyInput.type = showing ? "password" : "text";
    apiKeyToggle.textContent = showing ? "Show" : "Hide";
  });

  modelSelect.addEventListener("change", () => {
    const pid = draft.selectedProvider;
    const pDraft = draft.providers[pid];
    if (modelSelect.value === CUSTOM_MODEL_SENTINEL) {
      pDraft.useCustomModel = true;
      customModelField.classList.remove("is-hidden");
      customModelInput.focus();
    } else {
      pDraft.useCustomModel = false;
      pDraft.model = modelSelect.value;
      customModelField.classList.add("is-hidden");
    }
    updateHeaderSummary();
  });

  customModelInput.addEventListener("input", () => {
    draft.providers[draft.selectedProvider].customModel =
      customModelInput.value;
    updateHeaderSummary();
  });

  localModelInput.addEventListener("input", () => {
    draft.providers.local.model = localModelInput.value;
    renderProviderButtons();
    updateHeaderSummary();
  });

  baseUrlInput.addEventListener("input", () => {
    draft.providers[draft.selectedProvider].baseUrl = baseUrlInput.value;
  });

  baseUrlReset.addEventListener("click", () => {
    draft.providers[draft.selectedProvider].baseUrl = "";
    baseUrlInput.value = "";
    setOllamaStatus("", "none");
  });

  async function runOllamaCheck(populatePicker: boolean): Promise<void> {
    const rawUrl = draft.providers.local.baseUrl;
    ollamaTestBtn.disabled = true;
    ollamaFetchBtn.disabled = true;
    setOllamaStatus("Connecting to Ollama server...", "info");

    try {
      const { resolvedBase, models } = await fetchOllamaModels(rawUrl);
      if (!models.length) {
        setOllamaStatus(
          `Connected to ${resolvedBase}, but no installed models were returned. Run "ollama pull <model>" first.`,
          "info",
        );
        ollamaModelPicker.classList.add("is-hidden");
      } else {
        setOllamaStatus(
          `Connected to ${resolvedBase} — found ${models.length} installed model(s).`,
          "success",
        );
        if (populatePicker) {
          ollamaModelPicker.textContent = "";
          const placeholder = doc.createElement("option");
          placeholder.value = "";
          placeholder.textContent = "Pick an installed Ollama model...";
          ollamaModelPicker.appendChild(placeholder);

          for (const m of models) {
            const opt = doc.createElement("option");
            opt.value = m;
            opt.textContent = m;
            ollamaModelPicker.appendChild(opt);
          }

          if (models.includes(draft.providers.local.model.trim())) {
            ollamaModelPicker.value = draft.providers.local.model.trim();
          }
          ollamaModelPicker.classList.remove("is-hidden");
        }
      }
    } catch (e: any) {
      const msg = e instanceof Error ? e.message : String(e);
      setOllamaStatus(msg, "error");
    } finally {
      ollamaTestBtn.disabled = false;
      ollamaFetchBtn.disabled = false;
    }
  }

  ollamaTestBtn.addEventListener("click", () => {
    void runOllamaCheck(false);
  });

  ollamaFetchBtn.addEventListener("click", () => {
    void runOllamaCheck(true);
  });

  ollamaModelPicker.addEventListener("change", () => {
    if (ollamaModelPicker.value) {
      draft.providers.local.model = ollamaModelPicker.value;
      localModelInput.value = ollamaModelPicker.value;
      renderProviderButtons();
      updateHeaderSummary();
    }
  });

  // Content tab bindings
  incTitle.addEventListener("change", () => {
    draft.includeTitle = incTitle.checked;
  });
  incAbstract.addEventListener("change", () => {
    draft.includeAbstract = incAbstract.checked;
  });
  incCreators.addEventListener("change", () => {
    draft.includeCreators = incCreators.checked;
  });
  incPub.addEventListener("change", () => {
    draft.includePublicationTitle = incPub.checked;
  });
  incDate.addEventListener("change", () => {
    draft.includeDate = incDate.checked;
  });
  incTags.addEventListener("change", () => {
    draft.includeExistingTags = incTags.checked;
  });
  incPdf.addEventListener("change", () => {
    draft.includePdfText = incPdf.checked;
    updatePdfSubpanelState();
  });
  pdfModeLimit.addEventListener("change", () => {
    if (pdfModeLimit.checked) {
      draft.pdfTextMode = "first_n_chars";
      updatePdfSubpanelState();
    }
  });
  pdfModeFull.addEventListener("change", () => {
    if (pdfModeFull.checked) {
      draft.pdfTextMode = "full_text";
      updatePdfSubpanelState();
    }
  });
  pdfCharLimit.addEventListener("input", () => {
    const parsed = Number(pdfCharLimit.value);
    if (Number.isFinite(parsed) && parsed > 0) {
      draft.pdfTextCharLimit = Math.floor(parsed);
    }
  });

  // Prompt tab bindings
  seedKeywordsInput.addEventListener("input", () => {
    draft.seedKeywords = seedKeywordsInput.value;
  });

  promptTextarea.addEventListener("input", () => {
    draft.finalPrompt = promptTextarea.value;
    updatePromptMeta();
  });

  promptResetBtn.addEventListener("click", () => {
    draft.finalPrompt = getDefaultPrompt();
    promptTextarea.value = draft.finalPrompt;
    updatePromptMeta();
    setFooterStatus("Prompt reset to default (click Save Settings to apply).");
  });

  // Validation & Save
  function saveAndClose(): void {
    const activePid = draft.selectedProvider;
    const activeCfg = PROVIDER_CONFIGS[activePid];
    const activeDraft = draft.providers[activePid];

    if (activePid === "local" && !activeDraft.model.trim()) {
      switchTab("provider");
      localModelInput.focus();
      setFooterStatus("Please enter an Ollama model name before saving.", true);
      return;
    }

    if (
      activeCfg.supportsCustomModel &&
      activeDraft.useCustomModel &&
      !activeDraft.customModel.trim()
    ) {
      switchTab("provider");
      customModelInput.focus();
      setFooterStatus("Custom model ID cannot be empty.", true);
      return;
    }

    if (draft.includePdfText && draft.pdfTextMode === "first_n_chars") {
      const parsedLimit = Number(pdfCharLimit.value);
      if (!Number.isFinite(parsedLimit) || parsedLimit < 100) {
        switchTab("content");
        pdfCharLimit.focus();
        setFooterStatus(
          "PDF character limit must be at least 100 characters.",
          true,
        );
        return;
      }
      draft.pdfTextCharLimit = Math.floor(parsedLimit);
    }

    // Persist selected provider & all provider drafts
    setSelectedProvider(activePid);

    for (const pid of PROVIDER_ORDER) {
      const cfg = PROVIDER_CONFIGS[pid];
      const pDraft = draft.providers[pid];

      if (cfg.supportsApiKey) {
        setApiKeyForProvider(pid, pDraft.apiKey.trim());
      }

      if (pid === "local") {
        setModelForProvider("local", pDraft.model.trim());
        const normalizedOllama = normalizeOllamaBaseUrl(pDraft.baseUrl);
        if (
          !normalizedOllama ||
          normalizedOllama === PROVIDER_CONFIGS.local.defaultBaseUrl
        ) {
          setBaseUrlForProvider("local", "");
        } else {
          setBaseUrlForProvider("local", normalizedOllama);
        }
      } else {
        const chosenModel = pDraft.model.trim() || cfg.defaultModel;
        if (chosenModel) {
          setModelForProvider(pid, chosenModel);
        }
        if (cfg.supportsCustomModel) {
          setCustomModelForProvider(
            pid,
            pDraft.useCustomModel ? pDraft.customModel.trim() : "",
          );
        }
        if (cfg.supportsBaseUrl) {
          const cleanBase = pDraft.baseUrl.trim().replace(/\/+$/, "");
          setBaseUrlForProvider(
            pid,
            cleanBase === cfg.defaultBaseUrl ? "" : cleanBase,
          );
        }
      }
    }

    // Persist content options
    setIncludeTitle(draft.includeTitle);
    setIncludeCreators(draft.includeCreators);
    setIncludePublicationTitle(draft.includePublicationTitle);
    setIncludeDate(draft.includeDate);
    setIncludeExistingTags(draft.includeExistingTags);
    setIncludeAbstract(draft.includeAbstract);
    setIncludePdfText(draft.includePdfText);
    setPdfTextMode(draft.pdfTextMode);
    setPdfTextCharLimit(draft.pdfTextCharLimit);

    // Persist seed keywords & prompt
    setSeedKeywords(draft.seedKeywords.trim());
    setFinalPrompt(draft.finalPrompt);

    dialogWin.close();
  }

  cancelBtn.addEventListener("click", () => dialogWin.close());
  saveBtn.addEventListener("click", saveAndClose);

  dialogWin.addEventListener("keydown", (e: KeyboardEvent) => {
    if (e.key === "Escape") {
      e.preventDefault();
      dialogWin.close();
    } else if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
      e.preventDefault();
      saveAndClose();
    }
  });

  // Initial render
  renderProviderSection();
  renderContentSection();
  renderPromptSection();
}

export function openSettingsDialog(win?: _ZoteroTypes.MainWindow): void {
  openChromeDialog(win, {
    url: "chrome://autotag/content/ui/settings.xhtml",
    name: "autotag-settings",
    width: 780,
    height: 680,
    resizable: true,
    singletonKey: "autotag-settings",
    onInit: mountSettingsDialog,
  });
}
