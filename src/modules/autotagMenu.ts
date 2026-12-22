// src/modules/autotagMenu.ts
//
// Zotero 7/8/9/10 compatibility goals:
// - Tools menu popup can be created lazily -> retry until it exists
// - Menu structure / IDs can vary -> use robust selectors
// - Avoid duplicate inserts across retries / multiple windows
// - Fail loudly (alert + debug) instead of silently doing nothing

declare const Zotero: _ZoteroTypes.Zotero;

import {
  type ItemMetadata,
  runAutotagForSelectedItems,
} from "./autotagCore";
import {
  Services,
  getApiKeyForProvider,
  getSelectedProvider,
  openAutotagSettings,
} from "./autotagPrefs";

export type { ItemMetadata };

function debug(msg: string) {
  (Zotero as any).debug?.(msg);
}

function showError(win: _ZoteroTypes.MainWindow, title: string, e: unknown) {
  const err = e instanceof Error ? e : new Error(String(e));
  const message = err.message || String(e);
  const stack = err.stack || "";

  debug(`Autotag: ${title}: ${message}\n${stack}`);

  try {
    (Zotero as any).logError?.(err);
  } catch {
    // ignore
  }

  const detail =
    stack && !stack.includes(message) ? `${message}\n\n${stack}` : message;

  (win as any).alert(`${title}\n\n${detail}`);
}

/**
 * Find the Tools menu popup (menupopup) in a robust way across Zotero 7–10.
 */
function findToolsMenuPopup(doc: Document): Element | null {
  const byId = doc.getElementById("menu_ToolsPopup");
  if (byId) return byId;

  const q1 = doc.querySelector("menupopup#menu_ToolsPopup");
  if (q1) return q1;

  const q2 = doc.querySelector('menupopup[id$="ToolsPopup"]');
  if (q2) return q2;

  const q3 = doc.querySelector('menu[label="Tools"] menupopup');
  if (q3) return q3;

  return null;
}

/**
 * Register Autotag menu items inside the Tools menu.
 */
export function registerAutotagToolsMenu(win: _ZoteroTypes.MainWindow): void {
  const doc = win.document as Document;

  // Prevent duplicates across retries
  if (doc.getElementById("autotag-settings-menuitem")) return;
  if (doc.getElementById("autotag-run-menuitem")) return;

  // Retry logic per-window
  const anyWin = win as any;
  const retryKey = "__autotagToolsMenuRetries";
  const maxRetries = 20; // 20 * 250ms = 5s total
  anyWin[retryKey] = anyWin[retryKey] ?? 0;

  const toolsPopup = findToolsMenuPopup(doc);

  if (!toolsPopup) {
    if (anyWin[retryKey] < maxRetries) {
      anyWin[retryKey] += 1;
      debug(
        `Autotag: Tools menu popup not ready (retry ${anyWin[retryKey]}/${maxRetries})`,
      );
      win.setTimeout(() => {
        try {
          registerAutotagToolsMenu(win);
        } catch (e) {
          debug("Autotag: menu retry failed: " + String(e));
        }
      }, 250);
    } else {
      debug("Autotag: Tools menu popup not found after retries; giving up.");
    }
    return;
  }

  anyWin[retryKey] = 0;

  const xulDoc = doc as any;

  /* =========================
     Settings menu item
     ========================= */
  const settingsItem = xulDoc.createXULElement("menuitem");
  settingsItem.id = "autotag-settings-menuitem";
  settingsItem.setAttribute("label", "Autotag: Settings");
  settingsItem.setAttribute("class", "menuitem-iconic autotag-menuitem");
  settingsItem.removeAttribute("image");

  settingsItem.addEventListener("command", () => {
    try {
      openAutotagSettings(win);
    } catch (e) {
      showError(win, "Autotag settings failed", e);
    }
  });

  /* =========================
     Run Autotag menu item
     ========================= */
  const runItem = xulDoc.createXULElement("menuitem");
  runItem.id = "autotag-run-menuitem";
  runItem.setAttribute("label", "Autotag: Tag Selected Item(s)");
  runItem.setAttribute("class", "menuitem-iconic autotag-menuitem");
  runItem.removeAttribute("image");

  runItem.addEventListener("command", async () => {
    try {
      const pane =
        (Zotero as any).getActiveZoteroPane?.() ||
        (Zotero as any).Pane?.getActive?.();

      if (!pane) {
        (win as any).alert("Autotag: No active Zotero pane found.");
        return;
      }

      const selectedItems = pane.getSelectedItems?.() || [];
      if (!selectedItems.length) {
        (win as any).alert("Autotag: No items selected.");
        return;
      }

      const provider = getSelectedProvider();

      // Only check API key for non-local providers
      if (provider !== "local") {
        const apiKey = getApiKeyForProvider(provider);
        if (!apiKey) {
          const ask =
            Services?.prompt?.confirm?.(
              win,
              "Autotag",
              "No API key is configured for this provider.\n\n" +
                "Would you like to open Autotag settings now?",
            ) ??
            (win as any).confirm(
              "Autotag\n\nNo API key is configured for this provider.\n\n" +
                "Would you like to open Autotag settings now?",
            );

          if (ask) {
            try {
              openAutotagSettings(win);
            } catch (e) {
              showError(win, "Autotag settings failed", e);
            }
          }
          return;
        }
      }

      await runAutotagForSelectedItems(selectedItems, win);
    } catch (e) {
      showError(win, "Autotag run failed", e);
    }
  });

  /* =========================
     Attach menu items
     ========================= */
  try {
    toolsPopup.appendChild(settingsItem);
    toolsPopup.appendChild(runItem);
    debug("Autotag: menu items inserted into Tools menu");
  } catch (e) {
    debug("Autotag: failed to append menu items: " + String(e));
  }
}
