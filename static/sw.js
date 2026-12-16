'use strict';

var CACHE_VERSION = '__CD_PWA_VERSION__';
var SHELL_CACHE = 'cd-shell-' + CACHE_VERSION;
var PAGES_CACHE = 'cd-pages-' + CACHE_VERSION;
var MEDIA_CACHE = 'cd-media-' + CACHE_VERSION;

var MAX_MEDIA_ENTRIES = 160;
var MAX_PAGE_ENTRIES = 80;

var PRECACHE_URLS = [
  '/',
  '/wiki/',
  '/status/',
  '/offline/',
  '/manifest.webmanifest',
  '/assets/icons/icon-192.png',
  '/assets/icons/icon-512.png',
  '/assets/icons/oak-sign.svg',
  '/assets/images/collegedebt.svg',
  '/assets/fonts/minecraft/Minecraft.otf',
  '/assets/fonts/minecraft/Minecraft-Bold.otf',
  '/css/tailwind.css',
  '/css/all.min.css',
  '/js/pwa.js',
  '/js/nav.js',
  '/js/search.js',
  '/js/wiki.js',
  '/webfonts/fa-solid-900.woff2',
  '/webfonts/fa-brands-400.woff2'
];

self.addEventListener('install', function (event) {
  event.waitUntil(
    Promise.all([
      caches.open(SHELL_CACHE),
      fetch('/js/dist/precache-shell.json?v=' + encodeURIComponent(CACHE_VERSION))
        .then(function (res) {
          return res.ok ? res.json() : [];
        })
        .catch(function () {
          return [];
        })
    ]).then(function (results) {
      var cache = results[0];
      var extraUrls = Array.isArray(results[1]) ? results[1] : [];
      var urls = PRECACHE_URLS.slice();
      extraUrls.forEach(function (u) {
        if (typeof u === 'string' && urls.indexOf(u) === -1) {
          urls.push(u);
        }
      });
      return Promise.all(
        urls.map(function (url) {
          return cache.add(url).catch(function () {});
        })
      );
    }).then(function () {
      return self.skipWaiting();
    })
  );
});

self.addEventListener('activate', function (event) {
  var expected = [SHELL_CACHE, PAGES_CACHE, MEDIA_CACHE];
  event.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(
        keys.map(function (key) {
          if (key.indexOf('cd-') === 0 && expected.indexOf(key) === -1) {
            return caches.delete(key);
          }
          return Promise.resolve();
        })
      );
    }).then(function () {
      return self.clients.claim();
    })
  );
});

function clearAllAuthCaches() {
  return caches.keys().then(function (keys) {
    return Promise.all(
      keys.map(function (key) {
        if (key.indexOf('cd-auth-') === 0) {
          return caches.delete(key);
        }
        return Promise.resolve();
      })
    );
  });
}

self.addEventListener('message', function (event) {
  var data = event && event.data;
  if (!data || typeof data !== 'object') return;
  if (data.type === 'CLEAR_AUTH_CACHE') {
    event.waitUntil(clearAllAuthCaches());
  } else if (data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

function isAccountHtmlPath(pathname) {
  return (
    pathname === '/account' ||
    pathname.indexOf('/account/') === 0 ||
    pathname === '/profile-registration' ||
    pathname.indexOf('/profile-registration/') === 0 ||
    pathname === '/paintings' ||
    pathname.indexOf('/paintings/') === 0
  );
}

function isShellAssetPath(pathname) {
  return (
    pathname.indexOf('/css/') === 0 ||
    pathname.indexOf('/js/') === 0 ||
    pathname.indexOf('/assets/fonts/') === 0 ||
    pathname.indexOf('/webfonts/') === 0 ||
    pathname.indexOf('/assets/icons/') === 0 ||
    pathname === '/assets/images/collegedebt.svg' ||
    pathname === '/manifest.webmanifest'
  );
}

function isMediaOrSearchPath(pathname) {
  return (
    pathname.indexOf('/assets/images/') === 0 ||
    pathname.indexOf('/assets/wiki/') === 0 ||
    pathname.indexOf('/pagefind/') === 0 ||
    pathname.indexOf('/vendor/') === 0
  );
}

function trimCache(cacheName, maxEntries) {
  caches.open(cacheName).then(function (cache) {
    cache.keys().then(function (keys) {
      if (keys.length <= maxEntries) return;
      var excess = keys.length - maxEntries;
      for (var i = 0; i < excess; i++) {
        cache.delete(keys[i]);
      }
    });
  }).catch(function () {});
}

function fetchWithTimeout(request, timeoutMs) {
  return new Promise(function (resolve, reject) {
    var settled = false;
    var timer = setTimeout(function () {
      if (!settled) {
        settled = true;
        reject(new Error('timeout'));
      }
    }, timeoutMs);

    fetch(request).then(function (res) {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        resolve(res);
      }
    }).catch(function (err) {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        reject(err);
      }
    });
  });
}

function normalizePageUrl(urlObj) {
  var p = urlObj.pathname;
  if (p !== '/' && p.slice(-1) !== '/') {
    p += '/';
  }
  return self.location.origin + p;
}

function handleAccountPageGet(request) {
  return fetch(request).catch(function () {
    return caches.match('/offline/');
  });
}

function handlePublicPageGet(request, urlObj) {
  var cacheKey = normalizePageUrl(urlObj);
  return fetchWithTimeout(request, 3500).then(function (res) {
    var ct = (res.headers.get('content-type') || '').toLowerCase();
    if (res.ok && !res.redirected && ct.indexOf('text/html') !== -1) {
      var copy = res.clone();
      caches.open(PAGES_CACHE).then(function (cache) {
        cache.put(cacheKey, copy);
        trimCache(PAGES_CACHE, MAX_PAGE_ENTRIES);
      }).catch(function () {});
    }
    return res;
  }).catch(function () {
    return caches.match(cacheKey).then(function (cached) {
      if (cached) return cached;
      return caches.match('/offline/');
    });
  });
}

function handleStaleWhileRevalidate(request, cacheName, maxEntries) {
  return caches.open(cacheName).then(function (cache) {
    return cache.match(request).then(function (cached) {
      var fetchPromise = fetch(request).then(function (res) {
        if (res && res.ok && res.type === 'basic') {
          cache.put(request, res.clone());
          if (maxEntries) {
            trimCache(cacheName, maxEntries);
          }
        }
        return res;
      }).catch(function () {
        return null;
      });

      if (cached) {
        return cached;
      }
      return fetchPromise.then(function (netRes) {
        if (netRes) return netRes;
        return cache.match(request, { ignoreSearch: true }).then(function (fallback) {
          return fallback || new Response('', { status: 504 });
        });
      });
    });
  });
}

self.addEventListener('fetch', function (event) {
  var request = event.request;
  if (!request || request.method !== 'GET') return;

  var url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  var pathname = url.pathname;

  // Never intercept Cloudflare Access or Worker API traffic (/account/* and /api/* are online-only)
  if (
    pathname.indexOf('/cdn-cgi/') === 0 ||
    pathname.indexOf('/api/') === 0
  ) {
    return;
  }

  // My College Debt routes are online-only: attempt live network fetch and show /offline/ on network failure
  if (isAccountHtmlPath(pathname)) {
    event.respondWith(handleAccountPageGet(request));
    return;
  }

  // Shell CSS/JS/Fonts
  if (isShellAssetPath(pathname)) {
    event.respondWith(handleStaleWhileRevalidate(request, SHELL_CACHE, 0));
    return;
  }

  // Static media & Pagefind chunks
  if (isMediaOrSearchPath(pathname)) {
    event.respondWith(handleStaleWhileRevalidate(request, MEDIA_CACHE, MAX_MEDIA_ENTRIES));
    return;
  }

  // Public Hugo HTML pages & PJAX fetches
  var accept = (request.headers.get('accept') || '').toLowerCase();
  if (request.mode === 'navigate' || accept.indexOf('text/html') !== -1) {
    event.respondWith(handlePublicPageGet(request, url));
  }
});
