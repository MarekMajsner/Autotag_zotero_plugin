// src/modules/ui/progressDialog.ts

import { isWindowAlive } from "../../utils/window";
import { openSettingsDialog } from "./settingsDialog";
import { openChromeDialog } from "./dialogWindow";

declare const Zotero: _ZoteroTypes.Zotero;

export type ProgressUpdate = {
  stage: string;
  detail?: string;
  percent?: number;
  indeterminate?: boolean;
};

export type ProgressController = {
  update: (state: ProgressUpdate) => void;
  showError: (
    title: string,
    message: string,
    options?: { showSettingsButton?: boolean },
  ) => void;
  isCancelled: () => boolean;
  getElapsedMs: () => number;
  close: () => void;
};

function formatElapsed(ms: number): string {
  const totalSeconds = Math.max(0, Math.floor(ms / 1000));
  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

function createFallbackProgressWindow(
  providerLabel: string,
  model: string,
  itemCount: number,
  startedAt: number,
): ProgressController {
  let pw: any = null;
  let itemProgress: any = null;
  let closed = false;

  try {
    pw = new Zotero.ProgressWindow({ closeOnClick: false });
    pw.changeHeadline(
      `Autotag (${providerLabel} · ${model})`,
      "chrome://autotag/content/icons/Jesse.png",
    );
    itemProgress = new pw.ItemProgress(
      "chrome://autotag/content/icons/Jesse.png",
      `Processing ${itemCount} paper(s)...`,
    );
    pw.show();
  } catch {
    pw = null;
  }

  return {
    update(state: ProgressUpdate) {
      if (closed || !itemProgress) return;
      try {
        const text = state.detail
          ? `${state.stage} — ${state.detail}`
          : state.stage;
        itemProgress.setText(text);
        if (typeof state.percent === "number") {
          itemProgress.setProgress(
            Math.max(0, Math.min(100, Math.round(state.percent))),
          );
        }
      } catch {
        // ignore
      }
    },
    showError(title: string, message: string) {
      if (closed) return;
      try {
        itemProgress?.setError?.();
        itemProgress?.setText?.(`${title}: ${message}`);
        pw?.startCloseTimer?.(6000);
      } catch {
        // ignore
      }
    },
    isCancelled() {
      return false;
    },
    getElapsedMs() {
      return Date.now() - startedAt;
    },
    close() {
      if (closed) return;
      closed = true;
      try {
        pw?.close?.();
      } catch {
        // ignore
      }
    },
  };
}

export function openProgressDialog(
  parentWin: _ZoteroTypes.MainWindow,
  options: {
    providerLabel: string;
    model: string;
    itemCount: number;
  },
): ProgressController {
  const startedAt = Date.now();
  let cancelled = false;
  let completedNormally = false;
  let showingError = false;
  let dialogWinRef: Window | null = null;
  let timerId: number | null = null;
  let latestState: ProgressUpdate = {
    stage: "Preparing papers...",
    detail: `Selected ${options.itemCount} item(s)`,
    percent: 0,
    indeterminate: false,
  };
  let pendingError: {
    title: string;
    message: string;
    showSettingsButton?: boolean;
  } | null = null;

  let els: {
    subtitle: HTMLElement;
    badge: HTMLElement;
    working: HTMLElement;
    stage: HTMLElement;
    timer: HTMLElement;
    detail: HTMLElement;
    track: HTMLElement;
    fill: HTMLElement;
    errorBox: HTMLElement;
    errorTitle: HTMLElement;
    errorMessage: HTMLElement;
    footerHint: HTMLElement;
    settingsBtn: HTMLButtonElement;
    cancelBtn: HTMLButtonElement;
  } | null = null;

  function stopTimer(): void {
    if (timerId != null && dialogWinRef && isWindowAlive(dialogWinRef)) {
      try {
        dialogWinRef.clearInterval(timerId);
      } catch {
        // ignore
      }
    }
    timerId = null;
  }

  function applyStateToDom(): void {
    if (!els) return;
    els.stage.textContent = latestState.stage;
    els.detail.textContent = latestState.detail || "";

    if (latestState.indeterminate) {
      els.track.classList.add("is-indeterminate");
      els.fill.style.width = "";
    } else {
      els.track.classList.remove("is-indeterminate");
      const pct = Math.max(0, Math.min(100, latestState.percent ?? 0));
      els.fill.style.width = `${pct}%`;
    }
  }

  function applyErrorToDom(
    title: string,
    message: string,
    showSettingsButton?: boolean,
  ): void {
    if (!els) return;
    showingError = true;
    stopTimer();
    els.working.classList.add("is-hidden");
    els.errorBox.classList.add("is-visible");
    els.errorTitle.textContent = title;
    els.errorMessage.textContent = message;
    els.footerHint.textContent = `Stopped after ${formatElapsed(Date.now() - startedAt)}`;
    els.cancelBtn.textContent = "Close";
    els.settingsBtn.classList.toggle("is-hidden", !showSettingsButton);

    try {
      dialogWinRef?.resizeTo?.(520, 320);
    } catch {
      // ignore
    }
  }

  const opened = openChromeDialog(parentWin, {
    url: "chrome://autotag/content/ui/progress.xhtml",
    name: `autotag-progress-${startedAt}`,
    width: 490,
    height: 245,
    resizable: true,
    onInit(dialogWin: Window) {
      dialogWinRef = dialogWin;
      const doc = dialogWin.document;

      const byId = <T extends HTMLElement>(id: string): T =>
        doc.getElementById(id) as T;

      els = {
        subtitle: byId("at-progress-subtitle"),
        badge: byId("at-progress-badge"),
        working: byId("at-progress-working"),
        stage: byId("at-progress-stage"),
        timer: byId("at-progress-timer"),
        detail: byId("at-progress-detail"),
        track: byId("at-progress-track"),
        fill: byId("at-progress-fill"),
        errorBox: byId("at-error-box"),
        errorTitle: byId("at-error-title"),
        errorMessage: byId("at-error-message"),
        footerHint: byId("at-progress-footer-hint"),
        settingsBtn: byId<HTMLButtonElement>("at-progress-settings-btn"),
        cancelBtn: byId<HTMLButtonElement>("at-progress-cancel-btn"),
      };

      els.subtitle.textContent = `${options.itemCount} paper${options.itemCount === 1 ? "" : "s"} selected`;
      els.badge.textContent = `${options.providerLabel} · ${options.model}`;
      els.timer.textContent = formatElapsed(Date.now() - startedAt);

      els.cancelBtn.addEventListener("click", () => {
        if (!showingError) {
          cancelled = true;
        }
        stopTimer();
        dialogWin.close();
      });

      els.settingsBtn.addEventListener("click", () => {
        stopTimer();
        dialogWin.close();
        openSettingsDialog(parentWin);
      });

      dialogWin.addEventListener("keydown", (e: KeyboardEvent) => {
        if (e.key === "Escape") {
          e.preventDefault();
          if (!showingError) {
            cancelled = true;
          }
          stopTimer();
          dialogWin.close();
        }
      });

      if (completedNormally) {
        dialogWin.close();
        return;
      }

      if (pendingError) {
        applyErrorToDom(
          pendingError.title,
          pendingError.message,
          pendingError.showSettingsButton,
        );
        return;
      }

      applyStateToDom();
      timerId = dialogWin.setInterval(() => {
        if (els && !showingError) {
          els.timer.textContent = formatElapsed(Date.now() - startedAt);
        }
      }, 500);
    },
    onUnload() {
      stopTimer();
      if (!completedNormally && !showingError) {
        cancelled = true;
      }
      els = null;
      dialogWinRef = null;
    },
  });

  if (!opened) {
    return createFallbackProgressWindow(
      options.providerLabel,
      options.model,
      options.itemCount,
      startedAt,
    );
  }

  return {
    update(state: ProgressUpdate) {
      latestState = state;
      if (els && !showingError) {
        applyStateToDom();
      }
    },
    showError(
      title: string,
      message: string,
      errOptions?: { showSettingsButton?: boolean },
    ) {
      pendingError = {
        title,
        message,
        showSettingsButton: errOptions?.showSettingsButton,
      };
      if (els) {
        applyErrorToDom(title, message, errOptions?.showSettingsButton);
      }
    },
    isCancelled() {
      return cancelled;
    },
    getElapsedMs() {
      return Date.now() - startedAt;
    },
    close() {
      completedNormally = true;
      stopTimer();
      if (dialogWinRef && isWindowAlive(dialogWinRef)) {
        try {
          dialogWinRef.close();
        } catch {
          // ignore
        }
      } else if (opened && isWindowAlive(opened)) {
        try {
          opened.close();
        } catch {
          // ignore
        }
      }
    },
  };
}
