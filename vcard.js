// GET /api/vcard?c=slug : la fiche contact, servie comme un vrai fichier.
// Fonctionne sans aucune variable d'environnement (n'utilise que la clé publique).
import { buildVCard } from "./_lib/vcard.js";
import { SUPABASE_URL, SUPABASE_PUBLIC_KEY, siteOrigin } from "./_lib/server.js";

const MAX_PHOTO = 1_500_000;

async function loadPhoto(url) {
  // Uniquement les images de notre propre stockage Supabase.
  if (typeof url !== "string" || !url.startsWith(SUPABASE_URL + "/storage/")) return null;
  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(5000) });
    const mime = r.headers.get("content-type") || "";
    const type = /jpe?g/i.test(mime) ? "JPEG" : /png/i.test(mime) ? "PNG" : null;
    if (!r.ok || !type) return null;
    const buf = Buffer.from(await r.arrayBuffer());
    return buf.length <= MAX_PHOTO ? { type, base64: buf.toString("base64") } : null;
  } catch {
    return null; // Le contact reste enregistrable sans photo.
  }
}

export default async function vcard(req, res) {
  res.setHeader("Cache-Control", "no-store");
  const slug = String(req.query.c || "");
  try {
    const r = await fetch(`${SUPABASE_URL}/rest/v1/cards?select=*&limit=1&slug=eq.${encodeURIComponent(slug)}`, {
      headers: { apikey: SUPABASE_PUBLIC_KEY }, signal: AbortSignal.timeout(8000)
    });
    if (!r.ok) throw new Error("Supabase " + r.status);
    const [card] = await r.json();
    if (!card) return res.status(404).send("Carte introuvable.");

    const url = `${siteOrigin(req)}/?c=${encodeURIComponent(card.slug)}`;
    const body = buildVCard(card, url, await loadPhoto(card.links?.avatar));

    // iPhone : "inline" affiche la fiche. Android : "attachment" donne un fichier que Contacts sait ouvrir.
    const ua = req.headers["user-agent"] || "";
    const ios = /iPhone|iPad|iPod|Macintosh/.test(ua);
    const name = (card.full_name || card.slug).trim().replace(/[\\/:*?"<>|\s]+/g, "_");
    const ascii = name.normalize("NFD").replace(/[^\w.-]/g, "") || "contact";
    res.setHeader("Content-Type", /Android/.test(ua) ? "text/x-vcard; charset=utf-8" : "text/vcard; charset=utf-8");
    res.setHeader("Content-Disposition",
      `${ios ? "inline" : "attachment"}; filename="${ascii}.vcf"; filename*=UTF-8''${encodeURIComponent(name).replace(/['()]/g, escape)}.vcf`);
    res.status(200).send(body);
  } catch (e) {
    console.error(e);
    res.status(502).send("Le contact n'a pas pu être préparé. Revenez en arrière et réessayez.");
  }
}
