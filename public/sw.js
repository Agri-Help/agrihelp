// Service worker minimo: permette di installare AgriDiag come app sul telefono.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));
// Nessun gestore "fetch": uno vuoto costringe il telefono ad avviare il service worker
// a ogni cambio di pagina e rallenta la navigazione senza dare nulla in cambio.
