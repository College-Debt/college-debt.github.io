(function () {
  'use strict';

  var AUTH_SNAPSHOT_KEY = 'collegedebt_auth_snapshot';
  var DASHBOARD_CACHE_KEY = 'collegedebt_dashboard_cache';
  var AVATAR_CACHE_KEY = 'collegedebt_avatar_cache';
  var AUDIO_PACK_CACHE_KEY = 'collegedebt_audio_pack_cache';
  var LEGACY_HINT_KEYS = ['collegedebt_auth_hint', 'collegedebt_session_hint', 'collegedebt_dashboard_hint', 'collegedebt_avatar_hint'];

  function postSwMessage(msg) {
    try {
      if (!('serviceWorker' in navigator)) return;
      if (navigator.serviceWorker.controller) {
        navigator.serviceWorker.controller.postMessage(msg);
      }
      navigator.serviceWorker.ready.then(function (reg) {
        if (reg && reg.active) {
          reg.active.postMessage(msg);
        }
      }).catch(function () {});
    } catch (e) {}
  }

  function isOffline() {
    return typeof navigator !== 'undefined' && navigator.onLine === false;
  }

  function clearAuthCaches() {
    [AUTH_SNAPSHOT_KEY, DASHBOARD_CACHE_KEY, AVATAR_CACHE_KEY, AUDIO_PACK_CACHE_KEY].forEach(function (k) {
      try { localStorage.removeItem(k); } catch (e) {}
    });
    try { sessionStorage.removeItem(DASHBOARD_CACHE_KEY); } catch (e) {}
    LEGACY_HINT_KEYS.forEach(function (k) {
      try { sessionStorage.removeItem(k); } catch (e) {}
    });
    if (document.documentElement) {
      document.documentElement.removeAttribute('data-avatar');
    }
    postSwMessage({ type: 'CLEAR_AUTH_CACHE' });
  }

  function setOfflineDisabled(el, disabled, titleText) {
    if (!el) return;
    if (disabled) {
      if (!el.hasAttribute('data-cd-offline-locked')) {
        el.setAttribute('data-cd-offline-locked', '1');
        el.setAttribute('data-cd-prev-disabled', el.disabled ? '1' : '0');
        el.setAttribute('data-cd-prev-title', el.getAttribute('title') || '');
      }
      el.disabled = true;
      el.setAttribute('aria-disabled', 'true');
      el.classList.add('cd-offline-disabled');
      if (titleText) el.setAttribute('title', titleText);
    } else if (el.hasAttribute('data-cd-offline-locked')) {
      var prevDisabled = el.getAttribute('data-cd-prev-disabled') === '1';
      var prevTitle = el.getAttribute('data-cd-prev-title');
      el.removeAttribute('data-cd-offline-locked');
      el.removeAttribute('data-cd-prev-disabled');
      el.removeAttribute('data-cd-prev-title');
      el.disabled = prevDisabled;
      if (!prevDisabled) el.removeAttribute('aria-disabled');
      el.classList.remove('cd-offline-disabled');
      if (prevTitle) {
        el.setAttribute('title', prevTitle);
      } else {
        el.removeAttribute('title');
      }
    }
  }

  function syncNetClass() {
    if (document.documentElement) {
      document.documentElement.classList.toggle('is-offline', isOffline());
    }
  }

  window.__cdNet = {
    isOffline: isOffline,
    clearAuthCache: function () {
      postSwMessage({ type: 'CLEAR_AUTH_CACHE' });
    },
    clearAllAuth: clearAuthCaches,
    setOfflineDisabled: setOfflineDisabled
  };

  syncNetClass();

  window.addEventListener('online', function () {
    syncNetClass();
    window.dispatchEvent(new CustomEvent('collegedebt:netchange', { detail: { offline: false } }));
  });

  window.addEventListener('offline', function () {
    syncNetClass();
    window.dispatchEvent(new CustomEvent('collegedebt:netchange', { detail: { offline: true } }));
  });

  if ('serviceWorker' in navigator) {
    window.addEventListener('load', function () {
      navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch(function () {});
    });
  }
})();
