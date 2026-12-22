// src/modules/ui/dialogWindow.ts

import { isWindowAlive } from "../../utils/window";

declare const Zotero: _ZoteroTypes.Zotero;

export type ChromeDialogArgs = {
  onInit: (dialogWin: Window) => void;
  onUnload?: (dialogWin: Window) => void;
};

export type OpenChromeDialogOptions = {
  url: string;
  name: string;
  width: number;
  height: number;
  resizable?: boolean;
  singletonKey?: string;
  onInit: (dialogWin: Window) => void;
  onUnload?: (dialogWin: Window) => void;
};

const openSingletons = new Map<string, Window>();

export function resolveParentWindow(
  win?: _ZoteroTypes.MainWindow,
): _ZoteroTypes.MainWindow {
  const pane = (Zotero as any).getActiveZoteroPane?.();
  const resolved =
    win ||
    pane?.document?.defaultView ||
    (Zotero as any).getMainWindow?.() ||
    (Zotero as any).mainWindow;

  if (!resolved) {
    throw new Error("Autotag: Unable to resolve Zotero main window.");
  }
  return resolved as _ZoteroTypes.MainWindow;
}

export function openChromeDialog(
  parentWin: _ZoteroTypes.MainWindow | undefined,
  options: OpenChromeDialogOptions,
): Window | null {
  const mainWin = resolveParentWindow(parentWin);

  if (options.singletonKey) {
    const existing = openSingletons.get(options.singletonKey);
    if (isWindowAlive(existing)) {
      try {
        existing?.focus();
      } catch {
        // ignore focus errors
      }
      return existing || null;
    }
    openSingletons.delete(options.singletonKey);
  }

  const features = [
    "chrome",
    "centerscreen",
    "dialog=no",
    `resizable=${options.resizable === false ? "no" : "yes"}`,
    `width=${options.width}`,
    `height=${options.height}`,
  ].join(",");

  const args: ChromeDialogArgs = {
    onInit: (dialogWin: Window) => {
      if (options.singletonKey) {
        openSingletons.set(options.singletonKey, dialogWin);
      }
      options.onInit(dialogWin);
    },
    onUnload: (dialogWin: Window) => {
      if (options.singletonKey) {
        const current = openSingletons.get(options.singletonKey);
        if (current === dialogWin) {
          openSingletons.delete(options.singletonKey);
        }
      }
      options.onUnload?.(dialogWin);
    },
  };

  const opened = (mainWin as any).openDialog?.(
    options.url,
    options.name,
    features,
    args,
  ) as Window | null;

  if (opened && options.singletonKey) {
    openSingletons.set(options.singletonKey, opened);
  }

  return opened || null;
}
