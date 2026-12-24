// Only authenticated content is rendered. The link fragment stays in the browser.
(async () => {
  const status = document.querySelector('[role=status]');
  const fragment = location.hash.slice(1);
  window.addEventListener('hashchange', () => location.reload());
  if (!/^[a-zA-Z0-9_-]{43}$/.test(fragment)) {
    status.textContent = 'افتح رابط الدعوة الكامل الذي وصلك.';
    return;
  }
  if (!window.crypto?.subtle) {
    status.textContent = 'افتح رابط الدعوة في متصفح حديث عبر HTTPS.';
    return;
  }

  try {
    const base64 = fragment.replaceAll('-', '+').replaceAll('_', '/') + '=';
    const raw = Uint8Array.from(atob(base64), c => c.charCodeAt(0));
    if (btoa(String.fromCharCode(...raw)) !== base64) throw Error();
    const key = await crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['decrypt']);
    const utf8 = new TextEncoder();
    async function openFile(file, label) {
      const response = await fetch(file, { credentials:'omit', redirect:'error', referrerPolicy:'no-referrer' });
      if (!response.ok) throw new TypeError();
      const data = new Uint8Array(await response.arrayBuffer());
      return crypto.subtle.decrypt({
        name:'AES-GCM', iv:data.subarray(0,12), additionalData:utf8.encode(label)
      }, key, data.subarray(12));
    }

    const bytes = await openFile('content.bin?v=2', 'content-v1');
    const { pages, files } = JSON.parse(new TextDecoder().decode(bytes));
    const page = pages[Number(new URLSearchParams(location.search).get('p'))] || pages[0];
    const urls = new Map();
    const asset = (data,type) => URL.createObjectURL(new Blob([data],{type}));
    const pending = new Map();
    async function load(name) {
      if (urls.has(name)) return urls.get(name);
      if (!pending.has(name)) {
        const [file,type] = files[name];
        pending.set(name,openFile(file,name).then(data => {
          urls.set(name,asset(data,type));
          return urls.get(name);
        }).finally(() => pending.delete(name)));
      }
      return pending.get(name);
    }

    // Each encrypted image is fetched once, only for the selected view.
    window.previewArt = name => load('art/web/' + name);
    window.preloadNext = () => {
      if (navigator.connection?.saveData) return;
      for (const name of pages[1].assets) {
        if (urls.has(name)) continue;
        fetch(files[name][0], {credentials:'omit', redirect:'error', referrerPolicy:'no-referrer',priority:'low'})
          .then(response => response.arrayBuffer()).catch(() => {});
      }
    };
    const required = new Set(page.assets);
    const deferred = new Set();
    for (const {paths, media, storage, masks} of page.variants) {
      const query = media && matchMedia(media);
      let second = query?.matches;
      if (storage) {
        try {
          const player = JSON.parse(sessionStorage.getItem(storage));
          second = typeof player?.name === 'string' && player.name.trim() && player.name.length <= 24 && masks.includes(player.mask);
        } catch { second = false; }
      }
      paths.forEach(path => deferred.add(path));
      required.delete(paths[second ? 0 : 1]);
      if (query) query.addEventListener('change', async () => {
        try {
          await load(paths[query.matches ? 1 : 0]);
          document.getElementById('view').textContent = replaceAssets(page.styles);
        } catch { /* Keep the last loaded background if the device goes offline. */ }
      });
    }
    await Promise.all(Array.from(required,load));
    const replaceAssets = s => s.replace(/art\/[\w./-]+\.(?:webp|svg|ttf)/g, name => {
      if (deferred.has(name) && !urls.has(name)) return "data:,";
      if (!urls.has(name)) throw new Error();
      return urls.get(name);
    });
    const content = document.createElement('template');
    content.innerHTML = replaceAssets(page.body);
    for(const link of content.content.querySelectorAll('a[data-destination]')){
      link.href = link.dataset.destination + location.hash;
    }
    document.title = page.title;
    document.querySelector('link[rel=icon]').href = urls.get('art/emblem.svg');
    document.getElementById('view').textContent = replaceAssets(page.styles);
    document.body.replaceChildren(content.content);
    const script = document.createElement('script');
    script.src = asset(page.code, 'text/javascript');
    document.body.append(script);
  } catch (error) {
    status.textContent = error instanceof TypeError
      ? 'تعذّر التحميل. تأكد من اتصالك ثم أعد فتح الرابط.'
      : 'تعذّر فتح الدعوة. تأكد من استخدام أحدث رابط كامل وصلك.';
  }
})();
