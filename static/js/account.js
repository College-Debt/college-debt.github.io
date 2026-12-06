(function () {
  'use strict';

  var AUTH_HINT_KEY = 'collegedebt_auth_hint';
  var SESSION_HINT_KEY = 'collegedebt_session_hint';
  var AUTH_SNAPSHOT_KEY = 'collegedebt_auth_snapshot';
  var SESSION_HINT_TTL_MS = 900000;
  var AUTH_SNAPSHOT_TTL_MS = 604800000;
  var AVATAR_CACHE_KEY = 'collegedebt_avatar_cache';
  var LEGACY_AVATAR_HINT_KEY = 'collegedebt_avatar_hint';
  var IDENTITY_URL = '/cdn-cgi/access/get-identity';
  var SESSION_URL = '/api/session';
  var AVATAR_URL = '/api/session/avatar';
  var AVATAR_OK_TTL_MS = 86400000;
  var AVATAR_NEG_TTL_MS = 3600000;
  var AVATAR_MAX_DIM = 112;
  var LOGIN_BASE_URL = '/api/login';
  var LOGOUT_URL = '/cdn-cgi/access/logout';

  var modal = null;
  var backdrop = null;
  var dialog = null;
  var triggerButtons = [];
  var avatarImgEls = [];
  var avatarWrapEls = [];
  var activeTrigger = null;

  var signedOutView = null;
  var signedInView = null;
  var signInLink = null;
  var signOutLink = null;
  var dashboardLinkEl = null;
  var nameEl = null;
  var emailEl = null;
  var adminBadgeEl = null;
  var offlineBadgeEl = null;

  var avatarAttemptedEmail = '';
  var avatarLoadedEmail = '';

  var authState = {
    checked: false,
    authenticated: false,
    offline: false,
    email: '',
    name: '',
    isAdmin: null,
    roleLoaded: false,
    roleLoading: false
  };

  function readHint() {
    try {
      return sessionStorage.getItem(AUTH_HINT_KEY) === '1';
    } catch (e) {
      return false;
    }
  }

  function writeHint(signedIn) {
    try {
      sessionStorage.setItem(AUTH_HINT_KEY, signedIn ? '1' : '0');
    } catch (e) {}
  }

  function readSessionHint(email) {
    try {
      var raw = sessionStorage.getItem(SESSION_HINT_KEY);
      if (!raw) return null;
      var parsed = JSON.parse(raw);
      if (!parsed || typeof parsed.ts !== 'number') return null;
      var age = Date.now() - parsed.ts;
      if (age < 0 || age >= SESSION_HINT_TTL_MS) return null;
      if (email && parsed.email !== email) return null;
      return parsed;
    } catch (e) {
      return null;
    }
  }

  function writeSessionHint(email, isAdmin) {
    if (!email) return;
    try {
      sessionStorage.setItem(
        SESSION_HINT_KEY,
        JSON.stringify({ email: email, isAdmin: Boolean(isAdmin), ts: Date.now() })
      );
    } catch (e) {}
  }

  function clearSessionHint() {
    try {
      sessionStorage.removeItem(SESSION_HINT_KEY);
    } catch (e) {}
  }

  function readAuthSnapshot() {
    try {
      var raw = localStorage.getItem(AUTH_SNAPSHOT_KEY);
      if (!raw) return null;
      var parsed = JSON.parse(raw);
      if (!parsed || !parsed.authenticated || typeof parsed.ts !== 'number') return null;
      var age = Date.now() - parsed.ts;
      if (age < 0 || age >= AUTH_SNAPSHOT_TTL_MS) return null;
      return parsed;
    } catch (e) {
      return null;
    }
  }

  function writeAuthSnapshot(email, name, isAdmin) {
    if (!email && !name) return;
    try {
      localStorage.setItem(
        AUTH_SNAPSHOT_KEY,
        JSON.stringify({
          authenticated: true,
          email: email || '',
          name: name || '',
          isAdmin: isAdmin === true,
          ts: Date.now()
        })
      );
    } catch (e) {}
  }

  function clearAllAuthState() {
    writeHint(false);
    clearSessionHint();
    try { localStorage.removeItem(AUTH_SNAPSHOT_KEY); } catch (e) {}
    if (window.__cdNet && typeof window.__cdNet.clearAllAuth === 'function') {
      window.__cdNet.clearAllAuth();
    }
  }

  function readAvatarCache(email) {
    try {
      try { sessionStorage.removeItem(LEGACY_AVATAR_HINT_KEY); } catch (err) {}
      var raw = localStorage.getItem(AVATAR_CACHE_KEY);
      if (!raw) return null;
      var parsed = JSON.parse(raw);
      if (!parsed || typeof parsed.ts !== 'number') return null;
      if (email && parsed.email !== email) return null;
      var age = Date.now() - parsed.ts;
      if (age < 0) return null;
      if (parsed.status === 'ok' && typeof parsed.dataUrl === 'string' && parsed.dataUrl.indexOf('data:image/') === 0 && age < AVATAR_OK_TTL_MS) {
        return parsed;
      }
      if (parsed.status === 'none' && age < AVATAR_NEG_TTL_MS) {
        return parsed;
      }
      return null;
    } catch (e) {
      return null;
    }
  }

  function writeAvatarCache(entry) {
    try {
      localStorage.setItem(AVATAR_CACHE_KEY, JSON.stringify(entry));
    } catch (e) {}
  }

  function clearAvatarCache() {
    try {
      localStorage.removeItem(AVATAR_CACHE_KEY);
    } catch (e) {}
    try {
      sessionStorage.removeItem(LEGACY_AVATAR_HINT_KEY);
    } catch (e) {}
  }

  function applyAvatarLoaded(loaded) {
    if (document.documentElement) {
      if (loaded) {
        document.documentElement.setAttribute('data-avatar', 'ready');
      } else {
        document.documentElement.removeAttribute('data-avatar');
      }
    }
    triggerButtons.forEach(function (btn) {
      btn.classList.toggle('has-avatar', loaded);
    });
    avatarWrapEls.forEach(function (wrap) {
      wrap.classList.toggle('has-avatar', loaded);
    });
    avatarImgEls.forEach(function (img) {
      img.hidden = !loaded;
    });
  }

  function applyAvatarSrc(src) {
    avatarImgEls.forEach(function (img) {
      if (img.getAttribute('src') !== src) {
        img.setAttribute('src', src);
      }
    });
    applyAvatarLoaded(true);
  }

  function clearAvatar() {
    avatarAttemptedEmail = '';
    avatarLoadedEmail = '';
    applyAvatarLoaded(false);
    avatarImgEls.forEach(function (img) {
      img.removeAttribute('src');
    });
    clearAvatarCache();
  }

  function blobToAvatarDataUrl(blob) {
    return new Promise(function (resolve, reject) {
      function readRaw() {
        var reader = new FileReader();
        reader.onload = function () {
          if (typeof reader.result === 'string' && reader.result.indexOf('data:image/') === 0) {
            resolve(reader.result);
          } else {
            reject(new Error('Invalid avatar data URL'));
          }
        };
        reader.onerror = function () { reject(reader.error || new Error('FileReader error')); };
        reader.readAsDataURL(blob);
      }

      if (typeof document === 'undefined' || typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') {
        readRaw();
        return;
      }

      var objUrl = URL.createObjectURL(blob);
      var img = new Image();
      img.onload = function () {
        try {
          var w = img.naturalWidth || img.width;
          var h = img.naturalHeight || img.height;
          if (!w || !h) {
            URL.revokeObjectURL(objUrl);
            readRaw();
            return;
          }
          var scale = Math.min(1, AVATAR_MAX_DIM / Math.max(w, h));
          var tw = Math.max(1, Math.round(w * scale));
          var th = Math.max(1, Math.round(h * scale));
          var canvas = document.createElement('canvas');
          canvas.width = tw;
          canvas.height = th;
          var ctx = canvas.getContext('2d');
          if (!ctx) {
            URL.revokeObjectURL(objUrl);
            readRaw();
            return;
          }
          ctx.drawImage(img, 0, 0, tw, th);
          URL.revokeObjectURL(objUrl);
          var compact = canvas.toDataURL('image/webp', 0.88);
          if (!compact || compact.indexOf('data:image/webp') !== 0) {
            compact = canvas.toDataURL('image/png');
          }
          if (compact && compact.indexOf('data:image/') === 0) {
            resolve(compact);
            return;
          }
          readRaw();
        } catch (err) {
          URL.revokeObjectURL(objUrl);
          readRaw();
        }
      };
      img.onerror = function () {
        URL.revokeObjectURL(objUrl);
        readRaw();
      };
      img.src = objUrl;
    });
  }

  async function fetchAndCacheAvatar(targetEmail) {
    try {
      var res = await fetch(AVATAR_URL, {
        credentials: 'same-origin',
        redirect: 'manual'
      });
      if (res.type === 'opaqueredirect' || res.status === 401 || res.status === 403) {
        avatarLoadedEmail = '';
        applyAvatarLoaded(false);
        clearAvatarCache();
        return;
      }
      if (!res.ok) {
        avatarLoadedEmail = '';
        writeAvatarCache({ email: targetEmail, status: 'none', ts: Date.now() });
        applyAvatarLoaded(false);
        return;
      }
      var ct = (res.headers.get('content-type') || '').toLowerCase();
      if (ct.indexOf('image/') !== 0) {
        avatarLoadedEmail = '';
        applyAvatarLoaded(false);
        return;
      }
      var blob = await res.blob();
      var dataUrl = await blobToAvatarDataUrl(blob);
      if (!authState.authenticated || authState.email !== targetEmail) return;
      avatarLoadedEmail = targetEmail;
      writeAvatarCache({ email: targetEmail, status: 'ok', dataUrl: dataUrl, ts: Date.now() });
      applyAvatarSrc(dataUrl);
    } catch (e) {
      avatarLoadedEmail = '';
      applyAvatarLoaded(false);
    }
  }

  function syncAvatar() {
    if (!authState.authenticated || !authState.email) {
      if (!authState.checked && readHint()) {
        var preCached = readAvatarCache(null);
        if (preCached && preCached.status === 'ok' && preCached.dataUrl) {
          applyAvatarSrc(preCached.dataUrl);
        }
        return;
      }
      if (authState.checked || !readHint()) {
        clearAvatar();
      }
      return;
    }

    var targetEmail = authState.email;
    if (avatarLoadedEmail === targetEmail || avatarAttemptedEmail === targetEmail) {
      return;
    }

    var cached = readAvatarCache(targetEmail);
    if (cached && cached.status === 'ok' && cached.dataUrl) {
      avatarAttemptedEmail = targetEmail;
      avatarLoadedEmail = targetEmail;
      applyAvatarSrc(cached.dataUrl);
      return;
    }
    if (cached && cached.status === 'none') {
      avatarAttemptedEmail = targetEmail;
      applyAvatarLoaded(false);
      return;
    }

    avatarAttemptedEmail = targetEmail;
    fetchAndCacheAvatar(targetEmail);
  }

  function currentReturnPath() {
    return (window.location.pathname || '/') + (window.location.search || '') + (window.location.hash || '');
  }

  function buildLoginHref() {
    return LOGIN_BASE_URL + '?next=' + encodeURIComponent(currentReturnPath());
  }

  function syncUI() {
    var root = document.documentElement;
    if (authState.authenticated) {
      root.setAttribute('data-account', 'signed-in');
    } else if (authState.checked) {
      root.setAttribute('data-account', 'signed-out');
    } else {
      root.setAttribute('data-account', readHint() ? 'signed-in' : 'signed-out');
    }

    var label = authState.authenticated
      ? 'Account menu (' + (authState.email || authState.name || 'signed in') + ')'
      : 'Account sign in';

    triggerButtons.forEach(function (btn) {
      btn.setAttribute('aria-label', label);
      btn.title = authState.authenticated ? (authState.name || authState.email || 'Account') : 'Sign in';
    });

    if (signInLink) {
      signInLink.setAttribute('href', buildLoginHref());
    }

    if (signedOutView && signedInView) {
      signedOutView.hidden = authState.authenticated;
      signedInView.hidden = !authState.authenticated;
    }

    if (nameEl) {
      nameEl.textContent = authState.name || authState.email || 'Signed-in Member';
    }
    if (emailEl) {
      emailEl.textContent = authState.email || '';
      emailEl.hidden = !authState.email;
    }
    if (adminBadgeEl) {
      adminBadgeEl.hidden = authState.isAdmin !== true;
    }
    var isOffline = Boolean(authState.offline || (window.__cdNet && window.__cdNet.isOffline()));
    if (offlineBadgeEl) {
      offlineBadgeEl.hidden = !isOffline;
    }
    if (dashboardLinkEl) {
      dashboardLinkEl.classList.toggle('cd-offline-disabled', isOffline);
      if (isOffline) {
        dashboardLinkEl.setAttribute('aria-disabled', 'true');
        dashboardLinkEl.setAttribute('tabindex', '-1');
        dashboardLinkEl.setAttribute('title', 'My College Debt requires an internet connection.');
      } else {
        dashboardLinkEl.removeAttribute('aria-disabled');
        dashboardLinkEl.removeAttribute('tabindex');
        dashboardLinkEl.removeAttribute('title');
      }
    }

    syncAvatar();
  }

  function positionDialog() {
    if (!dialog || !modal || !modal.classList.contains('is-open')) return;

    if (window.innerWidth <= 600) {
      dialog.style.top = '';
      dialog.style.right = '';
      dialog.style.left = '';
      return;
    }

    var anchor = activeTrigger;
    if (!anchor || anchor.offsetParent === null) {
      for (var i = 0; i < triggerButtons.length; i++) {
        if (triggerButtons[i].offsetParent !== null) {
          anchor = triggerButtons[i];
          break;
        }
      }
    }

    if (!anchor) return;
    var rect = anchor.getBoundingClientRect();
    var topPx = Math.round(rect.bottom + 12);
    var rightPx = Math.max(14, Math.round(window.innerWidth - rect.right));
    dialog.style.top = topPx + 'px';
    dialog.style.right = rightPx + 'px';
    dialog.style.left = 'auto';
  }

  async function refreshSessionRole() {
    if (!authState.authenticated || authState.roleLoaded || authState.roleLoading) return;
    authState.roleLoading = true;
    try {
      var res = await fetch(SESSION_URL, {
        credentials: 'same-origin',
        redirect: 'manual',
        headers: { Accept: 'application/json' }
      });
      if (res.type === 'opaqueredirect' || res.status === 401 || res.status === 403) {
        authState.authenticated = false;
        authState.offline = false;
        authState.email = '';
        authState.name = '';
        authState.isAdmin = false;
        authState.roleLoaded = false;
        clearAllAuthState();
        syncUI();
        return;
      }
      var ct = (res.headers.get('content-type') || '').toLowerCase();
      if (res.ok && ct.indexOf('application/json') !== -1) {
        var data = await res.json();
        if (data && data.viewer) {
          authState.offline = Boolean(data.offline) || (window.__cdNet && window.__cdNet.isOffline());
          authState.email = data.viewer.email || authState.email;
          if (data.viewer.name) {
            authState.name = data.viewer.name;
          }
          authState.isAdmin = Boolean(data.viewer.isAdmin);
          authState.roleLoaded = !authState.offline;
          writeSessionHint(authState.email, authState.isAdmin);
          if (!authState.offline) {
            writeAuthSnapshot(authState.email, authState.name, authState.isAdmin);
          }
          syncUI();
        }
      }
    } catch (e) {
      authState.offline = true;
      syncUI();
    } finally {
      authState.roleLoading = false;
    }
  }

  async function checkEdgeIdentity() {
    var offlineSnapshot = readAuthSnapshot();
    try {
      var res = await fetch(IDENTITY_URL, {
        credentials: 'same-origin',
        redirect: 'manual',
        headers: { Accept: 'application/json' }
      });
      var ct = (res.headers.get('content-type') || '').toLowerCase();
      if (res.ok && ct.indexOf('application/json') !== -1) {
        var data = await res.json();
        if (data && (data.email || data.name)) {
          authState.authenticated = true;
          authState.offline = false;
          authState.email = String(data.email || '').trim().toLowerCase();
          authState.name = String(data.name || (authState.email ? authState.email.split('@')[0] : '')).trim();
          var hint = readSessionHint(authState.email);
          if (hint && typeof hint.isAdmin === 'boolean') {
            authState.isAdmin = hint.isAdmin;
          } else if (offlineSnapshot && offlineSnapshot.email === authState.email) {
            authState.isAdmin = Boolean(offlineSnapshot.isAdmin);
          }
          writeHint(true);
          writeAuthSnapshot(authState.email, authState.name, authState.isAdmin);
        } else {
          authState.authenticated = false;
          authState.offline = false;
          authState.email = '';
          authState.name = '';
          authState.isAdmin = null;
          authState.roleLoaded = false;
          clearAllAuthState();
        }
      } else if (res.type === 'opaqueredirect' || res.status === 401 || res.status === 403 || res.status === 204) {
        authState.authenticated = false;
        authState.offline = false;
        authState.email = '';
        authState.name = '';
        authState.isAdmin = null;
        authState.roleLoaded = false;
        clearAllAuthState();
      } else if (offlineSnapshot) {
        authState.authenticated = true;
        authState.offline = true;
        authState.email = offlineSnapshot.email || '';
        authState.name = offlineSnapshot.name || offlineSnapshot.email || '';
        authState.isAdmin = Boolean(offlineSnapshot.isAdmin);
        writeHint(true);
      } else {
        authState.authenticated = false;
        authState.offline = false;
      }
    } catch (e) {
      if (offlineSnapshot) {
        authState.authenticated = true;
        authState.offline = true;
        authState.email = offlineSnapshot.email || '';
        authState.name = offlineSnapshot.name || offlineSnapshot.email || '';
        authState.isAdmin = Boolean(offlineSnapshot.isAdmin);
        writeHint(true);
        writeSessionHint(authState.email, authState.isAdmin);
      } else {
        authState.authenticated = false;
        authState.offline = false;
        writeHint(false);
      }
    } finally {
      authState.checked = true;
      syncUI();
      if (authState.authenticated && !(window.__cdNet && window.__cdNet.isOffline())) {
        refreshSessionRole();
      }
    }
  }

  function closeOtherModals() {
    var mobileNav = document.getElementById('site-mobile-nav-modal');
    if (mobileNav && mobileNav.classList.contains('is-open')) {
      mobileNav.classList.remove('is-open');
      mobileNav.setAttribute('aria-hidden', 'true');
      var navToggle = document.querySelector('.wp-block-navigation__responsive-container-open');
      if (navToggle) navToggle.setAttribute('aria-expanded', 'false');
    }
    var searchModal = document.getElementById('site-search-modal');
    if (searchModal && searchModal.classList.contains('is-open')) {
      searchModal.classList.remove('is-open', 'has-search-query', 'is-typing', 'using-keyboard');
      searchModal.setAttribute('aria-hidden', 'true');
      document.body.classList.remove('has-search-open');
      document.documentElement.classList.remove('has-search-open');
      document.querySelectorAll('.site-search-btn').forEach(function (b) {
        b.setAttribute('aria-expanded', 'false');
      });
    }
    var personalizeModal = document.getElementById('site-personalize-modal');
    if (personalizeModal && personalizeModal.classList.contains('is-open')) {
      personalizeModal.classList.remove('is-open');
      personalizeModal.setAttribute('aria-hidden', 'true');
      document.querySelectorAll('.site-personalize-btn').forEach(function (b) {
        b.setAttribute('aria-expanded', 'false');
      });
    }
    document.body.classList.remove('has-wiki-sidebar-open', 'has-wiki-toc-open', 'has-modal-open');
    document.documentElement.classList.remove('has-modal-open');
  }

  function openAccountModal(triggerEl) {
    if (!modal) return;
    closeOtherModals();

    activeTrigger = triggerEl || triggerButtons[0] || null;
    syncUI();

    modal.classList.add('is-open');
    modal.setAttribute('aria-hidden', 'false');
    if (window.__cdA11y) window.__cdA11y.setBackgroundInert(modal, true);
    triggerButtons.forEach(function (btn) {
      btn.setAttribute('aria-expanded', 'true');
    });

    positionDialog();

    if (authState.authenticated) {
      refreshSessionRole();
    }

    if (dialog) {
      var target = authState.authenticated ? dialog.querySelector('.site-account-link-item') : signInLink;
      if (target && typeof target.focus === 'function') {
        setTimeout(function () { target.focus({ preventScroll: true }); }, 15);
      }
    }
  }

  function closeAccountModal(restoreFocus) {
    if (!modal || !modal.classList.contains('is-open')) return;
    modal.classList.remove('is-open');
    modal.setAttribute('aria-hidden', 'true');
    if (window.__cdA11y) window.__cdA11y.setBackgroundInert(modal, false);
    triggerButtons.forEach(function (btn) {
      btn.setAttribute('aria-expanded', 'false');
    });
    if (restoreFocus && activeTrigger && activeTrigger.offsetParent !== null) {
      activeTrigger.focus();
    }
  }

  function toggleAccountModal(triggerEl) {
    if (!modal) return;
    if (modal.classList.contains('is-open')) {
      closeAccountModal(false);
    } else {
      openAccountModal(triggerEl);
    }
  }

  function init() {
    modal = document.getElementById('site-account-modal');
    if (!modal) return;

    backdrop = modal.querySelector('.site-account-backdrop');
    dialog = document.getElementById('site-account-dialog');
    triggerButtons = Array.prototype.slice.call(document.querySelectorAll('.site-account-btn'));
    avatarImgEls = Array.prototype.slice.call(document.querySelectorAll('.site-account-btn-photo, .site-account-avatar-photo'));
    avatarWrapEls = Array.prototype.slice.call(document.querySelectorAll('.site-account-avatar'));
    signedOutView = document.getElementById('site-account-signed-out');
    signedInView = document.getElementById('site-account-signed-in');
    signInLink = document.getElementById('site-account-signin-link');
    signOutLink = document.getElementById('site-account-signout-link');
    dashboardLinkEl = document.getElementById('site-account-dashboard-link');
    nameEl = document.getElementById('site-account-name');
    emailEl = document.getElementById('site-account-email');
    adminBadgeEl = document.getElementById('site-account-admin-badge');
    offlineBadgeEl = document.getElementById('site-account-offline-badge');

    var initialSnapshot = readAuthSnapshot();
    if (initialSnapshot) {
      authState.authenticated = true;
      authState.offline = Boolean(window.__cdNet && window.__cdNet.isOffline());
      authState.email = initialSnapshot.email || '';
      authState.name = initialSnapshot.name || initialSnapshot.email || '';
      authState.isAdmin = Boolean(initialSnapshot.isAdmin);
      writeHint(true);
      writeSessionHint(authState.email, authState.isAdmin);
    }

    syncUI();

    triggerButtons.forEach(function (btn) {
      btn.addEventListener('click', function (e) {
        e.preventDefault();
        e.stopPropagation();
        toggleAccountModal(btn);
      });
    });

    if (backdrop) {
      backdrop.addEventListener('click', function (e) {
        e.preventDefault();
        closeAccountModal(false);
      });
    }

    if (signOutLink) {
      signOutLink.setAttribute('href', LOGOUT_URL);
      signOutLink.addEventListener('click', function () {
        clearAllAuthState();
        clearAvatar();
      });
    }

    if (dashboardLinkEl) {
      dashboardLinkEl.addEventListener('click', function (e) {
        if (authState.offline || (window.__cdNet && window.__cdNet.isOffline())) {
          e.preventDefault();
        }
      });
    }

    window.addEventListener('collegedebt:authchange', function (e) {
      var detail = (e && e.detail) || {};
      authState.checked = true;
      authState.authenticated = Boolean(detail.authenticated);
      if (authState.authenticated) {
        authState.email = String(detail.email || authState.email || '').trim().toLowerCase();
        var nextName = String(detail.name || '').trim();
        if (nextName) {
          authState.name = nextName;
        }
        if (typeof detail.isAdmin === 'boolean') {
          authState.isAdmin = detail.isAdmin;
          authState.roleLoaded = true;
          writeSessionHint(authState.email, authState.isAdmin);
        }
        writeHint(true);
        writeAuthSnapshot(authState.email, authState.name, authState.isAdmin);
      } else {
        authState.offline = false;
        authState.email = '';
        authState.name = '';
        authState.isAdmin = false;
        authState.roleLoaded = false;
        clearAllAuthState();
      }
      syncUI();
    });

    window.addEventListener('collegedebt:netchange', function (e) {
      var isNowOffline = Boolean(e && e.detail && e.detail.offline);
      authState.offline = isNowOffline;
      syncUI();
      if (!isNowOffline) {
        authState.roleLoaded = false;
        checkEdgeIdentity();
      }
    });

    window.addEventListener('keydown', function (e) {
      if (!modal.classList.contains('is-open')) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        closeAccountModal(true);
      } else if (e.key === 'Tab' && window.__cdA11y) {
        window.__cdA11y.trapTab(e, dialog || modal);
      }
    });

    window.addEventListener('resize', positionDialog);
    window.addEventListener('scroll', positionDialog, { passive: true });

    checkEdgeIdentity();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
