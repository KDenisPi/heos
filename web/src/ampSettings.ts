// The amp's own settings page (https://<ip>/settings/) and how to open it.

/** Denon's account page (sign-in, password). Independent of the amp's own HEOS sign-in. */
export const HEOS_LOGIN_URL = "https://www.denon.com/en-us/login?rurl=1";

export function ampSettingsUrl(ip: string): string {
  return `https://${ip}/settings/`;
}

/**
 * Android intent that opens an https URL in the default browser. An installed
 * PWA would otherwise open other sites in an in-app tab.
 */
export function androidIntentUrl(url: string): string {
  const u = new URL(url);
  const fallback = encodeURIComponent(url);
  return `intent://${u.host}${u.pathname}${u.search}#Intent;scheme=${u.protocol.replace(":", "")};action=android.intent.action.VIEW;S.browser_fallback_url=${fallback};end`;
}

function isAndroid(): boolean {
  return /Android/i.test(navigator.userAgent);
}

function isInstalledApp(): boolean {
  return window.matchMedia?.("(display-mode: standalone)").matches || window.matchMedia?.("(display-mode: fullscreen)").matches;
}

/** Open the URL in the default browser: a new tab, or on an installed Android app via an intent. */
export function openInDefaultBrowser(url: string): void {
  if (isAndroid() && isInstalledApp()) {
    window.location.href = androidIntentUrl(url);
    return;
  }
  window.open(url, "_blank", "noopener,noreferrer");
}

/** Copy text; also works on plain http, where navigator.clipboard is missing. */
export async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // fall through to the old way
  }
  const area = document.createElement("textarea");
  area.value = text;
  area.setAttribute("readonly", "");
  area.style.position = "fixed";
  area.style.opacity = "0";
  document.body.appendChild(area);
  area.select();
  let ok = false;
  try {
    ok = document.execCommand("copy");
  } catch {
    ok = false;
  }
  document.body.removeChild(area);
  return ok;
}
