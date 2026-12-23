import { createHash, timingSafeEqual } from "node:crypto";
import { createClient } from "@supabase/supabase-js";

// Valeurs publiques, déjà visibles dans index.html.
export const SUPABASE_URL = process.env.SUPABASE_URL || "https://xswrejpkgqcffdizrvut.supabase.co";
export const SUPABASE_PUBLIC_KEY = process.env.SUPABASE_PUBLIC_KEY || "sb_publishable_ttAdLhtxOSDna58bSYJp7g_GlamHlNm";

/** Erreur dont le message peut être montré à l'utilisateur. */
export class UserError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

/** Variable Vercel, sans les espaces ou guillemets collés par erreur. */
export const env = name => (process.env[name] || "").trim().replace(/^["']|["']$/g, "");

const WRONG_PROJECT = `SUPABASE_SECRET_KEY vient d'un autre projet Supabase. Prenez la clé secrète du projet ${new URL(SUPABASE_URL).hostname.split(".")[0]}.`;

/** Une clé publique lit les cartes mais pas les abonnés : on la reconnaît pour le dire clairement. */
function keyProblem(key) {
  if (!key) return "SUPABASE_SECRET_KEY manque dans Vercel.";
  if (/[^\x21-\x7e]/.test(key)) return "SUPABASE_SECRET_KEY est incomplète : elle a été copiée cachée (avec des points). Utilisez le bouton Copier de Supabase.";
  if (key.startsWith("sb_publishable_")) return "SUPABASE_SECRET_KEY contient la clé publique. Mettez la clé secrète, qui commence par sb_secret_.";
  if (key.startsWith("sb_secret_")) return "";
  try {
    const { role, ref } = JSON.parse(Buffer.from(key.split(".")[1], "base64url"));
    if (ref && SUPABASE_URL.endsWith(".supabase.co") && !SUPABASE_URL.includes(ref)) return WRONG_PROJECT;
    return role === "service_role" ? "" : "SUPABASE_SECRET_KEY contient la clé publique (anon). Mettez la clé secrète, qui commence par sb_secret_.";
  } catch { return "SUPABASE_SECRET_KEY n'est pas une clé Supabase. Mettez la clé qui commence par sb_secret_."; }
}

/** Traduit les erreurs Supabase connues en message utile. */
export function explain(e) {
  const text = String(e?.message || "");
  if (e?.code === "42P01" || e?.code === "PGRST205") return new UserError(503, "Les tables Pro manquent : lancez supabase.sql dans Supabase.");
  if (e?.code === "42501") return new UserError(503, "Supabase refuse l'accès aux tables Pro : vérifiez SUPABASE_SECRET_KEY dans Vercel, puis relancez supabase.sql.");
  if (/invalid api key|unregistered api key/i.test(text)) return new UserError(503, WRONG_PROJECT);
  return null;
}

let client;
export function db() {
  const key = env("SUPABASE_SECRET_KEY"), problem = keyProblem(key);
  if (problem) throw new UserError(503, problem);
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
      const known = e instanceof UserError ? e : explain(e);
      res.status(known?.status || 500).json({ error: known?.message || "Erreur du serveur. Réessayez dans un instant." });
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
