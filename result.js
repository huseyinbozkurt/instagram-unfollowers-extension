function escapeHtml(str) {
  if (!str) return '';
  return str.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;').replace(/'/g, '&#039;');
}

function buildCard(u) {
  const card = document.createElement('a');
  card.className = 'card';
  card.href = `https://www.instagram.com/${encodeURIComponent(u.username)}/`;
  card.target = '_blank';
  card.dataset.username = u.username.toLowerCase();
  card.dataset.fullname = (u.fullName || '').toLowerCase();

  const fallbackSvg = `data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 48 48'><rect width='48' height='48' rx='24' fill='%232a2a2a'/></svg>`;

  card.innerHTML = `
    <img class="avatar" src="${escapeHtml(u.avatar)}" alt="" loading="lazy"
         onerror="this.src='${fallbackSvg}'">
    <div class="info">
      <div class="username">@${escapeHtml(u.username)}</div>
      ${u.fullName ? `<div class="fullname">${escapeHtml(u.fullName)}</div>` : ''}
      <div class="badges">
        ${u.isVerified ? '<span class="badge verified">Verified</span>' : ''}
        ${u.isPrivate ? '<span class="badge private">Private</span>' : ''}
      </div>
    </div>
    <span class="arrow">&#8599;</span>
  `;
  return card;
}

function updateVisibleCount() {
  const total = document.querySelectorAll('.card:not(.hidden)').length;
  document.getElementById('visible-count').textContent =
    total === allCards.length ? `${total} accounts` : `${total} of ${allCards.length}`;
}

let allCards = [];

chrome.storage.local.get('lastResult', ({ lastResult }) => {
  if (!lastResult) {
    document.getElementById('meta').textContent = 'No results yet — run a check from the extension.';
    return;
  }

  const date = new Date().toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' });
  document.title = `Instagram Unfollowers — ${date}`;
  document.getElementById('meta').textContent = `Generated on ${date}`;

  document.getElementById('s-following').textContent = lastResult.following;
  document.getElementById('s-followers').textContent = lastResult.followers;
  document.getElementById('s-count').textContent = lastResult.nonFollowers.length;
  document.getElementById('stats').style.display = 'flex';

  const grid = document.getElementById('grid');

  if (lastResult.nonFollowers.length === 0) {
    document.getElementById('empty').textContent = 'Everyone follows you back!';
    document.getElementById('empty').style.display = 'block';
  } else {
    allCards = lastResult.nonFollowers.map(u => {
      const card = buildCard(u);
      grid.appendChild(card);
      return card;
    });
    document.getElementById('toolbar').style.display = 'flex';
    updateVisibleCount();
  }

  document.getElementById('footer').style.display = 'block';
});

document.getElementById('search').addEventListener('input', (e) => {
  const term = e.target.value.toLowerCase().trim();
  allCards.forEach(card => {
    const match = !term ||
      card.dataset.username.includes(term) ||
      card.dataset.fullname.includes(term);
    card.classList.toggle('hidden', !match);
  });
  updateVisibleCount();
});
