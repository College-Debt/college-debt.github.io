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
      if (open) {
        sidebar.removeAttribute('aria-hidden');
        sidebar.setAttribute('role', 'dialog');
        sidebar.setAttribute('aria-modal', 'true');
      } else {
        sidebar.setAttribute('aria-hidden', 'true');
        sidebar.removeAttribute('role');
        sidebar.removeAttribute('aria-modal');
      }
      if (window.__cdA11y) {
        window.__cdA11y.setBackgroundInert(open, [sidebar, '.site-header-wrapper']);
      }
    } else {
      sidebar.inert = false;
      sidebar.removeAttribute('aria-hidden');
      sidebar.removeAttribute('role');
      sidebar.removeAttribute('aria-modal');
      if (window.__cdA11y) {
        window.__cdA11y.setBackgroundInert(false);
      }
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

  var DASHBOARD_HINT_KEY = 'collegedebt_dashboard_hint';
  var SESSION_HINT_KEY = 'collegedebt_session_hint';
  var DASHBOARD_HINT_TTL_MS = 900000;

  function readDashboardHint() {
    try {
      if (sessionStorage.getItem('collegedebt_auth_hint') === '0') return null;
      var raw = sessionStorage.getItem(DASHBOARD_HINT_KEY);
      if (!raw) return null;
      var parsed = JSON.parse(raw);
      if (!parsed || typeof parsed.ts !== 'number') return null;
      var age = Date.now() - parsed.ts;
      if (age < 0 || age >= DASHBOARD_HINT_TTL_MS) return null;
      return parsed;
    } catch (err) {
      return null;
    }
  }

  function writeDashboardHint(summary) {
    try {
      sessionStorage.setItem(DASHBOARD_HINT_KEY, JSON.stringify(summary));
      if (summary && summary.email) {
        sessionStorage.setItem(
          SESSION_HINT_KEY,
          JSON.stringify({ email: summary.email, isAdmin: Boolean(summary.isAdmin), ts: Date.now() })
        );
      }
    } catch (err) {}
  }

  function clearDashboardHint() {
    try {
      sessionStorage.removeItem(DASHBOARD_HINT_KEY);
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
    var cached = readDashboardHint();
    if (cached) {
      renderDashboardSummary(cached);
    }

    var results = await Promise.all([
      fetchIdentitySafe(),
      fetch('/api/account/dashboard', { credentials: 'same-origin', redirect: 'manual' })
        .then(async function (res) {
          if (res.type === 'opaqueredirect' || res.status === 401) {
            return { unauthorized: true };
          }
          if (!res.ok) throw new Error('Dashboard request failed');
          return { ok: true, data: await res.json() };
        })
        .catch(function (err) {
          return { error: err };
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
      if (!cached) {
        if (profileBadge) profileBadge.textContent = 'Unavailable';
        if (javaSummaryEl) javaSummaryEl.textContent = 'Unable to load';
        if (bedrockSummaryEl) bedrockSummaryEl.textContent = 'Unable to load';
        if (paintingsBadge) paintingsBadge.textContent = 'Unavailable';
        if (paintingsYoursEl) paintingsYoursEl.textContent = 'Unable to load';
        if (paintingsTotalEl) paintingsTotalEl.textContent = 'Unable to load';
      }
      return;
    }

    var data = dashResult.data;
    var viewer = (data && data.viewer) || {};
    var profile = (data && data.profile) || {};
    var paintings = (data && data.paintings) || {};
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
      ts: Date.now()
    };

    renderDashboardSummary(summary);
    writeDashboardHint(summary);
  }

  loadDashboard();
})();
