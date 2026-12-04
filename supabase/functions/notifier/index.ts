// Our Little World — fonction « notifier » (Supabase Edge Function, vérification JWT activée)
// L'appli l'appelle juste après avoir créé un message, une lettre ou une soirée : { path }.
// La fonction relit ce document avec les droits de la personne connectée (règles de sécurité du couple),
// compose la notification elle-même et l'envoie aux appareils de l'autre membre du couple.
// Secret à définir dans Supabase (Edge Functions → Secrets) : VAPID_PRIVATE
import webpush from "npm:web-push@3.6.7";
import { createClient } from "npm:@supabase/supabase-js@2";

const VAPID_PUBLIC = "BN6uR52zfCOfF0z8R-hYPxAiivdis_iJeyAgYpOo7_5WUg3DTbe0hbtSlwTXUGE2H69JhdR7skpxIn5SOa00ozA";
const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const rep = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { ...cors, "Content-Type": "application/json" } });
const THEMES: Record<string, string> = { cinema: "cinéma", diner: "dîner aux chandelles", jeux: "jeux", etoiles: "sous les étoiles", musique: "musique" };

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    const auth = req.headers.get("Authorization") ?? "";
    const cle = req.headers.get("apikey") ?? Deno.env.get("SUPABASE_ANON_KEY") ?? "";
    const sb = createClient(Deno.env.get("SUPABASE_URL")!, cle, { global: { headers: { Authorization: auth } } });
    const { data: { user } } = await sb.auth.getUser(auth.replace(/^Bearer /, ""));
    if (!user) return rep({ erreur: "non connecté" }, 401);
    const { path } = await req.json();
    const coll = String(path || "").split("/")[0];
    if (!["messages", "letters", "soirees"].includes(coll)) return rep({ envoyes: 0 });
    const { data: couple } = await sb.rpc("mon_couple");
    if (!couple?.id) return rep({ envoyes: 0 });
    const { data: doc } = await sb.from("docs").select("data").eq("couple_id", couple.id).eq("path", path).maybeSingle();
    if (!doc) return rep({ envoyes: 0 });
    const d = doc.data ?? {};
    const { data: c } = await sb.from("docs").select("data").eq("couple_id", couple.id).eq("path", "couple/main").maybeSingle();
    const nom = c?.data?.names?.[user.id] ?? "Ton amour";
    let body = "";
    if (coll === "messages") {
      body = ({ photo: "📷 Photo", video: "🎬 Vidéo", vocal: "🎤 Message vocal", dessin: "🎨 Dessin" } as Record<string, string>)[d.type] ?? String(d.texte ?? "").slice(0, 140);
    } else if (coll === "letters") body = "💌 Une lettre t'attend";
    else body = "🌙 T'invite à une soirée " + (THEMES[d.theme] ?? "");
    const { data: subs } = await sb.from("push_subs").select("sub").eq("couple_id", couple.id).neq("user_id", user.id);
    if (!subs?.length) return rep({ envoyes: 0 });
    webpush.setVapidDetails("mailto:contact@ourlittleworld.app", VAPID_PUBLIC, Deno.env.get("VAPID_PRIVATE")!);
    const charge = JSON.stringify({ title: nom, body, tag: coll, url: "./" });
    const r = await Promise.allSettled(subs.map((s) => webpush.sendNotification(s.sub, charge, { TTL: 86400 })));
    return rep({ envoyes: r.filter((x) => x.status === "fulfilled").length, total: subs.length });
  } catch (e) {
    return rep({ erreur: String(e) }, 500);
  }
});
