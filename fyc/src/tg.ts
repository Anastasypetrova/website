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
};

export const webApp: WebApp | null = (window as any).Telegram?.WebApp?.initData !== undefined ? (window as any).Telegram.WebApp : null;

export function initTelegram() {
  webApp?.ready();
  webApp?.expand();
}

export const initData = () => webApp?.initData || '';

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
