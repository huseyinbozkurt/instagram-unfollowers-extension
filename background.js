// Background service worker — persists while the browser is open.
// Receives messages from the content script and keeps state in chrome.storage.session
// so the popup can resume correctly after being closed and reopened.

chrome.runtime.onMessage.addListener((message) => {
  if (message.type === 'progress') {
    chrome.storage.session.set({
      checkState: { status: 'running', text: message.text },
    });

  } else if (message.type === 'result') {
    chrome.storage.local.set({ lastResult: message }, () => {
      chrome.storage.session.set({ checkState: { status: 'done' } });
      // Auto-open the report in a new tab
      chrome.tabs.create({ url: chrome.runtime.getURL('result.html') });
    });

  } else if (message.type === 'error') {
    chrome.storage.session.set({
      checkState: { status: 'error', message: message.message },
    });
  }
});
