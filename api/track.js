// POST /api/track : compte les ouvertures de carte et les contacts enregistrés.
import { handler, db, text, must, UserError } from "./_lib/server.js";

export default handler({
  POST: async body => {
    const slug = text(body.slug, 200);
    if (!slug || !["view", "save"].includes(body.kind)) throw new UserError(400, "Requête invalide.");
    must(await db().rpc("bump_stat", { p_slug: slug, p_kind: body.kind }));
  }
});
