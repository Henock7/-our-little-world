// Our Little World — fonction « notifier » (Supabase Edge Function)
// L'appli l'appelle après avoir créé un message, une lettre ou une soirée : { path }
// ou pour un essai : { test: true } (envoie une notification à ses propres appareils).
// Secret requis (Edge Functions → Secrets) : VAPID_PRIVATE
import { buildPushHTTPRequest } from "npm:@pushforge/builder@2.0.4";
import { createClient } from "npm:@supabase/supabase-js@2";

const VAPID_PUBLIC = "BN6uR52zfCOfF0z8R-hYPxAiivdis_iJeyAgYpOo7_5WUg3DTbe0hbtSlwTXUGE2H69JhdR7skpxIn5SOa00ozA";
const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const rep = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { ...cors, "Content-Type": "application/json" } });
const THEMES: Record<string, string> = { cinema: "cinéma", diner: "dîner aux chandelles", jeux: "jeux", etoiles: "sous les étoiles", musique: "musique" };

// clé privée VAPID (format brut) → JWK complet (x et y tirés de la clé publique)
function cleJWK(d: string) {
  const b = Uint8Array.from(atob(VAPID_PUBLIC.replace(/-/g, "+").replace(/_/g, "/") + "=="), (c) => c.charCodeAt(0));
  const b64 = (u: Uint8Array) => btoa(String.fromCharCode(...u)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  return { kty: "EC", crv: "P-256", x: b64(b.slice(1, 33)), y: b64(b.slice(33, 65)), d };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    const prive = Deno.env.get("VAPID_PRIVATE");
    if (!prive) return rep({ erreur: "Secret VAPID_PRIVATE manquant" }, 500);
    const auth = req.headers.get("Authorization") ?? "";
    const cle = req.headers.get("apikey") ?? Deno.env.get("SUPABASE_ANON_KEY") ?? "";
    const sb = createClient(Deno.env.get("SUPABASE_URL")!, cle, { global: { headers: { Authorization: auth } } });
    const { data: { user } } = await sb.auth.getUser(auth.replace(/^Bearer /, ""));
    if (!user) return rep({ erreur: "non connecté" }, 401);
    const corps = await req.json();
    const { data: couple } = await sb.rpc("mon_couple");
    if (!couple?.id) return rep({ erreur: "pas de couple" });

    let titre = "Our Little World", texte = "", tag = "olw";
    let requete = sb.from("push_subs").select("endpoint,sub").eq("couple_id", couple.id);
    if (corps.test) {
      texte = "Les notifications marchent 💛"; tag = "test";
      requete = requete.eq("user_id", user.id);
    } else {
      const path = String(corps.path || ""), coll = path.split("/")[0];
      if (!["messages", "letters", "soirees"].includes(coll)) return rep({ envoyes: 0 });
      const { data: doc } = await sb.from("docs").select("data").eq("couple_id", couple.id).eq("path", path).maybeSingle();
      if (!doc) return rep({ envoyes: 0, raison: "document introuvable" });
      const d = doc.data ?? {};
      const { data: c } = await sb.from("docs").select("data").eq("couple_id", couple.id).eq("path", "couple/main").maybeSingle();
      titre = c?.data?.names?.[user.id] ?? "Ton amour"; tag = coll;
      if (coll === "messages") {
        texte = ({ photo: "📷 Photo", video: "🎬 Vidéo", vocal: "🎤 Message vocal", dessin: "🎨 Dessin" } as Record<string, string>)[d.type] ?? String(d.texte ?? "").slice(0, 140);
      } else if (coll === "letters") texte = "💌 Une lettre t'attend";
      else texte = "🌙 T'invite à une soirée " + (THEMES[d.theme] ?? "");
      requete = requete.neq("user_id", user.id);
    }
    const { data: subs, error } = await requete;
    if (error) return rep({ erreur: error.message }, 500);
    if (!subs?.length) return rep({ envoyes: 0, total: 0, raison: corps.test ? "aucun appareil activé sur ce compte" : "l'autre n'a pas activé les notifications" });

    const jwk = cleJWK(prive);
    const details = await Promise.all(subs.map(async (s) => {
      try {
        const { endpoint, headers, body } = await buildPushHTTPRequest({
          privateJWK: jwk,
          subscription: s.sub,
          message: { payload: { title: titre, body: texte, tag, url: "./" }, adminContact: "mailto:contact@ourlittleworld.app", options: { ttl: 86400, urgency: "high" } },
        });
        const r = await fetch(endpoint, { method: "POST", headers, body });
        return { statut: r.status, service: new URL(s.endpoint).host, info: r.ok ? "" : (await r.text()).slice(0, 200) };
      } catch (e) {
        return { statut: 0, service: "", info: String(e).slice(0, 200) };
      }
    }));
    const envoyes = details.filter((x) => x.statut >= 200 && x.statut < 300).length;
    console.log(JSON.stringify({ envoyes, details }));
    return rep({ envoyes, total: subs.length, details });
  } catch (e) {
    console.error(String(e));
    return rep({ erreur: String(e) }, 500);
  }
});
