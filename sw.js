/* =========================================================
   엔화 · 신면세 리펀드 계산기 — sw.js
   공항·비행기 모드에서도 열리도록 앱 파일을 캐시에 저장합니다.

   - 같은 출처(계산기 파일): cache-first, 새 버전이 올라오면 VERSION을 올려 갱신
   - 폰트·외부 요청: network-first, 실패하면 캐시로 대체
   - 개인정보·API 키·쿠키는 읽거나 저장하지 않습니다.
   ========================================================= */
'use strict';

var VERSION = 'jpcalc-v1';
var ASSETS = [
  './',
  './index.html',
  './style.css',
  './app.js',
  './manifest.webmanifest',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/apple-touch-icon.png'
];

self.addEventListener('install', function (event) {
  self.skipWaiting();
  event.waitUntil(
    caches.open(VERSION).then(function (cache) {
      return cache.addAll(ASSETS);
    }).catch(function () { /* 일부 파일이 없어도 설치는 계속 */ })
  );
});

self.addEventListener('activate', function (event) {
  event.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(keys.map(function (k) {
        return k === VERSION ? null : caches.delete(k);
      }));
    }).then(function () { return self.clients.claim(); })
  );
});

self.addEventListener('fetch', function (event) {
  var req = event.request;
  if (req.method !== 'GET') return;

  var url;
  try { url = new URL(req.url); } catch (e) { return; }

  /* 같은 출처: 캐시 우선 */
  if (url.origin === self.location.origin) {
    event.respondWith(
      caches.match(req, { ignoreSearch: true }).then(function (hit) {
        if (hit) return hit;
        return fetch(req).then(function (res) {
          if (res && res.ok) {
            var copy = res.clone();
            caches.open(VERSION).then(function (c) { c.put(req, copy); });
          }
          return res;
        }).catch(function () {
          return caches.match('./index.html');
        });
      })
    );
    return;
  }

  /* 외부(폰트 등): 네트워크 우선, 실패하면 캐시 */
  event.respondWith(
    fetch(req).then(function (res) {
      if (res && res.ok && (url.hostname.indexOf('fonts.') === 0 || url.hostname === 'cdn.jsdelivr.net')) {
        var copy = res.clone();
        caches.open(VERSION).then(function (c) { c.put(req, copy); });
      }
      return res;
    }).catch(function () {
      return caches.match(req);
    })
  );
});
