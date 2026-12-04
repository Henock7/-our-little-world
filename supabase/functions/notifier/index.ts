// Our Little World — fonction « notifier » (Supabase Edge Function)
// Reçoit du déclencheur de la base : { subs: [abonnements push], title, body, tag }
// et envoie la notification à chaque appareil. Aucune donnée n'est lue ni gardée ici.
// Secrets à définir dans Supabase (Edge Functions → Secrets) : VAPID_PRIVATE, OLW_HOOK_SECRET
import webpush from "npm:web-push@3.6.7";

const VAPID_PUBLIC = "BN6uR52zfCOfF0z8R-hYPxAiivdis_iJeyAgYpOo7_5WUg3DTbe0hbtSlwTXUGE2H69JhdR7skpxIn5SOa00ozA";

Deno.serve(async (req) => {
  if (req.method !== "POST") return new Response("ok");
  if (req.headers.get("x-olw-secret") !== Deno.env.get("OLW_HOOK_SECRET")) {
    return new Response("refusé", { status: 401 });
  }
  webpush.setVapidDetails("mailto:contact@ourlittleworld.app", VAPID_PUBLIC, Deno.env.get("VAPID_PRIVATE")!);
  const { subs = [], title, body, tag } = await req.json();
  const charge = JSON.stringify({ title, body, tag, url: "./" });
  const resultats = await Promise.allSettled(
    subs.map((s: webpush.PushSubscription) => webpush.sendNotification(s, charge, { TTL: 60 * 60 * 24 })),
  );
  const envoyes = resultats.filter((r) => r.status === "fulfilled").length;
  return new Response(JSON.stringify({ envoyes, total: subs.length }), { headers: { "Content-Type": "application/json" } });
});
