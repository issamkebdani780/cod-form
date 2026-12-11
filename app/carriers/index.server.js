// Carrier provider registry & adapter abstraction.
// All Ecotrack white-label carriers share the "ecotrack" provider today.
// Phase 2 providers (yalidine, zr_express, maystro, noest) plug into PROVIDERS
// here while exposing the same normalized client contract.
import {
  CarrierError,
  KNOWN_CARRIERS as ECOTRACK_CARRIERS,
  createEcotrackClient,
  normalizeBaseUrl,
} from "./ecotrack.server";

export const PROVIDERS = {
  ecotrack: {
    id: "ecotrack",
    label: "Ecotrack platform",
    presets: ECOTRACK_CARRIERS,
    createClient: ({ baseUrl, token, ...rest }) =>
      createEcotrackClient({ baseUrl, token, ...rest }),
  },
};

export function listCarrierPresets() {
  return ECOTRACK_CARRIERS.map((carrier) => ({
    ...carrier,
    provider: "ecotrack",
  }));
}

export function findCarrierPreset(id) {
  return listCarrierPresets().find((c) => c.id === id) || null;
}

/** @param {{ provider?: string, baseUrl: string, token: string, [key: string]: any }} options */
export function createCarrierClient({ provider = "ecotrack", baseUrl, token, ...rest }) {
  const entry = PROVIDERS[provider] || PROVIDERS.ecotrack;
  return entry.createClient({ baseUrl, token, ...rest });
}

export { CarrierError, normalizeBaseUrl };
