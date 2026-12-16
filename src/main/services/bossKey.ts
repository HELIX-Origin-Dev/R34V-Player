/**
 * Boss key — a hotkey that instantly hides the app behind a neutral screen.
 *
 * The main process owns the hotkey (Electron's `globalShortcut` is the only
 * way to catch a key while the app is unfocused); the renderer owns what
 * "hidden" looks like (the BossScreen overlay, Phase 3). This service is
 * deliberately ignorant of both windows and rendering: it is given a
 * registrar and a trigger callback, so the rules — register once when
 * enabled, unregister on disable/dispose, never leak registrations — are
 * testable without Electron.
 *
 * The accelerator is fixed (`Ctrl+Shift+B` on Windows/Linux,
 * `Cmd+Shift+B` on macOS via `CommandOrControl`): the previous build
 * shipped exactly this combo, and a customisable accelerator is settings
 * surface with no proven need yet.
 */
export interface HotkeyRegistrar {
  register(accelerator: string, callback: () => void): boolean;
  unregister(accelerator: string): void;
}

export const BOSS_KEY_ACCELERATOR = 'CommandOrControl+Shift+B';

export class BossKeyService {
  private readonly registrar: HotkeyRegistrar;
  private readonly onTrigger: () => void;
  private registered = false;

  constructor(registrar: HotkeyRegistrar, onTrigger: () => void) {
    this.registrar = registrar;
    this.onTrigger = onTrigger;
  }

  /**
   * Apply the enabled flag (from settings). Idempotent: enabling twice
   * registers once. Returns false when the accelerator is already taken
   * by another application.
   */
  apply(enabled: boolean): boolean {
    if (enabled) {
      if (this.registered) return true;
      const ok = this.registrar.register(BOSS_KEY_ACCELERATOR, this.onTrigger);
      this.registered = ok;
      return ok;
    }
    if (this.registered) {
      this.registrar.unregister(BOSS_KEY_ACCELERATOR);
      this.registered = false;
    }
    return true;
  }

  /** Whether the hotkey is currently held. */
  isRegistered(): boolean {
    return this.registered;
  }

  /** Release everything — called on quit. */
  dispose(): void {
    if (this.registered) {
      this.registrar.unregister(BOSS_KEY_ACCELERATOR);
      this.registered = false;
    }
  }
}
