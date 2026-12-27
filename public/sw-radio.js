// Service worker mínimo: solo permite "Instalar app" en /emisoras. No guarda ni intercepta nada.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', () => {});
