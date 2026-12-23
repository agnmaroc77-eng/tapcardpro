// POST /api/admin : crée le lien d'accès d'un client à son espace Pro. Réservé aux ADMIN_EMAILS.
import { randomBytes } from "node:crypto";
import { handler, db, text, must, getCard, sha256, env, explain, UserError } from "./_lib/server.js";
import { isPro } from "../shared.js";

export default handler({
  POST: async (body, req) => {
    const admins = env("ADMIN_EMAILS").toLowerCase().split(",").map(s => s.trim()).filter(Boolean);
    if (!admins.length) throw new UserError(503, "ADMIN_EMAILS manque dans Vercel.");
    const token = (req.headers.authorization || "").replace(/^Bearer /, "");
    const { data, error } = token ? await db().auth.getUser(token) : { error: true };
    if (error && explain(error)) throw explain(error); // Mauvaise clé Supabase, pas un problème d'email.
    if (error || !admins.includes((data.user?.email || "").toLowerCase())) {
      throw new UserError(403, "Accès réservé à l'administrateur (vérifiez ADMIN_EMAILS dans Vercel).");
    }

    const card = await getCard(text(body.slug, 200));
    if (!isPro(card)) throw new UserError(400, "Activez l'offre Pro et enregistrez la carte d'abord.");
    const key = randomBytes(24).toString("base64url");
    must(await db().from("card_access").upsert(
      { card_slug: card.slug, key_hash: sha256(key), created_at: new Date().toISOString() }, { onConflict: "card_slug" }));
    return { key };
  }
});
