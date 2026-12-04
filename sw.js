/* Our Little World — service worker : notifications push (aucun cache, l'appli se met à jour normalement) */
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", e => e.waitUntil(self.clients.claim()));
self.addEventListener("push", e => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch { d = { body: e.data && e.data.text() }; }
  e.waitUntil(self.registration.showNotification(d.title || "Our Little World", {
    body: d.body || "",
    icon: "icone-192.png",
    badge: "icone-192.png",
    tag: d.tag || "olw",
    renotify: true,
    data: { url: d.url || "./" },
  }));
});
self.addEventListener("notificationclick", e => {
  e.notification.close();
  const url = new URL((e.notification.data && e.notification.data.url) || "./", self.registration.scope).href;
  e.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(liste => {
    for (const c of liste) if ("focus" in c) return c.focus();
    return self.clients.openWindow(url);
  }));
});
