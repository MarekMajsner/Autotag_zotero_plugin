// src/hooks.ts

declare const Zotero: _ZoteroTypes.Zotero;

import { config } from "../package.json";
import {
  getActiveModelDisplay,
  getProviderConfig,
  getSelectedProvider,
  openAutotagSettings,
} from "./modules/autotagPrefs";
import { registerAutotagToolsMenu } from "./modules/autotagMenu";

let registeredPrefPaneID: string | null = null;

function debug(msg: string) {
  (Zotero as any).debug?.(msg);
}

/**
 * Inject our CSS into the Zotero main window.
 */
function injectAutotagStyles(win: _ZoteroTypes.MainWindow): void {
  const doc = win.document;

  if (doc.getElementById("autotag-stylesheet")) return;

  const link = doc.createElement("link");
  link.id = "autotag-stylesheet";
  link.setAttribute("rel", "stylesheet");
  link.setAttribute("type", "text/css");
  link.setAttribute("href", "chrome://autotag/content/autotag.css");

  if (doc.documentElement) {
    doc.documentElement.appendChild(link);
  }
}

/**
 * Register a lightweight Autotag pane in Zotero Settings/Preferences.
 */
async function registerPreferencePane(): Promise<void> {
  try {
    if (typeof (Zotero as any).PreferencePanes?.register !== "function") {
      return;
    }
    registeredPrefPaneID = await Zotero.PreferencePanes.register({
      pluginID: config.addonID,
      src: "content/preferences.xhtml",
      label: config.addonName,
      image: "content/icons/Jesse.png",
    });
    debug(`Autotag: registered preference pane (${registeredPrefPaneID})`);
  } catch (e) {
    debug(`Autotag: PreferencePanes.register skipped: ${String(e)}`);
  }
}

/**
 * Called once when the plugin starts up.
 */
async function onStartup(): Promise<void> {
  await Promise.all([
    Zotero.initializationPromise,
    Zotero.unlockPromise,
    Zotero.uiReadyPromise,
  ]);

  await registerPreferencePane();

  debug("Autotag: startup complete, registering menus on open windows");

  const wins = Zotero.getMainWindows() as _ZoteroTypes.MainWindow[];
  for (const win of wins) {
    await onMainWindowLoad(win);
  }
}

/**
 * Called whenever a main Zotero window is loaded.
 */
async function onMainWindowLoad(win: _ZoteroTypes.MainWindow): Promise<void> {
  injectAutotagStyles(win);
  registerAutotagToolsMenu(win);
}

/**
 * Called when a main window is being unloaded.
 */
async function onMainWindowUnload(_win: Window): Promise<void> {
  // Nothing to clean up
}

/**
 * Called when the plugin shuts down (disabled, removed, or Zotero closes).
 */
function onShutdown(): void {
  if (registeredPrefPaneID) {
    try {
      Zotero.PreferencePanes?.unregister?.(registeredPrefPaneID);
    } catch {
      // ignore
    }
    registeredPrefPaneID = null;
  }
}

/**
 * Notify handler – unused.
 */
async function onNotify(
  _event: string,
  _type: string,
  _ids: Array<number | string>,
  _extraData: { [key: string]: any },
): Promise<void> {
  return;
}

/**
 * Preferences pane event handler.
 */
async function onPrefsEvent(
  type: string,
  data: { [key: string]: any },
): Promise<void> {
  if (type === "load") {
    try {
      const prefWin = data?.window as Window | undefined;
      const summaryEl = prefWin?.document?.getElementById(
        "autotag-prefpane-summary",
      );
      if (summaryEl) {
        const provider = getSelectedProvider();
        const cfg = getProviderConfig(provider);
        const model = getActiveModelDisplay(provider);
        summaryEl.textContent = `Current provider: ${cfg.label} · Model: ${model}. Click below to manage API keys, paper content options, and your tagging prompt.`;
      }
    } catch {
      // ignore
    }
    return;
  }

  if (type === "openSettings") {
    try {
      const mainWin =
        (Zotero as any).getMainWindow?.() || (data?.window as any);
      openAutotagSettings(mainWin);
    } catch (e) {
      debug(`Autotag: failed to open settings from prefs pane: ${String(e)}`);
    }
  }
}

function onShortcuts(_type: string): void {
  return;
}

function onDialogEvents(_type: string): void {
  return;
}

export default {
  onStartup,
  onShutdown,
  onMainWindowLoad,
  onMainWindowUnload,
  onNotify,
  onPrefsEvent,
  onShortcuts,
  onDialogEvents,
};
