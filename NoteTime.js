/* ---------- الوضع الليلي ---------- */
(function () {
  const btn = document.querySelector('#themeBtn');
  let saved = null;
  try { saved = localStorage.getItem('notetime-theme'); } catch (e) {}
  const prefersDark = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
  let theme = saved || (prefersDark ? 'dark' : 'light');
  function apply() {
    document.documentElement.setAttribute('data-theme', theme);
    if (btn) btn.textContent = theme === 'dark' ? '☀️' : '🌙';
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', theme === 'dark' ? '#121212' : '#ff7a00');
  }
  apply();
  if (btn) btn.addEventListener('click', () => {
    theme = theme === 'dark' ? 'light' : 'dark';
    try { localStorage.setItem('notetime-theme', theme); } catch (e) {}
    apply();
  });
})();

(() => {
  const $ = s => document.querySelector(s);
  let db, images = [], audio = null, editingId = null;
  let recorder = null, chunks = [], timer = null, seconds = 0, stream = null;

  /* ---------- اللغات ---------- */
  const RTL = ['ar', 'ur', 'fa'];
  let lang = '';
  try { lang = localStorage.getItem('notetime-lang') || ''; } catch (e) {}
  if (!NT_LANGS[lang]) {
    const nav = (navigator.language || 'ar').slice(0, 2).toLowerCase();
    lang = NT_LANGS[nav] ? nav : 'ar';
  }
  const t = k => (NT_I18N[lang] && NT_I18N[lang][k]) || NT_I18N.en[k] || k;

  function saveLangForSW() {
    if ('caches' in window) caches.open('notetime-meta').then(c => c.put('lang', new Response(lang))).catch(() => {});
  }

  function applyLang() {
    document.documentElement.lang = lang;
    document.documentElement.dir = RTL.includes(lang) ? 'rtl' : 'ltr';
    document.querySelectorAll('[data-i18n]').forEach(el => { el.textContent = t(el.dataset.i18n); });
    document.querySelectorAll('[data-i18n-ph]').forEach(el => { el.placeholder = t(el.dataset.i18nPh); });
    $('#search').placeholder = '🔍 ' + t('searchPh');
    $('#imgLabel').textContent = '🖼️ ' + t('addImage');
    recBtn.textContent = recorder ? '⏹️ ' + t('stopRec') : '🎙️ ' + t('record');
    $('#saveBtn').textContent = editingId ? t('update') : t('save');
    updateNotifBtn();
  }

  /* ---------- تنبيه صغير ---------- */
  function toast(msg) {
    const el = $('#toast');
    el.textContent = msg;
    el.classList.add('show');
    setTimeout(() => el.classList.remove('show'), 2500);
  }

  /* ---------- قاعدة البيانات (IndexedDB) ---------- */
  function openDB() {
    return new Promise((res, rej) => {
      const r = indexedDB.open('notetime-db', 1);
      r.onupgradeneeded = () => r.result.createObjectStore('notes', { keyPath: 'id' });
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error);
    });
  }
  function store(mode) { return db.transaction('notes', mode).objectStore('notes'); }
  const dbAll = () => new Promise((res, rej) => { const r = store('readonly').getAll(); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
  const dbPut = n => new Promise((res, rej) => { const r = store('readwrite').put(n); r.onsuccess = () => res(); r.onerror = () => rej(r.error); });
  const dbDel = id => new Promise((res, rej) => { const r = store('readwrite').delete(id); r.onsuccess = () => res(); r.onerror = () => rej(r.error); });

  /* ---------- الإشعارات ---------- */
  async function notify(title, body) {
    if (!('Notification' in window) || Notification.permission !== 'granted') return;
    const opts = { body, lang, dir: RTL.includes(lang) ? 'rtl' : 'ltr', icon: 'icon-192.png', tag: 'notetime' };
    try {
      const reg = 'serviceWorker' in navigator ? await navigator.serviceWorker.getRegistration() : null;
      if (reg) reg.showNotification(title, opts);
      else new Notification(title, opts);
    } catch (e) { /* تجاهل */ }
  }
  const notifBtn = $('#notifBtn');
  function updateNotifBtn() {
    if (!('Notification' in window)) { notifBtn.hidden = true; return; }
    if (Notification.permission === 'granted') { notifBtn.textContent = '🔔 ' + t('notifOn'); notifBtn.disabled = true; }
    else { notifBtn.textContent = '🔔 ' + t('enableNotif'); notifBtn.disabled = false; }
  }
  notifBtn.addEventListener('click', async () => {
    const p = await Notification.requestPermission();
    updateNotifBtn();
    if (p === 'granted') { toast(t('notifEnabled')); notify('NoteTime ✨', t('notifEnabled')); }
    else toast(t('notifDenied'));
  });

  /* ---------- عبارات تحفيزية (12 ص، 6 ص، 12 ظ، 6 م) ---------- */
  const QUOTE_HOURS = [0, 6, 12, 18];
  function quotesFor() {
    return lang === 'ar' ? NT_QUOTES : (NT_QUOTES_I18N[lang] || NT_QUOTES_I18N.en);
  }
  function checkQuote() {
    const now = new Date();
    if (!QUOTE_HOURS.includes(now.getHours()) || now.getMinutes() > 30) return;
    const key = now.getFullYear() + '-' + (now.getMonth() + 1) + '-' + now.getDate() + '-' + now.getHours();
    let last = null;
    try { last = localStorage.getItem('notetime-last-quote'); } catch (e) {}
    if (last === key) return;
    try { localStorage.setItem('notetime-last-quote', key); } catch (e) {}
    const list = quotesFor();
    notify('NoteTime ✨', list[Math.floor(Math.random() * list.length)]);
  }
  function startQuotes() {
    checkQuote();
    setInterval(checkQuote, 30000);
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.ready.then(async reg => {
        if ('periodicSync' in reg) {
          try { await reg.periodicSync.register('notetime-quotes', { minInterval: 60 * 60 * 1000 }); } catch (e) {}
        }
      }).catch(() => {});
    }
  }

  /* ---------- معاينة المرفقات في المحرر ---------- */
  function renderPreview() {
    const p = $('#preview');
    p.innerHTML = '';
    images.forEach((blob, i) => {
      const d = document.createElement('div');
      d.className = 'thumb';
      const img = document.createElement('img');
      img.src = URL.createObjectURL(blob);
      const x = document.createElement('button');
      x.textContent = '×';
      x.onclick = () => { images.splice(i, 1); renderPreview(); };
      d.append(img, x);
      p.append(d);
    });
    if (audio) {
      const w = document.createElement('div');
      w.className = 'audio-wrap';
      const a = document.createElement('audio');
      a.controls = true;
      a.src = URL.createObjectURL(audio);
      const x = document.createElement('button');
      x.textContent = '×';
      x.onclick = () => { audio = null; renderPreview(); };
      w.append(a, x);
      p.append(w);
    }
  }

  $('#imgInput').addEventListener('change', e => {
    images.push(...Array.from(e.target.files));
    e.target.value = '';
    renderPreview();
  });

  /* ---------- التسجيل الصوتي ---------- */
  const recBtn = $('#recBtn');
  async function startRec() {
    if (!navigator.mediaDevices || !window.MediaRecorder) { toast(t('micUnsupported')); return; }
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch (e) { toast(t('micDenied')); return; }
    chunks = [];
    recorder = new MediaRecorder(stream);
    recorder.ondataavailable = e => e.data.size && chunks.push(e.data);
    recorder.onstop = () => {
      audio = new Blob(chunks, { type: recorder.mimeType || 'audio/webm' });
      stream.getTracks().forEach(tr => tr.stop());
      renderPreview();
    };
    recorder.start();
    seconds = 0;
    $('#recTime').hidden = false;
    $('#recTime').textContent = '00:00';
    timer = setInterval(() => {
      seconds++;
      $('#recTime').textContent = String(Math.floor(seconds / 60)).padStart(2, '0') + ':' + String(seconds % 60).padStart(2, '0');
    }, 1000);
    recBtn.classList.add('recording');
    recBtn.textContent = '⏹️ ' + t('stopRec');
  }
  function stopRec() {
    if (recorder && recorder.state !== 'inactive') recorder.stop();
    clearInterval(timer);
    $('#recTime').hidden = true;
    recBtn.classList.remove('recording');
    recorder = null;
    recBtn.textContent = '🎙️ ' + t('record');
  }
  recBtn.addEventListener('click', () => (recorder ? stopRec() : startRec()));

  /* ---------- الحفظ والتعديل ---------- */
  function resetEditor() {
    $('#title').value = '';
    $('#text').value = '';
    images = []; audio = null; editingId = null;
    $('#saveBtn').textContent = t('save');
    $('#cancelBtn').hidden = true;
    renderPreview();
  }
  $('#cancelBtn').addEventListener('click', resetEditor);

  $('#saveBtn').addEventListener('click', async () => {
    if (recorder) stopRec();
    await new Promise(r => setTimeout(r, 150));
    const title = $('#title').value.trim();
    const text = $('#text').value.trim();
    if (!title && !text && !images.length && !audio) { toast(t('writeFirst')); return; }
    const isNew = !editingId;
    const note = { id: editingId || Date.now(), title, text, images, audio, date: new Date().toISOString() };
    try {
      await dbPut(note);
      toast(isNew ? t('added') : t('updated'));
      if (isNew) notify(t('newNoteNotif'), title || text.slice(0, 60) || t('untitled'));
      resetEditor();
      render();
    } catch (e) { toast(t('saveError')); }
  });

  /* ---------- عرض الملاحظات ---------- */
  async function render() {
    if (!db) return;
    const q = $('#search').value.trim().toLowerCase();
    let notes = await dbAll();
    notes.sort((a, b) => b.id - a.id);
    if (q) notes = notes.filter(n => (n.title + ' ' + n.text).toLowerCase().includes(q));
    const grid = $('#grid');
    grid.innerHTML = '';
    $('#empty').hidden = notes.length > 0;

    notes.forEach(n => {
      const el = document.createElement('article');
      el.className = 'note';

      const h = document.createElement('h3');
      h.textContent = (n.title && n.title !== 'بدون عنوان') ? n.title : t('untitled');
      h.dir = 'auto';
      el.append(h);

      if (n.text) { const p = document.createElement('p'); p.textContent = n.text; p.dir = 'auto'; el.append(p); }

      if (n.images && n.images.length) {
        const box = document.createElement('div');
        box.className = 'imgs';
        n.images.forEach(b => {
          const img = document.createElement('img');
          img.src = URL.createObjectURL(b);
          img.alt = '';
          img.onclick = () => openLightbox(img.src);
          box.append(img);
        });
        el.append(box);
      }

      if (n.audio) {
        const a = document.createElement('audio');
        a.controls = true;
        a.src = URL.createObjectURL(n.audio);
        el.append(a);
      }

      const foot = document.createElement('div');
      foot.className = 'note-foot';
      const date = document.createElement('span');
      let ds;
      try { ds = new Date(n.date).toLocaleString(lang, { dateStyle: 'medium', timeStyle: 'short' }); }
      catch (e) { ds = new Date(n.date).toLocaleString(); }
      date.textContent = ds;
      const actions = document.createElement('span');
      const edit = document.createElement('button');
      edit.textContent = '✏️';
      edit.onclick = () => editNote(n);
      const del = document.createElement('button');
      del.textContent = '🗑️';
      del.onclick = async () => {
        if (!del.dataset.sure) {
          del.dataset.sure = 1; del.textContent = t('confirm');
          setTimeout(() => { delete del.dataset.sure; del.textContent = '🗑️'; }, 3000);
          return;
        }
        await dbDel(n.id); toast(t('deleted')); render();
      };
      actions.append(edit, del);
      foot.append(date, actions);
      el.append(foot);
      grid.append(el);
    });
  }

  function editNote(n) {
    editingId = n.id;
    $('#title').value = n.title === 'بدون عنوان' ? '' : n.title;
    $('#text').value = n.text || '';
    images = (n.images || []).slice();
    audio = n.audio || null;
    $('#saveBtn').textContent = t('update');
    $('#cancelBtn').hidden = false;
    renderPreview();
    $('#editor').scrollIntoView({ behavior: 'smooth' });
  }

  function openLightbox(src) {
    const l = document.createElement('div');
    l.className = 'lightbox';
    l.innerHTML = '<img alt="">';
    l.firstChild.src = src;
    l.onclick = () => l.remove();
    document.body.append(l);
  }

  $('#search').addEventListener('input', render);

  /* ---------- اختيار اللغة ---------- */
  const sel = $('#langSelect');
  Object.keys(NT_LANGS).forEach(c => sel.add(new Option(NT_LANGS[c], c)));
  sel.value = lang;
  sel.addEventListener('change', () => {
    lang = sel.value;
    try { localStorage.setItem('notetime-lang', lang); } catch (e) {}
    saveLangForSW();
    applyLang();
    render();
  });

  /* ---------- تشغيل ---------- */
  (async function init() {
    applyLang();
    saveLangForSW();
    try { db = await openDB(); await render(); }
    catch (e) { toast(t('storageUnsupported')); }
    if ('serviceWorker' in navigator && location.protocol !== 'file:') {
      navigator.serviceWorker.register('sw.js').catch(() => {});
    }
    startQuotes();
  })();
})();