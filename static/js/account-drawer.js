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
})();
