/* Thin wrapper over window.Telegram.WebApp, so the app also opens in a normal browser for development. */

type WebApp = {
  initData: string;
  colorScheme: 'light' | 'dark';
  ready(): void;
  expand(): void;
  setHeaderColor?(c: string): void;
  setBackgroundColor?(c: string): void;
  openTelegramLink(url: string): void;
  openLink(url: string): void;
  showConfirm?(msg: string, cb: (ok: boolean) => void): void;
  HapticFeedback?: { impactOccurred(s: string): void; notificationOccurred(s: string): void };
  BackButton?: { show(): void; hide(): void; onClick(cb: () => void): void; offClick(cb: () => void): void };
  isVersionAtLeast?(v: string): boolean;
  disableVerticalSwipes?(): void;
  enableClosingConfirmation?(): void;
  disableClosingConfirmation?(): void;
  requestWriteAccess?(cb: (ok: boolean) => void): void;
  addToHomeScreen?(): void;
  checkHomeScreenStatus?(cb: (status: 'unsupported' | 'unknown' | 'added' | 'missed') => void): void;
  onEvent?(name: string, cb: () => void): void;
  offEvent?(name: string, cb: () => void): void;
};

export const webApp: WebApp | null = (window as any).Telegram?.WebApp?.initData !== undefined ? (window as any).Telegram.WebApp : null;

export function initTelegram() {
  webApp?.ready();
  webApp?.expand();
  // a downward swipe while scrolling must not fold the app
  try { if (webApp?.isVersionAtLeast?.('7.7')) webApp.disableVerticalSwipes?.(); } catch { /* older Telegram */ }
}

/** Ask before closing while something is playing, so a stray tap does not stop a podcast. */
export function guardClose(on: boolean) {
  try { on ? webApp?.enableClosingConfirmation?.() : webApp?.disableClosingConfirmation?.(); } catch { /* older Telegram */ }
}

/** Small memory of where the person was, so leaving for Telegram and coming back lands in the same place. */
export function remember<T>(key: string, value: T) {
  try { localStorage.setItem('komnata-' + key, JSON.stringify({ v: value, at: Date.now() })); } catch { /* storage full or blocked */ }
}
export function recall<T>(key: string, maxAgeMin = 180): T | null {
  try {
    const r = JSON.parse(localStorage.getItem('komnata-' + key) || 'null');
    return r && Date.now() - r.at < maxAgeMin * 60000 ? (r.v as T) : null;
  } catch {
    return null;
  }
}

export const initData = () => webApp?.initData || '';

/** Lets the bot message the user (for answers). Telegram asks once; returns false outside Telegram or on «no». */
export function askWriteAccess(): Promise<boolean> {
  try {
    if (!webApp?.requestWriteAccess || !webApp.isVersionAtLeast?.('6.9')) return Promise.resolve(false);
    return new Promise((res) => webApp!.requestWriteAccess!((ok) => res(!!ok)));
  } catch {
    return Promise.resolve(false);
  }
}

/** Open a t.me link inside Telegram, other links in the browser. */
export function openLink(url: string) {
  if (webApp && /^https:\/\/t\.me\//.test(url)) webApp.openTelegramLink(url);
  else if (webApp) webApp.openLink(url);
  else window.open(url, '_blank');
}

export function haptic(kind: 'light' | 'success' = 'light') {
  try {
    if (kind === 'success') webApp?.HapticFeedback?.notificationOccurred('success');
    else webApp?.HapticFeedback?.impactOccurred('light');
  } catch {
    /* older Telegram */
  }
}

export function setChrome(bg: string) {
  try {
    webApp?.setHeaderColor?.(bg);
    webApp?.setBackgroundColor?.(bg);
  } catch {
    /* older Telegram */
  }
}

export function confirm(msg: string): Promise<boolean> {
  if (webApp?.showConfirm && webApp.isVersionAtLeast?.('6.2')) return new Promise((res) => webApp!.showConfirm!(msg, res));
  return Promise.resolve(window.confirm(msg));
}

/** Whether a home screen shortcut can be offered: true when supported and not added yet. Never hangs. */
export function canAddToHome(): Promise<boolean> {
  try {
    if (!webApp?.addToHomeScreen || !webApp.isVersionAtLeast?.('8.0')) return Promise.resolve(false);
    if (!webApp.checkHomeScreenStatus) return Promise.resolve(true);
    return new Promise((res) => {
      const t = setTimeout(() => res(true), 1500);
      webApp!.checkHomeScreenStatus!((st) => { clearTimeout(t); res(st !== 'added' && st !== 'unsupported'); });
    });
  } catch { return Promise.resolve(false); }
}

/** Telegram's own "add to home screen" dialog; calls back once the icon is added. */
export function addToHome(onAdded: () => void) {
  try {
    const done = () => { webApp?.offEvent?.('homeScreenAdded', done); onAdded(); };
    webApp?.onEvent?.('homeScreenAdded', done);
    webApp?.addToHomeScreen?.();
  } catch { /* older Telegram */ }
}
