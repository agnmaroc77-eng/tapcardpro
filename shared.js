// Fonctions utilisées à la fois par la page (index.html) et par le serveur (dossier api).

export const PLATFORMS = {
  instagram: { name: "Instagram", icon: "fa-brands fa-instagram", color: "text-pink-600", bg: "bg-pink-50", prefix: "https://instagram.com/", hint: "monpseudo" },
  linkedin: { name: "LinkedIn", icon: "fa-brands fa-linkedin", color: "text-blue-700", bg: "bg-blue-50", prefix: "https://linkedin.com/in/", hint: "mon-profil" },
  facebook: { name: "Facebook", icon: "fa-brands fa-facebook", color: "text-blue-800", bg: "bg-indigo-50", prefix: "https://facebook.com/", hint: "mapage" },
  tiktok: { name: "TikTok", icon: "fa-brands fa-tiktok", color: "text-slate-900", bg: "bg-slate-100", prefix: "https://tiktok.com/@", hint: "monpseudo" },
  youtube: { name: "YouTube", icon: "fa-brands fa-youtube", color: "text-red-600", bg: "bg-red-50", prefix: "https://youtube.com/", hint: "machaine" },
  gmail: { name: "Email", icon: "fa-solid fa-envelope", color: "text-red-600", bg: "bg-red-50", prefix: "mailto:", hint: "nom@gmail.com" },
  location: { name: "Localisation", icon: "fa-solid fa-location-dot", color: "text-orange-600", bg: "bg-orange-50", prefix: "", hint: "Lien Google Maps ou adresse" },
  website: { name: "Site web", icon: "fa-solid fa-globe", color: "text-emerald-600", bg: "bg-emerald-50", prefix: "https://", hint: "www.monsite.com" },
  other: { name: "Autre lien", icon: "fa-solid fa-link", color: "text-slate-600", bg: "bg-slate-50", prefix: "https://", hint: "www.exemple.com" }
};

const DOMAIN_START = /^(www\.|m\.)?(instagram|linkedin|facebook|fb|tiktok|youtube|youtu)\.(com|be|me)\b/i;

/** Transforme ce que l'admin a tapé (pseudo, adresse, lien) en lien complet. */
export function linkUrl(link) {
  const raw = String(link?.url || "").trim();
  if (!raw) return "";
  if (/^https?:\/\//i.test(raw)) return raw;
  const platform = link.platform;
  if (platform === "gmail") return "mailto:" + raw.replace(/^mailto:/i, "");
  if (platform === "location") {
    return /^(maps\.|goo\.gl|www\.|google\.)\S+$/i.test(raw)
      ? "https://" + raw
      : "https://www.google.com/maps/search/?api=1&query=" + encodeURIComponent(raw);
  }
  if (DOMAIN_START.test(raw)) return "https://" + raw;
  const prefix = PLATFORMS[platform]?.prefix || "https://";
  return prefix + encodeURI(raw.replace(/^@/, ""));
}

/** Numéro international sans "+". Un numéro local en 0… est considéré marocain. */
export function normalizePhone(input) {
  const text = String(input || "").trim();
  let d = text.replace(/\D/g, "");
  if (text.startsWith("+")) return d.replace(/^2120/, "212");
  if (d.startsWith("00")) return d.slice(2).replace(/^2120/, "212");
  if (d.startsWith("0")) return "212" + d.slice(1);
  if (/^[5-7]\d{8}$/.test(d)) return "212" + d;
  return d;
}

/** Numéro à composer : "+212…" quand le pays est clair, sinon tel que l'admin l'a tapé. */
export function dialNumber(input) {
  const text = String(input || "").trim(), intl = normalizePhone(text);
  const clear = /^(\+|0)/.test(text) || intl.startsWith("212") || intl.length > 10;
  return clear ? "+" + intl : text.replace(/[^\d*#]/g, "");
}

export function phoneKind(type) {
  const t = String(type || "").toLowerCase();
  if (t.includes("whatsapp") || t === "wa") return "whatsapp";
  if (t.includes("telegram")) return "telegram";
  return "tel";
}

export function cardPhones(card) {
  const list = card?.links?.phones || (card?.phone ? [{ type: "Téléphone", number: card.phone }] : []);
  return list.filter(p => p && String(p.number || "").trim());
}

/** L'offre Pro est-elle active aujourd'hui pour cette carte ? */
export function isPro(card, today = new Date().toISOString().slice(0, 10)) {
  const l = card?.links;
  return Boolean(l?.pro) && (!l.pro_until || l.pro_until >= today);
}

// ─── Fiche contact ───
const vcEsc = v => String(v ?? "")
  .replace(/\\/g, "\\\\").replace(/([,;])/g, "\\$1").replace(/\r?\n|\r/g, "\\n");
const oneLine = v => String(v ?? "").replace(/[\r\n]+/g, " ").trim();

const utf8 = new TextEncoder();

/** Le format vCard impose des lignes de 75 octets maximum, sans couper un caractère accentué ou arabe. */
export function fold(line) {
  const out = [];
  let current = "", size = 0;
  for (const ch of line) {
    const n = utf8.encode(ch).length;
    if (size + n > 74) { out.push(current); current = " "; size = 1; }
    current += ch; size += n;
  }
  out.push(current);
  return out.join("\r\n");
}

/** photo : { type: "JPEG" | "PNG", base64 } ou null */
export function buildVCard(card, cardUrl, photo = null) {
  const fullName = oneLine(card.full_name) || oneLine(card.company) || card.slug;
  const parts = fullName.split(/\s+/);
  const last = parts.length > 1 ? parts.pop() : "";
  const lines = ["BEGIN:VCARD", "VERSION:3.0", `N:${vcEsc(last)};${vcEsc(parts.join(" "))};;;`, `FN:${vcEsc(fullName)}`];
  if (card.company) lines.push(`ORG:${vcEsc(card.company)}`);
  if (card.job_title) lines.push(`TITLE:${vcEsc(card.job_title)}`);

  const links = [{ label: "Ma carte TAPCARD", url: cardUrl }];
  const seen = new Set();
  for (const p of cardPhones(card)) {
    const intl = normalizePhone(p.number);
    if (!intl) continue;
    if (!seen.has(intl)) { lines.push(`TEL;TYPE=CELL,VOICE:${dialNumber(p.number)}`); seen.add(intl); }
    const kind = phoneKind(p.type);
    if (kind === "whatsapp") links.push({ label: "WhatsApp", url: `https://wa.me/${intl}` });
    if (kind === "telegram") links.push({ label: "Telegram", url: `https://t.me/+${intl}` });
  }

  for (const l of card.links?.custom_links || []) {
    const url = oneLine(linkUrl(l));
    if (!url) continue;
    if (l.platform === "gmail" && url.startsWith("mailto:")) {
      lines.push(`EMAIL;TYPE=INTERNET:${vcEsc(url.slice(7))}`);
      continue;
    }
    const base = PLATFORMS[l.platform]?.name || "Lien";
    links.push({ label: l.customName ? `${base} - ${oneLine(l.customName)}` : base, url });
  }

  links.forEach((l, i) => {
    lines.push(`item${i + 1}.URL:${l.url}`, `item${i + 1}.X-ABLabel:${vcEsc(l.label)}`);
  });
  // Android n'affiche pas le nom des liens : on les répète, lisibles, dans la note.
  lines.push(`NOTE:${vcEsc(links.map(l => `${l.label} : ${l.url}`).join("\n"))}`);
  if (photo) lines.push(`PHOTO;ENCODING=b;TYPE=${photo.type}:${photo.base64}`);
  lines.push("END:VCARD");
  return lines.map(fold).join("\r\n") + "\r\n";
}
