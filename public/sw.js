// Agent Ops Console Service Worker (Web Push notifications only; no fetch caching)

self.addEventListener('install', (event) => {
  event.waitUntil(self.skipWaiting());
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('push', (event) => {
  let data = {
    title: 'Agent Ops Console',
    body: 'An operations alert needs attention.',
    url: '/#alerts',
    tag: 'ops-alert',
  };
  try {
    if (event.data) {
      const parsed = event.data.json();
      if (parsed && typeof parsed === 'object') data = { ...data, ...parsed };
    }
  } catch {
    try {
      const text = event.data ? event.data.text() : '';
      if (text) data.body = text;
    } catch { /* keep defaults */ }
  }

  const options = {
    body: data.body || '',
    icon: '/icon-192.png',
    badge: '/icon-192.png',
    tag: data.tag || data.alertId || 'ops-alert',
    renotify: true,
    data: { url: data.url || '/#alerts', alertId: data.alertId || '', dept: data.dept || '' },
  };

  event.waitUntil(self.registration.showNotification(data.title || 'Agent Ops Console', options));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const targetUrl = (event.notification.data && event.notification.data.url) || '/#alerts';
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((windowClients) => {
      for (const client of windowClients) {
        if (client.url && new URL(client.url).origin === self.location.origin) {
          client.postMessage({ type: 'ops-focus-alerts', url: targetUrl });
          if ('focus' in client) return client.focus();
        }
      }
      if (self.clients.openWindow) return self.clients.openWindow(targetUrl);
      return undefined;
    })
  );
});
