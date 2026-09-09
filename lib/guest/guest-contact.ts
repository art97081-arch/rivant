import "server-only";

import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

const TELEGRAM_HANDLE_PATTERN = /^@[A-Za-z][A-Za-z0-9_]{4,31}$/u;

function encryptionKey() {
  const key = Buffer.from(process.env.GUEST_CONTACT_ENCRYPTION_KEY?.trim() ?? "", "base64");
  if (key.byteLength !== 32) throw new Error("GUEST_CONTACT_ENCRYPTION_KEY must be a base64-encoded 32-byte key.");
  return key;
}

export function normalizeTelegramHandle(value: string) {
  const trimmed = value.trim();
  const withPrefix = trimmed.startsWith("@") ? trimmed : `@${trimmed}`;
  return withPrefix.toLowerCase();
}

export function isValidTelegramHandle(value: string) {
  return TELEGRAM_HANDLE_PATTERN.test(normalizeTelegramHandle(value));
}

export function maskTelegramHandle(value: string) {
  const normalized = normalizeTelegramHandle(value);
  const name = normalized.slice(1);
  if (name.length <= 5) return `@${name.slice(0, 1)}***${name.slice(-1)}`;
  return `@${name.slice(0, 2)}***${name.slice(-2)}`;
}

export function encryptTelegramHandle(value: string) {
  const normalized = normalizeTelegramHandle(value);
  if (!TELEGRAM_HANDLE_PATTERN.test(normalized)) throw new Error("Telegram handle is invalid.");
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", encryptionKey(), iv);
  const ciphertext = Buffer.concat([cipher.update(normalized, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `v1.${iv.toString("base64url")}.${ciphertext.toString("base64url")}.${tag.toString("base64url")}`;
}

export function decryptTelegramHandle(value: string) {
  const parts = value.split(".");
  if (parts.length !== 4 || parts[0] !== "v1") throw new Error("Encrypted Telegram contact is invalid.");
  const iv = Buffer.from(parts[1]!, "base64url");
  const ciphertext = Buffer.from(parts[2]!, "base64url");
  const tag = Buffer.from(parts[3]!, "base64url");
  if (iv.byteLength !== 12 || tag.byteLength !== 16 || ciphertext.byteLength === 0 || ciphertext.byteLength > 64) {
    throw new Error("Encrypted Telegram contact is invalid.");
  }
  const decipher = createDecipheriv("aes-256-gcm", encryptionKey(), iv);
  decipher.setAuthTag(tag);
  const plaintext = Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString("utf8");
  if (!TELEGRAM_HANDLE_PATTERN.test(plaintext)) throw new Error("Decrypted Telegram contact is invalid.");
  return plaintext;
}
