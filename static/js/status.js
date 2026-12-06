(function () {
  'use strict';

  var STATUS_API_URL = '/api/status';
  var POLL_INTERVAL_MS = 60000;
  var TOTAL_TICKS = 50;

  var refreshBtn = document.getElementById('status-refresh-btn');
  var updatedLabel = document.getElementById('status-updated-label');
  var noticesEl = document.getElementById('status-notices');
  var overallDotEl = document.getElementById('status-overall-dot');
  var overallTitleEl = document.getElementById('status-overall-title');
  var overallSubEl = document.getElementById('status-overall-sub');
  var groupsEl = document.getElementById('status-groups');
  var announcerEl = document.getElementById('status-live-announcer');

  if (!groupsEl || !overallTitleEl) return;

  var lastPayload = null;
  var lastAttemptMs = 0;
  var isFetching = false;

  function statusLabel(code) {
    if (code === 1) return 'Operational';
    if (code === 3) return 'Maintenance';
    if (code === 0) return 'Down';
    return 'Pending';
  }

  function statusClass(code) {
    if (code === 1) return 'is-up';
    if (code === 3) return 'is-maint';
    if (code === 0) return 'is-down';
    return 'is-pending';
  }

  function formatTimestamp(iso) {
    if (!iso) return 'Unknown time';
    var ms = Date.parse(iso);
    if (!Number.isFinite(ms)) return iso;
    try {
      return new Date(ms).toLocaleString(undefined, {
        month: 'short',
        day: 'numeric',
        hour: 'numeric',
        minute: '2-digit'
      });
    } catch (e) {
      return iso;
    }
  }

  function formatRelativeTime(iso) {
    if (!iso) return 'Telemetry unavailable';
    var ms = Date.parse(iso);
    if (!Number.isFinite(ms)) return 'Updated recently';
    var diffSec = Math.max(0, Math.floor((Date.now() - ms) / 1000));
    if (diffSec < 60) return 'Updated ' + diffSec + 's ago';
    var mins = Math.floor(diffSec / 60);
    var remSec = diffSec % 60;
    if (mins < 60) return 'Updated ' + mins + 'm ' + remSec + 's ago';
    var hrs = Math.floor(mins / 60);
    return 'Updated ' + hrs + 'h ' + (mins % 60) + 'm ago';
  }

  function formatUptime(uptime24h) {
    if (typeof uptime24h !== 'number' || !Number.isFinite(uptime24h)) return '—';
    var pct = (uptime24h * 100).toFixed(2).replace(/\.00$/, '').replace(/(\.\d)0$/, '$1');
    return pct + '% (24h)';
  }

  function formatTickDetail(hb) {
    if (!hb) return 'No check recorded';
    var parts = [formatTimestamp(hb.time), statusLabel(hb.status)];
    if (typeof hb.ping === 'number') {
      parts.push(hb.ping + ' ms');
    }
    return parts.join(' · ');
  }

  function updateRelativeLabel() {
    if (!updatedLabel) return;
    if (window.__cdNet && window.__cdNet.isOffline()) {
      updatedLabel.textContent = lastPayload && lastPayload.generatedAt
        ? 'Offline · ' + formatRelativeTime(lastPayload.generatedAt)
        : 'Offline';
      return;
    }
    if (lastPayload && lastPayload.generatedAt) {
      updatedLabel.textContent = formatRelativeTime(lastPayload.generatedAt);
    }
  }

  function createBanner(kind, title, text) {
    var box = document.createElement('div');
    box.className = 'status-banner' + (kind ? ' is-' + kind : '');
    box.setAttribute('role', kind === 'error' ? 'alert' : 'status');
    if (title) {
      var strong = document.createElement('strong');
      strong.className = 'status-banner-title';
      strong.textContent = title;
      box.appendChild(strong);
    }
    if (text) {
      var body = document.createElement('span');
      body.textContent = text;
      box.appendChild(body);
    }
    return box;
  }

  function renderNotices(data) {
    if (!noticesEl) return;
    noticesEl.textContent = '';

    var isOffline = Boolean(window.__cdNet && window.__cdNet.isOffline());
    if (isOffline) {
      noticesEl.appendChild(
        createBanner('warning', 'You are offline', 'Reconnect to load live server telemetry.')
      );
    } else if (data && (data.stale || data.telemetryReachable === false)) {
      var note = data.generatedAt
        ? 'Live telemetry from the homelab is temporarily unreachable. Showing last cached check (' + formatTimestamp(data.generatedAt) + ').'
        : 'Live telemetry from the homelab is temporarily unreachable.';
      noticesEl.appendChild(createBanner('warning', 'Telemetry Unreachable', note));
    }

    if (data && Array.isArray(data.incidents)) {
      data.incidents.forEach(function (inc) {
        if (!inc) return;
        var kind = inc.style === 'danger' ? 'error' : inc.style === 'info' ? 'info' : 'warning';
        noticesEl.appendChild(createBanner(kind, inc.title || 'Service Notice', inc.content || ''));
      });
    }

    if (data && Array.isArray(data.maintenanceList)) {
      data.maintenanceList.forEach(function (m) {
        if (!m || (!m.active && m.status !== 'under-maintenance')) return;
        noticesEl.appendChild(
          createBanner('warning', m.title || 'Scheduled Maintenance', m.description || 'Maintenance window active.')
        );
      });
    }
  }

  function renderOverall(data) {
    var monitors = [];
    if (data && Array.isArray(data.groups)) {
      data.groups.forEach(function (g) {
        if (g && Array.isArray(g.monitors)) {
          monitors = monitors.concat(g.monitors);
        }
      });
    }

    var downCount = 0;
    var maintCount = 0;
    var upCount = 0;
    monitors.forEach(function (m) {
      if (m.status === 0) downCount += 1;
      else if (m.status === 3) maintCount += 1;
      else if (m.status === 1) upCount += 1;
    });

    var dotClass = 'is-pending';
    var headline = 'Checking Service Status...';
    var sub = '';

    if (monitors.length === 0) {
      dotClass = data && data.telemetryReachable === false ? 'is-down' : 'is-pending';
      headline = data && data.telemetryReachable === false ? 'Telemetry Unreachable' : 'No Monitors Published';
      sub = 'Visit classic status view or try refreshing shortly.';
    } else if (downCount > 0) {
      dotClass = 'is-down';
      headline = downCount === monitors.length ? 'Major Service Outage' : 'Partial Service Disruption';
      sub = downCount + ' of ' + monitors.length + ' monitored services reporting down.';
    } else if (maintCount > 0) {
      dotClass = 'is-maint';
      headline = 'Scheduled Maintenance Active';
      sub = maintCount + ' of ' + monitors.length + ' monitored services in maintenance.';
    } else if (upCount === monitors.length) {
      dotClass = 'is-up';
      headline = 'All Systems Operational';
      sub = monitors.length + ' monitored services online.';
    } else {
      dotClass = 'is-pending';
      headline = 'Status Checks Pending';
      sub = upCount + ' of ' + monitors.length + ' monitored services online.';
    }

    if (overallDotEl) {
      overallDotEl.className = 'status-dot ' + dotClass;
    }
    if (overallTitleEl) {
      overallTitleEl.textContent = headline;
    }
    if (overallSubEl) {
      overallSubEl.textContent = sub;
    }
  }

  function buildMonitorCard(m) {
    var card = document.createElement('article');
    card.className = 'status-card status-monitor-card';

    var head = document.createElement('div');
    head.className = 'status-monitor-head';

    var nameEl = document.createElement('h3');
    nameEl.className = 'status-monitor-name';
    nameEl.textContent = m.name || 'Service';

    var badge = document.createElement('span');
    badge.className = 'status-badge ' + statusClass(m.status);
    badge.textContent = statusLabel(m.status);

    head.appendChild(nameEl);
    head.appendChild(badge);
    card.appendChild(head);

    if (Array.isArray(m.tags) && m.tags.length > 0) {
      var tagsWrap = document.createElement('div');
      tagsWrap.className = 'status-tags';
      m.tags.forEach(function (t) {
        if (!t || (!t.name && !t.value)) return;
        var chip = document.createElement('span');
        var lowerName = (t.name || '').toLowerCase();
        var lowerVal = (t.value || '').toLowerCase();
        var modClass = '';
        if (lowerVal === 'maintenance') {
          modClass = ' is-maint';
        } else if (lowerName === 'players') {
          modClass = ' is-accent';
        }
        chip.className = 'status-tag' + modClass;

        if (t.name) {
          var keySpan = document.createElement('span');
          keySpan.textContent = t.name + ':';
          chip.appendChild(keySpan);
        }
        if (t.value) {
          var valSpan = document.createElement('span');
          valSpan.className = 'status-tag-value';
          valSpan.textContent = t.value;
          chip.appendChild(valSpan);
        }
        tagsWrap.appendChild(chip);
      });
      card.appendChild(tagsWrap);
    }

    var hbWrap = document.createElement('div');
    hbWrap.className = 'status-hb-wrap';

    var bar = document.createElement('div');
    bar.className = 'status-hb-bar';
    bar.setAttribute('role', 'group');
    bar.setAttribute('aria-label', (m.name || 'Service') + ' recent heartbeat history');

    var ticks = Array.isArray(m.heartbeats) ? m.heartbeats.slice(-TOTAL_TICKS) : [];
    var padCount = Math.max(0, TOTAL_TICKS - ticks.length);

    for (var i = 0; i < padCount; i++) {
      var emptyTick = document.createElement('span');
      emptyTick.className = 'status-tick is-empty';
      emptyTick.setAttribute('aria-hidden', 'true');
      bar.appendChild(emptyTick);
    }

    var latestHb = ticks.length > 0 ? ticks[ticks.length - 1] : null;
    var defaultDetail = latestHb ? 'Latest: ' + formatTickDetail(latestHb) : 'No check history yet';

    var meta = document.createElement('div');
    meta.className = 'status-hb-meta';
    var detailEl = document.createElement('span');
    detailEl.className = 'status-hb-detail';
    detailEl.textContent = defaultDetail;

    var summaryEl = document.createElement('span');
    summaryEl.className = 'status-hb-summary';
    var summaryParts = [formatUptime(m.uptime24h)];
    if (typeof m.pingMs === 'number') {
      summaryParts.push(m.pingMs + ' ms');
    }
    summaryEl.textContent = summaryParts.join(' · ');

    meta.appendChild(detailEl);
    meta.appendChild(summaryEl);

    ticks.forEach(function (hb) {
      var tickBtn = document.createElement('button');
      tickBtn.type = 'button';
      tickBtn.className = 'status-tick ' + statusClass(hb.status);
      var label = formatTickDetail(hb);
      tickBtn.setAttribute('aria-label', label);
      tickBtn.setAttribute('title', label);

      tickBtn.addEventListener('mouseenter', function () {
        detailEl.textContent = label;
      });
      tickBtn.addEventListener('focus', function () {
        detailEl.textContent = label;
      });
      tickBtn.addEventListener('mouseleave', function () {
        detailEl.textContent = defaultDetail;
      });
      tickBtn.addEventListener('blur', function () {
        detailEl.textContent = defaultDetail;
      });

      bar.appendChild(tickBtn);
    });

    hbWrap.appendChild(bar);
    hbWrap.appendChild(meta);
    card.appendChild(hbWrap);

    return card;
  }

  function renderGroups(data) {
    groupsEl.textContent = '';

    if (!data || !Array.isArray(data.groups) || data.groups.length === 0) {
      var emptyCard = document.createElement('div');
      emptyCard.className = 'status-card status-loading-card';
      emptyCard.textContent = 'No monitor data is currently available.';
      groupsEl.appendChild(emptyCard);
      return;
    }

    data.groups.forEach(function (group) {
      if (!group) return;
      var section = document.createElement('section');
      section.className = 'status-group';
      var headingId = 'status-group-' + String(group.id || group.name || 'section').replace(/[^a-zA-Z0-9_-]/g, '-');
      section.setAttribute('aria-labelledby', headingId);

      var heading = document.createElement('h2');
      heading.className = 'status-group-title has-minecraft-font-family';
      heading.id = headingId;
      heading.textContent = group.name || 'Services';
      section.appendChild(heading);

      var grid = document.createElement('div');
      grid.className = 'status-grid';
      if (Array.isArray(group.monitors)) {
        group.monitors.forEach(function (m) {
          grid.appendChild(buildMonitorCard(m));
        });
      }
      section.appendChild(grid);
      groupsEl.appendChild(section);
    });
  }

  function renderAll(data, announce) {
    lastPayload = data;
    renderNotices(data);
    renderOverall(data);
    renderGroups(data);
    updateRelativeLabel();
    if (announce && announcerEl && overallTitleEl) {
      announcerEl.textContent = 'Status updated: ' + overallTitleEl.textContent;
    }
  }

  async function fetchStatus(announce) {
    if (isFetching) return;
    if (window.__cdNet && window.__cdNet.isOffline()) {
      renderNotices(lastPayload);
      if (!lastPayload) {
        renderOverall(null);
        renderGroups(null);
      }
      updateRelativeLabel();
      return;
    }

    isFetching = true;
    lastAttemptMs = Date.now();
    if (refreshBtn) {
      refreshBtn.disabled = true;
      refreshBtn.textContent = 'Refreshing...';
    }

    try {
      var res = await fetch(STATUS_API_URL, {
        method: 'GET',
        headers: { Accept: 'application/json' }
      });
      var data = null;
      try {
        data = await res.json();
      } catch (e) {}

      if (res.ok && data && Array.isArray(data.groups)) {
        renderAll(data, announce);
      } else {
        var fallback = lastPayload
          ? Object.assign({}, lastPayload, { telemetryReachable: false, stale: true })
          : { telemetryReachable: false, stale: true, groups: [], incidents: [], maintenanceList: [] };
        renderAll(fallback, announce);
      }
    } catch (err) {
      var offlineFallback = lastPayload
        ? Object.assign({}, lastPayload, { telemetryReachable: false, stale: true })
        : { telemetryReachable: false, stale: true, groups: [], incidents: [], maintenanceList: [] };
      renderAll(offlineFallback, announce);
    } finally {
      isFetching = false;
      if (refreshBtn) {
        refreshBtn.disabled = false;
        refreshBtn.textContent = 'Refresh';
      }
    }
  }

  if (refreshBtn) {
    refreshBtn.addEventListener('click', function () {
      fetchStatus(true);
    });
  }

  window.setInterval(function () {
    if (document.hidden) return;
    updateRelativeLabel();
    if (Date.now() - lastAttemptMs >= POLL_INTERVAL_MS) {
      fetchStatus(false);
    }
  }, 1000);

  document.addEventListener('visibilitychange', function () {
    if (!document.hidden) {
      updateRelativeLabel();
      if (Date.now() - lastAttemptMs >= POLL_INTERVAL_MS) {
        fetchStatus(false);
      }
    }
  });

  window.addEventListener('collegedebt:netchange', function (e) {
    var offline = Boolean(e && e.detail && e.detail.offline);
    if (offline) {
      renderNotices(lastPayload);
      updateRelativeLabel();
    } else {
      fetchStatus(false);
    }
  });

  fetchStatus(false);
})();
