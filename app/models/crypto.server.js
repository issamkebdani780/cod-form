// Encrypts secrets (the delivery company token) before they are stored.
// AES-256-GCM: the stored text holds a random IV, an authentication tag and the data.
//
// The key comes from CARRIER_ENCRYPTION_KEY (64 hex characters) when it is set.
// Otherwise it is derived from SHOPIFY_API_SECRET. Generate your own key with:
//   node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
} from "node:crypto";

function encryptionKey() {
  const configured = process.env.CARRIER_ENCRYPTION_KEY;
  if (configured && /^[0-9a-f]{64}$/i.test(configured)) {
    return Buffer.from(configured, "hex");
  }
  const secret = process.env.SHOPIFY_API_SECRET;
  if (!secret) {
    throw new Error("Set CARRIER_ENCRYPTION_KEY (64 hex characters).");
  }
  return createHash("sha256").update(`cod-form:carrier-token:${secret}`).digest();
}

export function encryptSecret(plain) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", encryptionKey(), iv);
  const data = Buffer.concat([
    cipher.update(String(plain), "utf8"),
    cipher.final(),
  ]);
  return Buffer.concat([iv, cipher.getAuthTag(), data]).toString("base64");
}

export function decryptSecret(packed) {
  const raw = Buffer.from(String(packed || ""), "base64");
  if (raw.length < 29) {
    throw new Error("Invalid encrypted secret.");
  }
  const decipher = createDecipheriv(
    "aes-256-gcm",
    encryptionKey(),
    raw.subarray(0, 12),
  );
  decipher.setAuthTag(raw.subarray(12, 28));
  return Buffer.concat([
    decipher.update(raw.subarray(28)),
    decipher.final(),
  ]).toString("utf8");
}