let allNonFollowers = [];

// ── View helpers ──────────────────────────────────────────────────────────────

function showView(id) {
  document.querySelectorAll('.view').forEach(v => v.classList.remove('active'));
  document.getElementById(id).classList.add('active');
}

function setProgress(text) {
  document.getElementById('progress-text').textContent = text;
}

function escapeHtml(str) {
  if (!str) return '';
  return str.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;').replace(/'/g, '&#039;');
}

// ── Results ───────────────────────────────────────────────────────────────────

function renderList(filter = '') {
  const list = document.getElementById('user-list');
  const term = filter.toLowerCase().trim();
  const filtered = term
    ? allNonFollowers.filter(u =>
        u.username.toLowerCase().includes(term) ||
        (u.fullName || '').toLowerCase().includes(term))
    : allNonFollowers;

  if (filtered.length === 0) {
    list.innerHTML = `<li class="no-results">${term ? 'No matches found' : 'Everyone follows you back!'}</li>`;
    return;
  }

  const fallback = `data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 40 40'><rect width='40' height='40' fill='%232a2a2a'/></svg>`;
  list.innerHTML = filtered.map(u => `
    <li class="user-item">
      <img class="user-avatar" src="${escapeHtml(u.avatar)}" alt="" loading="lazy"
           onerror="this.src='${fallback}'">
      <div class="user-info">
        <div class="user-username">@${escapeHtml(u.username)}</div>
        ${u.fullName ? `<div class="user-fullname">${escapeHtml(u.fullName)}</div>` : ''}
      </div>
      ${u.isVerified ? '<span class="badge badge-verified">Verified</span>' : ''}
      ${u.isPrivate  ? '<span class="badge badge-private">Private</span>'  : ''}
      <a class="user-link" href="https://www.instagram.com/${encodeURIComponent(u.username)}/"
         target="_blank" title="Open profile">&#8599;</a>
    </li>`).join('');
}

function showResults(data) {
  allNonFollowers = data.nonFollowers;
  document.getElementById('stat-following').textContent    = data.following;
  document.getElementById('stat-followers').textContent    = data.followers;
  document.getElementById('stat-nonfollowers').textContent = data.nonFollowers.length;
  document.getElementById('search-input').value = '';
  renderList();
  showView('view-results');
}

// ── Storage-based state (survives popup close) ────────────────────────────────

// On popup open, restore whatever state background.js last wrote
chrome.storage.session.get('checkState', ({ checkState }) => {
  if (!checkState) { showView('view-idle'); return; }

  if (checkState.status === 'running') {
    showView('view-loading');
    setProgress(checkState.text || 'Working...');

  } else if (checkState.status === 'done') {
    // Check is done — load last result and show it
    chrome.storage.local.get('lastResult', ({ lastResult }) => {
      if (lastResult) showResults(lastResult);
      else showView('view-idle');
    });

  } else if (checkState.status === 'error') {
    showView('view-error');
    document.getElementById('error-text').textContent = checkState.message || 'Unknown error.';

  } else {
    showView('view-idle');
  }
});

// Listen for live updates while popup is open (progress → result → error)
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'session' && changes.checkState) {
    const state = changes.checkState.newValue;
    if (!state) return;

    if (state.status === 'running') {
      if (!document.getElementById('view-loading').classList.contains('active')) {
        showView('view-loading');
      }
      setProgress(state.text || 'Working...');

    } else if (state.status === 'done') {
      chrome.storage.local.get('lastResult', ({ lastResult }) => {
        if (lastResult) showResults(lastResult);
      });

    } else if (state.status === 'error') {
      showView('view-error');
      document.getElementById('error-text').textContent = state.message || 'Unknown error.';
    }
  }
});

// ── Start check ───────────────────────────────────────────────────────────────

async function startCheck() {
  // Clear previous state
  await chrome.storage.session.remove('checkState');

  showView('view-loading');
  setProgress('Connecting...');

  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });

  if (!tab || !tab.url?.includes('instagram.com')) {
    showView('view-error');
    document.getElementById('error-text').textContent =
      'Please open instagram.com in this tab and make sure you are logged in, then try again.';
    return;
  }

  chrome.tabs.sendMessage(tab.id, { type: 'start_check' }, (response) => {
    if (chrome.runtime.lastError || response?.error) {
      const msg = response?.error ||
        'Could not connect to Instagram tab. Try refreshing instagram.com and opening the extension again.';
      showView('view-error');
      document.getElementById('error-text').textContent = msg;
    }
    // Progress/result updates come via chrome.storage.onChanged (handled above)
  });
}

// ── Button wiring ─────────────────────────────────────────────────────────────

document.getElementById('btn-start').addEventListener('click', startCheck);
document.getElementById('btn-retry').addEventListener('click', () => {
  chrome.storage.session.remove('checkState');
  showView('view-idle');
});
document.getElementById('btn-new-check').addEventListener('click', () => {
  chrome.storage.session.remove('checkState');
  showView('view-idle');
});
document.getElementById('btn-export').addEventListener('click', () => {
  chrome.tabs.create({ url: chrome.runtime.getURL('result.html') });
});
document.getElementById('search-input').addEventListener('input', (e) => renderList(e.target.value));
