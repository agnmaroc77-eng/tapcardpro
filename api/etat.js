// GET /api/etat : dit ce qui manque dans la configuration, sans jamais montrer une clé ni un email.
import { createECDH } from "node:crypto";
import { db, env, explain, UserError } from "./_lib/server.js";

const checks = {
  "Clé Supabase et tables": async () => {
    for (const t of ["cards", "card_access", "subscribers", "campaigns", "card_stats"]) {
      const { error } = await db().from(t).select("*").limit(1);
      if (error) throw error;
    }
  },
  "Email administrateur (ADMIN_EMAILS)": () => {
    const v = env("ADMIN_EMAILS");
    if (!v) throw new UserError(503, "manque dans Vercel.");
    if (!v.split(",").every(e => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e.trim()))) throw new UserError(503, "n'est pas un email valide. Écrivez seulement l'email, sans guillemets.");
  },
  "Clés de notification (VAPID)": () => {
    const pub = env("VAPID_PUBLIC_KEY"), priv = env("VAPID_PRIVATE_KEY"), subject = env("VAPID_SUBJECT");
    if (!pub || !priv || !subject) throw new UserError(503, "VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY ou VAPID_SUBJECT manque dans Vercel.");
    if (!/^mailto:[^\s@]+@[^\s@]+\.[^\s@]+$/.test(subject)) throw new UserError(503, "VAPID_SUBJECT doit être « mailto: » suivi de votre email, sans espace.");
    const e = createECDH("prime256v1");
    let same = false;
    try { e.setPrivateKey(Buffer.from(priv, "base64url")); same = e.getPublicKey("base64url") === pub; } catch { /* clé illisible */ }
    if (!same) throw new UserError(503, "les clés publique et privée ne vont pas ensemble. Recopiez les deux.");
  }
};

export default async function etat(req, res) {
  const lines = [];
  for (const [name, check] of Object.entries(checks)) {
    try { await check(); lines.push(`OK        ${name}`); }
    catch (e) {
      const known = e instanceof UserError ? e : explain(e);
      if (!known) console.error(e);
      lines.push(`PROBLÈME  ${name} : ${known?.message || `erreur inconnue (code ${e?.code || e?.name || "?"}).`}`);
    }
  }
  const ok = lines.every(l => l.startsWith("OK"));
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Content-Type", "text/plain; charset=utf-8");
  res.status(200).send(`TAPCARD - contrôle de l'offre Pro\n\n${lines.join("\n")}\n\n${ok ? "Tout est prêt." : "Après une correction dans Vercel, cliquez sur Redeploy puis rechargez cette page."}\n`);
}
