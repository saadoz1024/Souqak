// Implement the three dashboard operations used by the supplied template.
const tables = new Map([['steps', JSON.parse(document.getElementById('rows').textContent)]]);
const dash = {
  calc(key, { inputs, fn }) {
    tables.set(key, fn(...inputs.map((name) => tables.get(name))));
  },
  data(key) {
    return { status: tables.has(key) ? 'ok' : 'error', data: tables.get(key) };
  },
  draw(key, render) {
    render(document.querySelector('[data-draw="' + key + '"]'));
  },
};
const d3 = {
  timeFormat: () =>
    new Intl.DateTimeFormat('en-GB', {
      day: 'numeric',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
      timeZone: 'Asia/Amman',
      timeZoneName: 'short',
    }).format,
};

// Inline previews are snapshots. The local file watches its sibling revision marker.
if (location.protocol === 'file:') {
  document.documentElement.classList.add('local-board');
  const key = 'souqak-board:' + location.pathname;
  window.addEventListener('DOMContentLoaded', () => {
    let state;
    try {
      state = JSON.parse(sessionStorage.getItem(key) || 'null');
      sessionStorage.removeItem(key);
    } catch {
      // A private browser may deny access to storage for file URLs.
      return;
    }
    if (state) {
      const radio = document.getElementById(state.filter);
      if (radio) radio.checked = true;
      for (const id of state.open) {
        const details = document.getElementById(id)?.querySelector('details');
        if (details) details.open = true;
      }
    }
  });
  setInterval(() => {
    if (document.hidden) return;
    const marker = document.createElement('script');
    marker.src = './version.js?' + Date.now();
    marker.onload = () => {
      marker.remove();
      if (!window.souqakVersion || version === window.souqakVersion) return;
      try {
        sessionStorage.setItem(
          key,
          JSON.stringify({
            filter: document.querySelector('.gt-filter :checked').id,
            open: [...document.querySelectorAll('details[open]')].map((d) => d.closest('.gt-step').id),
          }),
        );
      } catch {
        // Fresh progress takes priority over remembering the current view.
      }
      location.reload();
    };
    marker.onerror = () => marker.remove();
    document.head.append(marker);
  }, 15000);
}
