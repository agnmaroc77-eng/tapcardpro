// Reçoit les offres même quand la page est fermée.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", e => e.waitUntil(self.clients.claim()));

self.addEventListener("push", event => {
  let d = {};
  try { d = event.data.json(); } catch { /* message vide */ }
  event.waitUntil(self.registration.showNotification(d.title || "TAPCARD", {
    body: d.body || "", icon: d.icon || undefined, tag: d.tag, data: { url: d.url || "/" }
  }));
});

self.addEventListener("notificationclick", event => {
  event.notification.close();
  event.waitUntil(self.clients.openWindow(event.notification.data.url));
});
