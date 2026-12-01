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

  async function loadDashboard() {
    var displayName = '';
    var email = '';
    try {
      var idRes = await fetch('/cdn-cgi/access/get-identity', { credentials: 'same-origin' });
      if (idRes.ok) {
        var idJson = await idRes.json();
        if (idJson && typeof idJson === 'object') {
          displayName = (idJson.name || '').trim();
          email = (idJson.email || '').trim().toLowerCase();
        }
      }
    } catch (err) {}

    try {
      var profRes = await fetch('/api/profile', { credentials: 'same-origin' });
      if (profRes.status === 401) {
        showSignedOut();
        return;
      }
      if (!profRes.ok) throw new Error('Profile request failed');

      var profData = await profRes.json();
      var viewer = (profData && profData.viewer) || {};
      var profile = (profData && profData.profile) || {};
      var resolvedEmail = (viewer.email || email || '').trim().toLowerCase();
      var resolvedName = displayName || viewer.name || resolvedEmail || 'Signed-in Member';

      if (nameEl) nameEl.textContent = resolvedName;
      if (emailEl) emailEl.textContent = resolvedEmail;
      if (adminBadge) adminBadge.hidden = !viewer.isAdmin;
      if (resolvedEmail) loadAvatar(resolvedEmail);

      var hasJava = Boolean(profile.javaUuid);
      var hasBedrock = Boolean(profile.bedrockFloodgateUuid);
      if (profileBadge) {
        if (profile.isBlocked) {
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
        javaSummaryEl.textContent = hasJava ? (profile.javaName || profile.javaUuid) : 'Not linked';
      }
      if (bedrockSummaryEl) {
        bedrockSummaryEl.textContent = hasBedrock ? (profile.bedrockGamertag || profile.bedrockFloodgateUuid) : 'Not linked';
      }
    } catch (err) {
      if (profileBadge) profileBadge.textContent = 'Unavailable';
      if (javaSummaryEl) javaSummaryEl.textContent = 'Unable to load';
      if (bedrockSummaryEl) bedrockSummaryEl.textContent = 'Unable to load';
    }

    try {
      var ptRes = await fetch('/api/paintings', { credentials: 'same-origin' });
      if (ptRes.status === 401) {
        showSignedOut();
        return;
      }
      if (!ptRes.ok) throw new Error('Paintings request failed');
      var ptData = await ptRes.json();
      var items = (ptData && ptData.paintings) || [];
      var viewerEmail = ((ptData && ptData.viewer && ptData.viewer.email) || email || '').toLowerCase();
      var yoursCount = items.filter(function (it) {
        return it && it.submittedBy && it.submittedBy.toLowerCase() === viewerEmail;
      }).length;

      if (paintingsBadge) {
        paintingsBadge.textContent = items.length + ' total';
        paintingsBadge.className = 'pr-badge is-linked';
      }
      if (paintingsYoursEl) {
        paintingsYoursEl.textContent = yoursCount === 1 ? '1 painting' : yoursCount + ' paintings';
      }
      if (paintingsTotalEl) {
        paintingsTotalEl.textContent = items.length === 1 ? '1 painting' : items.length + ' paintings';
      }
    } catch (err) {
      if (paintingsBadge) paintingsBadge.textContent = 'Unavailable';
      if (paintingsYoursEl) paintingsYoursEl.textContent = 'Unable to load';
      if (paintingsTotalEl) paintingsTotalEl.textContent = 'Unable to load';
    }
  }

  loadDashboard();
})();
