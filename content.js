// Content script — runs on instagram.com, has access to session cookies via fetch

const DELAY_MS = 1500; // delay between paginated requests (mimics human browsing)
const BATCH_SIZE = 50; // Instagram's default page size

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

// Extract the CSRF token Instagram embeds in cookies
function getCsrfToken() {
  const match = document.cookie.match(/csrftoken=([^;]+)/);
  return match ? match[1] : null;
}

// Fetch all pages of a following/followers endpoint
async function fetchAllPages(userId, type, onProgress) {
  const results = [];
  let nextMaxId = null;
  let page = 0;

  while (true) {
    const url = new URL(`https://www.instagram.com/api/v1/friendships/${userId}/${type}/`);
    url.searchParams.set('count', BATCH_SIZE);
    if (nextMaxId) url.searchParams.set('max_id', nextMaxId);

    const response = await fetch(url.toString(), {
      headers: {
        'x-csrftoken': getCsrfToken(),
        'x-ig-app-id': '936619743392459', // Instagram web app ID
        'x-requested-with': 'XMLHttpRequest',
        'referer': 'https://www.instagram.com/',
      },
      credentials: 'include',
    });

    if (!response.ok) {
      throw new Error(`HTTP ${response.status} fetching ${type} (page ${page + 1})`);
    }

    const data = await response.json();
    const users = data.users || [];
    results.push(...users);
    page++;

    if (onProgress) onProgress(results.length);

    if (!data.next_max_id || users.length === 0) break;
    nextMaxId = data.next_max_id;

    // Randomize delay slightly to look more human (1.2s – 2.2s)
    await sleep(DELAY_MS + Math.random() * 700);
  }

  return results;
}

// Get the current user's ID — tries multiple methods in order of reliability
async function getCurrentUserId() {
  // 1. Instagram always sets a ds_user_id cookie with the numeric user ID
  const cookieMatch = document.cookie.match(/ds_user_id=(\d+)/);
  if (cookieMatch) return cookieMatch[1];

  // 2. Fetch from the accounts API (works when logged in)
  try {
    const res = await fetch('https://www.instagram.com/api/v1/accounts/current_user/?edit=true', {
      headers: {
        'x-csrftoken': getCsrfToken(),
        'x-ig-app-id': '936619743392459',
        'x-requested-with': 'XMLHttpRequest',
        'referer': 'https://www.instagram.com/',
      },
      credentials: 'include',
    });
    if (res.ok) {
      const data = await res.json();
      const id = data?.user?.pk || data?.user?.id;
      if (id) return String(id);
    }
  } catch (_) {}

  // 3. Fallback: window._sharedData (older Instagram web)
  try {
    const id = window._sharedData?.config?.viewerId;
    if (id) return String(id);
  } catch (_) {}

  // 4. Fallback: inline JSON scripts Instagram injects
  for (const script of document.querySelectorAll('script[type="application/json"]')) {
    try {
      const json = JSON.parse(script.textContent);
      const id = json?.config?.viewerId || json?.viewer?.id || json?.user?.pk;
      if (id) return String(id);
    } catch (_) {}
  }

  return null;
}

// Fetch a single avatar URL and return a base64 data URL (or null on failure)
async function fetchAvatarDataUrl(url) {
  try {
    const res = await fetch(url, { credentials: 'omit' });
    if (!res.ok) return null;
    const blob = await res.blob();
    return await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = reject;
      reader.readAsDataURL(blob);
    });
  } catch {
    return null;
  }
}

// Fetch avatars for a list of users with a concurrency cap of 6
async function fetchAvatarsAsDataUrls(users, onProgress) {
  const CONCURRENCY = 6;
  const results = users.map(u => ({ ...u }));
  for (let i = 0; i < users.length; i += CONCURRENCY) {
    const batch = users.slice(i, i + CONCURRENCY);
    const dataUrls = await Promise.all(batch.map(u => fetchAvatarDataUrl(u.avatar)));
    dataUrls.forEach((dataUrl, j) => {
      if (dataUrl) results[i + j].avatar = dataUrl;
    });
    if (onProgress) onProgress(Math.min(i + CONCURRENCY, users.length), users.length);
  }
  return results;
}

// Main check — called by popup via chrome.tabs.sendMessage
async function runCheck(sendResponse) {
  // sendResponse may silently fail if the popup was closed — that's fine,
  // background.js keeps the state alive via chrome.storage.session.
  const safeSendResponse = (msg) => { try { sendResponse(msg); } catch (_) {} };
  const sendProgress = (msg) => chrome.runtime.sendMessage({ type: 'progress', ...msg }).catch(() => {});

  try {
    const userId = await getCurrentUserId();
    if (!userId) {
      safeSendResponse({ error: 'Could not determine your user ID. Make sure you are logged in to Instagram.' });
      return;
    }

    safeSendResponse({ status: 'started', userId });

    sendProgress({ text: 'Fetching accounts you follow...' });
    const following = await fetchAllPages(userId, 'following', (count) => {
      sendProgress({ text: `Fetching following... ${count} loaded` });
    });

    sendProgress({ text: `Loaded ${following.length} following. Fetching your followers...` });
    const followers = await fetchAllPages(userId, 'followers', (count) => {
      sendProgress({ text: `Fetching followers... ${count} loaded` });
    });

    sendProgress({ text: 'Comparing lists...' });

    const followerIds = new Set(followers.map(u => u.pk));
    const nonFollowers = following.filter(u => !followerIds.has(u.pk));

    // Convert avatar CDN URLs → base64 data URLs while we're on instagram.com.
    // Extension pages (result.html) can't load Instagram CDN images directly
    // because the CDN blocks requests without an instagram.com referer.
    const mapped = nonFollowers.map(u => ({
      id: u.pk,
      username: u.username,
      fullName: u.full_name,
      avatar: u.profile_pic_url, // will be replaced below
      isVerified: u.is_verified,
      isPrivate: u.is_private,
    }));

    sendProgress({ text: `Loading avatars (0 / ${mapped.length})...` });
    const withAvatars = await fetchAvatarsAsDataUrls(mapped, (done, total) => {
      sendProgress({ text: `Loading avatars (${done} / ${total})...` });
    });

    const result = {
      type: 'result',
      following: following.length,
      followers: followers.length,
      nonFollowers: withAvatars,
    };

    chrome.runtime.sendMessage(result);
  } catch (err) {
    chrome.runtime.sendMessage({ type: 'error', message: err.message });
  }
}

// Listen for messages from the popup
chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message.type === 'start_check') {
    runCheck(sendResponse);
    return true; // keep channel open for async sendResponse
  }
});
