// Opens a PDF served by the app (shipping labels) in a new tab.
//
// The app runs inside Shopify admin and is authenticated with a session token
// that App Bridge adds to fetch() calls. A plain link opened in a new tab has
// no token, so the server cannot tell which shop asks and the tab stays blank.
// So the PDF is fetched here, then shown from a blob: URL.
/**
 * @param {string} url
 * @param {{ onError?: (message: string) => void, onDone?: (warnings: string) => void }} [options]
 */
export async function openPdf(url, { onError, onDone } = {}) {
  // opened right away, during the click: a tab opened after the download
  // would be stopped by the popup blocker
  const tab = window.open("", "_blank");
  if (tab) {
    tab.document.title = "Loading label…";
    tab.document.body.textContent = "Loading label…";
  }

  try {
    const response = await fetch(url, { headers: { Accept: "application/pdf" } });
    const type = response.headers.get("content-type") || "";
    if (!response.ok || !type.includes("pdf")) {
      const text = await response.text().catch(() => "");
      tab?.close();
      onError?.(text.slice(0, 300) || `Could not load the label (HTTP ${response.status}).`);
      return;
    }

    const warnings = decodeURIComponent(response.headers.get("x-label-errors") || "");
    const blobUrl = URL.createObjectURL(await response.blob());
    if (tab) {
      tab.location.href = blobUrl;
    } else {
      // popups blocked: download the file instead
      const link = document.createElement("a");
      link.href = blobUrl;
      link.download = "label.pdf";
      document.body.appendChild(link);
      link.click();
      link.remove();
    }
    setTimeout(() => URL.revokeObjectURL(blobUrl), 5 * 60 * 1000);
    onDone?.(warnings);
  } catch (error) {
    tab?.close();
    onError?.(error?.message || "Could not load the label.");
  }
}
