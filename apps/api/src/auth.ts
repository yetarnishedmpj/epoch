import { createHmac, timingSafeEqual } from "node:crypto";

export function signPlayerToken(playerId: string, secret: string): string {
  const payload = Buffer.from(JSON.stringify({ playerId }), "utf8").toString(
    "base64url",
  );
  const sig = createHmac("sha256", secret).update(payload).digest("base64url");
  return `${payload}.${sig}`;
}

export function verifyPlayerToken(
  token: string,
  secret: string,
): string | undefined {
  const parts = token.split(".");
  if (parts.length !== 2) return undefined;
  const [payload, providedSig] = parts;
  if (!payload || !providedSig) return undefined;
  const expectedSig = createHmac("sha256", secret)
    .update(payload)
    .digest("base64url");
  const a = Buffer.from(providedSig, "utf8");
  const b = Buffer.from(expectedSig, "utf8");
  if (a.length !== b.length || !timingSafeEqual(a, b)) return undefined;
  try {
    const parsed = JSON.parse(
      Buffer.from(payload, "base64url").toString("utf8"),
    ) as { playerId?: unknown };
    return typeof parsed.playerId === "string" && parsed.playerId.trim()
      ? parsed.playerId
      : undefined;
  } catch {
    return undefined;
  }
}
