// POST /api/pro : l'espace du client Pro (statistiques, abonnés, envoi d'offres).
import webpush from "web-push";
import { handler, db, text, must, getCard, sha256, sameHash, siteOrigin, env, UserError } from "./_lib/server.js";
import { isPro } from "../shared.js";

const DAILY_LIMIT = 3;   // Protège les visiteurs : trop d'envois et ils bloquent tout.
const PAGE = 1000;       // Supabase renvoie au plus 1000 lignes à la fois.
const PARALLEL = 50;

async function authorize(body) {
  const slug = text(body.slug, 200), key = text(body.key, 100);
  const access = slug && key && must(await db().from("card_access").select("key_hash").eq("card_slug", slug).maybeSingle());
  if (!access || !sameHash(access.key_hash, sha256(key))) {
    throw new UserError(403, "Ce lien d'accès n'est plus valable. Demandez-en un nouveau.");
  }
  const card = await getCard(slug);
  if (!isPro(card)) throw new UserError(403, "Votre offre Pro est terminée. Contactez-nous pour la renouveler.");
  return card;
}

async function allRows(build) {
  const rows = [];
  for (let from = 0; ; from += PAGE) {
    const part = must(await build().range(from, from + PAGE - 1));
    rows.push(...part);
    if (part.length < PAGE) return rows;
  }
}

async function overview(card) {
  const since = new Date(Date.now() - 29 * 864e5).toISOString().slice(0, 10);
  const [subs, campaigns, stats] = await Promise.all([
    allRows(() => db().from("subscribers").select("id,name,phone,consent_at").eq("card_slug", card.slug)
      .order("consent_at", { ascending: false }).order("id", { ascending: true })),
    db().from("campaigns").select("id,title,body,sent,failed,created_at").eq("card_slug", card.slug)
      .order("created_at", { ascending: false }).limit(10).then(must),
    db().from("card_stats").select("kind,total").eq("card_slug", card.slug).gte("day", since).then(must)
  ]);
  const sum = kind => stats.filter(s => s.kind === kind).reduce((n, s) => n + s.total, 0);
  return {
    card: { slug: card.slug, name: card.full_name, avatar: card.links?.avatar || "", until: card.links?.pro_until || "" },
    views: sum("view"), saves: sum("save"),
    push: subs.filter(s => !s.phone).length,
    phones: subs.filter(s => s.phone),
    campaigns
  };
}

async function send(card, body, req) {
  const [VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT] = ["VAPID_PUBLIC_KEY", "VAPID_PRIVATE_KEY", "VAPID_SUBJECT"].map(env);
  if (!VAPID_PUBLIC_KEY || !VAPID_PRIVATE_KEY || !VAPID_SUBJECT) throw new UserError(503, "Les clés de notification (VAPID) manquent dans Vercel.");

  const title = text(body.title, 60), message = text(body.body, 300), url = text(body.url, 500);
  if (!title || !message) throw new UserError(400, "Écrivez un titre et un message.");
  if (url && !/^https:\/\/[^\s]+$/i.test(url)) throw new UserError(400, "Le lien doit commencer par https://");

  const dayAgo = new Date(Date.now() - 864e5).toISOString();
  const recent = must(await db().from("campaigns").select("id").eq("card_slug", card.slug).gte("created_at", dayAgo));
  if (recent.length >= DAILY_LIMIT) throw new UserError(429, `Maximum ${DAILY_LIMIT} envois par 24 heures. Réessayez demain.`);

  const targets = await allRows(() => db().from("subscribers").select("id,endpoint,p256dh,auth")
    .eq("card_slug", card.slug).is("phone", null).order("id", { ascending: true }));
  if (!targets.length) throw new UserError(400, "Personne n'est encore abonné aux notifications.");

  const campaign = must(await db().from("campaigns").insert({ card_slug: card.slug, title, body: message, url }).select("id").single());
  const payload = JSON.stringify({
    title: `${card.full_name || "TAPCARD"} : ${title}`, body: message,
    url: url || `${siteOrigin(req)}/?c=${encodeURIComponent(card.slug)}`,
    icon: card.links?.avatar || "", tag: campaign.id
  });

  let sent = 0;
  const gone = [];
  for (let i = 0; i < targets.length; i += PARALLEL) {
    await Promise.all(targets.slice(i, i + PARALLEL).map(async t => {
      try {
        await webpush.sendNotification({ endpoint: t.endpoint, keys: { p256dh: t.p256dh, auth: t.auth } }, payload, {
          vapidDetails: { subject: VAPID_SUBJECT, publicKey: VAPID_PUBLIC_KEY, privateKey: VAPID_PRIVATE_KEY },
          TTL: 172800, timeout: 8000
        });
        sent++;
      } catch (e) {
        if (e.statusCode === 404 || e.statusCode === 410) gone.push(t.id); // Le visiteur a bloqué ou désinstallé.
        else console.error("push", e.statusCode || e.message);
      }
    }));
  }
  for (let i = 0; i < gone.length; i += 100) {
    must(await db().from("subscribers").delete().in("id", gone.slice(i, i + 100)));
  }
  const failed = targets.length - sent;
  must(await db().from("campaigns").update({ sent, failed }).eq("id", campaign.id));
  return { sent, failed };
}

export default handler({
  POST: async (body, req) => {
    const card = await authorize(body);
    if (body.action === "send") return send(card, body, req);
    if (body.action === "remove") {
      must(await db().from("subscribers").delete().eq("card_slug", card.slug).eq("id", text(body.id, 40)));
      return;
    }
    return overview(card);
  }
});
