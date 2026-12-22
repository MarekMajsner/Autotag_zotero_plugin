// src/modules/autotagPrefs.ts

import { openSettingsDialog } from "./ui/settingsDialog";

declare const Zotero: _ZoteroTypes.Zotero;
declare const ChromeUtils: any;

let ServicesAny: any = (Zotero as any)?.Services;

if (!ServicesAny) {
  try {
    const ServicesMod = ChromeUtils.importESModule(
      "resource://gre/modules/Services.sys.mjs",
    );
    ServicesAny =
      (ServicesMod as any).Services ||
      (ServicesMod as any).default ||
      ServicesMod;
  } catch {
    // leave undefined; callers will fall back to window.prompt/confirm
  }
}

export const Services: any = ServicesAny;

// =========================
// Preference namespace
// =========================
const PREF_BRANCH = "extensions.zotero.autotag.";

// =========================
// Preference keys
// =========================

// Provider
const PREF_PROVIDER = `${PREF_BRANCH}llmProvider`;

// API keys
const PREF_API_KEY_OPENAI = `${PREF_BRANCH}apiKey.openai`;
const PREF_API_KEY_GEMINI = `${PREF_BRANCH}apiKey.gemini`;
const PREF_API_KEY_DEEPSEEK = `${PREF_BRANCH}apiKey.deepseek`;
const PREF_API_KEY_OPENROUTER = `${PREF_BRANCH}apiKey.openrouter`;

// Models
const PREF_MODEL_OPENAI = `${PREF_BRANCH}model.openai`;
const PREF_MODEL_GEMINI = `${PREF_BRANCH}model.gemini`;
const PREF_MODEL_DEEPSEEK = `${PREF_BRANCH}model.deepseek`;
const PREF_MODEL_OPENROUTER = `${PREF_BRANCH}model.openrouter`;
const PREF_MODEL_LOCAL = `${PREF_BRANCH}model.local`;

// Custom base URLs
const PREF_BASE_URL_OPENAI = `${PREF_BRANCH}baseURL.openai`;
const PREF_BASE_URL_DEEPSEEK = `${PREF_BRANCH}baseURL.deepseek`;
const PREF_BASE_URL_OPENROUTER = `${PREF_BRANCH}baseURL.openrouter`;
const PREF_BASE_URL_LOCAL = `${PREF_BRANCH}baseURL.local`;

// Custom model IDs
const PREF_CUSTOM_MODEL_OPENAI = `${PREF_BRANCH}customModel.openai`;
const PREF_CUSTOM_MODEL_DEEPSEEK = `${PREF_BRANCH}customModel.deepseek`;
const PREF_CUSTOM_MODEL_GEMINI = `${PREF_BRANCH}customModel.gemini`;
const PREF_CUSTOM_MODEL_OPENROUTER = `${PREF_BRANCH}customModel.openrouter`;

// Seed keywords
const PREF_SEED_KEYWORDS = `${PREF_BRANCH}seedKeywords`;

// Final prompt
const PREF_FINAL_PROMPT = `${PREF_BRANCH}finalPrompt`;

// Prompt content selection
const PREF_INCLUDE_TITLE = `${PREF_BRANCH}content.includeTitle`;
const PREF_INCLUDE_CREATORS = `${PREF_BRANCH}content.includeCreators`;
const PREF_INCLUDE_PUBLICATION_TITLE = `${PREF_BRANCH}content.includePublicationTitle`;
const PREF_INCLUDE_DATE = `${PREF_BRANCH}content.includeDate`;
const PREF_INCLUDE_EXISTING_TAGS = `${PREF_BRANCH}content.includeExistingTags`;
const PREF_INCLUDE_ABSTRACT = `${PREF_BRANCH}content.includeAbstract`;
const PREF_INCLUDE_PDF_TEXT = `${PREF_BRANCH}content.includePdfText`;
const PREF_PDF_TEXT_MODE = `${PREF_BRANCH}content.pdfTextMode`;
const PREF_PDF_TEXT_CHAR_LIMIT = `${PREF_BRANCH}content.pdfTextCharLimit`;

// =========================
// Types & Provider Metadata
// =========================

export type ProviderId =
  | "openai"
  | "gemini"
  | "deepseek"
  | "openrouter"
  | "local";

export type ProviderConfig = {
  id: ProviderId;
  label: string;
  shortLabel: string;
  supportsApiKey: boolean;
  supportsBaseUrl: boolean;
  supportsCustomModel: boolean;
  defaultBaseUrl: string;
  defaultModel: string;
  presetModels: string[];
  apiKeyPlaceholder: string;
  baseUrlHint: string;
};

export const PROVIDER_ORDER: ProviderId[] = [
  "openai",
  "gemini",
  "deepseek",
  "openrouter",
  "local",
];

export const PROVIDER_CONFIGS: Record<ProviderId, ProviderConfig> = {
  openai: {
    id: "openai",
    label: "OpenAI",
    shortLabel: "OpenAI",
    supportsApiKey: true,
    supportsBaseUrl: true,
    supportsCustomModel: true,
    defaultBaseUrl: "https://api.openai.com/v1",
    defaultModel: "gpt-4o-mini",
    presetModels: ["gpt-4o-mini", "gpt-3.5-turbo", "gpt-4o", "gpt-4.1", "o3"],
    apiKeyPlaceholder: "sk-...",
    baseUrlHint: "Leave blank for https://api.openai.com/v1",
  },
  gemini: {
    id: "gemini",
    label: "Google Gemini",
    shortLabel: "Gemini",
    supportsApiKey: true,
    supportsBaseUrl: false,
    supportsCustomModel: true,
    defaultBaseUrl: "",
    defaultModel: "gemini-3.6-flash",
    presetModels: [
      "gemini-3.6-flash",
      "gemini-3.5-flash",
      "gemini-3.1-flash-lite",
      "gemini-3.1-pro-preview",
    ],
    apiKeyPlaceholder: "AIza...",
    baseUrlHint: "",
  },
  deepseek: {
    id: "deepseek",
    label: "DeepSeek",
    shortLabel: "DeepSeek",
    supportsApiKey: true,
    supportsBaseUrl: true,
    supportsCustomModel: true,
    defaultBaseUrl: "https://api.deepseek.com/v1",
    defaultModel: "deepseek-chat",
    presetModels: ["deepseek-chat", "deepseek-reasoner"],
    apiKeyPlaceholder: "sk-...",
    baseUrlHint: "Leave blank for https://api.deepseek.com/v1",
  },
  openrouter: {
    id: "openrouter",
    label: "OpenRouter",
    shortLabel: "OpenRouter",
    supportsApiKey: true,
    supportsBaseUrl: true,
    supportsCustomModel: true,
    defaultBaseUrl: "https://openrouter.ai/api/v1",
    defaultModel: "anthropic/claude-4.6-sonnet-20260217",
    presetModels: [
      "anthropic/claude-4.6-sonnet-20260217",
      "anthropic/claude-4.7-opus-20260416",
      "openai/gpt-4o",
      "openai/gpt-4o-mini",
      "google/gemini-3-flash-preview-20251217",
      "deepseek/deepseek-v4-flash-20260423",
      "deepseek/deepseek-v4-pro-20260423",
      "moonshotai/kimi-k2.6-20260420",
      "tencent/hy3-preview-20260421",
    ],
    apiKeyPlaceholder: "sk-or-v1-...",
    baseUrlHint: "Leave blank for https://openrouter.ai/api/v1",
  },
  local: {
    id: "local",
    label: "Local (Ollama)",
    shortLabel: "Local (Ollama)",
    supportsApiKey: false,
    supportsBaseUrl: true,
    supportsCustomModel: false,
    defaultBaseUrl: "http://127.0.0.1:11434",
    defaultModel: "",
    presetModels: [],
    apiKeyPlaceholder: "",
    baseUrlHint:
      "Accepts host, IP:port, or full URL (e.g. 192.168.1.100 or http://127.0.0.1:11434)",
  },
};

export function isProviderId(value: string): value is ProviderId {
  return value in PROVIDER_CONFIGS;
}

export function getProviderConfig(provider: string): ProviderConfig {
  return isProviderId(provider)
    ? PROVIDER_CONFIGS[provider]
    : PROVIDER_CONFIGS.openai;
}

export function getActiveModelDisplay(provider?: string): string {
  const pid = provider || getSelectedProvider();
  const cfg = getProviderConfig(pid);
  const custom = cfg.supportsCustomModel
    ? getCustomModelForProvider(pid).trim()
    : "";
  const selected = getModelForProvider(pid).trim();
  return custom || selected || cfg.defaultModel || "(not configured)";
}

export type PdfTextMode = "first_n_chars" | "full_text";

export type PromptContentOptions = {
  includeTitle: boolean;
  includeCreators: boolean;
  includePublicationTitle: boolean;
  includeDate: boolean;
  includeExistingTags: boolean;
  includeAbstract: boolean;
  includePdfText: boolean;
  pdfTextMode: PdfTextMode;
  pdfTextCharLimit: number;
};

// =========================
// Generic pref helpers
// =========================

function getStringPref(prefKey: string, useGlobal = false): string {
  try {
    const raw = Zotero.Prefs.get(prefKey, useGlobal);
    return raw == null ? "" : String(raw);
  } catch {
    return "";
  }
}

function setStringPref(prefKey: string, value: string, useGlobal = false): void {
  Zotero.Prefs.set(prefKey, value, useGlobal);
}

function getBoolPref(prefKey: string, fallback: boolean): boolean {
  try {
    const raw = Zotero.Prefs.get(prefKey);
    if (raw === true || raw === false) return raw;
    if (raw == null || raw === "") return fallback;

    const normalized = String(raw).trim().toLowerCase();
    if (["true", "1", "yes", "y"].includes(normalized)) return true;
    if (["false", "0", "no", "n"].includes(normalized)) return false;

    return fallback;
  } catch {
    return fallback;
  }
}

function setBoolPref(prefKey: string, value: boolean): void {
  Zotero.Prefs.set(prefKey, !!value);
}

function getIntPref(prefKey: string, fallback: number): number {
  try {
    const raw = Zotero.Prefs.get(prefKey);
    const n = Number(raw);
    return Number.isFinite(n) && n > 0 ? Math.floor(n) : fallback;
  } catch {
    return fallback;
  }
}

function setIntPref(prefKey: string, value: number): void {
  const n = Number(value);
  Zotero.Prefs.set(prefKey, Number.isFinite(n) && n > 0 ? Math.floor(n) : value);
}

// =========================
// Provider helpers
// =========================

export function getSelectedProvider(): string {
  try {
    const raw = Zotero.Prefs.get(PREF_PROVIDER);
    return raw ? String(raw) : "openai";
  } catch {
    return "openai";
  }
}

export function setSelectedProvider(provider: string): void {
  Zotero.Prefs.set(PREF_PROVIDER, provider);
}

function getApiKeyPref(provider: string): string {
  switch (provider) {
    case "gemini":
      return PREF_API_KEY_GEMINI;
    case "deepseek":
      return PREF_API_KEY_DEEPSEEK;
    case "openrouter":
      return PREF_API_KEY_OPENROUTER;
    case "openai":
    default:
      return PREF_API_KEY_OPENAI;
  }
}

function getModelPref(provider: string): string {
  switch (provider) {
    case "gemini":
      return PREF_MODEL_GEMINI;
    case "deepseek":
      return PREF_MODEL_DEEPSEEK;
    case "openrouter":
      return PREF_MODEL_OPENROUTER;
    case "local":
      return PREF_MODEL_LOCAL;
    case "openai":
    default:
      return PREF_MODEL_OPENAI;
  }
}

function getBaseUrlPref(provider: string): string {
  switch (provider) {
    case "deepseek":
      return PREF_BASE_URL_DEEPSEEK;
    case "openrouter":
      return PREF_BASE_URL_OPENROUTER;
    case "local":
      return PREF_BASE_URL_LOCAL;
    case "openai":
    default:
      return PREF_BASE_URL_OPENAI;
  }
}

function getCustomModelPref(provider: string): string {
  switch (provider) {
    case "gemini":
      return PREF_CUSTOM_MODEL_GEMINI;

    case "deepseek":
      return PREF_CUSTOM_MODEL_DEEPSEEK;

    case "openrouter":
      return PREF_CUSTOM_MODEL_OPENROUTER;

    case "openai":
    default:
      return PREF_CUSTOM_MODEL_OPENAI;
  }
}

// =========================
// API key access
// =========================

export function getApiKeyForProvider(provider: string): string {
  if (provider === "local") return "";

  const prefKey = getApiKeyPref(provider);
  try {
    const raw = Zotero.Prefs.get(prefKey, true);
    return raw == null ? "" : String(raw);
  } catch {
    return "";
  }
}

export function setApiKeyForProvider(provider: string, value: string): void {
  if (provider === "local") return;

  const prefKey = getApiKeyPref(provider);
  Zotero.Prefs.set(prefKey, value, true);
}

// =========================
// Model access
// =========================

export function getModelForProvider(provider: string): string {
  const prefKey = getModelPref(provider);
  try {
    const raw = Zotero.Prefs.get(prefKey);
    return raw ? String(raw) : "";
  } catch {
    return "";
  }
}

export function setModelForProvider(provider: string, model: string): void {
  const prefKey = getModelPref(provider);
  Zotero.Prefs.set(prefKey, model);
}

// =========================
// Custom base URL access
// =========================

export function normalizeOllamaBaseUrl(input: string): string {
  const trimmed = String(input || "")
    .trim()
    .replace(/\/+$/, "");
  if (!trimmed) return "";

  if (/^https?:\/\//i.test(trimmed)) {
    return trimmed;
  }

  // Handle IPv6 like [::1]:11434 or [::1]
  if (trimmed.startsWith("[")) {
    const hasPort = /\]:\d+(\/.*)?$/.test(trimmed);
    return hasPort ? `http://${trimmed}` : `http://${trimmed}:11434`;
  }

  // Handle host:port (with optional path)
  if (/^[^/:]+:\d+(\/.*)?$/.test(trimmed)) {
    return `http://${trimmed}`;
  }

  // Handle bare host/IP without port or path (e.g., 192.168.1.100)
  if (!trimmed.includes("/") && !trimmed.includes(":")) {
    return `http://${trimmed}:11434`;
  }

  return `http://${trimmed}`;
}

export function getBaseUrlForProvider(provider: string): string {
  if (
    provider !== "openai" &&
    provider !== "deepseek" &&
    provider !== "openrouter" &&
    provider !== "local"
  ) {
    return "";
  }

  const prefKey = getBaseUrlPref(provider);
  try {
    const raw = Zotero.Prefs.get(prefKey, true);
    return raw == null ? "" : String(raw);
  } catch {
    return "";
  }
}

export function setBaseUrlForProvider(provider: string, value: string): void {
  if (
    provider !== "openai" &&
    provider !== "deepseek" &&
    provider !== "openrouter" &&
    provider !== "local"
  ) {
    return;
  }

  const prefKey = getBaseUrlPref(provider);
  Zotero.Prefs.set(prefKey, value, true);
}

// =========================
// Custom model access
// =========================

export function getCustomModelForProvider(provider: string): string {
  if (
    provider !== "openai" &&
    provider !== "gemini" &&
    provider !== "deepseek" &&
    provider !== "openrouter"
  ) {
    return "";
  }

  const prefKey = getCustomModelPref(provider);

  try {
    const raw = Zotero.Prefs.get(prefKey, true);
    return raw == null ? "" : String(raw);
  } catch {
    return "";
  }
}

export function setCustomModelForProvider(
  provider: string,
  value: string,
): void {
  if (
    provider !== "openai" &&
    provider !== "gemini" &&
    provider !== "deepseek" &&
    provider !== "openrouter"
  ) {
    return;
  }

  const prefKey = getCustomModelPref(provider);
  Zotero.Prefs.set(prefKey, value, true);
}

// =========================
// Seed keywords
// =========================

export function getSeedKeywords(): string {
  try {
    const raw = Zotero.Prefs.get(PREF_SEED_KEYWORDS, true);
    return raw == null ? "" : String(raw);
  } catch {
    return "";
  }
}

export function setSeedKeywords(value: string): void {
  Zotero.Prefs.set(PREF_SEED_KEYWORDS, value, true);
}

// =========================
// Final prompt
// =========================

const PREVIOUS_DEFAULT_PROMPT = `
You are an assistant that reads scientific papers and assigns concise reusable tags.

Rules:
- Tags must be one to three words long
- Use snake_case or simple ASCII
- Avoid overly generic terms
- Reuse identical tags across papers when referring to the same concept

For each paper generate three to eight tags covering:
- Topic
- Method or technique
- Material system or model organism

Return only valid JSON.
- Do not use markdown.
- Do not use fences.
- Do not include explanations.
- Return only raw JSON in the following format:
{
  "items": [
    {
      "key": "<Zotero item key>",
      "tags": ["tag1", "tag2"]
    }
  ]
}
`.trim();

function normalizePromptForCompare(text: string): string {
  return String(text || "")
    .replace(/\r\n/g, "\n")
    .trim();
}

export function getDefaultPrompt(): string {
  return `You are a scientific literature tagging assistant for Zotero. Read the provided paper metadata/content and assign 3 to 6 concise, reusable tags per paper.

STRICT FORMATTING RULES:
- Use strict Title-Case with hyphens between words (e.g., Automated-Planning, Imitation-Learning, Action-Model-Learning). Capitalize EVERY word, including after hyphens (keep standard acronyms like ROS2, KUKA, SLAM, ALOHA uppercase).
- Every tag MUST be 1 to 3 words (maximum 2 hyphens).
- Use ONLY ASCII letters, numbers, and hyphens (regex: ^[A-Za-z0-9-]+$). NO spaces, parentheses, periods, slashes, or special characters.
- NEVER copy raw arXiv categories, subject codes, or conference names (e.g., strip out "(cs.RO)", "(cs.AI)", "cs.CL").
- NO duplicate or near-synonym tags within the same paper (e.g., do NOT output both "HTN-Planning" and "Task-Network").

GRANULARITY & TOPIC RULES:
- Favor established, reusable subfield terms over hyper-specific paper jargon (e.g., use "Constraint-Satisfaction" instead of "Weighted-MAX-SAT"; use "Hierarchical-Planning" instead of "Task-Network").
- Structure your 3 to 6 tags as:
  1. 1-2 Broad Subfield Tags (e.g., Automated-Planning, Reinforcement-Learning, Human-Robot-Interaction, Robotics).
  2. 2-4 Specific Problem, Method, or Platform Tags (e.g., Action-Model-Learning, Diffusion-Policy, ROS2, Franka, Unitree).
- Only include a robot platform or middleware tag if the paper explicitly uses or evaluates on it.
- Avoid ultra-generic umbrella terms ("Artificial-Intelligence", "Machine-Learning", "Computer-Science").

SYNONYM & VOCABULARY CONTROL:
- ALWAYS prefer tags from the PREFERRED VOCABULARY below if a concept matches, even if the paper uses a different phrasing or synonym.
- Only invent a new tag if no preferred tag fits.
- Standardize common synonyms, acronyms, and hardware variants:
  - Use "Drones" instead of "UAV", "Quadrotor", or "Aerial-Robotics".
  - Use "Vision-Language-Action" instead of "VLA" or "VLA-Models".
  - Use "Hierarchical-Planning" instead of "HTN-Planning".
  - Use "Task-Planning" and "Motion-Planning" instead of "TAMP".
  - Use "ROS2" instead of "ROS-2" or "Robot-Operating-System-2".
  - Use "Franka" instead of "Franka-Emika", "Franka-Panda", or "FR3".
  - Use "KUKA" instead of "KUKA-iiwa", "LBR-iiwa", or "KUKA-KR".
  - Use "Unitree" instead of "Unitree-Go1", "Unitree-Go2", "Unitree-H1", or "Unitree-G1".
  - Use "Universal-Robots" instead of "UR5", "UR5e", "UR10", or "UR20".
  - Use "Boston-Dynamics" instead of "Spot" or "Atlas".

PREFERRED VOCABULARY (reuse these exact spellings when applicable):
- Planning & Reasoning: Automated-Planning, Hierarchical-Planning, Task-Planning, Motion-Planning, Long-Horizon-Tasks, Action-Model-Learning, Partial-Observability, Constraint-Satisfaction, Knowledge-Representation, Search-Algorithms, Symbolic-Reasoning
- Robot Learning & Policies: Reinforcement-Learning, Imitation-Learning, Offline-Reinforcement-Learning, Inverse-Reinforcement-Learning, Policy-Learning, Skill-Acquisition, Vision-Language-Action, Diffusion-Policy, World-Models, Sim-To-Real, Foundation-Models
- Robotics & Control: Robotics, Robot-Control, Model-Predictive-Control, Trajectory-Optimization, Manipulation, Locomotion, Autonomous-Navigation, SLAM, Drones, Multi-Robot-Systems, Humanoid-Robots, Quadruped-Robots, Mobile-Manipulation
- Robots, Hardware & Middleware: ROS2, ROS, KUKA, Franka, Unitree, Universal-Robots, Kinova, Fetch, Sawyer, Baxter, PR2, Pepper, NAO, TIAGo, Spot, Atlas, Digit, ALOHA, Crazyflie, TurtleBot, MuJoCo, Isaac-Sim, Gazebo
- HRI & Cognitive Science: Human-Robot-Interaction, Shared-Autonomy, Intent-Recognition, Theory-Of-Mind, Cognitive-Science, Cognitive-Architecture, Embodied-Cognition, Decision-Making, Explainable-AI, Human-Feedback
- Core ML & Perception: Computer-Vision, Natural-Language-Processing, Multimodal-Learning, Representation-Learning, Transfer-Learning, Meta-Learning, Self-Supervised-Learning, Active-Learning, Generative-Models, Transformers, Uncertainty-Estimation

OUTPUT FORMAT:
Return ONLY raw, valid JSON. Do not use markdown, code fences (\`\`\`), or explanations. Follow this exact schema:
{
  "items": [
    {
      "key": "<Zotero item key>",
      "tags": ["Automated-Planning", "Hierarchical-Planning", "Action-Model-Learning", "Partial-Observability", "Constraint-Satisfaction"]
    }
  ]
}`;
}

export function getFinalPrompt(): string {
  try {
    const raw = Zotero.Prefs.get(PREF_FINAL_PROMPT, true);
    const normalized = normalizePromptForCompare(
      raw == null ? "" : String(raw),
    );
    if (
      !normalized ||
      normalized === normalizePromptForCompare(PREVIOUS_DEFAULT_PROMPT)
    ) {
      return getDefaultPrompt();
    }
    return String(raw);
  } catch {
    return getDefaultPrompt();
  }
}

export function isUsingDefaultPrompt(): boolean {
  return (
    normalizePromptForCompare(getFinalPrompt()) ===
    normalizePromptForCompare(getDefaultPrompt())
  );
}

export function setFinalPrompt(value: string): void {
  const normalized = normalizePromptForCompare(value);
  if (
    !normalized ||
    normalized === normalizePromptForCompare(getDefaultPrompt())
  ) {
    // Store empty string when matching default so future built-in updates apply seamlessly.
    Zotero.Prefs.set(PREF_FINAL_PROMPT, "", true);
    return;
  }
  Zotero.Prefs.set(PREF_FINAL_PROMPT, value.trim(), true);
}

export function resetFinalPromptToDefault(): void {
  Zotero.Prefs.set(PREF_FINAL_PROMPT, "", true);
}

// =========================
// Prompt content options
// =========================

export function getIncludeTitle(): boolean {
  return getBoolPref(PREF_INCLUDE_TITLE, true);
}

export function setIncludeTitle(value: boolean): void {
  setBoolPref(PREF_INCLUDE_TITLE, value);
}

export function getIncludeCreators(): boolean {
  return getBoolPref(PREF_INCLUDE_CREATORS, true);
}

export function setIncludeCreators(value: boolean): void {
  setBoolPref(PREF_INCLUDE_CREATORS, value);
}

export function getIncludePublicationTitle(): boolean {
  return getBoolPref(PREF_INCLUDE_PUBLICATION_TITLE, true);
}

export function setIncludePublicationTitle(value: boolean): void {
  setBoolPref(PREF_INCLUDE_PUBLICATION_TITLE, value);
}

export function getIncludeDate(): boolean {
  return getBoolPref(PREF_INCLUDE_DATE, true);
}

export function setIncludeDate(value: boolean): void {
  setBoolPref(PREF_INCLUDE_DATE, value);
}

export function getIncludeExistingTags(): boolean {
  return getBoolPref(PREF_INCLUDE_EXISTING_TAGS, true);
}

export function setIncludeExistingTags(value: boolean): void {
  setBoolPref(PREF_INCLUDE_EXISTING_TAGS, value);
}

export function getIncludeAbstract(): boolean {
  return getBoolPref(PREF_INCLUDE_ABSTRACT, true);
}

export function setIncludeAbstract(value: boolean): void {
  setBoolPref(PREF_INCLUDE_ABSTRACT, value);
}

export function getIncludePdfText(): boolean {
  return getBoolPref(PREF_INCLUDE_PDF_TEXT, false);
}

export function setIncludePdfText(value: boolean): void {
  setBoolPref(PREF_INCLUDE_PDF_TEXT, value);
}

export function getPdfTextMode(): PdfTextMode {
  const raw = getStringPref(PREF_PDF_TEXT_MODE).trim().toLowerCase();
  return raw === "full_text" ? "full_text" : "first_n_chars";
}

export function setPdfTextMode(value: PdfTextMode): void {
  setStringPref(PREF_PDF_TEXT_MODE, value);
}

export function getPdfTextCharLimit(): number {
  return getIntPref(PREF_PDF_TEXT_CHAR_LIMIT, 4000);
}

export function setPdfTextCharLimit(value: number): void {
  const n = Number(value);
  const safe = Number.isFinite(n) && n > 0 ? Math.floor(n) : 4000;
  setIntPref(PREF_PDF_TEXT_CHAR_LIMIT, safe);
}

export function getPromptContentOptions(): PromptContentOptions {
  return {
    includeTitle: getIncludeTitle(),
    includeCreators: getIncludeCreators(),
    includePublicationTitle: getIncludePublicationTitle(),
    includeDate: getIncludeDate(),
    includeExistingTags: getIncludeExistingTags(),
    includeAbstract: getIncludeAbstract(),
    includePdfText: getIncludePdfText(),
    pdfTextMode: getPdfTextMode(),
    pdfTextCharLimit: getPdfTextCharLimit(),
  };
}

// =========================
// Settings window entry point
// =========================

export function openAutotagSettings(win: _ZoteroTypes.MainWindow): void {
  openSettingsDialog(win);
}
