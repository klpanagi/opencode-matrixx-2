// Desktop SPA: disable SSR. The Tauri webview loads the static shell, which
// also avoids SSR-only globals (window, localStorage).
export const ssr = false;
