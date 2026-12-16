// The look of the Google popups (sign-in result, file picker): plain HTML
// pages outside the Shopify admin, styled like the app's admin pages.

export const POPUP_CSS = `
*{box-sizing:border-box}
html,body{height:100%}
body{margin:0;font-family:Inter,-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,"Helvetica Neue",sans-serif;color:#202223;background:#f1f2f4;-webkit-font-smoothing:antialiased;display:flex;align-items:center;justify-content:center;padding:24px}
.card{width:100%;max-width:420px;background:#fff;border:1px solid #e3e3e3;border-radius:16px;box-shadow:0 1px 0 rgba(0,0,0,.04),0 12px 32px rgba(15,23,42,.08);padding:28px 24px 20px;text-align:center}
.brand{display:flex;align-items:center;justify-content:center;gap:8px;font-size:13px;font-weight:600;color:#616161;margin-bottom:22px}
.brand svg{width:20px;height:20px}
.icon{width:56px;height:56px;margin:0 auto 14px;border-radius:16px;display:flex;align-items:center;justify-content:center;background:#e6f4ea;color:#137333}
.icon svg{width:28px;height:28px}
[data-state=error] .icon{background:#fdecea;color:#c5221f}
[data-state=loading] .icon{background:#f1f1f1;color:#4a4a4a}
h1{font-size:18px;line-height:24px;font-weight:650;margin:0 0 6px}
p{font-size:14px;line-height:20px;color:#616161;margin:0}
.actions{display:flex;flex-direction:column;gap:8px;margin-top:20px}
.btn{appearance:none;border:1px solid #303030;background:#303030;color:#fff;font:inherit;font-size:14px;font-weight:600;min-height:40px;padding:9px 16px;border-radius:10px;cursor:pointer}
.btn:hover{background:#1a1a1a}
.btn--ghost{background:#fff;color:#303030;border-color:#d4d4d4}
.btn--ghost:hover{background:#f1f1f1}
.btn[hidden]{display:none}
.foot{display:flex;align-items:center;justify-content:center;gap:6px;margin-top:20px;padding-top:14px;border-top:1px solid #ebebeb;font-size:12px;color:#8a8a8a}
.foot svg{width:14px;height:14px;flex-shrink:0}
.spinner{width:26px;height:26px;border-radius:50%;border:3px solid #d4d4d4;border-top-color:#303030;animation:spin .8s linear infinite}
@keyframes spin{to{transform:rotate(360deg)}}
@media (prefers-reduced-motion:reduce){.spinner{animation-duration:2s}}
`;

const svg = (body, attrs = 'fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"') =>
  `<svg viewBox="0 0 24 24" ${attrs} aria-hidden="true">${body}</svg>`;

export const POPUP_ICONS = {
  sheet: `<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="#0F9D58" d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path fill="#87CEAC" d="M14 2v6h6z"/><path fill="#F1F1F1" d="M7 11h10v7H7zm1.2 1.2v1.7h3.2v-1.7zm4.4 0v1.7h3.2v-1.7zm-4.4 2.9v1.7h3.2v-1.7zm4.4 0v1.7h3.2v-1.7z"/></svg>`,
  check: svg('<path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/>'),
  alert: svg('<circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/>'),
  lock: svg('<rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>'),
  spinner: '<span class="spinner" role="status" aria-label="Loading"></span>',
};

const escapeHtml = (s) =>
  String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

/**
 * A popup page: a centered card with the app's mark, an icon, a title, a
 * line of text and buttons (raw HTML), then the page's script.
 *   state: "loading" | "ok" | "error" (the icon's colour)
 */
export function popupHtml({ pageTitle, state, icon, title, message, actions = "", script = "", tail = "" }) {
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escapeHtml(pageTitle)}</title>
<link rel="stylesheet" href="https://cdn.shopify.com/static/fonts/inter/v4/styles.css">
<style>${POPUP_CSS}</style></head>
<body><main class="card" id="card" data-state="${escapeHtml(state)}">
<div class="brand">${POPUP_ICONS.sheet}<span>CODTrack · Google Sheets</span></div>
<div class="icon" id="icon">${POPUP_ICONS[icon] || ""}</div>
<h1 id="title">${escapeHtml(title)}</h1>
<p id="msg">${escapeHtml(message)}</p>
<div class="actions">${actions}</div>
<div class="foot">${POPUP_ICONS.lock}<span>CODTrack only opens the spreadsheets it creates or you pick.</span></div>
</main>
${script}
${tail}
</body></html>`;
}
