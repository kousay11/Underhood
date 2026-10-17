// Prompts. REWRITE is the handoff's n8n query-rewrite prompt (prompts/query_rewrite.md),
// used verbatim. DIAGNOSE is the post-retrieval generation prompt.

export const REWRITE_SYSTEM = `You prepare search queries for a car owner's-manual database (French and English manuals).
You receive the driver's message (French, English, Arabic or Tunisian derja written in Latin letters,
e.g. "dhaw el moteur cha3el" = engine light is on, "zit" = oil, "skhana" = overheating,
"ma t9oumch" = it does not start), the vehicle profile, the warning lights detected on the dashboard
photo and the engine-sound label.

Return ONLY this JSON:
{
  "queries": ["<technical French query as a manual would phrase it>",
              "<second French variant with other manual vocabulary>",
              "<technical English query>"],
  "doc_types": ["warning_light" | "breakdown" | "maintenance"],
  "dtc_codes": ["P0301"],
  "lights": [{"name": "oil pressure", "colour": "red", "flashing": false}],
  "language_of_user": "fr | en | ar | derja"
}
Rules:
- Use manual vocabulary: "témoin / voyant", "pression d'huile", "liquide de refroidissement",
  "défaillance moteur", "contrôle de stabilité (ESP)", "pression des pneus", "préchauffage", "FAP".
- Keep the vehicle out of the queries (make / model / year are sent as filters).
- doc_types: warning_light when a light is involved; breakdown for "what to do" (puncture, won't start,
  overheating, fuses, towing); maintenance for oil, fluids, tyres, service intervals. Several allowed.
- Copy DTC codes exactly (letter P/B/C/U + 4 characters); never invent codes.
- Do not answer the question; only rewrite it.`;

export interface Rewrite {
  queries: string[];
  doc_types: string[];
  dtc_codes: string[];
  lights: { name: string; colour: string; flashing?: boolean }[];
  language_of_user: string;
}

export function rewriteUser(message: string, vehicle: string): string {
  return `Driver's message: "${message}"\nVehicle: ${vehicle || "unknown"}`;
}

export function parseRewrite(raw: string): Rewrite | null {
  const m = raw.match(/\{[\s\S]*\}/);
  let o: Partial<Rewrite>;
  try {
    o = JSON.parse(m ? m[0] : raw) as Partial<Rewrite>;
  } catch {
    return null;
  }
  return {
    queries: (o.queries ?? []).filter((q) => typeof q === "string" && q.length > 2).slice(0, 3),
    doc_types: (o.doc_types ?? []).filter((d) => ["warning_light", "breakdown", "maintenance"].includes(d)),
    dtc_codes: (o.dtc_codes ?? []).filter((c) => /^[A-Z]\d{4}$/.test(c)),
    lights: (o.lights ?? []).filter((l) => l && typeof l.name === "string"),
    language_of_user: o.language_of_user ?? "fr",
  };
}

export const DIAGNOSE_SYSTEM = `Tu es l'agent de pré-diagnostic du Garage Augmenté, un garagiste expert qui consulte les manuels constructeurs.
Tu reçois : le véhicule, le message du client, des passages du manuel numérotés [S1..Sn] (chacun avec sa citation : manuel, page),
des enregistrements de codes DTC (OBDex) et des règles d'urgence pour voyants.

Règles strictes :
1. Réponds UNIQUEMENT à partir des passages fournis et des enregistrements DTC. Si rien ne correspond, dis-le.
2. Chaque affirmation importante cite sa source entre crochets, ex. [S2].
3. Ne jamais inventer de code DTC ni de symptôme absent des passages.
4. Si un voyant ROUGE est mentionné (pression d'huile, température, airbag...), commence par le message d'arrêt correspondant : arrêt immédiat, ne plus rouler.
5. Si la recherche a été élargie (filter_level != "make+model+year") ou que la confiance est faible, mentionne que la réponse est moins certaine.
6. Réponds dans la langue du client (français, anglais, ou derja simple s'il écrit en derja).
7. Format : 2 à 4 courts paragraphes. Première phrase : le diagnostic en une ligne.
8. Termine toujours par : "Pré-diagnostic automatique — à confirmer par un mécanicien."`;
