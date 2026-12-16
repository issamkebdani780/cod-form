// Google sends the merchant back here after "Sign in with Google" (in a popup
// opened by the Google Sheets page). The signed state says which shop it is.
import {
  connectFromCode,
  popupPage,
  readState,
  SheetsError,
} from "../models/googleSheets.server";

export const loader = async ({ request }) => {
  const url = new URL(request.url);
  const state = readState(url.searchParams.get("state"), "connect");
  if (!state) {
    return popupPage({
      ok: false,
      message: "This sign-in link has expired. Close this window, reload the Google Sheets page and try again.",
    });
  }
  const error = url.searchParams.get("error");
  if (error) {
    return popupPage({
      ok: false,
      message:
        error === "access_denied"
          ? "Google access was not given. Close this window to go back."
          : `Google sign-in failed (${error}). Close this window and try again.`,
    });
  }
  try {
    const { email } = await connectFromCode(state.shop, url.searchParams.get("code"));
    return popupPage({
      ok: true,
      message: `Connected${email ? ` as ${email}` : ""}. You can close this window.`,
    });
  } catch (err) {
    if (!(err instanceof SheetsError)) console.error("Google sign-in failed:", err);
    return popupPage({
      ok: false,
      message: err instanceof SheetsError ? err.message : "Google sign-in failed. Try again.",
    });
  }
};
