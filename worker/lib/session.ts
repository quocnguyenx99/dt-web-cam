const COOKIE_NAME = "sid";
export const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
export { COOKIE_NAME };

const enc = new TextEncoder();

function toBase64Url(buf: ArrayBuffer): string {
  return btoa(String.fromCharCode(...new Uint8Array(buf)))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

async function hmac(secret: string, message: string): Promise<string> {
  const key = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return toBase64Url(await crypto.subtle.sign("HMAC", key, enc.encode(message)));
}

async function sha256(value: string): Promise<ArrayBuffer> {
  return crypto.subtle.digest("SHA-256", enc.encode(value));
}

/** So sánh mật khẩu thời gian hằng (băm trước để 2 bên cùng độ dài). */
export async function passwordMatches(input: string, expected: string): Promise<boolean> {
  const [a, b] = await Promise.all([sha256(input), sha256(expected)]);
  return crypto.subtle.timingSafeEqual(a, b);
}

/** Chữ ký gồm cả mật khẩu → đổi ADMIN_PASSWORD thì mọi phiên cũ hết hiệu lực. */
function signingMessage(exp: number, env: Env): string {
  return `v1:${exp}:${env.ADMIN_PASSWORD}`;
}

export async function createSessionToken(env: Env, now = Date.now()): Promise<string> {
  const exp = now + SESSION_TTL_MS;
  return `${exp}.${await hmac(env.SESSION_SECRET, signingMessage(exp, env))}`;
}

export async function verifySessionToken(env: Env, token: string | undefined, now = Date.now()): Promise<boolean> {
  if (!token) return false;
  const [expRaw, sig] = token.split(".");
  const exp = Number(expRaw);
  if (!sig || !Number.isFinite(exp) || exp < now) return false;
  const expected = await hmac(env.SESSION_SECRET, signingMessage(exp, env));
  const [a, b] = await Promise.all([sha256(sig), sha256(expected)]);
  return crypto.subtle.timingSafeEqual(a, b);
}
