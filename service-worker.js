// Firebase Cloud Messaging background handler. This shares the PWA service worker scope.
importScripts("https://www.gstatic.com/firebasejs/10.14.1/firebase-app-compat.js");
importScripts("https://www.gstatic.com/firebasejs/10.14.1/firebase-messaging-compat.js");
firebase.initializeApp({
  apiKey: "AIzaSyA6lHgx-qD7cPqCJhh2l2_DG56dtPo_Gvw",
  authDomain: "parkir-banjar.firebaseapp.com",
  projectId: "parkir-banjar",
  storageBucket: "parkir-banjar.firebasestorage.app",
  messagingSenderId: "520633986926",
  appId: "1:520633986926:web:f1c02dff847f8e549d1b7f"
});
const fcmMessaging = firebase.messaging();
fcmMessaging.onBackgroundMessage(payload => {
  const title = payload.notification?.title || "PARKIR BANJAR";
  const options = { body:payload.notification?.body || "Ada pembaruan data barang.", icon:"./icons/icon-192.png", badge:"./icons/icon-192.png", data:{ url:payload.fcmOptions?.link || payload.data?.url || "./" } };
  self.registration.showNotification(title, options);
});
self.addEventListener("notificationclick", event => {
  event.notification.close();
  const target = new URL(event.notification.data?.url || "./", self.location.origin).href;
  event.waitUntil(clients.matchAll({ type:"window", includeUncontrolled:true }).then(list => {
    for (const client of list) if (client.url.startsWith(self.location.origin) && "focus" in client) { client.navigate(target); return client.focus(); }
    return clients.openWindow(target);
  }));
});

const CACHE_NAME = "parkir-banjar-v56";
const APP_SHELL = [
  "./", "./index.html", "./style.css", "./app.js",
  "./firebase-config.js", "./cloudinary-config.js", "./manifest.webmanifest",
  "./icons/icon-192.png", "./icons/icon-512.png", "./icons/icon-maskable-512.png"
];
self.addEventListener("install", event => {
  event.waitUntil(caches.open(CACHE_NAME).then(cache => cache.addAll(APP_SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", event => {
  event.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(key => key !== CACHE_NAME).map(key => caches.delete(key)))).then(() => self.clients.claim()));
});
self.addEventListener("fetch", event => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== self.location.origin) return;
  if (request.mode === "navigate") {
    event.respondWith(fetch(request).then(response => {
      const copy = response.clone(); caches.open(CACHE_NAME).then(cache => cache.put("./index.html", copy)); return response;
    }).catch(() => caches.match("./index.html")));
    return;
  }
  event.respondWith(caches.match(request).then(cached => cached || fetch(request).then(response => {
    if (response.ok) { const copy = response.clone(); caches.open(CACHE_NAME).then(cache => cache.put(request, copy)); }
    return response;
  })));
});
