import { createHash, timingSafeEqual } from "node:crypto";
import { createClient } from "@supabase/supabase-js";

// Valeurs publiques, déjà visibles dans index.html.
export const SUPABASE_URL = process.env.SUPABASE_URL || "https://xswrejpkgqcffdizrvut.supabase.co";
export const SUPABASE_PUBLIC_KEY = process.env.SUPABASE_PUBLIC_KEY || "sb_publishable_ttAdLhtxOSDna58bSYJp7g_GlamHlNm";

/** Erreur dont le message peut être montré à l'utilisateur. */
export class UserError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

let client;
export function db() {
  const key = process.env.SUPABASE_SECRET_KEY;
  if (!key) throw new UserError(503, "Offre Pro pas encore configurée (SUPABASE_SECRET_KEY manque dans Vercel).");
  return client ??= createClient(SUPABASE_URL, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

export function must({ data, error }) {
  if (error) throw error;
  return data;
}

export function handler(methods) {
  return async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    try {
      const fn = methods[req.method];
      if (!fn) throw new UserError(405, "Méthode non autorisée.");
      const body = req.body && typeof req.body === "object" ? req.body : {};
      res.status(200).json((await fn(body, req)) ?? { ok: true });
    } catch (e) {
      if (!(e instanceof UserError)) console.error(e);
      res.status(e.status && e instanceof UserError ? e.status : 500)
        .json({ error: e instanceof UserError ? e.message : "Erreur du serveur. Réessayez dans un instant." });
    }
  };
}

export const text = (v, max) => (typeof v === "string" ? v.trim().slice(0, max) : "");
export const sha256 = v => createHash("sha256").update(v).digest("hex");
export const sameHash = (a, b) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

export async function getCard(slug) {
  const card = slug && must(await db().from("cards").select("*").eq("slug", slug).maybeSingle());
  if (!card) throw new UserError(404, "Carte introuvable.");
  return card;
}

export function siteOrigin(req) {
  const host = req.headers["x-forwarded-host"] || req.headers.host;
  const proto = req.headers["x-forwarded-proto"] || (/^localhost|^127\./.test(host) ? "http" : "https");
  return `${proto}://${host}`;
}
