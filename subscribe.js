// Inscription d'un visiteur aux offres d'une carte Pro.
import { handler, db, text, must, getCard, UserError } from "./_lib/server.js";
import { isPro, normalizePhone } from "../shared.js";

// Services de notification des navigateurs. Tout autre serveur est refusé.
const PUSH_HOSTS = /(^|\.)(googleapis\.com|push\.services\.mozilla\.com|push\.apple\.com|notify\.windows\.com)$/;

function validEndpoint(value) {
  try {
    const u = new URL(value);
    return u.protocol === "https:" && !u.port && PUSH_HOSTS.test(u.hostname);
  } catch { return false; }
}

export default handler({
  GET: async () => ({ publicKey: process.env.VAPID_PUBLIC_KEY || null }),

  POST: async body => {
    const slug = text(body.slug, 200);

    if (body.action === "unsubscribe") {
      const endpoint = text(body.endpoint, 1000);
      if (!endpoint) throw new UserError(400, "Requête invalide.");
      must(await db().from("subscribers").delete().eq("card_slug", slug).eq("endpoint", endpoint));
      return;
    }

    const card = await getCard(slug);
    if (!isPro(card)) throw new UserError(403, "Les offres ne sont pas activées sur cette carte.");
    const row = { card_slug: slug, name: text(body.name, 80), consent_at: new Date().toISOString() };

    if (body.subscription) {
      const s = body.subscription;
      const endpoint = text(s.endpoint, 1000), p256dh = text(s.keys?.p256dh, 200), auth = text(s.keys?.auth, 100);
      if (!validEndpoint(endpoint) || !p256dh || !auth) throw new UserError(400, "Ce navigateur n'est pas pris en charge.");
      must(await db().from("subscribers").upsert({ ...row, endpoint, p256dh, auth }, { onConflict: "card_slug,endpoint" }));
      return;
    }

    if (body.consent !== true) throw new UserError(400, "Cochez la case pour donner votre accord.");
    const phone = normalizePhone(text(body.phone, 40));
    if (!/^[1-9]\d{7,14}$/.test(phone)) throw new UserError(400, "Ce numéro ne semble pas valide. Exemple : 06 12 34 56 78.");
    must(await db().from("subscribers").upsert({ ...row, phone }, { onConflict: "card_slug,phone" }));
  }
});
