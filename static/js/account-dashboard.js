(function () {
  'use strict';

  /* --- Mobile Sidebar Drawer Controller (<= 820px, matched to wiki.js) --- */
  var sidebar = document.querySelector('.account-main .wiki-sidebar-card');
  var sidebarToggle = document.querySelector('.wiki-mobile-sidebar-toggle');
  var backdrop = document.querySelector('.account-main .wiki-drawer-backdrop');

  if (sidebar) {
    var scrollTimer;
    sidebar.addEventListener('scroll', function () {
      clearTimeout(scrollTimer);
      scrollTimer = setTimeout(function () {
        try {
          sessionStorage.setItem('account_sidebar_scroll', sidebar.scrollTop);
        } catch (err) {}
      }, 80);
    }, { passive: true });
  }

  function syncDrawerA11y() {
    var isMobile = window.innerWidth <= 820;
    var open = document.body.classList.contains('has-wiki-sidebar-open');
    if (!sidebar) return;

    if (isMobile) {
      sidebar.inert = !open;
      sidebar.setAttribute('aria-hidden', open ? 'false' : 'true');
      if (open) {
        sidebar.setAttribute('role', 'dialog');
        sidebar.setAttribute('aria-modal', 'true');
      } else {
        sidebar.removeAttribute('role');
        sidebar.removeAttribute('aria-modal');
      }
    } else {
      sidebar.inert = false;
      sidebar.removeAttribute('aria-hidden');
      sidebar.removeAttribute('role');
      sidebar.removeAttribute('aria-modal');
    }
  }

  function closeSidebar(restoreFocus) {
    var wasOpen = document.body.classList.contains('has-wiki-sidebar-open');
    document.body.classList.remove('has-wiki-sidebar-open');
    if (sidebarToggle) sidebarToggle.setAttribute('aria-expanded', 'false');
    syncDrawerA11y();
    if (restoreFocus && wasOpen && sidebarToggle && sidebarToggle.offsetParent !== null) {
      sidebarToggle.focus();
    }
  }

  function toggleSidebar() {
    if (document.body.classList.contains('has-wiki-sidebar-open')) {
      closeSidebar(true);
      return;
    }
    var mobileNavModal = document.getElementById('site-mobile-nav-modal');
    if (mobileNavModal) {
      mobileNavModal.classList.remove('is-open');
      mobileNavModal.setAttribute('aria-hidden', 'true');
    }
    document.documentElement.classList.remove('has-modal-open');
    document.body.classList.remove('has-modal-open');
    document.body.classList.add('has-wiki-sidebar-open');
    if (sidebarToggle) sidebarToggle.setAttribute('aria-expanded', 'true');
    syncDrawerA11y();
    if (sidebar) {
      var firstItem = sidebar.querySelector('.wiki-nav-item.is-active, .wiki-nav-item');
      if (firstItem) {
        setTimeout(function () {
          firstItem.focus({ preventScroll: true });
        }, 20);
      }
    }
  }

  if (sidebarToggle) {
    sidebarToggle.addEventListener('click', function (e) {
      e.stopPropagation();
      toggleSidebar();
    });
  }

  if (backdrop) {
    backdrop.addEventListener('touchmove', function (e) {
      e.preventDefault();
    }, { passive: false });
    backdrop.addEventListener('click', function () {
      closeSidebar(true);
    });
  }

  document.addEventListener('keydown', function (e) {
    if (!document.body.classList.contains('has-wiki-sidebar-open')) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      closeSidebar(true);
    } else if (e.key === 'Tab' && sidebar && window.__cdA11y) {
      window.__cdA11y.trapTab(e, sidebar);
    }
  });

  window.addEventListener('resize', function () {
    if (window.innerWidth > 820 && document.body.classList.contains('has-wiki-sidebar-open')) {
      document.body.classList.remove('has-wiki-sidebar-open');
      if (sidebarToggle) sidebarToggle.setAttribute('aria-expanded', 'false');
    }
    syncDrawerA11y();
  });

  syncDrawerA11y();

  /* --- Player Dashboard Overview (/account/) --- */
  var acctApp = document.getElementById('acct-app');
  if (!acctApp) return;

  var sessionCallout = document.getElementById('acct-session-callout');
  var nameEl = document.getElementById('acct-member-name');
  var emailEl = document.getElementById('acct-member-email');
  var adminBadge = document.getElementById('acct-admin-badge');
  var avatarWrap = document.getElementById('acct-avatar-wrap');
  var avatarImg = document.getElementById('acct-avatar-img');
  var profileBadge = document.getElementById('acct-profile-badge');
  var javaSummaryEl = document.getElementById('acct-java-summary');
  var bedrockSummaryEl = document.getElementById('acct-bedrock-summary');
  var paintingsBadge = document.getElementById('acct-paintings-badge');
  var paintingsYoursEl = document.getElementById('acct-paintings-yours');
  var paintingsTotalEl = document.getElementById('acct-paintings-total');
  var discsBadge = document.getElementById('acct-discs-badge');
  var discsYoursEl = document.getElementById('acct-discs-yours');
  var discsTotalEl = document.getElementById('acct-discs-total');
  var hornsBadge = document.getElementById('acct-horns-badge');
  var hornsYoursEl = document.getElementById('acct-horns-yours');
  var hornsTotalEl = document.getElementById('acct-horns-total');
  var audioPackDlEl = document.getElementById('acct-audio-pack-dl');

  function showSignedOut() {
    if (!sessionCallout) return;
    sessionCallout.textContent = '';
    sessionCallout.appendChild(
      document.createTextNode('Sign in with your College Debt Microsoft account to view your player dashboard. ')
    );
    var link = document.createElement('a');
    link.href = '/api/login?next=' + encodeURIComponent('/account/');
    link.textContent = 'Sign in now';
    sessionCallout.appendChild(link);
    sessionCallout.hidden = false;
    acctApp.hidden = true;
  }

  async function loadAvatar(email) {
    if (!avatarImg || !avatarWrap) return;
    try {
      var raw = localStorage.getItem('collegedebt_avatar_cache');
      if (raw) {
        var parsed = JSON.parse(raw);
        if (parsed && parsed.email === email && parsed.status === 'ok' && parsed.dataUrl) {
          avatarImg.src = parsed.dataUrl;
          avatarImg.hidden = false;
          avatarWrap.classList.add('has-photo');
          return;
        }
      }
    } catch (err) {}

    try {
      var res = await fetch('/api/session/avatar', { credentials: 'same-origin' });
      if (!res.ok) return;
      var blob = await res.blob();
      var reader = new FileReader();
      reader.onload = function () {
        if (typeof reader.result === 'string') {
          avatarImg.src = reader.result;
          avatarImg.hidden = false;
          avatarWrap.classList.add('has-photo');
        }
      };
      reader.readAsDataURL(blob);
    } catch (err) {}
  }

  var DASHBOARD_CACHE_KEY = 'collegedebt_dashboard_cache';
  var LEGACY_DASHBOARD_HINT_KEY = 'collegedebt_dashboard_hint';
  var SESSION_HINT_KEY = 'collegedebt_session_hint';
  var AUTH_SNAPSHOT_KEY = 'collegedebt_auth_snapshot';
  var DASHBOARD_CACHE_TTL_MS = 900000;

  var offlineBannerEl = document.createElement('div');
  offlineBannerEl.className = 'pt-banner is-warning';
  offlineBannerEl.setAttribute('role', 'status');
  offlineBannerEl.setAttribute('aria-live', 'polite');
  offlineBannerEl.textContent = 'You are offline — My College Debt requires an internet connection.';
  offlineBannerEl.hidden = true;
  acctApp.insertBefore(offlineBannerEl, acctApp.firstChild);

  function syncOfflineState(forceOffline) {
    var offline = typeof forceOffline === 'boolean'
      ? forceOffline
      : Boolean(window.__cdNet && window.__cdNet.isOffline());
    offlineBannerEl.hidden = !offline;
    if (window.__cdNet && audioPackDlEl) {
      window.__cdNet.setOfflineDisabled(audioPackDlEl, offline, 'Reconnect to download the Audio Pack.');
    }
  }

  function readDashboardHint() {
    try {
      try { localStorage.removeItem(DASHBOARD_CACHE_KEY); } catch (e) {}
      var raw = sessionStorage.getItem(DASHBOARD_CACHE_KEY) || sessionStorage.getItem(LEGACY_DASHBOARD_HINT_KEY);
      if (!raw) return null;
      var parsed = JSON.parse(raw);
      if (!parsed || typeof parsed.ts !== 'number') return null;
      var age = Date.now() - parsed.ts;
      if (age < 0 || age >= DASHBOARD_CACHE_TTL_MS) return null;
      return parsed;
    } catch (err) {
      return null;
    }
  }

  function writeDashboardHint(summary) {
    try {
      sessionStorage.setItem(DASHBOARD_CACHE_KEY, JSON.stringify(summary));
      sessionStorage.removeItem(LEGACY_DASHBOARD_HINT_KEY);
      try { localStorage.removeItem(DASHBOARD_CACHE_KEY); } catch (e) {}
      if (summary && summary.email) {
        sessionStorage.setItem(
          SESSION_HINT_KEY,
          JSON.stringify({ email: summary.email, isAdmin: Boolean(summary.isAdmin), ts: Date.now() })
        );
        localStorage.setItem(
          AUTH_SNAPSHOT_KEY,
          JSON.stringify({
            authenticated: true,
            email: summary.email,
            name: summary.name || summary.email,
            isAdmin: Boolean(summary.isAdmin),
            ts: Date.now()
          })
        );
      }
    } catch (err) {}
  }

  function clearDashboardHint() {
    if (window.__cdNet && typeof window.__cdNet.clearAllAuth === 'function') {
      window.__cdNet.clearAllAuth();
      return;
    }
    try {
      localStorage.removeItem(DASHBOARD_CACHE_KEY);
      localStorage.removeItem(AUTH_SNAPSHOT_KEY);
      sessionStorage.removeItem(DASHBOARD_CACHE_KEY);
      sessionStorage.removeItem(LEGACY_DASHBOARD_HINT_KEY);
      sessionStorage.removeItem(SESSION_HINT_KEY);
    } catch (err) {}
  }

  function renderDashboardSummary(summary) {
    if (!summary) return;
    if (nameEl) nameEl.textContent = summary.name || summary.email || 'Signed-in Member';
    if (emailEl) emailEl.textContent = summary.email || '';
    if (adminBadge) adminBadge.hidden = !summary.isAdmin;
    if (summary.email) loadAvatar(summary.email);

    var hasJava = Boolean(summary.javaName);
    var hasBedrock = Boolean(summary.bedrockGamertag);
    if (profileBadge) {
      if (summary.isBlocked) {
        profileBadge.textContent = 'Blocked';
        profileBadge.className = 'pr-badge is-blocked';
      } else if (hasJava || hasBedrock) {
        profileBadge.textContent = 'Whitelisted';
        profileBadge.className = 'pr-badge is-linked';
      } else {
        profileBadge.textContent = 'Not linked';
        profileBadge.className = 'pr-badge';
      }
    }
    if (javaSummaryEl) {
      javaSummaryEl.textContent = hasJava ? summary.javaName : 'Not linked';
    }
    if (bedrockSummaryEl) {
      bedrockSummaryEl.textContent = hasBedrock ? summary.bedrockGamertag : 'Not linked';
    }

    var total = Number(summary.paintingsTotal || 0);
    var yours = Number(summary.paintingsYours || 0);
    if (paintingsBadge) {
      paintingsBadge.textContent = total + ' total';
      paintingsBadge.className = 'pr-badge is-linked';
    }
    if (paintingsYoursEl) {
      paintingsYoursEl.textContent = yours === 1 ? '1 painting' : yours + ' paintings';
    }
    if (paintingsTotalEl) {
      paintingsTotalEl.textContent = total === 1 ? '1 painting' : total + ' paintings';
    }

    var discsTotal = Number(summary.discsTotal || 0);
    var discsYours = Number(summary.discsYours || 0);
    if (discsBadge) {
      discsBadge.textContent = discsTotal + ' total';
      discsBadge.className = 'pr-badge is-linked';
    }
    if (discsYoursEl) {
      discsYoursEl.textContent = discsYours === 1 ? '1 disc' : discsYours + ' discs';
    }
    if (discsTotalEl) {
      discsTotalEl.textContent = discsTotal === 1 ? '1 disc' : discsTotal + ' discs';
    }

    var hornsTotal = Number(summary.hornsTotal || 0);
    var hornsYours = Number(summary.hornsYours || 0);
    if (hornsBadge) {
      hornsBadge.textContent = hornsTotal + ' total';
      hornsBadge.className = 'pr-badge is-linked';
    }
    if (hornsYoursEl) {
      hornsYoursEl.textContent = hornsYours === 1 ? '1 horn' : hornsYours + ' horns';
    }
    if (hornsTotalEl) {
      hornsTotalEl.textContent = hornsTotal === 1 ? '1 horn' : hornsTotal + ' horns';
    }
    if (audioPackDlEl) {
      audioPackDlEl.hidden = !summary.audioPackExceeds;
    }
  }

  async function fetchIdentitySafe() {
    try {
      var idRes = await fetch('/cdn-cgi/access/get-identity', { credentials: 'same-origin' });
      if (!idRes.ok) return { name: '', email: '' };
      var idJson = await idRes.json();
      if (idJson && typeof idJson === 'object') {
        return {
          name: (idJson.name || '').trim(),
          email: (idJson.email || '').trim().toLowerCase()
        };
      }
    } catch (err) {}
    return { name: '', email: '' };
  }

  async function loadDashboard() {
    syncOfflineState();
    var cached = readDashboardHint();
    if (cached) {
      renderDashboardSummary(cached);
    } else {
      try {
        var snapRaw = localStorage.getItem(AUTH_SNAPSHOT_KEY);
        if (snapRaw) {
          var snap = JSON.parse(snapRaw);
          if (snap && snap.authenticated && snap.email) {
            if (nameEl) nameEl.textContent = snap.name || snap.email;
            if (emailEl) emailEl.textContent = snap.email;
            if (adminBadge) adminBadge.hidden = !snap.isAdmin;
            loadAvatar(snap.email);
          }
        }
      } catch (e) {}
    }

    var results = await Promise.all([
      fetchIdentitySafe(),
      fetch('/api/account/dashboard', { credentials: 'same-origin', redirect: 'manual' })
        .then(async function (res) {
          if (res.type === 'opaqueredirect' || res.status === 401 || res.status === 403) {
            return { unauthorized: true };
          }
          if (!res.ok) {
            var errPayload = null;
            try { errPayload = await res.json(); } catch (e) {}
            return { offline: res.status === 503 && errPayload && errPayload.offline, error: new Error('Dashboard request failed') };
          }
          return { ok: true, data: await res.json() };
        })
        .catch(function (err) {
          return { offline: true, error: err };
        })
    ]);

    var identity = results[0];
    var dashResult = results[1];

    if (dashResult && dashResult.unauthorized) {
      clearDashboardHint();
      showSignedOut();
      return;
    }

    if (!dashResult || !dashResult.ok || !dashResult.data) {
      if (dashResult && dashResult.offline) {
        syncOfflineState(true);
      }
      if (!cached) {
        if (profileBadge) profileBadge.textContent = 'Unavailable';
        if (javaSummaryEl) javaSummaryEl.textContent = 'Unable to load';
        if (bedrockSummaryEl) bedrockSummaryEl.textContent = 'Unable to load';
        if (paintingsBadge) paintingsBadge.textContent = 'Unavailable';
        if (paintingsYoursEl) paintingsYoursEl.textContent = 'Unable to load';
        if (paintingsTotalEl) paintingsTotalEl.textContent = 'Unable to load';
        if (discsBadge) discsBadge.textContent = 'Unavailable';
        if (discsYoursEl) discsYoursEl.textContent = 'Unable to load';
        if (discsTotalEl) discsTotalEl.textContent = 'Unable to load';
        if (hornsBadge) hornsBadge.textContent = 'Unavailable';
        if (hornsYoursEl) hornsYoursEl.textContent = 'Unable to load';
        if (hornsTotalEl) hornsTotalEl.textContent = 'Unable to load';
      }
      return;
    }

    var data = dashResult.data;
    var viewer = (data && data.viewer) || {};
    var profile = (data && data.profile) || {};
    var paintings = (data && data.paintings) || {};
    var musicDiscs = (data && data.musicDiscs) || {};
    var goatHorns = (data && data.goatHorns) || {};
    var audioPack = (data && data.audioPack) || {};
    var resolvedEmail = (viewer.email || identity.email || '').trim().toLowerCase();
    var resolvedName = identity.name || viewer.name || resolvedEmail || 'Signed-in Member';

    var summary = {
      email: resolvedEmail,
      name: resolvedName,
      isAdmin: Boolean(viewer.isAdmin),
      isBlocked: Boolean(profile.isBlocked),
      javaName: profile.javaUuid ? (profile.javaName || profile.javaUuid) : '',
      bedrockGamertag: profile.bedrockFloodgateUuid ? (profile.bedrockGamertag || profile.bedrockFloodgateUuid) : '',
      paintingsTotal: Number(paintings.total || 0),
      paintingsYours: Number(paintings.yours || 0),
      discsTotal: Number(musicDiscs.total || 0),
      discsYours: Number(musicDiscs.yours || 0),
      hornsTotal: Number(goatHorns.total || 0),
      hornsYours: Number(goatHorns.yours || 0),
      audioPackBytes: Math.max(Number(audioPack.releaseZipBytes || 0), Number(audioPack.sourceAudioBytes || 0)),
      audioPackLimitBytes: Number(audioPack.limitBytes || 262144000),
      audioPackExceeds: Boolean(audioPack.exceedsServerLimit),
      ts: Date.now()
    };

    renderDashboardSummary(summary);
    syncOfflineState();
    writeDashboardHint(summary);
  }

  window.addEventListener('collegedebt:netchange', function (e) {
    var offline = Boolean(e && e.detail && e.detail.offline);
    syncOfflineState(offline);
    if (!offline) {
      loadDashboard();
    }
  });

  loadDashboard();
})();
