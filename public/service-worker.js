// EligibleIQ Service Worker — Web Push Notifications

self.addEventListener('push', (event) => {
  if (!event.data) return;

  try {
    const payload = event.data.json();
    const title = payload.title || 'EligibleIQ Opportunity Alert';
    const options = {
      body: payload.body || 'You have an important update on EligibleIQ.',
      icon: '/eligibleiq-logo.png',
      badge: '/icon.png',
      tag: payload.data?.outboxId || 'eligibleiq_alert',
      data: payload.data || { url: '/' },
      requireInteraction: payload.priority === 'critical',
    };

    event.waitUntil(self.registration.showNotification(title, options));
  } catch (e) {
    // Plaintext fallback
    event.waitUntil(
      self.registration.showNotification('EligibleIQ Notification', {
        body: event.data.text(),
        icon: '/eligibleiq-logo.png',
      })
    );
  }
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const targetUrl = event.notification.data?.url || '/';

  event.waitUntil(
    clients.matchAll({ type: 'window', includeUncontrolled: true }).then((windowClients) => {
      for (const client of windowClients) {
        if (client.url.includes(targetUrl) && 'focus' in client) {
          return client.focus();
        }
      }
      if (clients.openWindow) {
        return clients.openWindow(targetUrl);
      }
    })
  );
});
