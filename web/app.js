
'use strict';
/* ====================================================================== utils */
const $ = id => document.getElementById(id);
const te = new TextEncoder(), td = new TextDecoder();
function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
}
const b64u = {
  enc(u8) {
    let s = '';
    for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000));
    return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  },
  dec(s) {
    s = String(s).replace(/-/g, '+').replace(/_/g, '/');
    while (s.length % 4) s += '=';
    const b = atob(s), u = new Uint8Array(b.length);
    for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i);
    return u;
  }
};
const hex = u8 => Array.from(u8, x => x.toString(16).padStart(2, '0')).join('');
const rnd = n => crypto.getRandomValues(new Uint8Array(n));
const sha256 = async u8 => new Uint8Array(await crypto.subtle.digest('SHA-256', u8));
const sleep = ms => new Promise(r => setTimeout(r, ms));
const fmtBytes = n => {
  if (n < 1024) return n + ' B';
  const u = ['KB', 'MB', 'GB', 'TB'];
  let i = -1;
  do { n /= 1024; i++; } while (n >= 1024 && i < u.length - 1);
  return n.toFixed(n < 10 ? 2 : 1) + ' ' + u[i];
};
const fmtRate = k => k >= 1000 ? (k / 1000).toFixed(2) + ' Mbps' : k.toFixed(0) + ' kbps';
const fmtTime = ts => new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
const pad2 = n => String(n).padStart(2, '0');
/* full date and time as DD.MM.YY HH:MM:SS (change here to alter every timestamp in the app) */
const fmtDT = ts => { const d = new Date(ts); return pad2(d.getDate()) + '.' + pad2(d.getMonth() + 1) + '.' + pad2(d.getFullYear() % 100) + ' ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes()) + ':' + pad2(d.getSeconds()); };
/* ---------- diagnostics log ----------
   Follows a message from the moment it is written until it is delivered, on both ends: server connection, presence,
   signalling, ICE/connection states, data channel, hello/identity check, send/flush decisions, acks, server queue and
   relay. It never contains message text, keys or full IDs (IDs are cut to 6 characters). Lines go to the browser
   console (F12) and to a ring buffer: Settings > Diagnostics > Copy log, or type pmLog() in the console. */
const APP_BUILD = '__BUILD__';
const QR = (function () { /*__QR__*/ return qrcode; })();
const Log = {
  buf: [], max: 1500, on: true,
  stamp() { const d = new Date(); return pad2(d.getHours()) + ':' + pad2(d.getMinutes()) + ':' + pad2(d.getSeconds()) + '.' + String(d.getMilliseconds()).padStart(3, '0'); },
  w(level, tag, msg, data) {
    let extra = '';
    if (data !== undefined) { try { extra = ' ' + JSON.stringify(data); } catch (e) { extra = ' ' + String(data); } }
    const line = this.stamp() + ' ' + level.padEnd(5) + ' [' + tag + '] ' + msg + extra;
    this.buf.push(line); if (this.buf.length > this.max) this.buf.splice(0, this.buf.length - this.max);
    if (this.on || level === 'WARN' || level === 'ERROR') (level === 'ERROR' ? console.error : level === 'WARN' ? console.warn : console.log)('[pm]', line);
  },
  d(tag, msg, data) { this.w('DEBUG', tag, msg, data); },
  i(tag, msg, data) { this.w('INFO', tag, msg, data); },
  warn(tag, msg, data) { this.w('WARN', tag, msg, data); },
  err(tag, msg, data) { this.w('ERROR', tag, msg, data); },
  text() { return this.buf.join('\n'); }
};
window.pmLog = () => Log.text();
const sid = id => (typeof id === 'string' && id ? id.slice(0, 6) : '-');
const sigKind = d => (d && d.description ? d.description.type : d && d.candidate ? 'candidate' : d && d.poke ? 'poke' : '?');
const candProto = c => { const m = /^candidate:\S+ \d+ (\w+) /.exec((c && c.candidate) || ''); return m ? m[1].toUpperCase() : '?'; };
const candType = c => { const m = /\btyp (\w+)/.exec((c && c.candidate) || ''); return m ? m[1] : '?'; };
const groups = s => s.replace(/(.{4})/g, '$1 ').trim();
const wsUrl = path => (location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + path;
function toast(msg, kind) {
  const t = el('div', 'toast' + (kind ? ' ' + kind : ''), msg);
  $('toasts').append(t);
  setTimeout(() => t.remove(), kind === 'error' ? 9000 : 5000);
}
function download(name, text, type) {
  const a = el('a');
  a.href = URL.createObjectURL(new Blob([text], { type: type || 'application/json' }));
  a.download = name;
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}
async function copyText(text, okMsg) {
  try { await navigator.clipboard.writeText(text); toast(okMsg || 'Copied'); }
  catch (e) { modal('Copy this text', body => { const t = el('textarea'); t.value = text; t.readOnly = true; body.append(t); t.select(); }); }
}

/* ---------- modal dialogs ---------- */
function modal(title, build, onClose) {
  const ov = el('div', 'ov'), box = el('div', 'dlg'), hd = el('div', 'dhd'), body = el('div', 'dbody');
  const x = el('button', 'small', 'Close');
  hd.append(el('span', null, title), x);
  box.append(hd, body); ov.append(box); $('modals').append(ov);
  let closed = false;
  const close = () => { if (closed) return; closed = true; ov.remove(); if (onClose) onClose(); };
  x.onclick = close;
  ov.addEventListener('mousedown', e => { if (e.target === ov) close(); });
  build(body, close);
  return close;
}
/* fields: [{key,label,type,value,help,ph,check}] -> Promise<{key:value}|null> */
function ask(title, fields, okText, intro) {
  return new Promise(resolve => {
    let result = null;
    modal(title, (body, close) => {
      if (intro) body.append(el('p', 'dim', intro));
      const form = el('form'), inputs = {};
      for (const f of fields) {
        const wrap = el('div');
        if (f.type === 'checkbox') {
          const row = el('label', 'row2'), c = el('input'); c.type = 'checkbox'; c.checked = !!f.value;
          row.append(c, document.createTextNode(f.label)); wrap.append(row); inputs[f.key] = c;
        } else {
          wrap.append(el('label', null, f.label));
          const i = f.type === 'textarea' ? el('textarea') : el('input');
          if (f.type !== 'textarea') i.type = f.type || 'text';
          i.value = f.value || ''; i.autocomplete = 'off';
          if (f.ph) i.placeholder = f.ph;
          wrap.append(i); inputs[f.key] = i;
        }
        if (f.help) wrap.append(el('p', 'help', f.help));
        form.append(wrap);
      }
      const err = el('p', 'err'), ok = el('button', 'on', okText || 'OK');
      ok.style.marginTop = '12px';
      form.append(err, ok); body.append(form);
      form.onsubmit = e => {
        e.preventDefault();
        const out = {};
        for (const f of fields) out[f.key] = f.type === 'checkbox' ? inputs[f.key].checked : inputs[f.key].value;
        for (const f of fields) {
          const msg = f.check ? f.check(out[f.key], out) : '';
          if (msg) { err.textContent = msg; return; }
        }
        result = out; close();
      };
      const first = form.querySelector('input,textarea'); if (first) setTimeout(() => first.focus(), 30);
    }, () => resolve(result));
  });
}
const confirmBox = (title, text, okText) => ask(title, [], okText || 'Confirm', text).then(r => !!r);

/* ---------- device information (what other parties can learn about this browser) ---------- */
function deviceInfo() {
  const ua = navigator.userAgent, m = re => { const r = ua.match(re); return r ? r[1] : ''; };
  let browser = 'Unknown';
  if (/Edg\//.test(ua)) browser = 'Edge ' + m(/Edg\/([\d.]+)/);
  else if (/OPR\//.test(ua)) browser = 'Opera ' + m(/OPR\/([\d.]+)/);
  else if (/Firefox\/|FxiOS\//.test(ua)) browser = 'Firefox ' + m(/(?:Firefox|FxiOS)\/([\d.]+)/);
  else if (/Chrome\/|CriOS\//.test(ua)) browser = 'Chrome ' + m(/(?:Chrome|CriOS)\/([\d.]+)/);
  else if (/Safari\//.test(ua)) browser = 'Safari ' + m(/Version\/([\d.]+)/);
  let os = 'Unknown';
  if (/Windows NT/.test(ua)) os = 'Windows ' + (m(/Windows NT ([\d.]+)/) === '10.0' ? '10/11' : m(/Windows NT ([\d.]+)/));
  else if (/Android/.test(ua)) os = 'Android ' + m(/Android ([\d.]+)/);
  else if (/iPhone|iPad|iPod/.test(ua)) os = 'iOS ' + m(/OS ([\d_]+)/).replace(/_/g, '.');
  else if (/Mac OS X/.test(ua)) os = 'macOS ' + m(/Mac OS X ([\d_]+)/).replace(/_/g, '.');
  else if (/CrOS/.test(ua)) os = 'ChromeOS';
  else if (/Linux/.test(ua)) os = 'Linux';
  const c = navigator.connection || {};
  return {
    browser: browser.trim(), os: os.trim(),
    screen: screen.width + 'x' + screen.height + ' @' + (window.devicePixelRatio || 1) + 'x',
    window: innerWidth + 'x' + innerHeight,
    lang: navigator.language || '?',
    tz: (Intl.DateTimeFormat().resolvedOptions().timeZone) || '?',
    cpu: String(navigator.hardwareConcurrency || '?') + ' cores' + (navigator.deviceMemory ? ', ~' + navigator.deviceMemory + ' GB RAM' : ''),
    net: (c.effectiveType || '?') + (c.downlink ? ', ' + c.downlink + ' Mbps' : '')
  };
}
const DEVICE_KEYS = ['browser', 'os', 'screen', 'window', 'lang', 'tz', 'cpu', 'net'];
function cleanDevice(d) {
  const o = {};
  for (const k of DEVICE_KEYS) o[k] = d && typeof d[k] === 'string' ? d[k].slice(0, 80) : '?';
  return o;
}
const DEVICE_HELP = {
  browser: 'Browser name and version. Websites and peers can always read this.',
  os: 'Operating system, taken from the browser identification string.',
  screen: 'Physical screen size and pixel density.',
  window: 'Size of the browser window right now.',
  lang: 'Preferred browser language.',
  tz: 'Your time zone, which hints at where you are.',
  cpu: 'Processor threads and (approximate) memory reported by the browser.',
  net: 'Connection quality class reported by the browser (not available in every browser).'
};

/* ====================================================================== encrypted local vault
   Everything the user owns is stored in IndexedDB as AES-GCM ciphertext. Keys are derived from a passphrase
   (PBKDF2-SHA256) into NON-extractable CryptoKeys that live only in this tab's memory. Record names are
   keyed hashes, so even the structure (who your contacts are) is not visible in storage. */
const Vault = {
  db: null, aes: null, mac: null, dirty: new Map(), chain: Promise.resolve(),
  open() {
    return new Promise((res, rej) => {
      const r = indexedDB.open('pm-vault', 1);
      r.onupgradeneeded = () => { r.result.createObjectStore('meta'); r.result.createObjectStore('data'); };
      r.onsuccess = () => { this.db = r.result; res(); };
      r.onerror = () => rej(r.error);
    });
  },
  _store(name, mode) { return (mode === 'readwrite' ? this.db.transaction(name, mode, { durability: 'strict' }) : this.db.transaction(name, mode)).objectStore(name); },
  /* resolves only when the whole transaction has COMMITTED, not merely when the request succeeded; otherwise
     "saved" can be reported (and the tab closed) while the data is still in flight and is then lost */
  _req(r) {
    return new Promise((res, rej) => {
      const tx = r.transaction; let v;
      r.onsuccess = () => { v = r.result; };
      r.onerror = () => rej(r.error);
      tx.oncomplete = () => res(v);
      tx.onabort = () => rej(tx.error || new Error('transaction aborted'));
    });
  },
  getMeta(k) { return this._req(this._store('meta', 'readonly').get(k)); },
  putMeta(k, v) { return this._req(this._store('meta', 'readwrite').put(v, k)); },
  async derive(pass, salt, iter) {
    const base = await crypto.subtle.importKey('raw', te.encode(pass), 'PBKDF2', false, ['deriveBits']);
    const bits = new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: iter }, base, 512));
    this.aes = await crypto.subtle.importKey('raw', bits.slice(0, 32), 'AES-GCM', false, ['encrypt', 'decrypt']);
    this.mac = await crypto.subtle.importKey('raw', bits.slice(32), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
    bits.fill(0);
  },
  async seal(aad, obj) {
    const iv = rnd(12);
    const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: te.encode(aad) }, this.aes, te.encode(JSON.stringify(obj))));
    return { iv, ct };
  },
  async unseal(aad, rec) {
    const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: rec.iv, additionalData: te.encode(aad) }, this.aes, rec.ct);
    return JSON.parse(td.decode(pt));
  },
  async isSetUp() { return !!(await this.getMeta('kdf')); },
  /* "Stay unlocked on this device": the passphrase is NEVER stored. The two derived keys (non-extractable CryptoKey
     objects, so their bytes cannot be read, only used by this page) are kept in IndexedDB. Anyone who can run this
     page in this browser profile can open the vault; that is the trade-off the user opts into. */
  async remember(on) {
    if (on && this.aes && this.mac) await this._req(this._store('meta', 'readwrite').put({ aes: this.aes, mac: this.mac }, 'remember'));
    else await this._req(this._store('meta', 'readwrite').delete('remember'));
  },
  async isRemembered() { return !!(await this.getMeta('remember')); },
  async tryRemembered() {
    try {
      const r = await this.getMeta('remember'), k = await this.getMeta('kdf');
      if (!r || !r.aes || !r.mac || !k) return false;
      this.aes = r.aes; this.mac = r.mac;
      if ((await this.unseal('check', k.check)) === 'ok') return true;
    } catch (e) { /* stale or unusable: fall back to the passphrase */ }
    this.aes = this.mac = null;
    try { await this.remember(false); } catch (e) { /* ignore */ }
    return false;
  },
  async setup(pass) {
    const salt = rnd(16), iter = 600000;
    await this.derive(pass, salt, iter);
    await this.putMeta('kdf', { salt, iter, check: await this.seal('check', 'ok') });
  },
  async unlock(pass) {
    const k = await this.getMeta('kdf');
    await this.derive(pass, k.salt, k.iter);
    try { if ((await this.unseal('check', k.check)) === 'ok') return true; } catch (e) { /* wrong passphrase */ }
    this.aes = this.mac = null;
    return false;
  },
  async rid(name) { return hex(new Uint8Array(await crypto.subtle.sign('HMAC', this.mac, te.encode(name)))); },
  /* Do ALL the slow work (HMAC, encryption) first and only then open the transaction and write in the same breath.
     A transaction opened before an `await` can be closed by the browser while we wait (TransactionInactiveError); whether
     it survives depends on browser build, OS and load. That bug lost every encrypted record on some Chrome installs while
     the small unencrypted records still saved fine. */
  async save(name, obj) {
    const id = await this.rid(name), rec = await this.seal(id, obj);
    await this._req(this._store('data', 'readwrite').put(rec, id));
  },
  async load(name) {
    const id = await this.rid(name);
    const rec = await this._req(this._store('data', 'readonly').get(id));
    return rec ? this.unseal(id, rec) : null;
  },
  async remove(name) { const id = await this.rid(name); await this._req(this._store('data', 'readwrite').delete(id)); },
  /* debounced, serialized writes so a slow older save can never overwrite a newer one */
  touch(name, getter) {
    const d = this.dirty.get(name);
    if (d) { d.getter = getter; return; }
    this.dirty.set(name, { getter, t: setTimeout(() => this.flushOne(name), 300) });
  },
  flushOne(name) {
    const d = this.dirty.get(name);
    if (!d) return this.chain;
    clearTimeout(d.t); this.dirty.delete(name);
    const tries = d.tries || 0;
    this.chain = this.chain.then(() => this.save(name, d.getter())).then(() => {
      if (this.failing) { this.failing = false; Log.i('vault', 'saving works again'); $('saveBar').hidden = true; }
    }).catch(e => this.saveFailed(name, d, tries, e));
    return this.chain;
  },
  errors: [], failing: false,
  saveFailed(name, d, tries, e) {
    const msg = ((e && e.name) || 'Error') + ': ' + ((e && e.message) || e);
    this.errors.push(new Date().toISOString() + ' ' + name.split(':')[0] + ' try ' + (tries + 1) + ' ' + msg); if (this.errors.length > 20) this.errors.shift();
    Log.err('vault', 'SAVE FAILED: ' + name.split(':')[0] + ' (try ' + (tries + 1) + ')', { err: msg });
    this.failing = true;
    $('saveMsg').textContent = 'Saving to this browser failed (' + msg + '). Your data may NOT survive a restart. Export a backup now.';
    $('saveBar').hidden = false;
    if (tries < 4) setTimeout(() => { if (!this.dirty.has(name)) { this.dirty.set(name, { getter: d.getter, t: null, tries: tries + 1 }); this.flushOne(name); } }, 1000 * Math.pow(3, tries));
  },
  /* Write, read back and delete a probe record through the very same code path the app uses for accounts. */
  async selfTest() {
    try {
      const probe = { n: hex(rnd(8)) };
      await this.save('selftest', probe);
      const back = await this.load('selftest');
      await this.remove('selftest');
      if (!back || back.n !== probe.n) throw new Error('read back a different value');
      Log.i('vault', 'storage self-test passed (encrypted write + read-back)');
      return null;
    } catch (e) {
      const msg = ((e && e.name) || 'Error') + ': ' + ((e && e.message) || e);
      Log.err('vault', 'STORAGE SELF-TEST FAILED: encrypted data cannot be saved in this browser', { err: msg });
      this.errors.push(new Date().toISOString() + ' selftest ' + msg);
      return msg;
    }
  },
  async flushAll() { for (const n of Array.from(this.dirty.keys())) this.flushOne(n); await this.chain; },
  async wipe() {
    Shell.flag(false);  // the page reloads next and counts nothing until sign-in
    if (this.db) this.db.close();
    await new Promise(res => { const r = indexedDB.deleteDatabase('pm-vault'); r.onsuccess = r.onerror = r.onblocked = () => res(); });
  },
  async clearData() {
    await new Promise((res, rej) => { const r = this._store('data', 'readwrite').clear(); r.onsuccess = () => res(); r.onerror = () => rej(r.error); });
  }
};

/* ---------- decrypted working copy (RAM only) ---------- */
/* sessAlert: warn when this account is open somewhere else. sessShare: tell my other sessions about this device. syncPolicy: what to do
   when another session of mine asks for Sync-up ('ask' = prompt, 'auto' = accept, 'deny' = refuse). importMode: which choice is preselected
   when a file is imported into accounts that already exist here. trustedDevs: devices marked "this is me" (never imported from a file). */
const DEFAULTS = { theme: 'dark', font: 14, autoLock: 15, notify: true, preview: false, relayOnly: false, queue: true, ring: true, ringVol: 90, sound: true, push: true, log: true, requests: true, blocked: [], repeat: true, repeatSec: 120, last: '',
  sessAlert: true, sessShare: true, syncPolicy: 'ask', importMode: 'merge', trustedDevs: [] };
const NO_IMPORT = ['last', 'syncPolicy', 'trustedDevs'];  // settings a backup file may not change: they decide who can read or copy your data
const devId = () => { if (!/^[0-9a-f]{32}$/.test(D.settings.devId || '')) { D.settings.devId = hex(rnd(16)); saveSettings(); } return D.settings.devId; };  // random per browser profile, tells my sessions apart from strangers
const D = { accounts: [], settings: { ...DEFAULTS }, contacts: new Map(), convs: new Map() };
/* accounts and contacts hold keys: write them straight away (never wait out the debounce), so closing the
   browser right after creating or changing one cannot lose it. Chat history is debounced (see Vault.touch). */
const saveAccounts = () => { Vault.touch('accounts', () => D.accounts); return Vault.flushOne('accounts'); };
const saveSettings = () => { Vault.touch('settings', () => D.settings); return Vault.flushOne('settings'); };
const saveContacts = aid => { Vault.touch('contacts:' + aid, () => D.contacts.get(aid) || []); return Vault.flushOne('contacts:' + aid); };
const saveConv = key => Vault.touch('conv:' + key, () => D.convs.get(key));
const convKey = (aid, cid) => aid + ':' + cid;
function getConv(aid, cid) {
  const k = convKey(aid, cid);
  if (!D.convs.has(k)) D.convs.set(k, { msgs: [] });
  return D.convs.get(k);
}
async function loadAll() {
  D.accounts = (await Vault.load('accounts')) || [];
  D.settings = { ...DEFAULTS, ...((await Vault.load('settings')) || {}) };
  for (const a of D.accounts) {
    const cs = (await Vault.load('contacts:' + a.id)) || [];
    D.contacts.set(a.id, cs);
    for (const c of cs) {
      const conv = await Vault.load('conv:' + convKey(a.id, c.id));
      if (conv) D.convs.set(convKey(a.id, c.id), conv);
    }
  }
}
/* changing the passphrase re-encrypts every record under fresh keys and a fresh salt. New records are written
   first, the key header is switched last and old records are deleted after, so a crash never loses data. */
async function rekey(newPass) {
  await Vault.flushAll();
  const old = await Vault._req(Vault._store('data', 'readonly').getAllKeys());
  const salt = rnd(16), iter = 600000;
  await Vault.derive(newPass, salt, iter);
  await Vault.save('accounts', D.accounts);
  await Vault.save('settings', D.settings);
  for (const a of D.accounts) {
    await Vault.save('contacts:' + a.id, D.contacts.get(a.id) || []);
    for (const c of D.contacts.get(a.id) || []) await Vault.save('conv:' + convKey(a.id, c.id), getConv(a.id, c.id));
  }
  await Vault.putMeta('kdf', { salt, iter, check: await Vault.seal('check', 'ok') });
  if (await Vault.isRemembered()) await Vault.remember(true);  // keep the remembered keys in step with the new passphrase
  for (const k of old) await Vault._req(Vault._store('data', 'readwrite').delete(k));
}

/* ====================================================================== identity (key-based, no server accounts)
   An account is an ECDSA P-256 key pair created in this browser. Its ID is the first 128 bits of SHA-256(public key). */
const ECP = { name: 'ECDSA', namedCurve: 'P-256' }, ECS = { name: 'ECDSA', hash: 'SHA-256' };
const idOf = async raw => hex((await sha256(raw)).slice(0, 16));
function rawFromJwk(j) { const r = new Uint8Array(65); r[0] = 4; r.set(b64u.dec(j.x), 1); r.set(b64u.dec(j.y), 33); return r; }
async function genAccount(name) {
  const kp = await crypto.subtle.generateKey(ECP, true, ['sign', 'verify']);
  const priv = await crypto.subtle.exportKey('jwk', kp.privateKey);
  const raw = new Uint8Array(await crypto.subtle.exportKey('raw', kp.publicKey));
  return { id: await idOf(raw), name, created: Date.now(), priv: { kty: priv.kty, crv: priv.crv, x: priv.x, y: priv.y, d: priv.d }, pub: b64u.enc(raw) };
}
async function checkAccount(a) {  // validates an account object coming from a file
  if (!a || typeof a.name !== 'string' || !a.priv || typeof a.priv.d !== 'string') throw new Error('Not a valid account');
  const raw = rawFromJwk(a.priv);
  const key = await crypto.subtle.importKey('jwk', { ...a.priv, ext: true }, ECP, false, ['sign']);
  const probe = rnd(8), sig = await crypto.subtle.sign(ECS, key, probe);
  const pk = await crypto.subtle.importKey('raw', raw, ECP, false, ['verify']);
  if (!(await crypto.subtle.verify(ECS, pk, sig, probe))) throw new Error('Key pair does not match');
  return { id: await idOf(raw), name: a.name.slice(0, 40) || 'account', created: a.created || Date.now(), priv: { kty: 'EC', crv: 'P-256', x: a.priv.x, y: a.priv.y, d: a.priv.d }, pub: b64u.enc(raw) };
}
async function verifySig(pubRaw, sig, data) {
  const k = await crypto.subtle.importKey('raw', pubRaw, ECP, false, ['verify']);
  return crypto.subtle.verify(ECS, k, sig, data);
}
async function checkPub(pubB64) {  // -> {id, raw}
  const raw = b64u.dec(pubB64);
  if (raw.length !== 65 || raw[0] !== 4) throw new Error('Not a valid public key');
  await crypto.subtle.importKey('raw', raw, ECP, false, ['verify']);  // throws if the point is not on the curve
  return { id: await idOf(raw), raw };
}
/* contact code: a short text that carries a name and a public key; swap it over any trusted channel */
const makeCode = a => 'pm1.' + b64u.enc(te.encode(JSON.stringify({ n: a.name, k: a.pub })));
function parseCode(s) {
  s = String(s).trim();
  if (s.startsWith('pm1.')) { const o = JSON.parse(td.decode(b64u.dec(s.slice(4)))); return { name: String(o.n || '').slice(0, 40), pub: o.k }; }
  const o = JSON.parse(s);
  if (o && o.kind === 'pm-contact') return { name: String(o.name || '').slice(0, 40), pub: o.pub };
  throw new Error('Unrecognised contact code');
}

/* ---------- passphrase-protected files (backups and account exports) ---------- */
async function encryptFile(obj, pass) {
  const salt = rnd(16), iv = rnd(12), iter = 600000;
  const base = await crypto.subtle.importKey('raw', te.encode(pass), 'PBKDF2', false, ['deriveKey']);
  const key = await crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: iter }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt']);
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, te.encode(JSON.stringify(obj))));
  return { salt: b64u.enc(salt), iter, iv: b64u.enc(iv), ct: b64u.enc(ct) };
}
async function decryptFile(env, pass) {
  const base = await crypto.subtle.importKey('raw', te.encode(pass), 'PBKDF2', false, ['deriveKey']);
  const key = await crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt: b64u.dec(env.salt), iterations: env.iter }, base, { name: 'AES-GCM', length: 256 }, false, ['decrypt']);
  return JSON.parse(td.decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b64u.dec(env.iv) }, key, b64u.dec(env.ct))));
}

/* ====================================================================== ICE configuration */
const ICE = { servers: [], maxPeers: 6, relay: false, queue: 0, vapid: '', maxSessions: 1, sync: false, sessionIp: false, mainSession: 'newest' };
async function loadIce() {
  try {
    const r = await fetch('/api/config', { cache: 'no-store' });
    if (!r.ok) return;
    const c = await r.json();
    ICE.servers = Array.isArray(c.iceServers) ? c.iceServers : [];
    ICE.maxPeers = c.maxPeers || 6;
    ICE.queue = +c.queue || 0;
    if (c.build && c.build !== APP_BUILD) { Log.warn('app', 'this page is build ' + APP_BUILD + ' but the server runs ' + c.build + ': reload to update'); $('staleBar').hidden = false; }
    ICE.vapid = typeof c.vapid === 'string' ? c.vapid : '';
    ICE.maxSessions = +c.maxSessions || 1; ICE.sync = c.sync === true; ICE.sessionIp = c.sessionIp === true; ICE.mainSession = c.mainSession === 'oldest' ? 'oldest' : 'newest';
    ICE.relay = ICE.servers.some(s => [].concat(s.urls).some(u => /^turns?:/.test(u)));
  } catch (e) { /* offline: keep what we have */ }
}
const fpOf = sdp => { const m = /a=fingerprint:\S+ ([0-9A-Fa-f:]+)/.exec(sdp || ''); return m ? m[1].toUpperCase() : ''; };

/* ====================================================================== Link: one WebRTC connection to one peer
   Data channels: 'ctl' (JSON control/chat) and 'file' (chunked files). Media tracks are optional (meeting rooms).
   For contact links, each side signs the two DTLS certificate fingerprints with its account key, so the rendezvous
   server cannot sit in the middle unnoticed. */
class Link {
  constructor(id, o) {
    this.id = id; this.o = o; this.polite = !!o.polite; this.initiator = !!o.initiator;
    this.making = false; this.ignore = false; this.settingAnswer = false; this.hasRemote = false;
    this.senders = new Map(); this.streams = new Map();
    this.state = 'connecting'; this.restarts = 0; this.timer = null; this.closed = false;
    this.authed = !o.auth; this.name = o.name || ''; this.device = null;
    this.prev = new Map(); this.q = Promise.resolve();
    this.tag = (o.auth ? 'link:' : 'room:') + sid(id); this.t0 = Date.now();
    const pc = this.pc = new RTCPeerConnection({ iceServers: ICE.servers, iceTransportPolicy: o.relayOnly ? 'relay' : 'all' });
    this.ctl = pc.createDataChannel('ctl', { negotiated: true, id: 0 });
    this.file = pc.createDataChannel('file', { negotiated: true, id: 1 });
    this.file.binaryType = 'arraybuffer';
    Log.i(this.tag, 'created', { initiator: !!o.initiator, polite: !!o.polite, relayOnly: !!o.relayOnly, iceServers: ICE.servers.length, turn: ICE.relay });
    this.ctl.onopen = () => { Log.i(this.tag, 'control channel OPEN', { afterMs: Date.now() - this.t0 }); this.sendHello(); };
    this.ctl.onclose = () => Log.warn(this.tag, 'control channel CLOSED');
    this.ctl.onerror = e => Log.warn(this.tag, 'control channel error', { err: (e && e.error && e.error.message) || 'unknown' });
    this.file.onopen = () => Log.d(this.tag, 'file channel open');
    this.ctl.onmessage = e => { this.q = this.q.then(() => this.onCtl(e.data)).catch(() => {}); };
    pc.onicecandidate = e => { if (e.candidate) { const ct = candType(e.candidate); this.cands[ct] = (this.cands[ct] || 0) + 1; Log.d(this.tag, 'local candidate', { type: ct, proto: candProto(e.candidate) }); o.signal({ candidate: e.candidate }); } else this.gatherDone(); };
    this.cands = {};
    pc.onicecandidateerror = e => Log.warn(this.tag, 'ICE candidate error (STUN/TURN unreachable?)', { code: e.errorCode, text: e.errorText, url: e.url });
    pc.onicegatheringstatechange = () => Log.d(this.tag, 'ICE gathering ' + pc.iceGatheringState);
    pc.onsignalingstatechange = () => Log.d(this.tag, 'signaling state ' + pc.signalingState);
    pc.onnegotiationneeded = () => this.negotiate();
    pc.ontrack = e => { if (o.ontrack) o.ontrack(e, this); };
    pc.onconnectionstatechange = pc.oniceconnectionstatechange = () => this.stateChanged();
  }
  async negotiate() {
    if (!this.initiator && !this.hasRemote) return;
    try {
      this.making = true;
      await this.pc.setLocalDescription();
      Log.i(this.tag, 'sending ' + this.pc.localDescription.type);
      this.o.signal({ description: this.pc.localDescription });
    } catch (e) { /* closed or superseded */ } finally { this.making = false; }
  }
  async onSignal(d) {
    const pc = this.pc;
    try {
      if (d.description) {
        const desc = d.description;
        const ready = !this.making && (pc.signalingState === 'stable' || this.settingAnswer);
        this.ignore = !this.polite && desc.type === 'offer' && !ready;
        Log.i(this.tag, 'received ' + desc.type, { signalingState: pc.signalingState, making: this.making, ignored: this.ignore });
        if (this.ignore) { Log.warn(this.tag, 'offer collision: ignoring their offer (we are impolite)'); return; }
        this.settingAnswer = desc.type === 'answer';
        await pc.setRemoteDescription(desc);
        this.settingAnswer = false; this.hasRemote = true;
        if (desc.type === 'offer') { await pc.setLocalDescription(); Log.i(this.tag, 'sending answer'); this.o.signal({ description: pc.localDescription }); }
      } else if (d.candidate) {
        Log.d(this.tag, 'remote candidate', { type: candType(d.candidate), proto: candProto(d.candidate) });
        try { await pc.addIceCandidate(d.candidate); } catch (e) { if (!this.ignore) throw e; }
      }
    } catch (e) { Log.err(this.tag, 'signalling error', { err: String(e && e.message || e) }); }
  }
  stateChanged() {
    if (this.closed) return;
    const pc = this.pc, cs = pc.connectionState || pc.iceConnectionState;
    const map = { new: 'connecting', checking: 'connecting', connecting: 'connecting', connected: 'connected', completed: 'connected', disconnected: 'disconnected', failed: 'failed', closed: 'closed' };
    const was = this.state;
    this.state = map[cs] || 'connecting';
    Log.i(this.tag, 'connection ' + was + ' -> ' + this.state, { pc: pc.connectionState, ice: pc.iceConnectionState, afterMs: Date.now() - this.t0 });
    if (this.state === 'connected' && was !== 'connected') this.logPair();
    clearTimeout(this.timer);
    if (this.state === 'connected') this.restarts = 0;
    else if (this.state === 'disconnected') this.timer = setTimeout(() => { if (this.state === 'disconnected') this.retry(); }, 4000);
    else if (this.state === 'failed') this.retry();
    if (this.o.onstate) this.o.onstate(this);
  }
  gatherDone() {
    const n = Object.values(this.cands).reduce((a, b) => a + b, 0);
    if (!n && this.o.onNoPath) this.o.onNoPath();
    if (!n) Log.err(this.tag, 'gathering finished with NO local candidates: this browser/network offers no usable path (UDP blocked, VPN, or a strict WebRTC privacy setting)');
    else if (!this.cands.srflx && !this.cands.relay) Log.warn(this.tag, 'gathering finished: only local-network candidates, no public (STUN) address: peers outside this network cannot reach us directly', this.cands);
    else Log.i(this.tag, 'gathering finished', this.cands);
  }
  async logPair() {  // which network path was chosen (types only, no addresses)
    try {
      const rep = await this.pc.getStats(); let pair = null;
      rep.forEach(r => { if (r.type === 'transport' && r.selectedCandidatePairId) pair = rep.get(r.selectedCandidatePairId); });
      if (!pair) rep.forEach(r => { if (r.type === 'candidate-pair' && (r.selected || (r.nominated && r.state === 'succeeded'))) pair = r; });
      if (!pair) return;
      const l = rep.get(pair.localCandidateId), r = rep.get(pair.remoteCandidateId);
      Log.i(this.tag, 'selected network path', { local: l && l.candidateType, remote: r && r.candidateType, proto: l && l.protocol, rttMs: pair.currentRoundTripTime != null ? Math.round(pair.currentRoundTripTime * 1000) : null });
    } catch (e) { /* closed */ }
  }
  retry() {
    Log.warn(this.tag, 'connection ' + this.state + ': ICE restart ' + (this.restarts + 1) + '/3');
    if (this.restarts >= 3) { Log.err(this.tag, 'GIVING UP on the direct connection'); if (this.o.ongiveup) this.o.ongiveup(this); return; }
    this.restarts++;
    try { this.pc.restartIce(); } catch (e) { /* closed */ }
  }
  sendCtl(obj) {
    if (this.ctl.readyState !== 'open') return false;
    this.ctl.send(JSON.stringify(obj));
    return true;
  }
  authText() {
    const l = this.pc.currentLocalDescription, r = this.pc.currentRemoteDescription;
    return 'pm-link-v1|' + [fpOf(l && l.sdp), fpOf(r && r.sdp)].sort().join('|');
  }
  async sendHello() {
    const msg = { t: 'hello', name: this.o.myName(), device: deviceInfo(), extra: this.o.extra ? this.o.extra() : null, build: APP_BUILD };
    const a = this.o.auth;
    if (a) {
      msg.pub = b64u.enc(a.pubRaw);
      msg.sig = b64u.enc(new Uint8Array(await crypto.subtle.sign(ECS, a.key, te.encode(this.authText()))));
    }
    const sent = this.sendCtl(msg);
    Log.i(this.tag, 'hello sent', { ok: sent, signed: !!a });
    this.helloSent = true;
    if (this.authed && this.peerHello && this.o.onhello) this.o.onhello(this, this.peerHello);  // the peer's hello came first: now it is safe to flush
  }
  async onCtl(raw) {
    let m;
    try { m = JSON.parse(raw); } catch (e) { return; }
    if (!m || typeof m !== 'object') return;
    if (m.t === 'hello') {
      if (this.o.auth) {
        let ok = false;
        try {
          // known contact: must be the saved key. Stranger (they added us, we did not add them): the key must hash to the ID we were contacted from.
          const keyOk = this.o.auth.peerPub ? m.pub === this.o.auth.peerPub : (typeof m.pub === 'string' && (await idOf(b64u.dec(m.pub))) === this.id);
          ok = keyOk && await verifySig(b64u.dec(m.pub), b64u.dec(m.sig), te.encode(this.authText()));
        } catch (e) { ok = false; }
        if (!ok) { Log.err(this.tag, 'identity check FAILED (peer key differs from the saved contact, or signature mismatch)'); if (this.o.onAuthFail) this.o.onAuthFail(this); return; }
        if (!this.o.auth.peerPub) {  // a stranger who proved their identity: keep them only as a pending "message request"
          const adopted = this.o.onStranger ? await this.o.onStranger(this, m) : null;
          if (!adopted) { Log.warn(this.tag, 'stranger refused (requests off, blocked, or too many pending)'); if (this.o.onReject) this.o.onReject(this); return; }
          this.o.auth.peerPub = m.pub;
        }
      }
      this.name = String(m.name || this.name).slice(0, 40) || this.name;
      this.device = cleanDevice(m.device);
      this.authed = true; this.peerHello = m;
      this.peerBuild = typeof m.build === 'string' ? m.build.slice(0, 24) : '';
      Log.i(this.tag, 'hello received, peer authenticated', { afterMs: Date.now() - this.t0, peerBuild: this.peerBuild || 'OLD (none)' });
      if (this.peerBuild !== APP_BUILD) Log.warn(this.tag, 'peer runs a different build (' + (this.peerBuild || 'old') + ' vs ' + APP_BUILD + '): ask them to reload');
      if (this.o.onhello) this.o.onhello(this, m);
      return;
    }
    if (this.authed && this.o.onctl) this.o.onctl(m, this);
  }
  addLocal(key, track, stream) {
    if (this.senders.has(key)) return;
    try { this.senders.set(key, this.pc.addTrack(track, stream)); } catch (e) { console.warn(e); }
  }
  removeLocal(key) {
    const s = this.senders.get(key);
    if (!s) return;
    this.senders.delete(key);
    try { this.pc.removeTrack(s); } catch (e) { /* closed */ }
  }
  close() {
    this.closed = true; clearTimeout(this.timer);
    try { this.pc.close(); } catch (e) { /* ignore */ }
  }
}

/* ====================================================================== file transfer over a Link's 'file' channel
   ui = { row(title) -> {status(s), progress(f), actions([[label,fn,cls]]), link(url,name)}, event(kind, {name,size}) } */
const CHUNK = 32 * 1024, BLOCK = 512 * 1024, HIGH = 4 * 1024 * 1024, MAX_RX = 2 * 1024 * 1024 * 1024;
const drain = ch => new Promise(res => {
  const done = () => { ch.removeEventListener('bufferedamountlow', done); clearTimeout(t); res(); };
  const t = setTimeout(done, 500);
  ch.addEventListener('bufferedamountlow', done);
});
class Xfer {
  constructor(link, ui) {
    this.l = link; this.ui = ui; this.tx = new Map(); this.rx = new Map(); this.seq = 0;
    link.file.bufferedAmountLowThreshold = 1 << 20;
    link.file.onmessage = e => this.onData(e.data);
    link.file.onclose = () => this.abortAll('Connection closed');
  }
  ctl(o) { if (this.l.file.readyState === 'open') this.l.file.send(JSON.stringify(o)); }
  ready() { return this.l.authed && this.l.file.readyState === 'open'; }
  offer(file) {
    if (!this.ready()) { toast('Not connected to ' + (this.l.name || 'the peer') + ' yet.', 'warn'); return false; }
    const id = ++this.seq, row = this.ui.row(file.name + ' (' + fmtBytes(file.size) + ') to ' + this.l.name);
    this.tx.set(id, { file, row, state: 'offered' });
    row.status('Waiting for them to accept');
    row.actions([['Cancel', () => this.stopTx(id, 'Cancelled')]]);
    this.ctl({ t: 'offer', id, name: file.name, size: file.size, mime: file.type || 'application/octet-stream' });
    return true;
  }
  stopTx(id, why, quiet) {
    const t = this.tx.get(id);
    if (!t || t.state === 'done' || t.state === 'cancelled') return;
    t.state = 'cancelled'; t.row.status(why); t.row.actions([]);
    if (!quiet) this.ctl({ t: 'cancel', id, by: 'tx' });
  }
  failRx(id, why, quiet) {
    const r = this.rx.get(id);
    if (!r || r.state === 'done' || r.state === 'failed') return;
    r.state = 'failed'; r.chunks = []; r.row.status(why); r.row.actions([]);
    if (!quiet) this.ctl({ t: 'cancel', id, by: 'rx' });
  }
  abortAll(why) {
    for (const id of this.tx.keys()) this.stopTx(id, why, true);
    for (const id of this.rx.keys()) this.failRx(id, why, true);
  }
  async pump(id, t) {
    const ch = this.l.file;
    t.state = 'sending'; t.row.status('Sending'); t.row.actions([['Cancel', () => this.stopTx(id, 'Cancelled')]]);
    try {
      let off = 0;
      while (off < t.file.size) {
        const buf = await t.file.slice(off, off + BLOCK).arrayBuffer();
        for (let p = 0; p < buf.byteLength; p += CHUNK) {
          while (ch.bufferedAmount > HIGH) {
            if (ch.readyState !== 'open' || t.state !== 'sending') return;
            await drain(ch);
          }
          if (ch.readyState !== 'open' || t.state !== 'sending') return;
          const n = Math.min(CHUNK, buf.byteLength - p), out = new Uint8Array(4 + n);
          new DataView(out.buffer).setUint32(0, id);
          out.set(new Uint8Array(buf, p, n), 4);
          ch.send(out);
          t.row.progress((off + p + n - ch.bufferedAmount) / t.file.size);
        }
        off += buf.byteLength;
      }
      t.state = 'ending'; t.row.status('Finishing');
      this.ctl({ t: 'end', id });
    } catch (e) { this.stopTx(id, 'Failed: ' + (e.message || e)); }
  }
  onData(data) {
    if (!this.l.authed) return;
    if (typeof data !== 'string') {
      if (data.byteLength < 4) return;
      const id = new DataView(data).getUint32(0), r = this.rx.get(id);
      if (!r || r.state !== 'receiving') return;
      const payload = data.slice(4);
      if (r.got + payload.byteLength > r.size) { this.failRx(id, 'Failed: more data than announced'); return; }
      r.chunks.push(payload); r.got += payload.byteLength;
      r.row.progress(r.size ? r.got / r.size : 1);
      return;
    }
    let m;
    try { m = JSON.parse(data); } catch (e) { return; }
    if (!m || !Number.isInteger(m.id)) return;
    const id = m.id;
    if (m.t === 'offer') {
      if (this.rx.has(id) || typeof m.name !== 'string' || !Number.isFinite(m.size) || m.size < 0) return;
      const name = m.name.replace(/[\\/\0]/g, '_').slice(0, 200) || 'file';
      const row = this.ui.row(name + ' (' + fmtBytes(m.size) + ') from ' + this.l.name);
      const r = { name, size: m.size, mime: typeof m.mime === 'string' ? m.mime.slice(0, 100) : '', chunks: [], got: 0, row, state: 'offered' };
      this.rx.set(id, r);
      if (m.size > MAX_RX) { r.state = 'failed'; row.status('Too large for in-browser receive'); this.ctl({ t: 'reject', id }); return; }
      row.status('Incoming file');
      row.actions([
        ['Accept', () => {
          r.state = 'receiving'; row.status('Receiving');
          row.actions([['Cancel', () => this.failRx(id, 'Cancelled')]]);
          this.ctl({ t: 'accept', id });
        }, 'on'],
        ['Decline', () => { r.state = 'failed'; row.status('Declined'); row.actions([]); this.ctl({ t: 'reject', id }); }]
      ]);
      if (this.ui.event) this.ui.event('incoming', { name, size: m.size });
    } else if (m.t === 'accept') {
      const t = this.tx.get(id); if (t && t.state === 'offered') this.pump(id, t);
    } else if (m.t === 'reject') {
      this.stopTx(id, 'Declined', true);
    } else if (m.t === 'end') {
      const r = this.rx.get(id);
      if (!r || r.state !== 'receiving') return;
      if (r.got !== r.size) { this.failRx(id, 'Failed: size mismatch'); return; }
      const url = URL.createObjectURL(new Blob(r.chunks, { type: r.mime || 'application/octet-stream' }));
      r.chunks = []; r.state = 'done';
      r.row.progress(1); r.row.status('Received'); r.row.actions([]); r.row.link(url, r.name);
      this.ctl({ t: 'done', id });
      if (this.ui.event) this.ui.event('received', { name: r.name, size: r.size });
    } else if (m.t === 'done') {
      const t = this.tx.get(id);
      if (t) { t.state = 'done'; t.row.progress(1); t.row.status('Delivered'); t.row.actions([]); if (this.ui.event) this.ui.event('sent', { name: t.file.name, size: t.file.size }); }
    } else if (m.t === 'cancel') {
      if (m.by === 'rx') this.stopTx(id, 'Cancelled by the receiver', true); else this.failRx(id, 'Cancelled by the sender', true);
    }
  }
}
/* a transfer row inside a container element */
function xferRowIn(container) {
  return title => {
    const root = el('div', 'xfer'), top = el('div', 'top'), st = el('span'), bar = el('div', 'bar'), fill = el('i'), acts = el('div', 'row');
    top.append(el('span', null, title), st); bar.append(fill); root.append(top, bar, acts);
    container.prepend(root);
    let last = -1;
    return {
      status: s => { st.textContent = s; },
      progress: f => { const q = Math.floor(Math.max(0, Math.min(1, f)) * 200); if (q !== last) { last = q; fill.style.width = (q / 2) + '%'; } },
      actions: list => { acts.textContent = ''; for (const [label, fn, cls] of list) { const b = el('button', 'small ' + (cls || ''), label); b.onclick = fn; acts.append(b); } },
      link: (url, name) => { const a = el('a', null, 'Download'); a.href = url; a.download = name; acts.append(a); }
    };
  };
}

/* ====================================================================== telemetry (what the connection looks like, and what the other side can see) */
const blankM = () => ({ have: false, kbps: null, lost: 0, pkts: 0, lostNow: null, fps: null, w: 0, h: 0, jitter: null, codec: '', remoteLoss: null });
async function readLink(link) {
  const rep = await link.pc.getStats(), prev = link.prev, next = new Map();
  const T = { media: { audio: { in: blankM(), out: blankM() }, video: { in: blankM(), out: blankM() } }, data: { sent: 0, recv: 0, msgIn: 0, msgOut: 0 }, rtt: null, pair: null, local: null, remote: null, tr: null, cands: { local: {}, remote: {} } };
  const codecs = new Map(), want = [];
  rep.forEach(r => { if (r.type === 'codec') codecs.set(r.id, r.mimeType || ''); });
  const rtp = (dir, r) => {
    const m = T.media[r.kind || r.mediaType] && T.media[r.kind || r.mediaType][dir];
    if (!m) return;
    const bytes = (dir === 'in' ? r.bytesReceived : r.bytesSent) || 0, pk = (dir === 'in' ? r.packetsReceived : r.packetsSent) || 0;
    const lost = dir === 'in' ? Math.max(0, r.packetsLost || 0) : 0, p = prev.get(r.id);
    m.have = true; m.lost += lost; m.pkts += pk;
    if (r.frameWidth) { m.w = r.frameWidth; m.h = r.frameHeight; }
    if (r.framesPerSecond != null) m.fps = (m.fps || 0) + r.framesPerSecond;
    if (r.jitter != null) m.jitter = Math.max(m.jitter || 0, r.jitter);
    if (r.codecId) want.push([m, r.codecId]);
    next.set(r.id, { ts: r.timestamp, bytes, pk, lost });
    if (p && r.timestamp > p.ts) {
      m.kbps = (m.kbps || 0) + (bytes - p.bytes) * 8 / (r.timestamp - p.ts);
      const dl = lost - p.lost, dp = pk - p.pk;
      if (dir === 'in' && dl + dp > 0) m.lostNow = Math.max(m.lostNow || 0, dl * 100 / (dl + dp));
    }
  };
  rep.forEach(r => {
    if (r.type === 'inbound-rtp') rtp('in', r);
    else if (r.type === 'outbound-rtp') rtp('out', r);
    else if (r.type === 'remote-inbound-rtp') {
      const m = T.media[r.kind || r.mediaType];
      if (m && r.fractionLost != null) m.out.remoteLoss = r.fractionLost * 100;
      if (r.roundTripTime != null && T.rtt == null) T.rtt = r.roundTripTime * 1000;
    } else if (r.type === 'data-channel') {
      T.data.sent += r.bytesSent || 0; T.data.recv += r.bytesReceived || 0; T.data.msgOut += r.messagesSent || 0; T.data.msgIn += r.messagesReceived || 0;
    } else if (r.type === 'local-candidate') T.cands.local[r.candidateType] = (T.cands.local[r.candidateType] || 0) + 1;
    else if (r.type === 'remote-candidate') T.cands.remote[r.candidateType] = (T.cands.remote[r.candidateType] || 0) + 1;
    else if (r.type === 'transport') T.tr = r;
  });
  for (const [m, id] of want) m.codec = (codecs.get(id) || '').replace(/^(audio|video)\//, '');
  link.prev = next;
  if (T.tr && T.tr.selectedCandidatePairId) T.pair = rep.get(T.tr.selectedCandidatePairId);
  if (!T.pair) rep.forEach(r => { if (r.type === 'candidate-pair' && (r.selected || (r.nominated && r.state === 'succeeded'))) T.pair = r; });
  if (T.pair) {
    T.local = rep.get(T.pair.localCandidateId); T.remote = rep.get(T.pair.remoteCandidateId);
    if (T.pair.currentRoundTripTime != null) T.rtt = T.pair.currentRoundTripTime * 1000;
  }
  return T;
}
const isPrivAddr = a => {
  a = String(a || '').toLowerCase();
  return /^(10\.|127\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.|f[cd][0-9a-f]{2}:|fe80:|::1$)/.test(a) || a.endsWith('.local');
};
/* Where does the path go? host+host (or two private addresses) = both devices are on the same local network and talk
   directly through the router/switch without the traffic leaving the building. */
function pathKind(T) {
  const l = T.local, r = T.remote;
  if (!l || !r) return null;
  const lt = l.candidateType, rt = r.candidateType, la = l.address || l.ip, ra = r.address || r.ip;
  if (lt === 'relay' || rt === 'relay') return ['Relayed through TURN', 'Not direct: a relay server forwards the traffic because the two devices could not reach each other.'];
  if ((lt === 'host' && rt === 'host') || (isPrivAddr(la) && isPrivAddr(ra))) return ['Direct, same local network (LAN)', 'Both devices are behind the same router/switch and talk straight to each other over private addresses. The traffic never leaves your local network.'];
  if (lt === 'srflx' && rt === 'srflx' && la && la === ra) return ['Direct, same public address (probably the same LAN)', 'Both devices appear on the internet with the same public IP, so they are most likely behind the same router and the traffic loops back inside it.'];
  return ['Direct through the internet (NAT traversal)', 'The two devices are on different networks and found a direct path through their routers using STUN, without a relay.'];
}
const rowsToText = (title, rows) => '== ' + title + ' ==\n' + rows.map(([k, v]) => v === null ? '\n[' + k + ']' : k + ': ' + v).join('\n') + '\n';
const candStr = c => c ? ((c.address || c.ip || '?') + ':' + (c.port != null ? c.port : '?') + ' (' + (c.candidateType || '?') + ', ' + String(c.protocol || '?').toUpperCase() + ')') : 'n/a';
const candCount = o => { const k = Object.keys(o); return k.length ? k.map(x => x + ' x' + o[x]).join(', ') : 'none'; };
function mediaRows(label, a) {
  if (!a.in.have && !a.out.have) return [];
  const rate = m => m.have ? (m.kbps != null ? fmtRate(m.kbps) : '...') : 'n/a';
  const rows = [[label, null], ['Bitrate in / out', rate(a.in) + ' / ' + rate(a.out), 'How much data per second you receive and send for this media. Video grows with resolution and motion.'],
    ['Codec', (a.in.codec || a.out.codec || 'n/a'), 'The compression format negotiated between the two browsers.']];
  if (a.in.have) {
    rows.push(['Packet loss (in)', (a.in.lostNow != null ? a.in.lostNow.toFixed(1) + '% now, ' : '') + (a.in.pkts + a.in.lost > 0 ? (a.in.lost * 100 / (a.in.pkts + a.in.lost)).toFixed(1) : '0.0') + '% total', 'Share of packets that never arrived. Above 2-3% you will hear glitches or see freezes.']);
    if (a.in.jitter != null) rows.push(['Jitter (in)', (a.in.jitter * 1000).toFixed(1) + ' ms', 'How unevenly packets arrive. High jitter makes audio choppy; the browser buffers to hide it, adding delay.']);
  }
  if (a.out.remoteLoss != null) rows.push(['Packet loss (out)', a.out.remoteLoss.toFixed(1) + '% (reported by peer)', 'Share of what you sent that the other side did not receive.']);
  if (label === 'Video') {
    const f = m => m.fps != null ? m.fps.toFixed(0) + ' fps' : '-', s = m => m.w ? m.w + 'x' + m.h : '-';
    rows.push(['Frame rate in / out', f(a.in) + ' / ' + f(a.out), 'Frames per second. Drops mean the network or CPU cannot keep up.'], ['Resolution in / out', s(a.in) + ' / ' + s(a.out), 'Picture size. The browser lowers it automatically when bandwidth is short.']);
  }
  return rows;
}
function deviceRows(d) {
  const rows = [];
  for (const k of DEVICE_KEYS) rows.push([{ browser: 'Browser', os: 'OS', screen: 'Screen', window: 'Window', lang: 'Language', tz: 'Time zone', cpu: 'Hardware', net: 'Network class' }[k], d ? d[k] : 'unknown', DEVICE_HELP[k]]);
  return rows;
}
function linkRows(link, T) {
  const pc = link.pc, rows = [['Connection', null],
    ['App version (you / them)', APP_BUILD + ' / ' + (link.peerBuild || 'unknown or old'), 'The build of this app on each side. If they differ, reload the older one: old builds cannot receive messages from people they have not added.'],
    ['State', pc.connectionState + ' / ICE ' + pc.iceConnectionState, 'Whether the direct connection is up. ICE is the procedure browsers use to find a working network path.'],
    ['Peer identity', link.o.auth ? (link.authed ? 'Verified' : 'Not verified yet') : 'Not checked (guest)', link.o.auth ? 'The peer proved it owns the key you saved for this contact, bound to this very connection, so the server cannot impersonate them.' : 'Guests in a meeting room have no account, so only encryption (not identity) is guaranteed.']];
  if (T.local || T.remote) {
    const relayed = (T.local && T.local.candidateType === 'relay') || (T.remote && T.remote.candidateType === 'relay');
    rows.push(['Network path', null],
      ['Path type', pathKind(T)[0], pathKind(T)[1]],
      ['Route', relayed ? 'Relayed through TURN' : 'Direct peer-to-peer', 'Direct means data flows straight between the two devices. Relayed means a TURN server forwards it: slower, and the relay operator sees how much traffic flows (not its content, which is encrypted).'],
      ['Your endpoint', candStr(T.local), 'Your address and port as the other side sees it. host = local network address, srflx = your public address learned through STUN, relay = an address on the TURN server.'],
      ['Peer endpoint', candStr(T.remote), 'The other side\'s address and port as seen from your device. This is what you learn about them just by connecting.'],
      ['Transport', String((T.local && T.local.protocol) || '?').toUpperCase(), 'UDP is the fast, normal choice. TCP is a fallback when UDP is blocked and adds delay.'],
      ['Candidates (you)', candCount(T.cands.local), 'Every address your browser offered for the connection, by type. Fewer types means less of your network is revealed.'],
      ['Candidates (peer)', candCount(T.cands.remote), 'Every address the other side offered.']);
  }
  rows.push(['Quality', null]);
  rows.push(['Round-trip time', T.rtt != null ? T.rtt.toFixed(0) + ' ms' : 'n/a', 'Time for a tiny packet to go to the peer and back. Under 100 ms feels instant; over 300 ms conversation becomes awkward.']);
  if (T.pair) {
    if (T.pair.availableOutgoingBitrate) rows.push(['Est. upload capacity', fmtRate(T.pair.availableOutgoingBitrate / 1000), 'The browser\'s running estimate of how much it can send on this path.']);
    rows.push(['Bytes sent / received', fmtBytes(T.pair.bytesSent || 0) + ' / ' + fmtBytes(T.pair.bytesReceived || 0), 'Total traffic on this connection since it started, including protocol overhead.']);
  }
  if (T.tr) rows.push(['Encryption', [T.tr.dtlsState, T.tr.tlsVersion && ({ FEFD: 'DTLS 1.2', FEFC: 'DTLS 1.3' }[T.tr.tlsVersion] || 'TLS ' + T.tr.tlsVersion), T.tr.dtlsCipher].filter(Boolean).join(', ') || 'n/a', 'Everything on this connection is encrypted end to end between the two browsers (DTLS).']);
  rows.push(...mediaRows('Audio', T.media.audio), ...mediaRows('Video', T.media.video));
  rows.push(['Data channels', null], ['Messages in / out', T.data.msgIn + ' / ' + T.data.msgOut, 'Chat and control messages exchanged over the connection.'], ['Bytes in / out', fmtBytes(T.data.recv) + ' / ' + fmtBytes(T.data.sent), 'Payload of chat and file data on this connection.']);
  return rows;
}
function renderKV(parent, rows) {
  parent.textContent = '';
  for (const [k, v, h] of rows) {
    if (v === null) { parent.append(el('div', 's', k)); continue; }
    parent.append(el('div', 'k', k));
    const vv = el('div', 'v', v);
    if (h) vv.append(el('small', null, h));
    parent.append(vv);
  }
}
function icard(title) {
  const c = el('div', 'icard'), kv = el('div', 'kv');
  c.append(el('h3', null, title), kv);
  return { root: c, kv };
}

/* ====================================================================== messenger application */
/* role: 'main' carries contact traffic (links, relay, queue, push); 'secondary' is connected and visible but passive (see Sync-up and "Make this the main session").
   me = this connection's session id; sess = what the server last told us about every session of this account; sync = running Sync-up exchanges, by peer session id. */
const M = { relayHint: {}, poke: {}, acct: null, signKey: null, pubRaw: null, ws: null, ok: false, retry: 0, stop: false, online: new Set(), links: new Map(), sel: null, roomWait: null, infoBusy: false,
  role: 'main', me: '', sess: { me: '', main: '', list: [], max: 1 }, acked: new Set(), sync: new Map() };
const isMain = () => M.role === 'main';
const contactsOf = () => (M.acct ? D.contacts.get(M.acct.id) || [] : []);
const findContact = cid => contactsOf().find(c => c.id === cid);
const curContact = () => (M.sel ? findContact(M.sel) : null);
const wsSend = o => {
  if (M.ws && M.ws.readyState === 1) {
    if (o.type === 'signal') Log.d('sig', '>> ' + sigKind(o.data) + ' to ' + sid(o.to), o.data && o.data.candidate ? { cand: candType(o.data.candidate) } : undefined);
    else if (o.type !== 'watch') Log.d('ws', '>> ' + o.type + (o.to ? ' to ' + sid(o.to) : ''), o.mid ? { mid: sid(o.mid) } : undefined);
    M.ws.send(JSON.stringify(o)); return true;
  }
  Log.warn('ws', 'cannot send ' + o.type + ': server socket is not open');
  return false;
};
function setNet(text, cls) { const n = $('net'); n.textContent = text; n.className = 'pill' + (cls ? ' ' + cls : ''); }
function setView(v) { $('msgr').dataset.view = v; }

/* ---------- session lock: only one tab may hold the unlocked vault ---------- */
function acquireSession() {
  if (!navigator.locks) return Promise.resolve(true);
  return new Promise(res => {
    navigator.locks.request('pm-session', { ifAvailable: true }, lock => {
      res(!!lock);
      if (lock) return new Promise(() => {});  // hold until this tab goes away
    });
  });
}
function lockScreen(mode) {
  $('lock').hidden = false; $('msgr').hidden = true;
  const setup = mode === 'setup';
  $('lockPass2').hidden = !setup;
  $('lockReset').hidden = setup || mode === 'blocked';
  $('lockRemember').parentNode.hidden = mode === 'blocked';
  $('lockForm').hidden = mode === 'blocked';
  $('lockBtn').textContent = setup ? 'Create encrypted vault' : 'Unlock';
  $('lockText').textContent = mode === 'blocked'
    ? 'Private Messenger is already open in another tab or window of this browser. Only one session at a time can open your data. Close the other one (or lock it), then reload this page.'
    : setup
      ? 'Choose a passphrase. Your keys, contacts and message history are stored only in this browser, encrypted with a key derived from it. Nobody can recover it for you, and there is no server account.'
      : 'Enter your passphrase to decrypt the data stored in this browser.';
  setTimeout(() => $('lockPass').focus(), 30);
  $('lockForm').onsubmit = async e => {
    e.preventDefault();
    const p = $('lockPass').value, err = $('lockErr');
    err.textContent = '';
    if (setup) {
      if (p.length < 8) { err.textContent = 'Use at least 8 characters.'; return; }
      if (p !== $('lockPass2').value) { err.textContent = 'The two passphrases differ.'; return; }
    } else if (!p) return;
    $('lockBtn').disabled = true; err.textContent = 'Working...';
    try {
      if (setup) await Vault.setup(p);
      else if (!(await Vault.unlock(p))) { err.textContent = 'Wrong passphrase.'; $('lockBtn').disabled = false; return; }
    } catch (x) { err.textContent = 'Failed: ' + (x.message || x); $('lockBtn').disabled = false; return; }
    $('lockPass').value = ''; $('lockPass2').value = ''; err.textContent = '';
    try { sessionStorage.removeItem('pm-locked'); } catch (x) { /* ignore */ }
    try { await Vault.remember($('lockRemember').checked); } catch (x) { /* cannot keep keys here: just ask next time */ }
    await afterUnlock();
  };
  $('lockReset').onclick = async () => {
    if (!(await confirmBox('Erase everything?', 'This deletes all accounts, contacts and messages stored in this browser. It cannot be undone. Export a backup first if you can.', 'Erase all'))) return;
    await Vault.wipe(); location.reload();
  };
}
async function afterUnlock() {
  await loadAll();
  applySettings();
  await loadIce();
  setInterval(loadIce, 30 * 60 * 1000);
  $('lock').hidden = true; $('msgr').hidden = false;
  ensurePersist().then(updateStoreBar);
  Vault.selfTest().then(err => { if (err) { $('saveMsg').textContent = 'This browser cannot save your data: ' + err + '. Accounts you create would be LOST on restart. Please send the diagnostics file (Settings > Diagnostics).'; $('saveBar').hidden = false; } });
  try { localStorage.setItem('pm-vault', '1'); } catch (e) { /* storage blocked */ }
  renderAccounts(); renderContacts(); renderConv(); renderInfo();
  const first = D.accounts.find(a => a.id === D.settings.last) || D.accounts[0];
  if (first) await selectAccount(first.id);
  armIdle();
  setInterval(refreshInfo, 1000);
  updateNotiBar();
  if (ADD_PENDING) { const c = ADD_PENDING; ADD_PENDING = null; setTimeout(() => promptAdd(c), 600); }
}
/* Is the browser promising to keep our data? Chrome only says yes for sites that are installed, bookmarked, much used or
   allowed to show notifications; private/guest windows and "clear site data on exit" delete it whatever we do. */
async function storageHealth() {
  const h = { origin: location.origin, secure: window.isSecureContext, persisted: null, quotaMB: null, usedKB: null, smallQuota: false };
  try { if (navigator.storage && navigator.storage.persisted) h.persisted = await navigator.storage.persisted(); } catch (e) { /* unsupported */ }
  try { const e = await navigator.storage.estimate(); h.quotaMB = Math.round(e.quota / 1048576); h.usedKB = Math.round(e.usage / 1024); h.smallQuota = e.quota < 300 * 1048576; } catch (e) { /* unsupported */ }
  return h;
}
async function ensurePersist() {
  let ok = false;
  try { ok = !!(navigator.storage && navigator.storage.persist && ((await navigator.storage.persisted()) || (await navigator.storage.persist()))); } catch (e) { /* ignore */ }
  const h = await storageHealth();
  (ok ? Log.i : Log.warn).call(Log, 'storage', ok ? 'persistent storage granted' : 'persistent storage NOT granted: the browser may delete this data', h);
  if (h.smallQuota) Log.warn('storage', 'very small storage quota: this looks like a private/guest window, where everything is deleted when it closes', h);
  return ok;
}
async function updateStoreBar(ok) {
  let hidden = false;
  try { hidden = !!sessionStorage.getItem('pm-store-dismissed'); } catch (e) { /* ignore */ }
  const h = await storageHealth(), risky = ok === false || h.smallQuota;
  $('storeBar').hidden = !risky || hidden;
  if (risky) $('storeMsg').textContent = h.smallQuota ? 'This looks like a private or guest window: everything saved here is deleted when it closes. Use a normal window, or export a backup.'
    : 'Your browser has not (yet) promised to keep this data permanently. This is normal for new sites, and your data IS being saved. Chrome grants the promise itself, for installed or often-used sites; private windows, "clear site data on exit" and cleaner extensions can still delete it. Export a backup now and then.';
}
$('storeFix').onclick = async () => {
  try { if ('Notification' in window && Notification.permission === 'default') await Notification.requestPermission(); } catch (e) { /* ignore */ }
  const ok = await ensurePersist(); toast(ok ? 'This browser will now keep your data.' : 'The browser did not agree: Chrome decides this itself (installed or often-used sites get it). Your data is still saved normally; export a backup now and then.', ok ? undefined : 'warn'); updateNotiBar(); updateStoreBar(ok); pushSetup();
};
$('storeBackup').onclick = () => exportAll();
$('saveExport').onclick = () => exportAll();
$('storeNo').onclick = () => { try { sessionStorage.setItem('pm-store-dismissed', '1'); } catch (e) { /* ignore */ } $('storeBar').hidden = true; };
$('staleBtn').onclick = async () => { try { for (const k of await caches.keys()) await caches.delete(k); const rs = await navigator.serviceWorker.getRegistrations(); for (const r of rs) await r.update(); } catch (e) { /* ignore */ } location.reload(); };
/* Unread messages: the tab icon gets a red badge with the number, the title shows "(n)", and installed apps get an app
   badge. All of it clears as soon as the chat is opened and seen. */
const baseIcon = { img: null };
function setFavicon(n) {
  const old = document.querySelector('link[rel~="icon"]'), link = document.createElement('link');
  link.rel = 'icon';
  if (!n) { link.type = 'image/svg+xml'; link.href = '/icon.svg'; }
  else {
    const cv = document.createElement('canvas'); cv.width = cv.height = 64;
    const x = cv.getContext('2d');
    x.fillStyle = '#0f1115'; x.beginPath(); x.roundRect ? x.roundRect(0, 0, 64, 64, 14) : x.rect(0, 0, 64, 64); x.fill();
    x.fillStyle = '#2dd4bf'; x.beginPath(); x.arc(30, 34, 22, 0, 7); x.fill();
    x.fillStyle = '#0f1115'; x.fillRect(18, 26, 24, 14); x.beginPath(); x.moveTo(24, 40); x.lineTo(24, 47); x.lineTo(31, 40); x.fill();
    x.fillStyle = '#ef4444'; x.beginPath(); x.arc(46, 18, 17, 0, 7); x.fill();
    x.lineWidth = 3; x.strokeStyle = '#0f1115'; x.stroke();
    x.fillStyle = '#fff'; x.font = 'bold 22px system-ui, sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle';
    x.fillText(n > 9 ? '9+' : String(n), 46, 19);
    link.type = 'image/png'; link.href = cv.toDataURL('image/png');
  }
  if (old) old.remove();
  document.head.append(link);
}
const unreadTotal = () => (M.acct ? contactsOf().reduce((a, c) => a + (c.unread || 0), 0) : 0);
/* ---------- native shell bridge (protocol/bridge.md) ----------
   A shell adds the system sound and an unread icon flag to what the page does itself. Nothing comes back from it. */
const Shell = {
  post: window.chrome && window.chrome.webview ? s => window.chrome.webview.postMessage(s)
    : window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.pmNative ? s => window.webkit.messageHandlers.pmNative.postMessage(s)
    : window.pmNative ? s => window.pmNative.postMessage(s) : null,
  send(msg) {
    if (!this.post) return;
    const failed = () => Log.warn('shell', 'could not send ' + msg.type);
    try { const r = this.post(JSON.stringify(msg)); if (r && r.catch) r.catch(failed); } catch (e) { failed(); }
  },
  sound(kind) { this.send({ type: 'sound', kind }); },
  sender(name) { this.send({ type: 'sender', name }); },
  flag(on) { this.send({ type: 'flag', on }); }
};
/* While anything is unread, repeat a short sound (and, if the page is hidden, the system notification) at the configured interval. */
const Remind = {
  t: null, every: 0,
  sync(n) {
    const on = n > 0 && D.settings.repeat !== false, ms = Math.max(1, Math.min(600, Math.round(+D.settings.repeatSec) || 120)) * 1000;
    if (!on) { if (this.t) { clearInterval(this.t); this.t = null; Log.d('remind', 'stopped (nothing unread, or switched off)'); } return; }
    if (this.t && this.every === ms) return;
    clearInterval(this.t); this.every = ms; this.t = setInterval(() => this.fire(), ms);
    Log.i('remind', 'repeating every ' + ms / 1000 + 's while messages are unread', { unread: n });
  },
  fire() {
    const n = unreadTotal();
    if (!n) { this.sync(0); return; }
    Log.i('remind', 'reminder', { unread: n, pageVisible: document.visibilityState === 'visible' });
    Ring.blip();
    if (document.visibilityState !== 'visible' && D.settings.notify !== false && 'Notification' in window && Notification.permission === 'granted' && 'serviceWorker' in navigator) {
      navigator.serviceWorker.ready.then(r => r.showNotification('Private Messenger', { body: n + ' unread message' + (n > 1 ? 's' : ''), tag: 'pm-remind', icon: '/icon-192.png', badge: '/icon-192.png', renotify: true })).catch(() => {});
    }
  }
};
let lastBadge = -1;
function updateBadge() {
  const n = unreadTotal();
  Remind.sync(n);
  if (!Ring.base) document.title = (n ? '(' + n + ') ' : '') + 'Private Messenger';
  if (n === lastBadge) return;
  lastBadge = n;
  Shell.flag(n > 0);
  setFavicon(n);
  try { if (navigator.setAppBadge) { if (n) navigator.setAppBadge(n); else navigator.clearAppBadge(); } } catch (e) { /* not supported */ }
  Log.d('badge', 'unread total ' + n);
  try { if (navigator.serviceWorker && navigator.serviceWorker.controller) navigator.serviceWorker.controller.postMessage({ t: 'badge', n }); } catch (e) { /* no worker */ }
}
/* ---------- storage diagnostics ----------
   Canaries: tiny markers written to every kind of browser storage at each start. At the next start we see exactly
   which kinds survived, which tells apart "the browser cleared everything on exit", "only IndexedDB was removed",
   "a new/private profile" and so on. The report file (Save diagnostics file) holds the evidence; it contains counts and
   settings only: no keys, passphrases, names or message text. */
const CAN = 'pm-canary';
async function canaryRead() {
  const r = {};
  try { r.localStorage = localStorage.getItem(CAN); } catch (e) { r.localStorage = 'ERR ' + e.name; }
  try { r.sessionStorage = sessionStorage.getItem(CAN); } catch (e) { r.sessionStorage = 'ERR ' + e.name; }
  try { const m = /(?:^|; )pm_canary=([^;]*)/.exec(document.cookie); r.cookie = m ? m[1] : null; } catch (e) { r.cookie = 'ERR ' + e.name; }
  r.indexedDB = await new Promise(res => {
    try {
      const q = indexedDB.open(CAN, 1);
      q.onupgradeneeded = () => q.result.createObjectStore('k');
      q.onsuccess = () => { const db = q.result, g = db.transaction('k').objectStore('k').get('t'); g.onsuccess = () => { db.close(); res(g.result || null); }; g.onerror = () => { db.close(); res('ERR'); }; };
      q.onerror = () => res('ERR ' + (q.error && q.error.name)); q.onblocked = () => res('ERR blocked');
    } catch (e) { res('ERR ' + e.name); }
  });
  r.cacheStorage = await (async () => { try { if (!window.caches) return 'n/a'; if (!(await caches.has(CAN))) return null; const m = await (await caches.open(CAN)).match('/__canary'); return m ? await m.text() : null; } catch (e) { return 'ERR ' + e.name; } })();
  return r;
}
async function canaryWrite() {
  const t = String(Date.now());
  try { localStorage.setItem(CAN, t); } catch (e) { /* blocked */ }
  try { sessionStorage.setItem(CAN, t); } catch (e) { /* blocked */ }
  try { document.cookie = 'pm_canary=' + t + '; max-age=31536000; path=/; SameSite=Strict' + (location.protocol === 'https:' ? '; Secure' : ''); } catch (e) { /* blocked */ }
  try { await new Promise(res => { const q = indexedDB.open(CAN, 1); q.onupgradeneeded = () => q.result.createObjectStore('k'); q.onsuccess = () => { const db = q.result, tx = db.transaction('k', 'readwrite'); tx.objectStore('k').put(t, 't'); tx.oncomplete = () => { db.close(); res(); }; tx.onerror = tx.onabort = () => { db.close(); res(); }; }; q.onerror = () => res(); }); } catch (e) { /* blocked */ }
  try { if (window.caches) await (await caches.open(CAN)).put('/__canary', new Response(t)); } catch (e) { /* blocked */ }
}
const Diag = {
  KEY: 'pm-diag', boot: null, last: null, timer: null,
  load() { try { const d = JSON.parse(localStorage.getItem(this.KEY) || 'null'); if (d && Array.isArray(d.boots)) return d; } catch (e) { /* none */ } return { boots: [], exits: [], log: [] }; },
  save(d) { try { localStorage.setItem(this.KEY, JSON.stringify(d)); return true; } catch (e) { return false; } }
};
const alive = v => v !== null && v !== undefined && v !== 'n/a' && !String(v).startsWith('ERR');
async function diagBoot() {
  const prev = await canaryRead(), d = Diag.load();
  let vaultDb = null;
  try { if (indexedDB.databases) vaultDb = (await indexedDB.databases()).some(x => x.name === 'pm-vault'); } catch (e) { /* unsupported */ }
  const nav = (performance.getEntriesByType && performance.getEntriesByType('navigation')[0]) || {};
  const e = { t: new Date().toISOString(), build: APP_BUILD, origin: location.origin, navType: nav.type || '?', wasDiscarded: !!document.wasDiscarded,
    survived: Object.fromEntries(Object.entries(prev).map(([k, v]) => [k, alive(v) ? 'yes' : (v === null ? 'NO' : String(v))])), vaultDatabaseExists: vaultDb, previousBoots: d.boots.length };
  d.boots.push(e); if (d.boots.length > 40) d.boots.splice(0, d.boots.length - 40);
  Diag.save(d); Diag.boot = e;
  // sessionStorage is meant to vanish with the browser session, and browsers write Cache Storage lazily (a quick close can miss it): both are listed but not judged
  const sv = Object.entries(e.survived).filter(([k]) => k !== 'sessionStorage' && k !== 'cacheStorage');
  const lost = sv.filter(([, v]) => v === 'NO').map(([k]) => k), kept = sv.filter(([, v]) => v === 'yes').map(([k]) => k);
  (d.boots.length > 1 && lost.length ? Log.err : Log.i).call(Log, 'diag', 'start #' + d.boots.length + ': earlier markers survived in [' + (kept.join(', ') || 'nothing') + '], MISSING from [' + (lost.join(', ') || 'nothing') + ']', e);
  await canaryWrite();
  return e;
}
const quickCounts = () => {
  let contacts = 0, convs = 0, msgs = 0, pending = 0;
  for (const l of D.contacts.values()) { contacts += l.length; pending += l.filter(c => c.pending).length; }
  for (const c of D.convs.values()) { convs++; msgs += c.msgs.length; }
  return { unlocked: !!Vault.aes, accounts: D.accounts.length, contacts, pendingRequests: pending, conversations: convs, messages: msgs, settingsKeys: Object.keys(D.settings).length };
};
async function idbDump() {
  const out = { databases: null, vault: Vault.db ? null : 'not open' };
  try { if (indexedDB.databases) out.databases = (await indexedDB.databases()).map(x => x.name + ' v' + x.version); } catch (e) { /* unsupported */ }
  const db = Vault.db;
  if (!db) return out;
  const one = (name, keys) => new Promise(res => { try { const st = db.transaction(name).objectStore(name), r = keys ? st.getAllKeys() : st.getAll(); r.onsuccess = () => { if (keys) return res(r.result.map(String)); let bytes = 0; for (const x of r.result) if (x && x.ct) bytes += x.ct.byteLength + (x.iv ? x.iv.byteLength : 0); res({ records: r.result.length, encryptedBytes: bytes }); }; r.onerror = () => res('ERR'); } catch (e) { res('ERR ' + e.name); } });
  out.vault = { metaRecords: await one('meta', true), data: await one('data', false) };
  return out;
}
async function diagStats() {
  const s = { time: new Date().toISOString(), build: APP_BUILD, quick: quickCounts() };
  s.storage = await storageHealth();
  try { const e = await navigator.storage.estimate(); s.usageDetails = e.usageDetails || null; } catch (e) { /* unsupported */ }
  s.idb = await idbDump();
  try { s.localStorageKeys = Object.fromEntries(Object.keys(localStorage).map(k => [k, (localStorage.getItem(k) || '').length])); } catch (e) { s.localStorageKeys = 'ERR ' + e.name; }
  try { s.sessionStorageKeys = Object.keys(sessionStorage); } catch (e) { s.sessionStorageKeys = 'ERR ' + e.name; }
  try { s.cookieNames = document.cookie ? document.cookie.split('; ').map(c => c.split('=')[0]) : []; } catch (e) { s.cookieNames = 'ERR'; }
  try { s.caches = window.caches ? await caches.keys() : 'n/a'; } catch (e) { s.caches = 'ERR ' + e.name; }
  try { s.serviceWorkers = navigator.serviceWorker ? (await navigator.serviceWorker.getRegistrations()).length : 'n/a'; } catch (e) { s.serviceWorkers = 'ERR'; }
  Diag.last = s;
  return s;
}
function diagExit(reason) {  // synchronous on purpose: runs while the page is closing
  try {
    const d = Diag.load();
    d.exits.push({ t: new Date().toISOString(), reason, quick: quickCounts(), lastFullStats: Diag.last ? { time: Diag.last.time, idb: Diag.last.idb && Diag.last.idb.vault, storage: Diag.last.storage } : null });
    if (d.exits.length > 40) d.exits.splice(0, d.exits.length - 40);
    d.log = Log.buf.slice(-120);
    Diag.save(d);
    Log.i('diag', 'exit (' + reason + ') local data statistics', quickCounts());
  } catch (e) { /* ignore */ }
}
async function diagReport() {
  const stats = await diagStats(), d = Diag.load(), lines = [];
  const J = o => JSON.stringify(o, null, 1);
  lines.push('PRIVATE MESSENGER DIAGNOSTICS', 'generated: ' + new Date().toString(), 'build: ' + APP_BUILD, '');
  lines.push('== Environment ==', 'userAgent: ' + navigator.userAgent, 'brands: ' + (navigator.userAgentData ? navigator.userAgentData.brands.map(b => b.brand + ' ' + b.version).join(', ') : 'n/a'),
    'platform: ' + navigator.platform, 'language: ' + navigator.language, 'timezone: ' + Intl.DateTimeFormat().resolvedOptions().timeZone, 'origin: ' + location.origin, 'secureContext: ' + window.isSecureContext,
    'standalonePWA: ' + matchMedia('(display-mode: standalone)').matches, 'cookiesEnabled: ' + navigator.cookieEnabled, 'notificationPermission: ' + (window.Notification ? Notification.permission : 'n/a'), 'serviceWorker: ' + (SWI.ok ? 'registered ' + SWI.scope : 'NOT registered ' + (SWI.err || '(not yet)')), 'pushStatus: ' + (await pushStatus()), 'visibility: ' + document.visibilityState, '');
  lines.push('== Verdict ==');
  const prevExit = d.exits.length ? d.exits[d.exits.length - 1] : null, b = Diag.boot;
  if (b && b.previousBoots > 0) {
    const pers = Object.entries(b.survived).filter(([k]) => k !== 'sessionStorage' && k !== 'cacheStorage');
    const lost = pers.filter(([, v]) => v === 'NO').map(([k]) => k), kept = pers.filter(([, v]) => v === 'yes').map(([k]) => k);
    lines.push('Earlier start markers that SURVIVED in this browser: ' + (kept.join(', ') || 'none'), 'Earlier start markers that are MISSING: ' + (lost.join(', ') || 'none'));
    if (lost.length && kept.length) lines.push('=> the browser removed SOME kinds of site data but not others (selective cleaning: an extension or a per-type setting).');
    else if (lost.length && !kept.length) lines.push('=> ALL site data of this site was removed since the last start (clear-on-exit setting, private/guest window, cleaner extension or "Clear browsing data").');
    else lines.push('=> storage survived the restart.');
    if (b.vaultDatabaseExists === false) lines.push('=> the vault database "pm-vault" is MISSING although this browser held one before.');
  } else lines.push('No earlier start is recorded in this browser profile. If this app was used here before, the browser wiped ALL site data of this site (clear-on-exit setting, private/guest window, cleaner extension): nothing was left to compare. If it is really the first start, ignore this.');
  if (prevExit) lines.push('Statistics at the LAST exit (' + prevExit.t + ', ' + prevExit.reason + '): ' + J(prevExit.quick).replace(/\s+/g, ' '), 'Statistics NOW: ' + J(stats.quick).replace(/\s+/g, ' '));
  const recs = stats.idb && stats.idb.vault && stats.idb.vault.data ? stats.idb.vault.data.records : null;
  if (stats.quick.unlocked && stats.quick.accounts > 0 && recs === 0) lines.push('=> PROBLEM: ' + stats.quick.accounts + ' account(s) exist in memory but the encrypted vault store has 0 records: WRITES TO THE VAULT ARE FAILING in this browser.');
  if (Vault.errors.length) lines.push('=> save errors this session:', ...Vault.errors);
  lines.push('', '== Storage now ==', J(stats), '', '== Start history (oldest first) ==', J(d.boots), '', '== Exit history (oldest first) ==', J(d.exits), '',
    '== Log tail from the previous session ==', (d.log || []).join('\n'), '', '== Log of this session ==', Log.text());
  return lines.join('\n');
}
async function saveDiag() {
  const txt = await diagReport(), t = new Date(), nm = 'pm-diagnostics-' + t.getFullYear() + pad2(t.getMonth() + 1) + pad2(t.getDate()) + '-' + pad2(t.getHours()) + pad2(t.getMinutes()) + '.txt';
  download(nm, txt, 'text/plain'); toast('Saved ' + nm + '. It has counts and settings only, no keys, passphrases or message text.');
}
$('lockDiag').onclick = () => saveDiag();
window.addEventListener('pagehide', () => diagExit('pagehide'));
window.addEventListener('beforeunload', () => diagExit('beforeunload'));
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') { diagExit('hidden'); diagStats(); } });
function updateNotiBar() {
  const need = 'Notification' in window && Notification.permission === 'default' && !updateNotiBar.hidden;
  $('notiBar').hidden = !need;
}
$('notiOn').onclick = async () => {
  Ring.unlock();
  try { const p = await Notification.requestPermission(); if (p === 'granted') { D.settings.notify = true; saveSettings(); toast('Notifications are on.'); pushSetup(); } } catch (e) { /* unsupported */ }
  updateNotiBar();
};
$('notiNo').onclick = () => { updateNotiBar.hidden = true; updateNotiBar(); };
function applySettings() {
  const s = D.settings;
  Log.on = s.log !== false;
  if (typeof Remind !== 'undefined') Remind.sync(unreadTotal());
  document.documentElement.dataset.theme = s.theme;
  document.documentElement.style.setProperty('--fs', Math.max(11, Math.min(22, +s.font || 14)) + 'px');
  armIdle();
}
let idleTimer = null;
function armIdle() {
  clearTimeout(idleTimer);
  const min = +D.settings.autoLock;
  if (!min || $('msgr').hidden) return;
  idleTimer = setTimeout(lockNow, min * 60000);
}
/* Locking asks for the passphrase again in this browser session even if the keys are remembered; the flag lives in
   sessionStorage, so it ends with the browser session (a restart opens the remembered vault again). */
async function lockNow() { try { await Vault.flushAll(); } catch (e) { /* ignore */ } try { sessionStorage.setItem('pm-locked', '1'); } catch (e) { /* ignore */ } location.reload(); }
for (const ev of ['pointerdown', 'keydown', 'wheel', 'touchstart']) window.addEventListener(ev, () => { if (!$('msgr').hidden) armIdle(); }, { passive: true });
window.addEventListener('pagehide', () => { Vault.flushAll(); });
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden' && Vault.aes) Vault.flushAll(); });

/* ---------- accounts ---------- */
function renderAccounts() {
  const box = $('accts'); box.textContent = '';
  if (!D.accounts.length) box.append(el('div', 'dim', 'No accounts yet. Generate one, or drop an exported account file below.'));
  for (const a of D.accounts) {
    const row = el('div', 'item' + (M.acct && M.acct.id === a.id ? ' sel' : '')), nm = el('div', 'nm');
    nm.append(document.createTextNode(a.name), el('span', 'sub', 'ID ' + a.id.slice(0, 12) + '...'));
    const more = el('button', 'small', '...');
    more.title = 'Account options';
    more.onclick = e => { e.stopPropagation(); accountMenu(a); };
    row.append(nm, more);
    row.onclick = () => selectAccount(a.id);
    box.append(row);
  }
}
async function addAccount(acct) {
  D.accounts.push(acct); D.contacts.set(acct.id, []);
  try { await Promise.all([saveAccounts(), saveContacts(acct.id)]); } catch (e) { /* reported by the vault */ }
  if (Vault.failing) toast('This account could NOT be saved in this browser yet. Export it now (the ... menu) or it is lost on restart.', 'error');
  renderAccounts();
  if (!M.acct) await selectAccount(acct.id);
}
$('btnGen').onclick = async () => {
  const r = await ask('New account', [{ key: 'name', label: 'Display name', ph: 'e.g. Alex', check: v => v.trim() ? '' : 'Enter a name' }], 'Generate keys',
    'A key pair is created here in your browser. The public half identifies you to contacts; the private half never leaves this device unless you export it.');
  if (!r) return;
  addAccount(await genAccount(r.name.trim().slice(0, 40)));
};
async function selectAccount(id) {
  const a = D.accounts.find(x => x.id === id);
  if (!a) return;
  stopServer();
  M.acct = a; M.sel = null;
  D.settings.last = id; saveSettings();
  M.signKey = await crypto.subtle.importKey('jwk', { ...a.priv, ext: true }, ECP, false, ['sign']);
  M.pubRaw = rawFromJwk(a.priv);
  renderAccounts(); renderContacts(); renderConv(); renderInfo();
  startServer();
}
function accountMenu(a) {
  modal('Account: ' + a.name, (body, close) => {
    body.append(el('p', 'dim', 'ID: ' + groups(a.id)));
    const acts = el('div', 'acts');
    const add = (label, fn, cls) => { const b = el('button', cls || '', label); b.onclick = () => { close(); fn(); }; acts.append(b); };
    add('Rename', async () => { const r = await ask('Rename account', [{ key: 'n', label: 'Name', value: a.name, check: v => v.trim() ? '' : 'Enter a name' }]); if (r) { a.name = r.n.trim().slice(0, 40); saveAccounts(); renderAccounts(); } });
    add('Copy contact code', () => copyText(makeCode(a), 'Contact code copied. Send it to people who should be able to add you.'));
    add('Export account file', () => exportAccount(a));
    if (M.acct && M.acct.id === a.id) add('Sessions and sync-up', () => showSessions());
    add('Delete', async () => {
      if (!(await confirmBox('Delete account?', 'The key pair, its contacts and its message history are removed from this browser. Without an export nobody can restore this identity.', 'Delete'))) return;
      await deleteAccount(a);
    }, 'danger');
    body.append(acts);
  });
}
async function deleteAccount(a) {
  if (M.acct === a) { stopServer(); M.acct = null; M.sel = null; }
  for (const c of D.contacts.get(a.id) || []) { D.convs.delete(convKey(a.id, c.id)); await Vault.remove('conv:' + convKey(a.id, c.id)); }
  D.contacts.delete(a.id); await Vault.remove('contacts:' + a.id);
  D.accounts = D.accounts.filter(x => x !== a); saveAccounts();
  renderAccounts(); renderContacts(); renderConv(); renderInfo();
  if (D.accounts[0]) selectAccount(D.accounts[0].id);
}

/* ---------- rendezvous server connection ---------- */
function stopServer() {
  M.stop = true; M.ok = false; clearInterval(M.tick); clearInterval(M.infoTick);
  clearTimeout(M.retryTimer);
  for (const cid of Array.from(M.links.keys())) dropLink(cid);
  for (const p of Array.from(M.sync.keys())) syncEnd(p, 'The connection to the server was closed.');
  M.online.clear(); resetSessions();
  if (M.ws) { const w = M.ws; M.ws = null; try { w.close(); } catch (e) { /* ignore */ } }
  setNet('offline');
}
const RELAY_AFTER_MS = 3000;  // an online contact whose direct channel is still not up after this long gets the server relay
function relayTick() {
  if (!M.acct || !M.ok) return;
  const now = Date.now();
  for (const c of contactsOf()) {
    if (directUp(c.id)) continue;
    const first = getConv(M.acct.id, c.id).msgs.find(m => m.dir === 'out' && m.st === 'pending' && !m.q);
    if (first && (!M.online.has(c.id) || now - first.ts >= RELAY_AFTER_MS)) pumpQueue(c.id);
  }
  stuckCheck();
}
function startServer() {
  if (!M.acct) return;
  M.stop = false; M.retry = 0; connectServer();
  clearInterval(M.tick); M.tick = setInterval(relayTick, 2000);
}
function connectServer() {
  if (M.stop || !M.acct) return;
  Log.i('ws', 'connecting to server', { attempt: M.retry + 1 });
  const ws = new WebSocket(wsUrl('/ws'));
  M.ws = ws; setNet('connecting', 'warn');
  ws.onmessage = e => { if (ws !== M.ws) return; let m; try { m = JSON.parse(e.data); } catch (x) { return; } if (m && typeof m === 'object') onServer(m); };
  ws.onopen = () => { M.retry = 0; Log.i('ws', 'socket open'); };
  ws.onclose = e => {
    if (ws !== M.ws) return;
    Log.warn('ws', 'socket closed', { code: e.code, clean: e.wasClean });
    M.ok = false; M.online.clear();
    for (const cid of Array.from(M.links.keys())) dropLink(cid);
    for (const p of Array.from(M.sync.keys())) syncEnd(p, 'The connection to the server was lost.');
    M.sess.list = []; renderSessUi();  // we do not know who else is online while disconnected
    setNet('offline', 'bad'); renderContacts(); refreshHeader();
    if (!M.stop) M.retryTimer = setTimeout(connectServer, Math.min(15000, 1000 * Math.pow(2, M.retry++)));
  };
}
async function onServer(m) {
  if (m.type === 'signal') Log.d('sig', '<< ' + sigKind(m.data) + ' from ' + sid(m.from), m.data && m.data.candidate ? { cand: candType(m.data.candidate) } : undefined);
  else if (m.type === 'presence') Log.i('presence', sid(m.id) + (m.online ? ' came ONLINE' : ' went OFFLINE'));
  else if (m.type === 'online') Log.i('presence', 'online now', { contacts: (m.ids || []).map(sid) });
  else if (m.type !== 'challenge') Log.d('ws', '<< ' + m.type + (m.reason ? ' (' + m.reason + ')' : '') + (m.mid ? ' ' + sid(m.mid) : '') + (m.items ? ' x' + m.items.length : ''));
  switch (m.type) {
    case 'challenge': {
      const sig = new Uint8Array(await crypto.subtle.sign(ECS, M.signKey, te.encode('pm-auth-v1|' + m.nonce)));
      Log.i('ws', 'client build ' + APP_BUILD);
      wsSend({ type: 'auth', pub: b64u.enc(M.pubRaw), sig: b64u.enc(sig), build: APP_BUILD, info: sessInfo(true) });
      break;
    }
    case 'ready':
      M.ok = true; M.me = typeof m.sess === 'string' ? m.sess : ''; M.role = m.main === false ? 'secondary' : 'main'; setNet(isMain() ? 'online' : 'online (secondary)', isMain() ? 'ok' : 'warn');
      Log.i('ws', 'authenticated as ' + sid(m.id) + ' (session ' + sid(M.me) + ', ' + M.role + '), watching ' + contactsOf().length + ' contacts'); sendWatch(); loadIce().then(() => { if (isMain()) pushSetup(); });
      clearInterval(M.infoTick); M.infoTick = setInterval(sendSessInfo, 60000); applyRole(); break;
    case 'sessions': onSessions(m); break;
    case 'ssignal': onSsignal(m.from, m.data || {}); break;
    case 'ssignal-fail': if (typeof m.to === 'string' && M.sync.has(m.to)) syncEnd(m.to, 'The other session is no longer online, or this server does not allow Sync-up (' + (m.reason || 'refused') + ').'); else if (m.reason) toast('Sync-up: ' + m.reason, 'warn'); break;
    case 'secondary':  // the server says this session is not the main one although we thought so (or the reverse): trust the server
      Log.warn('ws', 'server refused ' + m.refused + ': this session is not the main one'); if (M.role !== 'secondary') { M.role = 'secondary'; applyRole(); }
      if (m.refused === 'push-test') { clearTimeout(M.ptTimer); toast('Push belongs to the main session of this account. Run the test there, or make this the main session.', 'warn'); } break;
    case 'main-ok': break;
    case 'online':
      M.online = new Set((m.ids || []).filter(i => typeof i === 'string')); afterPresence(); break;
    case 'presence':
      if (typeof m.id === 'string') { if (m.online) M.online.add(m.id); else M.online.delete(m.id); afterPresence(); }
      break;
    case 'signal': onSignalFrom(m.from, m.data || {}); break;
    case 'queued': (async () => {
      const by = {};
      for (const it of Array.isArray(m.items) ? m.items : []) {
        if (!it || typeof it.from !== 'string' || typeof it.blob !== 'string') continue;
        try { const id = await queueOpen(it.from, it.blob); Log.i('queue', 'received from server: ' + (id ? 'opened ' + sid(id) : 'REJECTED (unknown sender or bad signature)') + ' from ' + sid(it.from)); if (id) (by[it.from] = by[it.from] || []).push(id); } catch (e) { Log.err('queue', 'could not decrypt an item from ' + sid(it.from), { err: String(e && e.message || e) }); }
      }
      for (const [f, mids] of Object.entries(by)) { Log.i('queue', 'confirming ' + mids.length + ' to ' + sid(f)); wsSend({ type: 'qack', to: f, mids }); }  // lets the sender show "delivered"
    })(); break;
    case 'push-result': clearTimeout(M.ptTimer); Log.i('push', 'test: ' + m.result); toast('Push test: ' + m.result, /: accepted/.test(m.result) ? undefined : 'warn'); break;
    case 'queue-ok': case 'queue-full': { const w = qwait.get(m.mid); if (w) w(m.type === 'queue-ok' ? 'ok' : (m.reason || 'full')); break; }
    case 'qack': {
      if (typeof m.from !== 'string' || !M.acct || !findContact(m.from) || !Array.isArray(m.mids)) break;
      const ids = new Set(m.mids);
      for (const msg of getConv(M.acct.id, m.from).msgs) if (msg.dir === 'out' && ids.has(msg.id)) markDelivered(m.from, msg);
      break;
    }
    case 'undeliverable': Log.warn('sig', 'server says ' + sid(m.to) + ' is not online: signalling not delivered'); M.online.delete(m.to); dropLink(m.to); afterPresence(); break;
    case 'room': if (M.roomWait) { clearTimeout(M.roomWait.t); const u = location.origin + '/r/' + m.id; if (typeof m.host === 'string') hostKeys[u] = m.host; M.roomWait.res(u); M.roomWait = null; } break;
    case 'replaced':
      M.stop = true; setNet('signed in elsewhere', 'bad');
      toast('This account connected from another place' + (m.max ? ' and this server allows only ' + m.max + ' session' + (m.max === 1 ? '' : 's') + ' at a time' : '') + ', so this session went offline. Reload to reconnect.', 'warn'); break;
    case 'error':
      if (M.roomWait) { clearTimeout(M.roomWait.t); M.roomWait.rej(new Error(m.reason)); M.roomWait = null; }
      else toast('Server: ' + m.reason, 'error');
      break;
  }
}
function sendWatch() { if (M.ok) wsSend({ type: 'watch', ids: contactsOf().map(c => c.id) }); }
function afterPresence() {
  if (!isMain()) { renderContacts(); refreshHeader(); return; }  // contacts reach the main session, not this one
  for (const c of contactsOf()) {
    if (M.online.has(c.id)) kick(c.id);
    else { if (M.links.has(c.id)) dropLink(c.id); pumpQueue(c.id); }
  }
  renderContacts(); refreshHeader();
}
/* Make sure a connection attempt is under way to an online contact. The side with the lower ID sends the offer.
   The other side NEVER starts one itself (two simultaneous offers collide and can stall both): it waits, and if no
   offer shows up (e.g. the contact had not added us yet when it was sent) it pokes the lower side to start again. */
function kick(cid, fast) {
  if (!M.ok || !isMain() || !M.online.has(cid) || M.links.has(cid)) return;
  if (M.acct.id < cid) { Log.i('link:' + sid(cid), 'we have the lower ID: starting the connection (offer)'); ensureLink(cid, true); return; }
  Log.d('link:' + sid(cid), 'higher ID: waiting for their offer, will poke ' + (fast ? 'soon' : 'in 1s'));
  clearTimeout(M.poke[cid]);
  M.poke[cid] = setTimeout(() => {
    if (!M.ok || !M.online.has(cid) || M.links.has(cid)) return;
    Log.i('link:' + sid(cid), 'no offer arrived: poking them to start');
    wsSend({ type: 'signal', to: cid, data: { poke: 1 } });
    M.poke[cid] = setTimeout(() => kick(cid), 4000);  // keep asking until a connection exists (the poke can be lost)
  }, fast ? 150 : 1000);
}
const hostKeys = {};  // room url -> host key (memory only; lets the creator end the meeting for everyone)
function createRoom() {
  return new Promise((res, rej) => {
    if (!M.ok) { rej(new Error('Not connected to the server')); return; }
    if (M.roomWait) { rej(new Error('Busy')); return; }
    M.roomWait = { res, rej, t: setTimeout(() => { if (M.roomWait) { M.roomWait = null; rej(new Error('Timed out')); } }, 8000) };
    wsSend({ type: 'create-room' });
  });
}

/* ---------- links to contacts ---------- */
function ensureLink(cid, initiator, stranger) {
  if (M.links.has(cid)) return M.links.get(cid);
  const c = findContact(cid) || (stranger ? { name: 'a new contact', pub: null } : null), a = M.acct;
  if (!c || !M.ok || !isMain()) return null;
  const link = new Link(cid, {
    initiator, polite: a.id > cid, name: c.name, relayOnly: D.settings.relayOnly, myName: () => a.name,
    auth: { key: M.signKey, pubRaw: M.pubRaw, peerPub: c.pub },
    signal: d => wsSend({ type: 'signal', to: cid, data: d }),
    onstate: () => { renderContacts(); refreshHeader(); },
    ongiveup: () => {
      toast('Cannot reach ' + c.name + ' directly. A strict NAT or firewall is probably in the way; the server needs a TURN relay.', 'error');
      dropLink(cid); setTimeout(() => { if (M.acct === a) kick(cid); }, 30000);
    },
    onStranger: (l, m) => adoptStranger(cid, m.pub, m.name),
    onReject: () => dropLink(cid),
    onNoPath: () => { M.relayHint[cid] = Date.now(); },
    onhello: () => { renderContacts(); refreshHeader(); flush(cid); },
    onctl: m => onLinkCtl(cid, m),
    onAuthFail: () => { toast('Identity check failed for ' + c.name + ': that peer does not hold the key you saved. Connection closed.', 'error'); dropLink(cid); }
  });
  link.xf = new Xfer(link, xferUi(cid));
  M.links.set(cid, link);
  link.dog = setTimeout(() => { if (M.links.get(cid) === link && (link.state !== 'connected' || (!link.authed && !findContact(cid)))) { dropLink(cid); kick(cid); } }, 15000);  // stuck: start over
  return link;
}
function dropLink(cid) {
  const l = M.links.get(cid);
  if (!l) return;
  Log.i('link:' + sid(cid), 'link dropped', { state: l.state, authed: l.authed });
  clearTimeout(l.dog);
  l.xf.abortAll('Connection closed');
  l.close(); M.links.delete(cid);
  renderContacts(); refreshHeader();
}
const ID_RE = /^[0-9a-f]{32}$/, MAX_PENDING = 20, MAX_STRANGER_LINKS = 4;
const isBlocked = id => (D.settings.blocked || []).includes(id);
const pendingCount = () => contactsOf().filter(c => c.pending).length;
/* Who may connect to us? People in our contacts. And also anyone who ADDED us but whom we did not add: they connect,
   prove their identity cryptographically, and appear as a "message request" that we can accept (just reply) or block. */
function onSignalFrom(from, d) {
  if (typeof from !== 'string' || !isMain()) return;
  const known = !!findContact(from);
  let l = M.links.get(from);
  if (!known) {
    const why = !ID_RE.test(from) || from === M.acct.id ? 'bad id' : D.settings.requests === false ? 'message requests are switched off' : isBlocked(from) ? 'blocked'
      : pendingCount() >= MAX_PENDING ? 'too many pending requests' : (!l && Array.from(M.links.keys()).filter(id => !findContact(id)).length >= MAX_STRANGER_LINKS) ? 'too many unknown connections at once' : '';
    if (why) { Log.warn('sig', 'DROPPED ' + sigKind(d) + ' from unknown ' + sid(from) + ': ' + why); return; }
    if (!l && !d.poke && !(d.description && d.description.type === 'offer')) return;  // stray candidates: ignore
    Log.i('sig', 'unknown sender ' + sid(from) + ' (they added us, we have not added them): accepting as a message request after the identity check');
  }
  if (d.poke) {  // the other side is waiting for us (lower ID) to make the offer
    Log.i('link:' + sid(from), 'poke received', { weAreLower: M.acct.id < from, linkState: l ? l.state : 'none', known });
    if (M.acct.id < from && !(l && l.state === 'connected')) { dropLink(from); ensureLink(from, true, !known); }
    return;
  }
  if (!l && d.description && d.description.type === 'offer') l = ensureLink(from, false, !known);
  if (l) l.onSignal(d);
}

/* ---------- conversation ---------- */
const safeRoomUrl = t => {
  try { const u = new URL(t); if (u.origin === location.origin && /^\/r\/[A-Za-z0-9_-]{16,64}$/.test(u.pathname)) return u.origin + u.pathname; } catch (e) { /* not a url */ }
  return null;
};
function openRoom(url) { window.open(url + '#n=' + encodeURIComponent(M.acct ? M.acct.name : '') + (hostKeys[url] ? '&h=' + hostKeys[url] : ''), '_blank', 'noopener'); }
/* Outgoing: 'pending' = waiting locally (only on this device), 'server' = waiting on the server (end-to-end encrypted,
   RAM only), 'sent' = delivered. We keep both times: ts = when it was sent (written), dts = when delivery was confirmed.
   Incoming: sts = the sender's clock when sent, ts = when it arrived here. Each time comes from the clock of the device that recorded it. */
function msgMeta(m) {
  if (m.dir === 'in') return (m.sts ? 'sent ' + fmtDT(m.sts) + ' · ' : '') + 'received ' + fmtDT(m.ts) + (m.via === 'server' ? ' (via server)' : '');
  const where = m.st === 'sent' ? '✓ delivered' + (m.dts ? ' ' + fmtDT(m.dts) : '') : (m.st === 'server' || m.q) ? '☁ waiting on the server' : '⏳ waiting locally';
  return 'sent ' + fmtDT(m.ts) + ' · ' + where;
}
function markDelivered(cid, msg) {
  if (!msg || msg.st === 'sent') return;
  Log.i('msg', 'DELIVERED ' + sid(msg.id) + ' to ' + sid(cid), { tookMs: Date.now() - msg.ts, wasStatus: msg.st });
  msg.st = 'sent'; msg.dts = Date.now(); saveConv(convKey(M.acct.id, cid));
  refreshMsgEl(cid, msg); renderContacts();
}
function refreshMsgEl(cid, msg) {
  if (M.sel !== cid) return;
  const old = $('log').querySelector('[data-id="' + msg.id + '"]');
  if (old) old.replaceWith(msgEl(msg));
}
function msgEl(m) {
  const d = el('div', 'msg' + (m.dir === 'out' ? ' out' : '') + (m.dir === 'sys' ? ' sys' : ''));
  d.dataset.id = m.id;
  if (m.kind === 'invite') {
    d.append(el('div', null, m.dir === 'out' ? 'You started a meeting' : 'Meeting invitation'));
    const u = safeRoomUrl(m.text);
    if (u) { const b = el('button', 'small on', 'Join meeting'); b.onclick = () => openRoom(u); d.append(b); }
    else d.append(el('div', 'dim', 'Link ignored (not from this server)'));
  } else d.append(document.createTextNode(m.text));
  if (m.dir !== 'sys') d.append(el('div', 'meta', msgMeta(m)));
  return d;
}
function renderConv() {
  const log = $('log'), c = curContact();
  log.textContent = '';
  $('form').hidden = !c; $('btnCall').hidden = !c; $('btnInfo').hidden = !c;
  if (!c) {
    log.append(Object.assign(el('div', null, M.acct
      ? 'Select a contact, or add one with the Add button. You need their contact code. They do not need yours: once you add them they can answer you.'
      : 'Nothing here yet. Generate an account on the left (or drop an exported one), then add a contact by pasting their contact code.'), { id: 'empty' }));
    $('cname').textContent = M.acct ? M.acct.name : 'No chat selected'; $('cstat').textContent = '';
    return;
  }
  for (const m of getConv(M.acct.id, c.id).msgs) log.append(msgEl(m));
  log.scrollTop = log.scrollHeight;
  refreshHeader();
}
function refreshHeader() {
  const c = curContact();
  if (!c) return;
  $('cname').textContent = c.name;
  const l = M.links.get(c.id);
  let s = 'offline: messages are delivered when they come online';
  if (M.online.has(c.id)) s = l ? (l.authed && l.state === 'connected' ? 'online, direct encrypted connection (identity verified)' : l.state === 'connected' ? 'verifying identity...' : 'connecting (' + l.state + ')...' + (queueAllowed(c, true) ? ' messages go through the server meanwhile' : '')) : 'online';
  if (!M.ok) s = 'you are offline';
  else if (!isMain()) s = 'view only: another session of this account handles messages (see the bar above)';
  $('cstat').textContent = s;
}
function renderContacts() {
  const box = $('contacts'); box.textContent = '';
  if (!M.acct) { box.append(el('div', 'dim', 'Select or generate an account first.')); updateBadge(); return; }
  const list = contactsOf().slice().sort((a, b) => (b.last || 0) - (a.last || 0) || a.name.localeCompare(b.name));
  if (!list.length) box.append(el('div', 'dim', 'No contacts yet. Use Add and paste a contact code.'));
  for (const c of list) {
    const l = M.links.get(c.id), row = el('div', 'item' + (M.sel === c.id ? ' sel' : ''));
    const nm = el('div', 'nm'), msgs = getConv(M.acct.id, c.id).msgs, last = msgs[msgs.length - 1];
    nm.append(document.createTextNode(c.name), el('span', 'sub', last ? (last.kind === 'invite' ? 'Meeting invitation' : last.dir === 'sys' ? last.text : (last.dir === 'out' ? 'You: ' : '') + last.text) : (M.online.has(c.id) ? 'online' : 'offline')));
    row.append(el('span', 'dot ' + (l && l.state === 'connected' && l.authed ? 'connected' : M.online.has(c.id) ? 'online' : '')), nm);
    if (c.pending) row.append(el('span', 'badge', 'request'));
    if (c.unread) row.append(el('span', 'badge', String(c.unread)));
    row.onclick = () => selectContact(c.id);
    box.append(row);
  }
  updateBadge();
}
function selectContact(cid) {
  M.sel = cid;
  const c = curContact();
  if (c && c.unread) { c.unread = 0; saveContacts(M.acct.id); }
  if (M.online.has(cid)) kick(cid, true);
  renderContacts(); renderConv(); renderInfo(); setView('mid');
  $('msgIn').focus();
}
function pushMsg(cid, m) {
  const conv = getConv(M.acct.id, cid), c = findContact(cid);
  conv.msgs.push(m); c.last = m.ts;
  saveConv(convKey(M.acct.id, cid)); saveContacts(M.acct.id);
  if (M.sel === cid) { const log = $('log'); log.append(msgEl(m)); log.scrollTop = log.scrollHeight; }
  renderContacts();
}
/* Offline queue (only when the server was started with --queue N): the message is encrypted to the contact's key
   (ephemeral ECDH + AES-GCM) and signed by us, so the server only ever holds opaque ciphertext, in RAM, until delivery. */
const ECD = { name: 'ECDH', namedCurve: 'P-256' };
const qAad = (to, e, iv) => te.encode('pm-q1|' + to + '|' + e + '|' + iv);
async function queueSeal(c, m) {
  const eph = await crypto.subtle.generateKey(ECD, true, ['deriveBits']);
  const theirs = await crypto.subtle.importKey('raw', b64u.dec(c.pub), ECD, false, []);
  const bits = await crypto.subtle.deriveBits({ name: 'ECDH', public: theirs }, eph.privateKey, 256);
  const key = await crypto.subtle.importKey('raw', bits, 'AES-GCM', false, ['encrypt']);
  const e = b64u.enc(new Uint8Array(await crypto.subtle.exportKey('raw', eph.publicKey))), iv = rnd(12), ivs = b64u.enc(iv);
  const ct = b64u.enc(new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: qAad(c.id, e, ivs) }, key, te.encode(JSON.stringify({ id: m.id, text: m.text, kind: m.kind, ts: m.ts, name: M.acct.name })))));
  const sig = b64u.enc(new Uint8Array(await crypto.subtle.sign(ECS, M.signKey, te.encode('pm-q1|' + c.id + '|' + e + '|' + ivs + '|' + ct))));
  return JSON.stringify({ e, iv: ivs, ct, sig, pub: b64u.enc(M.pubRaw) });
}
async function queueOpen(from, blob) {  // -> message id once it is verified, decrypted and stored (or already known)
  let c = findContact(from);
  const o = JSON.parse(blob);
  let pubB64 = c ? c.pub : o.pub;
  if (!c) {  // from someone who added us but whom we have not added: the key must hash to the sender ID the server vouches for
    if (typeof pubB64 !== 'string' || D.settings.requests === false || isBlocked(from)) return null;
    if ((await checkPub(pubB64)).id !== from) return null;
  }
  const sk = await crypto.subtle.importKey('raw', b64u.dec(pubB64), ECP, false, ['verify']);
  if (!(await crypto.subtle.verify(ECS, sk, b64u.dec(o.sig), te.encode('pm-q1|' + M.acct.id + '|' + o.e + '|' + o.iv + '|' + o.ct)))) return null;
  const { kty, crv, x, y, d } = M.acct.priv;
  const mine = await crypto.subtle.importKey('jwk', { kty, crv, x, y, d, ext: true }, ECD, false, ['deriveBits']);
  const eph = await crypto.subtle.importKey('raw', b64u.dec(o.e), ECD, false, []);
  const key = await crypto.subtle.importKey('raw', await crypto.subtle.deriveBits({ name: 'ECDH', public: eph }, mine, 256), 'AES-GCM', false, ['decrypt']);
  const p = JSON.parse(td.decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b64u.dec(o.iv), additionalData: qAad(M.acct.id, o.e, o.iv) }, key, b64u.dec(o.ct))));
  if (typeof p.id !== 'string' || typeof p.text !== 'string') return null;
  if (!c) { c = await adoptStranger(from, pubB64, p.name); if (!c) return null; }
  const id = p.id.slice(0, 32);
  if (getConv(M.acct.id, from).msgs.some(x => x.id === id)) return id;
  const msg = { id, ts: Date.now(), sts: +p.ts || 0, dir: 'in', text: p.text.slice(0, 4000), st: 'recv', kind: p.kind === 'invite' ? 'invite' : 'text', via: 'server' };
  if (!(M.sel === from && document.visibilityState === 'visible')) c.unread = (c.unread || 0) + 1;
  pushMsg(from, msg);
  if (msg.kind === 'invite') incomingCall(c, msg, false); else notify(c, msg);
  return id;
}
/* Is the server queue used for this contact? Per contact override ('direct' / 'server'), else the global setting. */
function queueAllowed(c, relay) {  // relay = the contact is online: handing it over costs the server no storage, so it needs no --queue
  if (!M.ok || (!relay && !ICE.queue)) return false;
  return c.queue === 'direct' ? false : c.queue === 'server' ? true : D.settings.queue !== false;
}
const qwait = new Map(), pumping = new Set();
/* Hand waiting-locally messages to the server queue, oldest first, one pair at a time. The server keeps the EARLIEST
   messages of each pair; once its queue for this contact is full it refuses the rest, which then simply stay here. */
async function pumpQueue(cid) {
  const c = findContact(cid), a = M.acct;
  const relay = M.online.has(cid);
  if (!c || !a || !isMain() || pumping.has(cid) || directUp(cid) || !queueAllowed(c, relay)) return;
  pumping.add(cid);
  try {
    for (const m of getConv(a.id, cid).msgs) {
      if (m.dir !== 'out' || m.st !== 'pending' || m.q) continue;
      if (M.acct !== a || !M.ok || directUp(cid) || !findContact(cid) || !queueAllowed(c, M.online.has(cid))) break;
      Log.i('queue', (relay ? 'RELAY via server (contact is online but the direct channel is not up: ' + directWhy(cid) + ')' : 'queueing on server (contact offline)') + ' ' + sid(m.id));
      let blob;
      try { blob = await queueSeal(c, m); } catch (e) { break; }
      if (blob.length > 12000) { Log.warn('queue', 'too large for the server queue; stays waiting locally', { id: sid(m.id) }); break; }  // keeps order
      const r = await new Promise(res => {
        const t = setTimeout(() => { qwait.delete(m.id); res('timeout'); }, 6000);
        qwait.set(m.id, v => { clearTimeout(t); qwait.delete(m.id); res(v); });
        wsSend({ type: 'queue', to: cid, mid: m.id, blob });
      });
      Log.i('queue', 'server answered ' + r + ' for ' + sid(m.id));
      if (r === 'ok' && relay) M.relayHint[cid] = Date.now();  // remember: direct does not work with this contact, skip the wait next time
      if (r !== 'ok') break;  // full / offline: this and all later messages stay waiting locally
      m.st = 'server'; saveConv(convKey(a.id, cid)); refreshMsgEl(cid, m);
    }
  } finally { pumping.delete(cid); renderContacts(); }
}
function sendText(text, kind) {
  const c = curContact();
  if (!c) return;
  if (!isMain()) { toast('This session is not the main one, so it cannot send messages. Use "Make this the main session", or send from the main one.', 'warn'); return; }
  if (c.pending) { delete c.pending; saveContacts(M.acct.id); renderContacts(); renderInfo(); Log.i('contacts', 'request from ' + sid(c.id) + ' accepted by replying'); }
  const m = { id: hex(rnd(8)), ts: Date.now(), dir: 'out', text, st: 'pending', kind: kind || 'text' };
  pushMsg(c.id, m);
  Log.i('msg', 'NEW ' + (m.kind) + ' ' + sid(m.id) + ' to ' + sid(c.id), { chars: text.length, contactOnline: M.online.has(c.id), direct: directWhy(c.id), serverFallback: queueAllowed(c, M.online.has(c.id)) });
  if (M.online.has(c.id)) { kick(c.id, true); if (!directUp(c.id) && M.relayHint[c.id] && Date.now() - M.relayHint[c.id] < 600000) { Log.i('msg', 'direct path was down recently: relaying at once'); pumpQueue(c.id); } }
  else { wsSend({ type: 'wake', to: c.id }); pumpQueue(c.id); }
  flush(c.id);
}
/* Is the direct, identity-checked channel to this contact ready to carry messages? */
function directUp(cid) { const l = M.links.get(cid); return !!(l && l.authed && l.helloSent && l.ctl.readyState === 'open'); }
function directWhy(cid) {  // why not, in words (for the log and the status line)
  const l = M.links.get(cid);
  if (!l) return M.online.has(cid) ? 'no connection started yet' : 'contact offline';
  if (l.ctl.readyState !== 'open') return 'control channel ' + l.ctl.readyState + ' (pc ' + l.pc.connectionState + ', ice ' + l.pc.iceConnectionState + ')';
  if (!l.helloSent) return 'our hello not sent yet';
  if (!l.authed) return 'waiting for their hello / identity check';
  return 'ready';
}
function flush(cid) {
  const todo = getConv(M.acct.id, cid).msgs.filter(m => m.dir === 'out' && m.st !== 'sent');
  if (!todo.length) return;
  if (!directUp(cid)) { Log.d('msg', 'flush to ' + sid(cid) + ': ' + todo.length + ' waiting, direct channel not ready: ' + directWhy(cid)); return; }
  const l = M.links.get(cid);
  for (const m of todo) { const ok = l.sendCtl({ t: 'msg', id: m.id, text: m.text, kind: m.kind, ts: m.ts }); Log.i('msg', 'sent over direct channel to ' + sid(cid), { id: sid(m.id), ok, status: m.st }); }
}
/* A message is stuck if it has waited a long time although the contact is online: dump everything useful. */
function stuckCheck() {
  if (!M.acct) return;
  const now = Date.now();
  for (const c of contactsOf()) {
    if (!M.online.has(c.id)) continue;
    for (const m of getConv(M.acct.id, c.id).msgs) {
      if (m.dir !== 'out' || m.st === 'sent' || m.stuckLogged || now - m.ts < 8000) continue;
      m.stuckLogged = true;
      const l = M.links.get(c.id);
      if (m.st === 'server') Log.warn('stuck', 'message ' + sid(m.id) + ' is on the server, the recipient ' + sid(c.id) + ' is ONLINE but has not confirmed it after ' + Math.round((now - m.ts) / 1000) + 's: their page may be an OLD build (check build numbers), or they blocked you / switched requests off');
      Log.warn('stuck', 'message ' + sid(m.id) + ' to ONLINE contact ' + sid(c.id) + ' still not delivered after ' + Math.round((now - m.ts) / 1000) + 's', {
        status: m.st, why: directWhy(c.id), serverQueue: ICE.queue, relayAllowed: queueAllowed(c, true), link: l ? { state: l.state, pc: l.pc.connectionState, ice: l.pc.iceConnectionState, gather: l.pc.iceGatheringState, signaling: l.pc.signalingState, ctl: l.ctl.readyState, authed: l.authed, helloSent: !!l.helloSent, restarts: l.restarts, ageMs: now - l.t0 } : null });
    }
  }
}
function onLinkCtl(cid, m) {
  const c = findContact(cid), l = M.links.get(cid);
  if (!c || !l) return;
  if (m.t === 'msg' && typeof m.id === 'string' && typeof m.text === 'string') {
    Log.i('msg', 'RECEIVED over direct channel from ' + sid(cid), { id: sid(m.id), kind: m.kind, chars: m.text.length });
    Log.d('msg', 'sending ack to ' + sid(cid), { id: sid(m.id) });
    l.sendCtl({ t: 'ack', id: m.id });
    const conv = getConv(M.acct.id, cid);
    if (conv.msgs.some(x => x.id === m.id.slice(0, 32))) { Log.d('msg', 'duplicate ignored (already have it)', { id: sid(m.id) }); return; }
    const msg = { id: m.id.slice(0, 32), ts: Date.now(), sts: +m.ts || 0, dir: 'in', text: m.text.slice(0, 4000), st: 'recv', kind: m.kind === 'invite' ? 'invite' : 'text' };
    const seen = M.sel === cid && document.visibilityState === 'visible';
    if (!seen) { c.unread = (c.unread || 0) + 1; }
    pushMsg(cid, msg);
    if (msg.kind === 'invite') incomingCall(c, msg, true); else notify(c, msg);
  } else if (m.t === 'ack' && typeof m.id === 'string') {
    Log.i('msg', 'ACK received from ' + sid(cid), { id: sid(m.id) });
    markDelivered(cid, getConv(M.acct.id, cid).msgs.find(x => x.id === m.id && x.dir === 'out'));
  }
}
/* ---------- incoming meeting: notification + loud ring ---------- */
const Ring = {
  ctx: null, timer: null, stop_: null, flash: null,
  unlock() {
    try {
      if (!this.ctx) this.ctx = new (window.AudioContext || window.webkitAudioContext)();
      if (this.ctx.state === 'suspended') this.ctx.resume();
    } catch (e) { /* no audio */ }
  },
  burst() {  // a classic double-ring, two square-wave tones, as loud as the volume setting allows
    const x = this.ctx;
    if (!x || x.state !== 'running') return false;
    const v = Math.max(0, Math.min(1, (+D.settings.ringVol || 0) / 100)) * 0.45, t0 = x.currentTime;
    for (const off of [0, 0.55]) for (const f of [880, 1109]) {
      const o = x.createOscillator(), g = x.createGain();
      o.type = 'square'; o.frequency.value = f;
      g.gain.setValueAtTime(0, t0 + off); g.gain.linearRampToValueAtTime(v, t0 + off + 0.02);
      g.gain.setValueAtTime(v, t0 + off + 0.4); g.gain.linearRampToValueAtTime(0, t0 + off + 0.45);
      o.connect(g); g.connect(x.destination); o.start(t0 + off); o.stop(t0 + off + 0.5);
    }
    return true;
  },
  start(seconds) {
    this.stop();
    if (D.settings.ring === false) return;
    this.unlock();
    const go = () => { this.burst(); try { navigator.vibrate && navigator.vibrate([400, 200, 400]); } catch (e) { /* ignore */ } };
    go(); this.timer = setInterval(go, 2600);
    const base = document.title; let on = false;
    this.flash = setInterval(() => { on = !on; document.title = on ? '📞 Incoming meeting' : base; }, 800);
    this.base = base;
    this.stop_ = setTimeout(() => this.stop(), (seconds || 45) * 1000);
  },
  blip() {  // a very short, soft two-note chime
    this.unlock();
    const x = this.ctx;
    if (!x || x.state !== 'running') return;
    const t0 = x.currentTime;
    [[988, 0], [1319, 0.09]].forEach(([f, off]) => {
      const o = x.createOscillator(), g = x.createGain();
      o.type = 'sine'; o.frequency.value = f;
      g.gain.setValueAtTime(0, t0 + off); g.gain.linearRampToValueAtTime(0.18, t0 + off + 0.01); g.gain.exponentialRampToValueAtTime(0.001, t0 + off + 0.13);
      o.connect(g); g.connect(x.destination); o.start(t0 + off); o.stop(t0 + off + 0.15);
    });
  },
  stop() {
    clearInterval(this.timer); clearInterval(this.flash); clearTimeout(this.stop_);
    this.timer = this.flash = this.stop_ = null;
    if (this.base) { this.base = null; lastBadge = -1; updateBadge(); }
    try { navigator.vibrate && navigator.vibrate(0); } catch (e) { /* ignore */ }
  }
};
for (const ev of ['pointerdown', 'keydown', 'touchstart']) window.addEventListener(ev, () => Ring.unlock(), { passive: true, capture: true });
let callClose = null;
/* `live` = the invitation arrived over the direct connection, i.e. the caller is online and waiting right now.
   One that sat in the server queue only gets a notification (and a ring only if it is still fresh). */
function incomingCall(c, msg, live) {
  const url = safeRoomUrl(msg.text);
  if (!url) { notify(c, msg); return; }
  const fresh = live || (msg.sts && Math.abs(Date.now() - msg.sts) < 60000);
  if (!fresh) { notify(c, msg); return; }
  if (callClose) callClose();
  Shell.sender(c.name);
  if (D.settings.notify !== false && 'Notification' in window && Notification.permission === 'granted') {
    const opts = { body: 'Started a meeting. Open Private Messenger to join.', tag: 'pm-call-' + c.id, icon: '/icon-192.png', badge: '/icon-192.png', renotify: true, requireInteraction: true, vibrate: [400, 200, 400], data: { cid: c.id } };
    const fb = () => { try { const n = new Notification(c.name + ' started a meeting', opts); n.onclick = () => { window.focus(); n.close(); }; } catch (e) { /* not allowed */ } };
    if ('serviceWorker' in navigator) navigator.serviceWorker.ready.then(r => r.showNotification(c.name + ' started a meeting', opts)).catch(fb); else fb();
  }
  if (D.settings.ring !== false) Shell.sound('call');
  Ring.start(45);
  callClose = modal(c.name + ' started a meeting', (body, close) => {
    body.append(el('p', null, c.name + ' is waiting for you in a meeting room.'));
    const acts = el('div', 'acts'), jn = el('button', 'on', 'Join meeting'), no = el('button', null, 'Dismiss');
    jn.onclick = () => { close(); openRoom(url); };
    no.onclick = () => close();
    acts.append(jn, no); body.append(acts);
  }, () => { Ring.stop(); callClose = null; });
  selectContact(c.id);
}
/* Web Push: lets the server wake a CLOSED app (it sends a content-free nudge, we show a generic notification).
   Android and desktop browsers work from the browser; iOS (16.4+) only for the app added to the Home Screen. */
const SWI = { ok: false, err: '', scope: '' };   // service worker status (needs HTTPS the browser trusts)
async function pushStatus() {
  if (!('serviceWorker' in navigator)) return 'No: this browser has no service workers.';
  if (!window.isSecureContext) return 'No: the page is not a secure context (HTTPS needed).';
  if (SWI.err) return 'No: the service worker could not be registered (' + SWI.err + '). Browsers refuse service workers on a self-signed or untrusted HTTPS certificate: use a real certificate (Let\'s Encrypt can issue one for a bare IP address, see deploy/letsencrypt-ip.sh; or a domain name, or a reverse proxy) for push, closed-app notifications and a proper app install.';
  if (!('PushManager' in window)) return 'No: this browser has no Push API (on iPhone/iPad: add the app to the Home Screen first, iOS 16.4+).';
  if (!('Notification' in window) || Notification.permission !== 'granted') return 'No: notification permission is ' + (window.Notification ? Notification.permission : 'unavailable') + '.';
  if (!ICE.vapid) return 'No: this server has push switched off.';
  try { const reg = await navigator.serviceWorker.ready, sub = await reg.pushManager.getSubscription(); return sub ? 'Yes: this device is subscribed (' + new URL(sub.endpoint).host + '). Use "Send a test push" to confirm.' : 'Not yet: no push subscription. It is created when you are online with permission granted.'; } catch (e) { return 'Unknown: ' + (e && e.message || e); }
}
async function pushSetup() {
  if (!M.ok || !isMain() || !ICE.vapid || D.settings.push === false || !('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window) || Notification.permission !== 'granted') return;
  try {
    const reg = await navigator.serviceWorker.ready, key = b64u.dec(ICE.vapid);
    let sub = await reg.pushManager.getSubscription();
    const cur = sub && sub.options && sub.options.applicationServerKey ? new Uint8Array(sub.options.applicationServerKey) : null;
    if (sub && cur && (cur.length !== key.length || cur.some((v, i) => v !== key[i]))) { await sub.unsubscribe(); sub = null; }
    if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
    wsSend({ type: 'push-sub', endpoint: sub.endpoint });
    Log.i('push', 'subscribed for wake-ups', { service: new URL(sub.endpoint).host });
  } catch (e) { Log.err('push', 'could not subscribe: ' + (e && e.name) + ': ' + (e && e.message) + (e && e.name === 'AbortError' ? ' (the push service is unreachable or blocked, common in privacy browsers and without Google services)' : '')); }
}
async function pushOff() {
  try { wsSend({ type: 'push-unsub' }); const reg = await navigator.serviceWorker.ready, sub = await reg.pushManager.getSubscription(); if (sub) await sub.unsubscribe(); } catch (e) { /* ignore */ }
}
function notify(c, msg) {
  Shell.sender(c.name);
  if (D.settings.sound !== false) { Ring.blip(); Shell.sound('message'); }
  if (!D.settings.notify || !('Notification' in window) || Notification.permission !== 'granted') return;
  if (document.visibilityState === 'visible' && M.sel === c.id) return;
  const body = D.settings.preview ? (msg.kind === 'invite' ? 'Meeting invitation' : msg.text.slice(0, 120)) : 'New message';
  const opts = { body, tag: 'pm-' + c.id, icon: '/icon-192.png', badge: '/icon-192.png', renotify: true, data: { cid: c.id } };
  const fallback = () => { try { const n = new Notification(c.name, opts); n.onclick = () => { window.focus(); selectContact(c.id); n.close(); }; } catch (e) { /* not allowed here */ } };
  if ('serviceWorker' in navigator) navigator.serviceWorker.ready.then(r => r.showNotification(c.name, opts)).catch(fallback); else fallback();
}
document.addEventListener('visibilitychange', () => {
  const c = curContact();
  if (document.visibilityState === 'visible' && c && c.unread) { c.unread = 0; saveContacts(M.acct.id); renderContacts(); }
});
function xferUi(cid) {
  const mk = xferRowIn($('xfers'));
  const sys = text => { if (M.acct) pushMsg(cid, { id: hex(rnd(8)), ts: Date.now(), dir: 'sys', text, kind: 'sys' }); };
  return {
    row: mk,
    event: (kind, info) => {
      const c = findContact(cid);
      if (kind === 'incoming') { toast((c ? c.name : 'Someone') + ' wants to send you ' + info.name); if (c && M.sel !== cid) { c.unread = (c.unread || 0) + 1; renderContacts(); } }
      else if (kind === 'received') sys('Received file ' + info.name + ' (' + fmtBytes(info.size) + ')');
      else if (kind === 'sent') sys('Sent file ' + info.name + ' (' + fmtBytes(info.size) + ')');
    }
  };
}
function sendFiles(files) {
  const c = curContact();
  if (!c) { toast('Select a contact first.', 'warn'); return; }
  if (!isMain()) { toast('This session is not the main one, so it cannot send files. Make it the main session first.', 'warn'); return; }
  const l = M.online.has(c.id) ? ensureLink(c.id, true) : null;
  if (!l || !l.xf.ready()) { toast(c.name + ' is not connected right now. Files are only sent directly, when both are online.', 'warn'); return; }
  for (const f of files) l.xf.offer(f);
}
$('form').onsubmit = e => {
  e.preventDefault();
  const t = $('msgIn').value.trim();
  if (!t) return;
  sendText(t); $('msgIn').value = '';
};
$('btnAttach').onclick = () => $('fileIn').click();
$('fileIn').onchange = e => { sendFiles(Array.from(e.target.files)); e.target.value = ''; };
$('btnBack').onclick = $('btnBack2').onclick = () => setView('left');
$('btnInfo').onclick = () => setView('right');
$('btnCall').onclick = async () => {
  const c = curContact();
  if (!c) return;
  if (!isMain()) { toast('This session is not the main one, so it cannot invite contacts. Use "New meeting link" and share the link yourself, or make this the main session.', 'warn'); return; }
  try {
    const url = await createRoom();
    sendText(url, 'invite');
    openRoom(url);
    if (!M.online.has(c.id)) toast(c.name + ' is offline; the invitation is delivered when they come online (the room lasts 10 minutes without anyone in it).', 'warn');
  } catch (e) { toast('Could not create a meeting: ' + e.message, 'error'); }
};
$('btnMeet').onclick = async () => {
  try {
    const url = await createRoom();
    modal('Meeting room ready', (body, close) => {
      body.append(el('p', 'dim', 'Send this link to anyone. Guests join from their browser without an account. The room disappears when everyone has left.'));
      const t = el('textarea'); t.value = url; t.readOnly = true; body.append(t);
      const acts = el('div', 'acts'), cp = el('button', null, 'Copy link'), jn = el('button', 'on', 'Join now');
      cp.onclick = () => copyText(url, 'Link copied'); jn.onclick = () => { close(); openRoom(url); };
      acts.append(cp, jn); body.append(acts);
    });
  } catch (e) { toast('Could not create a meeting: ' + e.message, 'error'); }
};

/* ---------- contacts ---------- */
async function adoptStranger(id, pubB64, name) {  // -> the new pending contact, or null if refused
  const have = findContact(id);
  if (have) return have;
  if (!M.acct || D.settings.requests === false || isBlocked(id) || pendingCount() >= MAX_PENDING) return null;
  let k;
  try { k = await checkPub(pubB64); } catch (e) { return null; }
  if (k.id !== id || id === M.acct.id) return null;
  if (findContact(id)) return findContact(id);  // added by hand while we were checking the key
  const c = { id, name: String(name || '').trim().slice(0, 40) || 'contact-' + id.slice(0, 4), pub: b64u.enc(k.raw), added: Date.now(), unread: 0, last: 0, pending: true };
  D.contacts.get(M.acct.id).push(c); saveContacts(M.acct.id); sendWatch(); renderContacts();
  Log.i('contacts', 'new message request from ' + sid(id));
  pushMsg(id, { id: hex(rnd(8)), ts: Date.now(), dir: 'sys', text: c.name + ' added you and is writing to you. This is a message request: reply to accept, or open the details panel to block.', st: 'recv', kind: 'sys' });
  toast('Message request from ' + c.name, 'warn');
  return c;
}
/* A scanned link (https://this-server/#add=CODE) or a scanned QR arrives here: show who it is and ask before adding. */
let ADD_PENDING = null;
async function promptAdd(code) {
  if (!M.acct) { ADD_PENDING = code; toast('Unlock and select an account first: then you will be asked to add the contact.', 'warn'); return; }
  let p, k;
  try { p = parseCode(code); k = await checkPub(p.pub); } catch (e) { toast('That is not a Private Messenger contact code.', 'error'); return; }
  if (k.id === M.acct.id) { toast('That is your own contact code.', 'warn'); return; }
  const have = findContact(k.id);
  if (have && !have.pending) { toast(have.name + ' is already in your contacts.'); selectContact(have.id); return; }
  const nm = p.name || 'this contact';
  if (!(await confirmBox('Add ' + nm + '?', 'ID ' + groups(k.id.slice(0, 12)) + '... Compare it with what they see in their own app if you want to be sure. Add them to the contacts of ' + M.acct.name + '?', 'Add'))) return;
  try { const c = await addContact(code); toast('Added ' + c.name); selectContact(c.id); } catch (e) { toast('Could not add: ' + (e.message || e), 'error'); }
}
const codeFrom = raw => { const m = /[#&]add=([^&\s]+)/.exec(String(raw)); if (m) { try { return decodeURIComponent(m[1]); } catch (e) { return null; } } return String(raw).trim().startsWith('pm1.') ? String(raw).trim() : null; };
const addChan = 'BroadcastChannel' in window ? new BroadcastChannel('pm-add') : null;
if (addChan) addChan.onmessage = e => { const c = e.data && typeof e.data.add === 'string' ? e.data.add.slice(0, 700) : null; if (c) { if ($('msgr').hidden) ADD_PENDING = c; else { promptAdd(c); window.focus(); } } };
async function scanQr() {
  if (!M.acct) { toast('Select an account first.', 'warn'); return; }
  let det, stream;
  try { det = new BarcodeDetector({ formats: ['qr_code'] }); } catch (e) { toast('This browser cannot scan QR codes. Use the phone camera app: the code opens this app.', 'warn'); return; }
  try { stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } }); } catch (e) { mediaError('camera', e); return; }
  let timer = null, done = false;
  modal('Scan a contact QR code', body => {
    const v = el('video'); v.muted = true; v.playsInline = true; v.srcObject = stream; v.style.width = '100%'; v.style.borderRadius = '8px'; body.append(v, el('p', 'dim', 'Point the camera at the QR code in the other person\'s "My contact code" window.'));
    v.play().catch(() => {});
    timer = setInterval(async () => {
      if (done || v.readyState < 2) return;
      try { const r = await det.detect(v); const c = r.length ? codeFrom(r[0].rawValue) : null; if (c) { done = true; clearInterval(timer); stream.getTracks().forEach(t => t.stop()); document.querySelectorAll('.ov').forEach(o => o.remove()); promptAdd(c); } } catch (e) { /* keep trying */ }
    }, 300);
  }, () => { clearInterval(timer); stream.getTracks().forEach(t => t.stop()); });
}
$('btnScan').onclick = scanQr;
if ('BarcodeDetector' in window && navigator.mediaDevices) $('btnScan').hidden = false;
async function addContact(codeText) {
  if (!M.acct) throw new Error('Select an account first');
  const p = parseCode(codeText), k = await checkPub(p.pub);
  if (k.id === M.acct.id) throw new Error('That is your own contact code');
  const have = findContact(k.id);
  if (have && have.pending) { delete have.pending; saveContacts(M.acct.id); renderContacts(); renderInfo(); return have; }  // adding someone who already wrote to us accepts the request
  if (have) throw new Error('Already in your contacts');
  D.settings.blocked = (D.settings.blocked || []).filter(x => x !== k.id);
  const c = { id: k.id, name: (p.name || 'contact-' + k.id.slice(0, 4)).trim().slice(0, 40), pub: b64u.enc(k.raw), added: Date.now(), unread: 0, last: 0 };
  D.contacts.get(M.acct.id).push(c); saveContacts(M.acct.id);
  sendWatch(); renderContacts();
  return c;
}
$('btnAddC').onclick = async () => {
  if (!M.acct) { toast('Generate or import an account first.', 'warn'); return; }
  const r = await ask('Add contact', [{ key: 'code', type: 'textarea', label: 'Their contact code', ph: 'pm1.xxxxxxxx...', check: v => v.trim() ? '' : 'Paste a code' }], 'Add',
    'Ask them to open "My contact code" (or the ... menu of their account) and send it to you over a channel you trust. Adding them is enough for a conversation: they see you as a message request and can reply.');
  if (!r) return;
  try { const c = await addContact(r.code); toast('Added ' + c.name); selectContact(c.id); } catch (e) { toast('Could not add: ' + (e.message || e), 'error'); }
};
/* QR code of a link that opens this app and offers to add the contact: any phone camera can scan it, and the in-app scanner reads it too. */
const shareLink = code => location.origin + '/#add=' + encodeURIComponent(code);
function qrSvg(text, px) {
  const q = QR(0, 'M'); q.addData(text); q.make();
  const n = q.getModuleCount(), m = 4, ns = 'http://www.w3.org/2000/svg', svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 ' + (n + 2 * m) + ' ' + (n + 2 * m)); svg.setAttribute('width', px); svg.setAttribute('height', px);
  svg.setAttribute('shape-rendering', 'crispEdges'); svg.setAttribute('role', 'img'); svg.setAttribute('aria-label', 'QR code');
  const bg = document.createElementNS(ns, 'rect'); bg.setAttribute('width', n + 2 * m); bg.setAttribute('height', n + 2 * m); bg.setAttribute('fill', '#ffffff'); svg.append(bg);
  let d = '';
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (q.isDark(r, c)) d += 'M' + (c + m) + ' ' + (r + m) + 'h1v1h-1z';
  const path = document.createElementNS(ns, 'path'); path.setAttribute('d', d); path.setAttribute('fill', '#000000'); svg.append(path);
  return svg;
}
$('btnCode').onclick = () => {
  if (!M.acct) { toast('Generate or import an account first.', 'warn'); return; }
  const a = M.acct, code = makeCode(a);
  modal('Contact code for ' + a.name, body => {
    body.append(el('p', 'dim', 'This is your public identity. Anyone who has it can add you, so share it only with people you want to hear from. One side adding the other is enough to start a conversation.'));
    try {
      const box = el('div', 'qrbox'); box.append(qrSvg(shareLink(code), 240));
      body.append(box, el('p', 'dim', 'Scan with a phone camera: it opens this app and asks whether to add ' + a.name + '. Or use "Scan" in the contacts list of the other app.'));
    } catch (e) { Log.warn('qr', 'could not draw the QR code', { err: String(e && e.message || e) }); }
    const t = el('textarea'); t.value = code; t.readOnly = true; body.append(t);
    const acts = el('div', 'acts'), cp = el('button', 'on', 'Copy'), dl = el('button', null, 'Download card');
    cp.onclick = () => copyText(code, 'Contact code copied');
    dl.onclick = () => download('contact-' + a.name.replace(/\W+/g, '_') + '.json', JSON.stringify({ kind: 'pm-contact', v: 1, name: a.name, pub: a.pub }));
    acts.append(cp, dl); body.append(acts);
  });
};
function renderInfo() {
  const box = $('info'), c = curContact();
  box.textContent = '';
  if (M.acct) {
    const me = icard('You: ' + M.acct.name);
    renderKV(me.kv, [['Account ID', groups(M.acct.id), 'Your identity on the network: a fingerprint of your public key. Contacts see this, the server sees it only while you are online.'], ...deviceRows(deviceInfo())]);
    me.root.append(el('p', 'dim', 'This is what any contact or website you connect to can read about this browser.'));
    box.append(me.root);
    if (M.ok && M.sess.list.length > 1) {  // the same account is open somewhere else too
      const sc = icard('Sessions of this account (' + M.sess.list.length + ')');
      for (const s of M.sess.list) {
        const ok = s.id === M.me || isTrusted(s) || M.acked.has(s.id), row = el('div', 'dim', (s.id === M.sess.main ? '● main · ' : '○ ') + sessLabel(s) + ' · online ' + dur(Date.now() / 1000 - s.since) + (ok ? '' : ' · NOT marked as yours'));
        if (!ok) row.style.color = 'var(--warn)';
        sc.root.append(row);
      }
      sc.kv.remove();
      const acts = el('div', 'acts'), more = el('button', 'small on', 'Details and Sync-up...');
      more.onclick = () => showSessions(); acts.append(more); sc.root.append(acts);
      box.append(sc.root);
    }
  }
  if (!c) return;
  const card = icard('Contact: ' + c.name), kv = card.kv;
  const rows = [['Name', c.name, null], ['Contact ID', groups(c.id), 'Fingerprint of their public key. Compare it with them over a phone call to be sure the code you added was not swapped.'],
    ['Added', new Date(c.added).toLocaleString(), null]];
  renderKV(kv, rows);
  const acts = el('div', 'acts');
  const b1 = el('button', 'small', 'Rename'), b2 = el('button', 'small', 'Clear history'), b3 = el('button', 'small danger', 'Remove contact');
  b1.onclick = async () => { const r = await ask('Rename contact', [{ key: 'n', label: 'Name', value: c.name, check: v => v.trim() ? '' : 'Enter a name' }]); if (r) { c.name = r.n.trim().slice(0, 40); saveContacts(M.acct.id); renderContacts(); renderConv(); renderInfo(); } };
  b2.onclick = async () => { if (await confirmBox('Clear history?', 'Deletes the saved messages with ' + c.name + ' from this browser only.', 'Clear')) { getConv(M.acct.id, c.id).msgs = []; saveConv(convKey(M.acct.id, c.id)); renderConv(); renderContacts(); } };
  b3.onclick = async () => {
    if (!(await confirmBox('Remove contact?', c.name + ' and the chat history are deleted from this browser.', 'Remove'))) return;
    dropLink(c.id); D.convs.delete(convKey(M.acct.id, c.id)); await Vault.remove('conv:' + convKey(M.acct.id, c.id));
    D.contacts.set(M.acct.id, contactsOf().filter(x => x !== c)); saveContacts(M.acct.id);
    M.sel = null; sendWatch(); renderContacts(); renderConv(); renderInfo(); setView('left');
  };
  acts.append(b1, b2, b3); card.root.append(acts);
  if (c.pending) {
    const ra = el('div', 'acts'), ok = el('button', 'small on', 'Accept'), bl = el('button', 'small danger', 'Block');
    ok.onclick = () => { delete c.pending; saveContacts(M.acct.id); renderContacts(); renderInfo(); toast('Accepted ' + c.name); };
    bl.onclick = async () => {
      if (!(await confirmBox('Block ' + c.name + '?', 'They are removed together with this chat, and their connection attempts are ignored from now on. You can clear the block list in Settings.', 'Block'))) return;
      D.settings.blocked = [...(D.settings.blocked || []), c.id]; saveSettings();
      dropLink(c.id); D.convs.delete(convKey(M.acct.id, c.id)); await Vault.remove('conv:' + convKey(M.acct.id, c.id));
      D.contacts.set(M.acct.id, contactsOf().filter(x => x !== c)); saveContacts(M.acct.id);
      M.sel = null; sendWatch(); renderContacts(); renderConv(); renderInfo(); setView('left');
    };
    ra.append(ok, bl); card.root.append(el('p', 'help', c.name + ' added you, you have not added them. Their identity is verified (the key behind their ID), but you know them only by the name they chose. Reply or Accept to make them a contact.'), ra);
  }
  const dsel = el('select');
  for (const [v, t] of [['', 'Use my default'], ['server', 'Server queue if offline'], ['direct', 'Direct only (never via server)']]) { const o = el('option', null, t); o.value = v; dsel.append(o); }
  dsel.value = c.queue || '';
  dsel.onchange = () => { if (dsel.value) c.queue = dsel.value; else delete c.queue; saveContacts(M.acct.id); pumpQueue(c.id); };
  card.root.append(el('label', null, 'Offline delivery for this contact'), dsel, el('p', 'help', ICE.queue > 0 ? 'Direct only keeps every message on this device until ' + c.name + ' is online.' : 'This server has no offline queue.'));
  box.append(card.root);
  const conn = icard('Connection with ' + c.name); conn.root.dataset.live = '1'; box.append(conn.root);
  const cp = el('button', 'small', 'Copy telemetry');
  cp.onclick = () => {
    const me = [['Account ID', M.acct.id, null], ...deviceRows(deviceInfo()).map(r => [r[0], r[1], null])];
    copyText(rowsToText('Private Messenger telemetry ' + fmtDT(Date.now()), []) + rowsToText('You', me) + rowsToText('Connection with ' + c.name, (M.lastRows || [['Not connected', 'no direct connection', null]]).map(r => [r[0], r[1], null])), 'Telemetry copied to the clipboard');
  };
  conn.root.append(cp);
  conn.kv.id = 'connKV'; refreshInfo();
}
async function refreshInfo() {
  const c = curContact(), kv = $('connKV');
  if (!c || !kv || M.infoBusy || $('msgr').hidden) return;
  M.infoBusy = true;
  try {
    const l = M.links.get(c.id);
    if (!l) { renderKV(kv, [['Not connected', !isMain() ? 'This session is not the main one: contacts connect to the main session of this account, not to this one.' : 'No direct connection right now. ' + (M.online.has(c.id) ? 'Connecting...' : c.name + ' is offline, so nothing is exchanged with anyone.'), null]]); return; }
    const T = await readLink(l), rows = linkRows(l, T);
    rows.push(['Their device', null]);
    rows.push(...deviceRows(l.device));
    renderKV(kv, rows); M.lastRows = rows;
  } catch (e) { /* link closed meanwhile */ } finally { M.infoBusy = false; }
}

/* ---------- other sessions of this account, and Sync-up ----------
   The server lets one account be online in several clients and tells each of them who else is there (what the server sees of
   each one, plus what each client declares about itself). One session is "main": contacts reach it. Any two sessions can run
   Sync-up: a direct, identity-checked WebRTC connection between the two browsers (the server only relays the set-up) over which
   contacts and message history are exchanged and merged, nothing is deleted. */
const SYNC_CHUNK = 12000, SYNC_MAX = 64e6, SYNC_IDLE = 90000, SYNC_LINKS = 2;
const dur = sec => { sec = Math.max(0, Math.round(sec)); return sec < 60 ? sec + ' s' : sec < 3600 ? Math.floor(sec / 60) + ' min' : sec < 86400 ? Math.floor(sec / 3600) + ' h ' + Math.floor(sec % 3600 / 60) + ' min' : Math.floor(sec / 86400) + ' d ' + Math.floor(sec % 86400 / 3600) + ' h'; };
const nOf = (x, w) => x + ' ' + w + (x === 1 ? '' : 's');
function msgCount() { let n = 0; if (M.acct) for (const c of contactsOf()) n += (D.convs.get(convKey(M.acct.id, c.id)) || { msgs: [] }).msgs.length; return n; }
for (const ev of ['pointerdown', 'keydown', 'wheel', 'touchstart']) addEventListener(ev, () => { M.lastInput = Date.now(); }, { passive: true, capture: true });
/* what this session tells the account's other sessions about itself (the server adds what it sees on its own: address, browser string) */
function sessInfo(first) {
  const share = D.settings.sessShare !== false;
  const o = { name: M.acct ? M.acct.name : '', build: APP_BUILD, vis: document.visibilityState === 'visible' ? 'visible' : 'hidden', dev: devId(), share };
  if (!share) return o;
  o.device = deviceInfo();
  o.pwa = !!((window.matchMedia && matchMedia('(display-mode: standalone)').matches) || navigator.standalone === true);
  o.push = 'Notification' in window && Notification.permission === 'granted';
  o.tzo = new Date().getTimezoneOffset();
  if (first) M.clock0 = Date.now();
  if (M.clock0) o.clock = M.clock0;
  o.idle = Math.floor((Date.now() - (M.lastInput || Date.now())) / 60000);
  if (M.acct) { o.contacts = contactsOf().length; o.messages = msgCount(); }
  return o;
}
function sendSessInfo() { if (M.ok) wsSend({ type: 'sess-info', info: sessInfo(false) }); }
document.addEventListener('visibilitychange', sendSessInfo);
function resetSessions() {
  M.role = 'main'; M.me = ''; M.sess = { me: '', main: '', list: [], max: 1 }; M.acked = new Set();
  $('msgIn').disabled = false; $('btnAttach').disabled = false; $('form').querySelector('button.on').disabled = false;
  renderSessUi();
}
const isTrusted = s => !!(s && s.info && s.info.dev && (D.settings.trustedDevs || []).includes(s.info.dev));
function sessLabel(s) {
  if (!s) return 'unknown session';
  const d = (s.info && s.info.device) || {};
  const what = d.browser && d.browser !== '?' ? d.browser + (d.os && d.os !== '?' ? ' on ' + d.os : '') : String(s.ua || 'unknown browser').slice(0, 60);
  return what + (s.id === M.me ? ' (this session)' : '') + (s.ip ? ' · ' + s.ip : '');
}
function sysNotify(title, body, tag) {  // a browser notification for things that need you while the page is in the background
  if (document.visibilityState === 'visible' || D.settings.notify === false || !('Notification' in window) || Notification.permission !== 'granted') return;
  const opts = { body, tag, icon: '/icon-192.png', badge: '/icon-192.png', renotify: true };
  const fb = () => { try { new Notification(title, opts); } catch (e) { /* not allowed here */ } };
  if ('serviceWorker' in navigator) navigator.serviceWorker.ready.then(r => r.showNotification(title, opts)).catch(fb); else fb();
}
function onSessions(m) {
  if (!Array.isArray(m.list) || typeof m.me !== 'string') return;
  const prev = new Set(M.sess.list.map(s => s.id));
  const list = m.list.filter(s => s && typeof s.id === 'string' && s.info && typeof s.info === 'object');
  M.sess = { me: m.me, main: m.main, list, max: +m.max || 1, policy: m.policy };
  M.me = m.me;
  const role = m.main === m.me ? 'main' : 'secondary';
  if (role !== M.role) {
    const was = M.role; M.role = role;
    toast(role === 'main' ? 'This session now handles messages for this account.' : 'Another session of this account is now the main one. This session stays online but no longer handles messages.', role === 'main' ? undefined : 'warn');
    applyRole(was);
  }
  if (D.settings.sessAlert !== false) for (const s of list) if (s.id !== m.me && !prev.has(s.id) && !M.acked.has(s.id) && !isTrusted(s)) {
    Log.warn('sessions', 'another session of this account came online: ' + sessLabel(s));
    toast('Another session of this account just came online: ' + sessLabel(s) + '. Is this you?', 'warn');
    sysNotify('Account opened elsewhere', 'Another session of "' + (M.acct ? M.acct.name : 'your account') + '" is online: ' + sessLabel(s), 'pm-sess');
  }
  renderSessUi();
}
function applyRole(was) {
  const sec = M.ok && !isMain();
  if (sec) for (const cid of Array.from(M.links.keys())) dropLink(cid);
  else if (M.ok && was === 'secondary') { afterPresence(); pushSetup(); }  // we just became the main session: reach the contacts now
  $('msgIn').disabled = sec; $('btnAttach').disabled = sec; $('form').querySelector('button.on').disabled = sec;
  if (M.ok) setNet(sec ? 'online (secondary)' : 'online', sec ? 'warn' : 'ok');
  renderSessUi(); refreshHeader(); renderContacts();
}
function renderSessUi() {
  const others = M.sess.list.filter(s => s.id !== M.me), sus = others.filter(s => !M.acked.has(s.id) && !isTrusted(s));
  const bar = $('sessBar'); bar.hidden = !(M.ok && sus.length && D.settings.sessAlert !== false);
  if (!bar.hidden) $('sessMsg').textContent = (sus.length === 1 ? 'Another session of this account is online: ' + sessLabel(sus[0]) : nOf(sus.length, 'other session') + ' of this account are online')
    + '. Is this you? If not, your account key may have been copied.';
  $('roleBar').hidden = !(M.ok && !isMain());
  renderInfo();
  if (M.sessModal) M.sessModal();
}
function trustSessions(list) {
  const ids = new Set(D.settings.trustedDevs || []);
  for (const s of list) { M.acked.add(s.id); if (s.info && s.info.dev) ids.add(s.info.dev); }
  D.settings.trustedDevs = Array.from(ids).slice(-50); saveSettings(); renderSessUi();
}
function takeMain() { if (M.ok) wsSend({ type: 'take-main' }); }
$('sessShow').onclick = $('roleShow').onclick = () => showSessions();
$('sessMe').onclick = () => trustSessions(M.sess.list.filter(s => s.id !== M.me));
$('sessNo').onclick = () => { for (const s of M.sess.list) M.acked.add(s.id); renderSessUi(); };
$('roleTake').onclick = () => { takeMain(); toast('Asking the server to make this the main session...'); };
$('roleSync').onclick = () => { const main = M.sess.list.find(s => s.id === M.sess.main); if (main) startSync(main.id); else showSessions(); };
const tzText = o => { const m = -o, a = Math.abs(m); return 'UTC' + (m < 0 ? '-' : '+') + pad2(Math.floor(a / 60)) + ':' + pad2(a % 60); };
function sessRows(s) {
  const i = s.info || {}, me = s.id === M.me, now = Date.now(), d = cleanDevice(i.device), mainId = M.sess.main;
  const rows = [['Session', null],
    ['Role', (me ? 'This session' : 'Another session') + ' · ' + (s.id === mainId ? 'MAIN' : 'secondary') + ' · ' + s.id.slice(0, 8), 'The server gives every connection a random session ID. The main session is the one your contacts connect to and the only one that sends or receives messages; the others are online and visible but passive.'],
    ['Account name', i.name || '?', 'The display name of the account as that session has it.'],
    ['Device ID', i.dev ? i.dev.slice(0, 8) + (isTrusted(s) ? ' · marked as yours' : '') : 'not shared', 'A random number created once per browser profile. If you mark a device as yours, its next sessions are not flagged. It is not a security check: it only saves you from repeated alerts.'],
    ['App version', (i.build || '?') + (i.build && i.build !== APP_BUILD ? ' (this page: ' + APP_BUILD + ')' : ''), 'The build of the app in that session. A different build means one of the pages is out of date: reload it.'],
    ['What the server sees', null],
    ['Online since', fmtDT(s.since * 1000) + ' (' + dur(now / 1000 - s.since) + ' ago)', 'When that connection to the server was made, by the server clock.'],
    ['Last activity', dur(now / 1000 - s.seen) + ' ago', 'When the server last heard anything from that session. Idle pages still send a small update every minute.'],
    ['Network address', s.ip ? s.ip + (s.port ? ':' + s.port : '') : (ICE.sessionIp ? 'unknown' : 'hidden by the server operator'), 'The address the server sees for that connection, normally the internet address of its network (or of a reverse proxy in front of the server). A place you have never been to is a warning sign.'],
    ['Link to the server', s.tls ? 'Encrypted (TLS)' : 'NOT encrypted', 'Whether that session reached the server over HTTPS/WSS.'],
    ['Browser string', String(s.ua || 'n/a').slice(0, 200), 'The User-Agent header the browser sent when connecting.'],
    ['Language header', String(s.lang || 'n/a').slice(0, 60), 'The Accept-Language header the browser sent.']];
  if (i.share === false) { rows.push(['Declared by that session', 'It chose not to tell you anything about itself.', null]); return rows; }
  rows.push(['Declared by that session', null], ...deviceRows(d));
  rows.push(['Page state', i.vis === 'visible' ? 'in the foreground' : 'in the background or minimised', 'Whether that page is being looked at right now.'],
    ['Installed app', i.pwa ? 'yes (added to the home screen or desktop)' : 'no, in a browser tab', 'Installed apps are usually a person\'s own devices.'],
    ['Notifications', i.push ? 'allowed' : 'not allowed', 'Whether that browser lets the app show notifications.']);
  if (typeof i.tzo === 'number') rows.push(['Time zone offset', tzText(i.tzo) + (i.tzo === new Date().getTimezoneOffset() ? ' (same as here)' : ' (differs from here)'), 'A different offset means that device is set to another part of the world.']);
  if (typeof i.clock === 'number' && s.since) { const skew = i.clock - s.since * 1000; rows.push(['Clock', Math.abs(skew) < 3000 ? 'in step with the server' : 'about ' + dur(Math.abs(skew) / 1000) + (skew > 0 ? ' ahead of' : ' behind') + ' the server', 'The device clock compared with the server clock when it connected. A wrong clock makes message times look odd.']); }
  if (typeof i.idle === 'number') rows.push(['Idle', i.idle < 1 ? 'in use just now' : 'no input for ' + dur(i.idle * 60), 'Time since the last click, key press or touch in that page.']);
  if (typeof i.contacts === 'number') rows.push(['Data held there', nOf(i.contacts, 'contact') + ', ' + nOf(i.messages || 0, 'message') + (me ? '' : '  (here: ' + nOf(M.acct ? contactsOf().length : 0, 'contact') + ', ' + nOf(msgCount(), 'message') + ')'), 'How much of this account that browser holds. A brand-new browser with nothing in it that has your key is what a stolen key looks like; a device that holds your whole history is almost certainly yours. Sync-up brings the two in line.']);
  return rows;
}
function sessCard(s, close) {
  const me = s.id === M.me, c = icard(sessLabel(s) + (s.id === M.sess.main ? ' · main' : ''));
  renderKV(c.kv, sessRows(s));
  const acts = el('div', 'acts');
  if (!me) {
    const sy = el('button', 'small on', M.sync.has(s.id) ? 'Sync-up running...' : 'Sync up with this session');
    sy.disabled = !ICE.sync || !M.ok; sy.title = ICE.sync ? '' : 'This server has Sync-up switched off';
    sy.onclick = () => { close(); startSync(s.id); }; acts.append(sy);
    if (isTrusted(s)) { const un = el('button', 'small', 'Forget: not marked as mine'); un.onclick = () => { D.settings.trustedDevs = (D.settings.trustedDevs || []).filter(x => x !== s.info.dev); M.acked.delete(s.id); saveSettings(); renderSessUi(); }; acts.append(un); }
    else { const ok = el('button', 'small', 'This is me'); ok.onclick = () => trustSessions([s]); acts.append(ok); }
  } else if (!isMain()) { const tk = el('button', 'small on', 'Make this the main session'); tk.onclick = () => { takeMain(); }; acts.append(tk); }
  c.root.append(acts);
  return c.root;
}
function showSessions() {
  modal('Sessions of ' + (M.acct ? M.acct.name : 'this account'), (body, close) => {
    M.sessModal = () => {
      body.textContent = '';
      const n = M.sess.list.length;
      body.append(el('p', 'dim', !M.ok ? 'Not connected to the server.' : n > 1
        ? 'This account is online in ' + n + ' places. Every session holds the same account key, so each one can read what it has and sign as you. Check that you know all of them.'
        : 'Only this session is online. This server allows up to ' + ICE.maxSessions + ' at a time' + (ICE.maxSessions > 1 ? ', and each one is shown here when it connects.' : ': a newer one replaces the older one.')));
      body.append(el('p', 'help', 'Server settings: ' + (ICE.maxSessions > 1 ? 'up to ' + ICE.maxSessions + ' sessions per account, the ' + ICE.mainSession + ' session handles messages' : 'one session per account') + '; Sync-up ' + (ICE.sync ? 'allowed' : 'switched off') + '; addresses ' + (ICE.sessionIp ? 'shown to your own sessions' : 'hidden') + '.'));
      for (const s of M.sess.list.slice().sort((a, b) => (b.id === M.me) - (a.id === M.me) || a.since - b.since)) body.append(sessCard(s, close));
      if (n > 1) body.append(el('p', 'help', 'Do not recognise a session? Your account key has probably been copied (a leaked export file, a shared computer). Keys cannot be revoked: create a new account here, send its contact code to your contacts and stop using this one.'));
    };
    M.sessModal();
  }, () => { M.sessModal = null; });
}
/* ----- Sync-up ----- */
function newSync(peer, role) {
  const s = M.sess.list.find(x => x.id === peer), st = { peer, role, label: sessLabel(s), t0: Date.now(), status: '', tx: 0, rxf: 0, done: false, ended: false, acct: M.acct.id, applied: false, peerRes: null, rx: null };
  M.sync.set(peer, st); return st;
}
function syncKeep(st) { clearTimeout(st.timer); st.timer = setTimeout(() => syncEnd(st.peer, st.applied ? 'Your data was merged, but the other session never confirmed that it finished.' : 'Timed out: nothing happened for ' + dur(SYNC_IDLE / 1000) + '. The other session may be asleep, or the two devices cannot reach each other directly (a TURN relay on the server helps).'), SYNC_IDLE); }
function syncStatus(st, text) { st.status = text; if (st.draw) st.draw(); }
function syncGather() {
  const aid = M.acct.id, convs = {};
  const contacts = contactsOf().map(c => { const o = { id: c.id, name: c.name, pub: c.pub, added: c.added, last: c.last }; if (c.pending) o.pending = true; if (c.queue) o.queue = c.queue; return o; });
  for (const c of contactsOf()) { const cv = D.convs.get(convKey(aid, c.id)); if (cv && cv.msgs.length) convs[c.id] = cv.msgs.map(m => ({ id: m.id, ts: m.ts, sts: m.sts, dts: m.dts, dir: m.dir, text: m.text, st: m.st, kind: m.kind, via: m.via })); }
  return { v: 1, acct: aid, contacts, convs };
}
function makeSyncLink(st, initiator) {
  const a = M.acct, peer = st.peer;
  return new Link(peer, {
    initiator, polite: M.me > peer, name: 'your other session', relayOnly: D.settings.relayOnly, myName: () => a.name,
    auth: { key: M.signKey, pubRaw: M.pubRaw, peerPub: a.pub },  // the other end must hold THIS account's key and sign this very connection
    signal: d => wsSend({ type: 'ssignal', to: peer, data: d }),
    ongiveup: () => syncEnd(peer, 'The two sessions could not connect directly. A strict NAT or firewall is probably in the way; the server needs a TURN relay.'),
    onReject: () => syncEnd(peer, 'The connection was refused.'),
    onAuthFail: () => syncEnd(peer, 'Identity check failed: that session does not hold this account key. Nothing was exchanged.'),
    onhello: (l) => {
      if (st.role === 'req' && !st.sentReq) { st.sentReq = true; syncStatus(st, 'Connected and verified. Waiting for the other session to accept...'); l.sendCtl({ t: 'sync-req', acct: a.id, contacts: contactsOf().length, messages: msgCount() }); }
    },
    onctl: m => syncCtl(st, m)
  });
}
function startSync(peer) {
  const s = M.sess.list.find(x => x.id === peer);
  if (!s || !M.ok || !M.acct) { toast('That session is not online any more.', 'warn'); return; }
  if (!ICE.sync) { toast('This server has Sync-up switched off.', 'warn'); return; }
  if (M.sync.has(peer)) { openSyncModal(M.sync.get(peer)); return; }
  if (M.sync.size >= SYNC_LINKS) { toast('Finish the running Sync-up first.', 'warn'); return; }
  const st = newSync(peer, 'req');
  st.link = makeSyncLink(st, true);
  syncKeep(st); syncStatus(st, 'Connecting to ' + st.label + '...'); openSyncModal(st);
  Log.i('sync', 'asking session ' + sid(peer) + ' to sync up');
}
function onSsignal(from, d) {
  if (typeof from !== 'string' || !M.acct) return;
  let st = M.sync.get(from);
  if (d.deny) { if (st) syncEnd(from, 'That session declined: ' + String(d.deny).slice(0, 120), true); return; }
  if (!st) {
    if (!(d.description && d.description.type === 'offer') || !M.sess.list.some(x => x.id === from)) return;  // only a real session of this account may start one
    const why = !ICE.sync ? 'Sync-up is switched off on this server' : D.settings.syncPolicy === 'deny' ? 'that session does not accept Sync-up (its settings)' : M.sync.size >= SYNC_LINKS ? 'it is busy with another Sync-up' : '';
    if (why) { wsSend({ type: 'ssignal', to: from, data: { deny: why } }); Log.i('sync', 'refused a Sync-up request from ' + sid(from) + ': ' + why); return; }
    st = newSync(from, 'resp'); st.link = makeSyncLink(st, false); syncKeep(st);
    Log.i('sync', 'session ' + sid(from) + ' is connecting for Sync-up');
  }
  if (st.link) st.link.onSignal(d);
}
function syncConsent(st) {
  return new Promise(resolve => {
    let ans = false;
    const s = M.sess.list.find(x => x.id === st.peer);
    sysNotify('Sync-up requested', 'Another session of your account wants to exchange contacts and history.', 'pm-sync');
    modal('Another session asks to sync up', (body, close) => {
      body.append(el('p', null, 'A session of this account asks to exchange contacts and message history with this one. Afterwards both hold everything either of them has. Nothing is deleted on either side, and the data goes directly between the two browsers, not through the server.'));
      if (st.theirCounts) body.append(el('p', 'dim', 'It holds ' + nOf(st.theirCounts.contacts, 'contact') + ' and ' + nOf(st.theirCounts.messages, 'message') + '; this session holds ' + nOf(contactsOf().length, 'contact') + ' and ' + nOf(msgCount(), 'message') + '.'));
      if (s) { const c = icard(sessLabel(s)); renderKV(c.kv, sessRows(s)); body.append(c.root); }
      body.append(el('p', 'help', 'Allow it only if you recognise this session. Your account key is already shared with it, but your message history is not: this would hand it a copy.'));
      const acts = el('div', 'acts'), yes = el('button', 'on', 'Allow sync-up'), no = el('button', null, 'Decline');
      yes.onclick = () => { ans = true; close(); }; no.onclick = close; acts.append(yes, no); body.append(acts);
    }, () => resolve(ans));
  });
}
function openSyncModal(st) {
  if (st.close || st.ended) return;
  st.close = modal('Sync-up with ' + st.label, (body, close) => {
    const status = el('p'), bar = el('div', 'bar'), fill = el('i'), kv = el('div', 'kv'), acts = el('div', 'acts'), btn = el('button', null, 'Cancel');
    bar.append(fill); acts.append(btn); body.append(status, bar, acts, el('div', 'grp', 'Direct connection between the two sessions'), kv);
    st.draw = () => {
      status.textContent = st.status; fill.style.width = Math.round(((st.tx + st.rxf) / 2) * 100) + '%';
      btn.textContent = st.done || st.ended ? 'Close' : 'Cancel';
    };
    btn.onclick = () => { if (!st.done && !st.ended) syncEnd(st.peer, 'Cancelled.'); close(); };
    st.tele = setInterval(async () => { if (!st.link || st.link.closed) return; try { renderKV(kv, linkRows(st.link, await readLink(st.link))); } catch (e) { /* link closed meanwhile */ } }, 1000);
    st.draw();
  }, () => { clearInterval(st.tele); st.close = null; st.draw = null; if (!st.done && !st.ended) syncEnd(st.peer, 'Cancelled.'); });
}
/* quiet = do not tell the other session (it told us, or it is gone) */
function syncEnd(peer, msg, quiet) {
  const st = M.sync.get(peer);
  if (!st) return;
  M.sync.delete(peer); clearTimeout(st.timer);
  st.ended = true;
  const l = st.link;
  if (l && !quiet) { try { l.sendCtl({ t: 'sync-no', why: String(msg).slice(0, 120) }); } catch (e) { /* closed */ } }
  if (l) setTimeout(() => { try { l.close(); } catch (e) { /* closed */ } }, 400);
  Log.warn('sync', 'ended: ' + msg);
  if (st.draw) { st.status = msg; st.draw(); } else toast('Sync-up: ' + msg, 'warn');
}
function syncFinish(st) {
  if (st.done || st.ended) return;
  st.done = true; M.sync.delete(st.peer); clearTimeout(st.timer); st.tx = st.rxf = 1;
  const r = st.result, p = st.peerRes;
  syncStatus(st, 'Done. This session received ' + nOf(r.nc, 'contact') + ', ' + nOf(r.nm, 'message') + (r.upd ? ' and ' + nOf(r.upd, 'delivery update') : '') + '. The other session received ' + nOf(p.nc, 'contact') + ', ' + nOf(p.nm, 'message') + (p.upd ? ' and ' + nOf(p.upd, 'delivery update') : '') + '.');
  Log.i('sync', 'finished', { got: r, theyGot: p });
  if (!st.draw) toast('Sync-up finished: ' + nOf(r.nc, 'new contact') + ', ' + nOf(r.nm, 'new message') + '.');
  const l = st.link; setTimeout(() => { try { l.close(); } catch (e) { /* closed */ } }, 1500);
}
async function syncSend(st) {
  const ch = st.link.ctl;
  syncStatus(st, 'Sending your contacts and history...');
  const text = JSON.stringify(syncGather());
  if (text.length > SYNC_MAX) { syncEnd(st.peer, 'Your data is too large to sync in one go (limit ' + Math.round(SYNC_MAX / 1e6) + ' MB).'); return; }
  const n = Math.ceil(text.length / SYNC_CHUNK);
  st.link.sendCtl({ t: 'sync-begin', n, len: text.length });
  for (let i = 0; i < n; i++) {
    while (ch.bufferedAmount > (1 << 20)) { await sleep(25); if (M.sync.get(st.peer) !== st || ch.readyState !== 'open') return; }
    if (M.sync.get(st.peer) !== st || !st.link.sendCtl({ t: 'sync-part', i, d: text.slice(i * SYNC_CHUNK, (i + 1) * SYNC_CHUNK) })) return;
    st.tx = (i + 1) / n; if (st.draw && i % 8 === 0) st.draw();
    if (i % 25 === 24) await sleep(0);
  }
  st.link.sendCtl({ t: 'sync-end' }); st.tx = 1; st.sent = true; syncKeep(st);
  if (st.draw) st.draw();
}
async function syncApply(st) {
  if (!st.rx || st.rx.parts.length !== st.rx.n) { syncEnd(st.peer, 'The data from the other session was incomplete.'); return; }
  syncStatus(st, 'Merging what the other session sent...');
  let p;
  try { p = JSON.parse(st.rx.parts.join('')); } catch (e) { syncEnd(st.peer, 'The data from the other session was damaged.'); return; }
  if (!p || !M.acct || p.acct !== M.acct.id || st.acct !== M.acct.id) { syncEnd(st.peer, 'The data was for a different account.'); return; }
  const aid = M.acct.id, r = await mergeAccountData(aid, p.contacts, p.convs, 'merge', false);
  if (M.sync.get(st.peer) !== st || !M.acct || M.acct.id !== aid) return;
  saveContacts(aid); for (const c of contactsOf()) if (D.convs.has(convKey(aid, c.id))) saveConv(convKey(aid, c.id));
  sendWatch(); renderContacts(); renderConv(); renderInfo(); sendSessInfo();
  st.applied = true; st.result = r; st.rxf = 1;
  st.link.sendCtl({ t: 'sync-done', nc: r.nc, nm: r.nm, upd: r.upd });
  if (st.peerRes) syncFinish(st); else { syncStatus(st, 'Merged. Waiting for the other session to finish...'); syncKeep(st); }
}
async function syncCtl(st, m) {
  if (M.sync.get(st.peer) !== st || !m || typeof m.t !== 'string') return;
  syncKeep(st);
  switch (m.t) {
    case 'sync-req': {
      if (st.role !== 'resp' || st.asked) return;
      st.asked = true;
      if (m.acct !== M.acct.id) { syncEnd(st.peer, 'That session is signed in to a different account.'); return; }
      st.theirCounts = { contacts: Math.max(0, +m.contacts || 0), messages: Math.max(0, +m.messages || 0) };
      let ok = D.settings.syncPolicy === 'auto';
      if (D.settings.syncPolicy === 'deny') { syncEnd(st.peer, 'This session does not accept Sync-up.'); return; }
      if (!ok) ok = await syncConsent(st);
      if (M.sync.get(st.peer) !== st) return;
      if (!ok) { syncEnd(st.peer, 'Declined by the user of this session.'); return; }
      openSyncModal(st); st.link.sendCtl({ t: 'sync-ok' }); await syncSend(st); break;
    }
    case 'sync-ok': if (st.role !== 'req' || st.began) return; st.began = true; await syncSend(st); break;
    case 'sync-no': syncEnd(st.peer, 'The other session ended it: ' + String(m.why || 'no reason given').slice(0, 120), true); break;
    case 'sync-begin':
      if (st.rx || !st.began && st.role === 'req' || !Number.isInteger(m.n) || m.n < 0 || m.n > 20000 || !(+m.len >= 0 && +m.len <= SYNC_MAX)) { syncEnd(st.peer, 'The other session sent something unexpected.'); return; }
      st.rx = { n: m.n, got: 0, parts: [] }; syncStatus(st, 'Receiving...'); break;
    case 'sync-part':
      if (!st.rx || typeof m.d !== 'string' || m.i !== st.rx.parts.length || m.i >= st.rx.n) { syncEnd(st.peer, 'The other session sent data out of order.'); return; }
      st.rx.parts.push(m.d); st.rx.got += m.d.length;
      if (st.rx.got > SYNC_MAX) { syncEnd(st.peer, 'The other session sent too much data.'); return; }
      st.rxf = st.rx.n ? st.rx.parts.length / st.rx.n : 1; if (st.draw && m.i % 8 === 0) st.draw(); break;
    case 'sync-end': await syncApply(st); break;
    case 'sync-done':
      st.peerRes = { nc: Math.max(0, +m.nc || 0), nm: Math.max(0, +m.nm || 0), upd: Math.max(0, +m.upd || 0) };
      if (st.applied) syncFinish(st); break;
  }
}

/* ---------- backups and imports ---------- */
async function exportAccount(a) {
  const r = await ask('Export account', [{ key: 'pass', type: 'password', label: 'File passphrase (optional)', help: 'The file contains your PRIVATE KEY. Set a passphrase to encrypt it. Leaving it empty creates an unprotected file: whoever has it can act as you.' }], 'Download');
  if (!r) return;
  const payload = { account: a }, f = { kind: 'pm-account', v: 1, enc: !!r.pass };
  if (r.pass) Object.assign(f, await encryptFile(payload, r.pass)); else f.data = payload;
  download('account-' + a.name.replace(/\W+/g, '_') + '.json', JSON.stringify(f));
}
async function exportAll() {
  const r = await ask('Export everything', [{ key: 'pass', type: 'password', label: 'Backup passphrase (optional)', help: 'Includes private keys, contacts, message history and settings (not transferred files). Without a passphrase the file is readable by anyone who obtains it.' }], 'Download');
  if (!r) return;
  await Vault.flushAll();
  const { devId: _dev, trustedDevs: _trusted, ...pub } = D.settings;  // which devices are mine is not part of a backup
  const payload = { accounts: D.accounts, settings: pub, contacts: Object.fromEntries(D.contacts), convs: Object.fromEntries(D.convs) };
  const f = { kind: 'pm-backup', v: 1, created: Date.now(), enc: !!r.pass };
  if (r.pass) Object.assign(f, await encryptFile(payload, r.pass)); else f.data = payload;
  download('messenger-backup-' + new Date().toISOString().slice(0, 10) + '.json', JSON.stringify(f));
}
/* ---------- merging contacts and history: one engine for file import and for Sync-up ----------
   mode 'merge'   adds whatever is missing and upgrades delivery states; nothing is ever deleted or overwritten.
   mode 'replace' (full import) makes the account look exactly like the other side: its contacts and history replace ours.
   dry = true computes the same numbers without changing anything (the import dialog shows them before you decide). */
const HEX32 = /^[0-9a-f]{32}$/, MAX_CONV = 200000;
function normMsg(m) {  // one message from a file or another session: only known fields, bounded sizes
  if (!m || typeof m.id !== 'string' || !m.id || typeof m.text !== 'string') return null;
  const dir = ['in', 'out', 'sys'].includes(m.dir) ? m.dir : 'in';
  const o = { id: m.id.slice(0, 32), ts: Number.isFinite(+m.ts) ? +m.ts : 0, sts: Number.isFinite(+m.sts) ? +m.sts : 0, dts: Number.isFinite(+m.dts) ? +m.dts : 0, dir, text: m.text.slice(0, 4000),
    st: dir === 'out' ? (m.st === 'sent' ? 'sent' : 'pending') : 'recv', kind: ['invite', 'sys'].includes(m.kind) ? m.kind : 'text' };
  if (m.via === 'server') o.via = 'server';
  return o;
}
function newContact(c, k) {
  const n = { id: k.id, name: String(c.name || 'contact').slice(0, 40), pub: b64u.enc(k.raw), added: +c.added || Date.now(), unread: 0, last: +c.last || 0 };
  if (c.pending === true) n.pending = true;
  if (c.queue === 'direct' || c.queue === 'server') n.queue = c.queue;
  return n;
}
/* contacts: array or null (null = the other side says nothing about contacts); convs: {contactId: [messages]} or null. Returns counts. */
async function mergeAccountData(aid, contacts, convs, mode, dry) {
  const r = { nc: 0, nm: 0, upd: 0, lostC: 0, lostM: 0, lc: 0, lm: 0, fc: 0, fm: 0 };
  const mine = D.contacts.get(aid) || [];
  const msgsOf = cid => (D.convs.get(convKey(aid, cid)) || { msgs: [] }).msgs;
  r.lc = mine.length; r.lm = mine.reduce((n, c) => n + msgsOf(c.id).length, 0);
  let incoming = null;  // id -> {c, k}: their contacts, each key checked against its ID
  if (Array.isArray(contacts)) {
    incoming = new Map();
    for (const c of contacts.slice(0, 5000)) {
      if (!c || typeof c.pub !== 'string') continue;
      try { const k = await checkPub(c.pub); if (k.id !== aid && !incoming.has(k.id)) incoming.set(k.id, { c, k }); } catch (e) { /* skip a bad entry */ }
    }
  }
  const theirs = new Map();  // contact id -> their normalised messages, duplicates removed
  if (convs && typeof convs === 'object') for (const [cid, list] of Object.entries(convs)) {
    if (!HEX32.test(cid) || !Array.isArray(list)) continue;
    const seen = new Set(), out = [];
    for (const raw of list) { const m = normMsg(raw); if (m && !seen.has(m.id)) { seen.add(m.id); out.push(m); } }
    theirs.set(cid, out);
  }
  const replace = mode === 'replace' && incoming !== null, byId = new Map(mine.map(c => [c.id, c]));
  const known = new Set(byId.keys()); if (incoming) for (const id of incoming.keys()) known.add(id);
  if (!replace) {
    if (incoming) for (const [id, { c, k }] of incoming) {
      const old = byId.get(id);
      if (!old) { r.nc++; if (!dry) { const n = newContact(c, k); mine.push(n); byId.set(id, n); } continue; }
      if (dry) { if (old.pending && !c.pending) r.upd++; continue; }
      if (old.pending && !c.pending) { delete old.pending; r.upd++; }  // they accepted this request: so it is accepted
      if (+c.added && (!old.added || +c.added < old.added)) old.added = +c.added;
      if (+c.last > (old.last || 0)) old.last = +c.last;
      if (!old.queue && (c.queue === 'direct' || c.queue === 'server')) old.queue = c.queue;
    }
    for (const [cid, list] of theirs) {
      if (!known.has(cid)) continue;
      const byMid = new Map(msgsOf(cid).map(m => [m.id, m])), fresh = [];
      for (const m of list) {
        const o = byMid.get(m.id);
        if (!o) { fresh.push(m); byMid.set(m.id, m); r.nm++; }
        else if (o.dir === 'out' && m.dir === 'out' && o.st !== 'sent' && m.st === 'sent') { r.upd++; if (!dry) { o.st = 'sent'; if (m.dts) o.dts = m.dts; } }
      }
      if (dry || !fresh.length) continue;
      const conv = getConv(aid, cid);
      for (const m of fresh) conv.msgs.push(m);
      conv.msgs.sort((x, y) => x.ts - y.ts);
      if (conv.msgs.length > MAX_CONV) conv.msgs.splice(0, conv.msgs.length - MAX_CONV);
      const c = byId.get(cid), t = conv.msgs.length ? conv.msgs[conv.msgs.length - 1].ts : 0;
      if (c && t > (c.last || 0)) c.last = t;
    }
    return r;
  }
  // full import: the account becomes what the file says
  const next = Array.from(incoming.values(), ({ c, k }) => newContact(c, k));
  r.fc = next.length; r.nc = next.filter(n => !byId.has(n.id)).length;
  const gone = mine.filter(c => !incoming.has(c.id));
  r.lostC = gone.length;
  for (const c of gone) r.lostM += msgsOf(c.id).length;
  const withHistory = convs && typeof convs === 'object';
  for (const n of next) {
    const list = theirs.get(n.id) || [], local = msgsOf(n.id), ids = new Set(list.map(m => m.id)), have = new Set(local.map(m => m.id));
    if (withHistory) { r.fm += list.length; r.nm += list.filter(m => !have.has(m.id)).length; r.lostM += local.filter(m => !ids.has(m.id)).length; }
    else r.fm += local.length;
  }
  if (dry) return r;
  for (const c of gone) {
    if (M.acct && M.acct.id === aid) dropLink(c.id);
    D.convs.delete(convKey(aid, c.id)); await Vault.remove('conv:' + convKey(aid, c.id));
  }
  D.contacts.set(aid, next);
  if (withHistory) for (const n of next) {
    const list = (theirs.get(n.id) || []).slice().sort((x, y) => x.ts - y.ts);
    D.convs.set(convKey(aid, n.id), { msgs: list });
    if (list.length && list[list.length - 1].ts > n.last) n.last = list[list.length - 1].ts;
  }
  return r;
}
/* A whole file: accounts, contacts, history, settings. See mergeAccountData for the modes. */
async function mergePayload(p, o) {
  o = o || {};
  const replace = o.mode === 'replace', dry = !!o.dry;
  const out = { na: 0, nc: 0, nm: 0, upd: 0, lostC: 0, lostM: 0, overlap: [], settings: false };
  const before = new Set(D.accounts.map(a => a.id)), have = new Set(before), seenA = new Set();
  for (const raw of [].concat(p.account || [], p.accounts || [])) {
    const a = await checkAccount(raw);
    if (seenA.has(a.id)) continue;
    seenA.add(a.id);
    const ex = D.accounts.find(x => x.id === a.id);
    if (!ex) { out.na++; have.add(a.id); if (!dry) { D.accounts.push(a); D.contacts.set(a.id, []); } }
    else if (replace && !dry) ex.name = a.name;
  }
  const hasConvs = p.convs && typeof p.convs === 'object', byAcct = {}, aids = new Set(p.contacts && typeof p.contacts === 'object' ? Object.keys(p.contacts) : []);
  if (hasConvs) for (const [key, conv] of Object.entries(p.convs)) {
    const [aid, cid] = key.split(':');
    if (!HEX32.test(aid || '') || !HEX32.test(cid || '') || !conv || !Array.isArray(conv.msgs)) continue;
    (byAcct[aid] = byAcct[aid] || {})[cid] = conv.msgs; aids.add(aid);
  }
  for (const aid of aids) {
    if (!HEX32.test(aid) || !have.has(aid)) continue;
    const contacts = p.contacts && Array.isArray(p.contacts[aid]) ? p.contacts[aid] : null;
    const r = await mergeAccountData(aid, contacts, hasConvs ? (byAcct[aid] || {}) : null, replace ? 'replace' : 'merge', dry);
    for (const k of ['nc', 'nm', 'upd', 'lostC', 'lostM']) out[k] += r[k];
    if (before.has(aid) && (contacts || (hasConvs && byAcct[aid]))) out.overlap.push({ id: aid, name: (D.accounts.find(a => a.id === aid) || {}).name || aid.slice(0, 8), ...r });
  }
  if (p.settings && typeof p.settings === 'object') {
    const bl = Array.isArray(p.settings.blocked) ? p.settings.blocked.filter(x => typeof x === 'string' && HEX32.test(x)).slice(0, 1000) : null;
    if (replace) {  // full import takes the file's preferences; merge leaves yours alone
      out.settings = true;
      if (!dry) for (const k of Object.keys(DEFAULTS)) if (k !== 'blocked' && !NO_IMPORT.includes(k) && typeof p.settings[k] === typeof DEFAULTS[k]) D.settings[k] = p.settings[k];
      if (!dry && bl) D.settings.blocked = bl;
    } else if (bl && !dry) D.settings.blocked = Array.from(new Set([...(D.settings.blocked || []), ...bl])).slice(0, 1000);
  }
  if (dry) return out;
  saveAccounts(); saveSettings();
  for (const a of D.accounts) { saveContacts(a.id); for (const c of D.contacts.get(a.id) || []) if (D.convs.has(convKey(a.id, c.id))) saveConv(convKey(a.id, c.id)); }
  if (M.sel && !findContact(M.sel)) M.sel = null;
  applySettings(); renderAccounts(); renderContacts(); renderConv(); renderInfo(); sendWatch();
  if (!M.acct && D.accounts[0]) await selectAccount(D.accounts[0].id);
  return out;
}
function chooseImportMode(pm, pr, fname) {  // -> 'merge' | 'replace' | null (cancelled)
  return new Promise(resolve => {
    let pick = null, mode = D.settings.importMode === 'replace' ? 'replace' : 'merge';
    modal('Import into existing accounts', (body, close) => {
      body.append(el('p', 'dim', (fname || 'This file') + ' has data for ' + pm.overlap.length + ' account(s) that already exist in this browser (' + pm.overlap.map(o => o.name).join(', ') + '). How should it be imported?'));
      const opt = (val, title, desc) => {
        const row = el('label', 'row2'), r = el('input'); r.type = 'radio'; r.name = 'impmode'; r.checked = mode === val; r.onchange = () => { mode = val; };
        row.append(r, el('b', null, title)); body.append(row, el('p', 'help', desc));
      };
      const n = (x, w) => x + ' ' + w + (x === 1 ? '' : 's');
      opt('merge', 'Merge (recommended)', 'Adds only what is missing here: ' + n(pm.nc, 'contact') + ', ' + n(pm.nm, 'message') + (pm.upd ? ', ' + n(pm.upd, 'delivery update') : '') + (pm.na ? ', ' + n(pm.na, 'new account') : '')
        + '. Nothing already here is deleted or changed. Your settings stay as they are (only the block lists are combined).');
      opt('replace', 'Full import (replace)', 'Makes these accounts exactly like the file: its contacts and history replace the ones here. '
        + (pr.lostC || pr.lostM ? 'This DELETES ' + n(pr.lostC, 'contact') + ' and ' + n(pr.lostM, 'message') + ' that exist only in this browser. ' : 'Nothing here would be lost. ')
        + 'Settings in the file are applied. Accounts that are not in the file are left alone.');
      body.append(el('div', 'grp', 'Per account (here now, then after a full import)'));
      for (const o of pr.overlap) body.append(el('p', 'help', o.name + ': ' + n(o.lc, 'contact') + ', ' + n(o.lm, 'message') + '  →  ' + n(o.fc, 'contact') + ', ' + n(o.fm, 'message')));
      const acts = el('div', 'acts'), go = el('button', 'on', 'Import'), no = el('button', null, 'Cancel');
      go.onclick = async () => {
        if (mode === 'replace' && (pr.lostC || pr.lostM) && !(await confirmBox('Replace and delete local data?', n(pr.lostC, 'contact') + ' and ' + n(pr.lostM, 'message') + ' that are not in the file will be deleted from this browser. Merge keeps them. Continue?', 'Replace'))) return;
        pick = mode; close();
      };
      no.onclick = close; acts.append(go, no); body.append(acts);
    }, () => resolve(pick));
  });
}
async function importText(text, name) {
  let f = null;
  try { f = JSON.parse(text); } catch (e) { /* maybe a bare contact code */ }
  if (!f) { const c = await addContact(text); toast('Added ' + c.name); return; }
  if (f.kind === 'pm-contact') { const c = await addContact(JSON.stringify(f)); toast('Added ' + c.name); return; }
  if (f.kind !== 'pm-account' && f.kind !== 'pm-backup') throw new Error('Unrecognised file' + (name ? ' (' + name + ')' : ''));
  let data = f.data;
  if (f.enc) {
    const r = await ask('Passphrase for this file', [{ key: 'p', type: 'password', label: 'Passphrase' }], 'Decrypt');
    if (!r) return;
    try { data = await decryptFile(f, r.p); } catch (e) { throw new Error('Wrong passphrase or damaged file'); }
  }
  data = data || {};
  let mode = 'merge';
  const plan = await mergePayload(data, { mode: 'merge', dry: true });
  if (plan.overlap.length) {  // the file touches accounts that exist here: merge or replace?
    mode = await chooseImportMode(plan, await mergePayload(data, { mode: 'replace', dry: true }), name);
    if (!mode) return;
  }
  const res = await mergePayload(data, { mode });
  toast((mode === 'replace' ? 'Full import: ' : 'Merged: ') + res.na + ' new account(s), ' + res.nc + ' new contact(s), ' + res.nm + ' new message(s)' + (res.upd ? ', ' + res.upd + ' update(s)' : '')
    + (mode === 'replace' && (res.lostC || res.lostM) ? '; removed ' + res.lostC + ' contact(s) and ' + res.lostM + ' message(s) that were not in the file' : '') + '.');
}
$('btnImport').onclick = $('dropAcct').onclick = () => { if ($('msgr').hidden) return; $('importIn').click(); };
$('dropAcct').onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); $('importIn').click(); } };
$('importIn').onchange = e => { const fl = Array.from(e.target.files); e.target.value = ''; if (fl.length) importFiles(fl); };
async function importFiles(files) {
  for (const f of files) {
    try {
      if (f.size > 200 * 1024 * 1024) throw new Error('File too large');
      await importText(await f.text(), f.name);
    } catch (e) { toast('Import failed: ' + (e.message || e), 'error'); }
  }
}

/* ---------- drag and drop: left side imports, middle sends files ---------- */
const hasFiles = e => e.dataTransfer && Array.from(e.dataTransfer.types || []).includes('Files');
let dragZone = null;
function zoneOf(e) { const t = e.target && e.target.closest ? e.target : null; return t && t.closest('.col.left') ? 'left' : t && t.closest('.col.mid') ? 'mid' : null; }
window.addEventListener('dragover', e => {
  if ($('msgr').hidden) return;
  e.preventDefault();
  const z = zoneOf(e);
  if (z !== dragZone) {
    dragZone = z;
    $('dropAcct').classList.toggle('over', z === 'left');
    $('dropveil').hidden = !(z === 'mid' && hasFiles(e) && curContact());
    $('dropveil').textContent = 'Drop to send to ' + (curContact() ? curContact().name : '');
  }
});
window.addEventListener('dragleave', e => { if (!e.relatedTarget) { dragZone = null; $('dropveil').hidden = true; $('dropAcct').classList.remove('over'); } });
window.addEventListener('drop', async e => {
  if ($('msgr').hidden) return;
  e.preventDefault();
  const z = zoneOf(e);
  dragZone = null; $('dropveil').hidden = true; $('dropAcct').classList.remove('over');
  const dt = e.dataTransfer;
  if (!dt) return;
  if (z === 'left') {
    if (dt.files && dt.files.length) await importFiles(Array.from(dt.files));
    else { const t = dt.getData('text'); if (t) { try { await importText(t); } catch (x) { toast('Import failed: ' + (x.message || x), 'error'); } } }
  } else if (z === 'mid' && dt.files && dt.files.length) {
    const files = [];
    for (const it of Array.from(dt.items || [])) {
      const en = it.webkitGetAsEntry && it.webkitGetAsEntry();
      if (en && en.isDirectory) { toast('Folders are not supported; drop individual files.', 'warn'); continue; }
      const f = it.getAsFile && it.getAsFile(); if (f) files.push(f);
    }
    if (files.length) sendFiles(files);
  }
});

/* ---------- settings ---------- */
$('btnSet').onclick = () => {
  modal('Settings', (body, close) => {
    const s = D.settings;
    const grp = t => body.append(el('div', 'grp', t));
    const field = (label, help, input) => { body.append(el('label', null, label)); body.append(input); if (help) body.append(el('p', 'help', help)); return input; };
    const check = (label, help, key, fn) => {
      const row = el('label', 'row2'), c = el('input'); c.type = 'checkbox'; c.checked = !!s[key];
      row.append(c, document.createTextNode(label)); body.append(row); if (help) body.append(el('p', 'help', help));
      c.onchange = async () => { s[key] = c.checked; if (fn) await fn(c); saveSettings(); applySettings(); };
    };
    grp('Appearance');
    const th = el('select'); for (const [v, t] of [['dark', 'Dark'], ['light', 'Light'], ['system', 'Follow system']]) { const o = el('option', null, t); o.value = v; th.append(o); } th.value = s.theme;
    th.onchange = () => { s.theme = th.value; saveSettings(); applySettings(); };
    field('Theme', 'Colour scheme of the whole app.', th);
    const fs = el('input'); fs.type = 'number'; fs.min = 11; fs.max = 22; fs.value = s.font;
    fs.onchange = () => { s.font = Math.max(11, Math.min(22, +fs.value || 14)); saveSettings(); applySettings(); };
    field('Text size (px)', 'Base font size, 11 to 22.', fs);
    grp('Security');
    const al = el('input'); al.type = 'number'; al.min = 0; al.max = 600; al.value = s.autoLock;
    al.onchange = () => { s.autoLock = Math.max(0, Math.min(600, +al.value || 0)); saveSettings(); armIdle(); };
    field('Auto-lock after (minutes of inactivity, 0 = never)', 'Locking wipes decrypted data and keys from memory and asks for the passphrase again. Connections are closed while locked.', al);
    const row = el('div', 'acts');
    const pb = el('button', null, 'Change passphrase'), lb = el('button', null, 'Lock now');
    pb.onclick = async () => {
      const r = await ask('Change passphrase', [
        { key: 'a', type: 'password', label: 'New passphrase', check: v => v.length >= 8 ? '' : 'Use at least 8 characters' },
        { key: 'b', type: 'password', label: 'Repeat', check: (v, o) => v === o.a ? '' : 'The two differ' }], 'Re-encrypt everything');
      if (!r) return;
      try { await rekey(r.a); toast('Passphrase changed. All local data was re-encrypted.'); } catch (e) { toast('Failed: ' + e.message, 'error'); }
    };
    lb.onclick = () => lockNow();
    row.append(pb, lb); body.append(row);
    const rem = el('label', 'row2'), rc = el('input'); rc.type = 'checkbox'; rem.append(rc, document.createTextNode('Stay unlocked on this device (do not ask for the passphrase after restarting the browser)'));
    Vault.isRemembered().then(v => { rc.checked = v; });
    rc.onchange = async () => { try { await Vault.remember(rc.checked); toast(rc.checked ? 'This browser will open your data without the passphrase.' : 'The passphrase is required again after a restart.'); } catch (e) { rc.checked = !rc.checked; toast('Could not change this: ' + e.message, 'error'); } };
    body.append(rem, el('p', 'help', 'The passphrase itself is never stored. The browser keeps the derived (unreadable) keys, so anyone who can use this browser profile can open your messages and keys. Leave it off on shared computers. "Lock now" and auto-lock still ask for the passphrase once, until the browser is restarted.'));
    grp('Notifications and ringing');
    check('Desktop notifications for new messages', 'Shown by this browser while the app is open in the background. Needs your permission.', 'notify', async c => {
      if (c.checked && 'Notification' in window && Notification.permission !== 'granted') {
        const p = await Notification.requestPermission();
        if (p !== 'granted') { c.checked = false; s.notify = false; toast('Notification permission was not granted.', 'warn'); } else pushSetup();
      } else if (c.checked && !('Notification' in window)) { c.checked = false; s.notify = false; toast('This browser does not support notifications.', 'warn'); }
    });
    check('Ring loudly when a contact starts a meeting', 'Plays a ringtone and shows a notification until you join or dismiss. Browsers only allow sound after you have clicked or typed in the page once.', 'ring');
    const rv = el('input'); rv.type = 'range'; rv.min = 0; rv.max = 100; rv.value = s.ringVol;
    rv.onchange = () => { s.ringVol = +rv.value; saveSettings(); };
    field('Ring volume', 'Relative to your device volume.', rv);
    const tr = el('button', null, 'Test ring'); tr.onclick = () => { Ring.start(3); };
    body.append(tr);
    check('Play a short sound when a message arrives', 'A very short chime. Browsers only allow sound after you have clicked or typed in the page once.', 'sound');
    check('Wake me when the app is closed (push)', ICE.vapid ? 'The server sends a content-free nudge to this device so you get a notification even with the app closed. The server remembers your push address only in memory. On iPhone/iPad it works only for the app added to the Home Screen (Share > Add to Home Screen), iOS 16.4 or newer.' : 'This server has push switched off.', 'push', async c => { if (c.checked) { s.push = true; pushSetup(); } else pushOff(); });
    check('Accept message requests from people who added me', 'Someone whose contact code you have, or who has yours, can start a chat even if you have not added them. They appear as a "request" and cannot reach you again once blocked. Turn off to ignore everyone who is not in your contacts.', 'requests');
    if ((s.blocked || []).length) { const bk = el('button', null, 'Clear block list (' + s.blocked.length + ')'); bk.onclick = () => { s.blocked = []; saveSettings(); bk.remove(); toast('Block list cleared'); }; body.append(bk); }
    const ps = el('p', 'help', 'Background notifications (app closed): checking...'); body.append(ps);
    pushStatus().then(t => { ps.textContent = 'Notifications when the app is closed: ' + t; });
    const tp = el('button', null, 'Send a test push'); body.append(tp);
    tp.onclick = () => { wsSend({ type: 'push-test' }); toast('Test push requested...'); clearTimeout(M.ptTimer); M.ptTimer = setTimeout(() => toast('No answer from the server yet.', 'warn'), 10000); };
    check('Remind me while messages stay unread', 'Repeats a short sound (and the notification, when this page is in the background) until you open the unread chat. The tab icon shows the unread badge meanwhile.', 'repeat');
    const rs = el('input'); rs.type = 'number'; rs.min = 1; rs.max = 600; rs.step = 1; rs.value = s.repeatSec;
    rs.onchange = () => { s.repeatSec = Math.max(1, Math.min(600, Math.round(+rs.value) || 120)); rs.value = s.repeatSec; saveSettings(); applySettings(); };
    field('Reminder interval (seconds, 1 to 600 = 10 minutes)', 'Default 120 (2 minutes). Browsers slow timers of background tabs, so very short intervals may fire a little late there.', rs);
    check('Show message text in notifications', 'Off by default: the notification only says "New message", so shoulder-surfers and notification logs learn nothing.', 'preview');
    grp('Offline delivery');
    check('Use the server\'s offline queue when a contact is offline', ICE.queue > 0 ? 'This server keeps up to ' + ICE.queue + ' encrypted messages per sender and recipient pair until the recipient comes online. Turn off to send directly only: messages then wait on this device until both of you are online. You can override this per contact.' : 'This server has its offline queue switched off, so messages always wait on this device until both of you are online.', 'queue');
    grp('Connection');
    check('Hide my IP address: use the relay only', ICE.relay ? 'Forces all traffic through the server\'s TURN relay so contacts never see your IP. Slower. Applies to new connections.' : 'This server has no TURN relay configured, so this option would prevent any connection. Ask the operator to set one up.', 'relayOnly');
    body.append(el('p', 'help', 'STUN/TURN servers offered by this server: ' + (ICE.servers.map(x => [].concat(x.urls).join(', ')).join(' | ') || 'none')));
    grp('Other sessions and Sync-up');
    check('Warn me when this account is open somewhere else', 'Shows an alert (and a notification when this page is in the background) when another browser or device connects with this account. Mark a device "This is me" to stop the alerts for it. If you did not open it, the account key may have been copied.', 'sessAlert', () => renderSessUi());
    check('Tell my other sessions about this device', 'Browser, OS, screen, time zone, whether the page is in use and how many contacts and messages it holds. Off: they only see what the server sees (network address and browser string). It does not hide anything from the server, and a modified client is free to ignore it.', 'sessShare', () => sendSessInfo());
    const sp = el('select'); for (const [v, t] of [['ask', 'Ask me each time (default)'], ['auto', 'Accept automatically'], ['deny', 'Always decline']]) { const o = el('option', null, t); o.value = v; sp.append(o); } sp.value = s.syncPolicy;
    sp.onchange = () => { s.syncPolicy = sp.value; saveSettings(); };
    field('When another session of mine asks to sync up', 'Sync-up copies this session\'s contacts and message history to the other session (and brings theirs here). It needs your key, which every session has, so the only thing protecting your history from a stolen key is this setting. Keep it on "Ask" unless you really want unattended syncing.', sp);
    const ip = el('select'); for (const [v, t] of [['merge', 'Merge (add what is missing)'], ['replace', 'Full import (replace)']]) { const o = el('option', null, t); o.value = v; ip.append(o); } ip.value = s.importMode;
    ip.onchange = () => { s.importMode = ip.value; saveSettings(); };
    field('Preselected choice when importing into an existing account', 'You are always asked before a file touches an account that already exists here. Merge never deletes anything; a full import makes the account exactly like the file.', ip);
    body.append(el('p', 'help', 'This server: ' + (ICE.maxSessions > 1 ? 'up to ' + ICE.maxSessions + ' sessions per account, the ' + ICE.mainSession + ' one handles messages' : 'one session per account (a newer one replaces the older one)') + '; Sync-up ' + (ICE.sync ? 'on' : 'off') + '; addresses ' + (ICE.sessionIp ? 'shown to your own sessions' : 'hidden') + '.'));
    const trn = (s.trustedDevs || []).length; if (trn) { const tb = el('button', null, 'Forget the ' + trn + ' device(s) I marked as mine'); tb.onclick = () => { s.trustedDevs = []; saveSettings(); renderSessUi(); tb.remove(); toast('Cleared'); }; body.append(tb); }
    const ss = el('button', null, 'Show sessions of this account'); ss.onclick = () => { close(); showSessions(); }; body.append(ss);
    grp('Diagnostics');
    check('Log message delivery details to the browser console', 'Follows each message through connection, signalling, direct channel, server queue and delivery, on this device. No message text or keys are logged. Open the console with F12.', 'log');
    const lr = el('div', 'acts'), lc = el('button', null, 'Copy log'), lv = el('button', null, 'View log');
    lc.onclick = () => copyText(Log.text(), 'Log copied (' + Log.buf.length + ' lines)');
    lv.onclick = () => modal('Delivery log', b => { const t = el('textarea'); t.value = Log.text(); t.readOnly = true; t.style.height = '55vh'; t.style.fontFamily = 'monospace'; t.style.fontSize = '11px'; b.append(t); t.scrollTop = t.scrollHeight; });
    const ld = el('button', null, 'Save diagnostics file'); ld.onclick = () => saveDiag(); lr.append(lc, lv, ld); body.append(lr);
    const sh = el('p', 'help', 'Storage: checking...'); body.append(sh);
    storageHealth().then(h => { sh.textContent = 'Storage: ' + (h.persisted ? 'kept by the browser (persistent)' : 'NOT guaranteed by the browser') + ' · used ' + h.usedKB + ' KB of ' + h.quotaMB + ' MB' + (h.smallQuota ? ' · small quota: private window?' : '') + ' · ' + h.origin; });
    grp('Data');
    const dr = el('div', 'acts');
    const ex = el('button', null, 'Export everything'), im = el('button', null, 'Import file'), er = el('button', 'danger', 'Erase all local data');
    const pick = el('input'); pick.type = 'file'; pick.multiple = true; pick.hidden = true; body.append(pick);
    ex.onclick = () => { close(); exportAll(); };
    im.onclick = () => pick.click();
    pick.onchange = () => { const fl = Array.from(pick.files); close(); importFiles(fl); };
    er.onclick = async () => { if (await confirmBox('Erase everything?', 'Deletes all accounts (including private keys), contacts and history from this browser.', 'Erase')) { await Vault.wipe(); location.reload(); } };
    dr.append(ex, im, er); body.append(dr);
    body.append(el('p', 'help', 'Transferred files are never stored. Export covers keys, contacts, history and settings, optionally encrypted with a passphrase.'));
  });
};
$('btnLock').onclick = () => lockNow();

/* ---------- boot (messenger) ---------- */
async function msgrBoot() {
  const fromLink = (() => { const m = /[#&]add=([^&]+)/.exec(location.hash); if (!m) return null; try { const c = decodeURIComponent(m[1]).slice(0, 700); history.replaceState(null, '', location.pathname); return c; } catch (e) { return null; } })();
  if (fromLink) ADD_PENDING = fromLink;
  if (!(await acquireSession())) {
    lockScreen('blocked');
    if (fromLink && addChan) { addChan.postMessage({ add: fromLink }); ADD_PENDING = null; $('lockText').textContent = 'The contact was sent to the Private Messenger window that is already open: answer the question there. You can close this tab.'; }
    return;
  }
  await diagBoot();
  await Vault.open();
  diagStats(); clearInterval(Diag.timer); Diag.timer = setInterval(diagStats, 30000);
  const set = await Vault.isSetUp();
  let locked = false;
  try { locked = !!sessionStorage.getItem('pm-locked'); } catch (e) { /* ignore */ }
  if (set && !locked && await Vault.tryRemembered()) { await afterUnlock(); return; }
  let had = false;
  try { had = !set && !!localStorage.getItem('pm-vault'); } catch (e) { /* ignore */ }
  lockScreen(set ? 'unlock' : 'setup');
  if (had) {
    Log.err('storage', 'this browser held a vault before, but it is GONE: the browser deleted the site data', await storageHealth());
    $('lockText').textContent = 'The data saved here earlier is gone: this browser deleted it (a private or guest window, "clear site data on exit", a cleaner extension, or "Clear browsing data"). Import your backup after creating a new vault, and see Settings > Diagnostics. ' + $('lockText').textContent;
  }
  if (set) { try { $('lockRemember').checked = await Vault.isRemembered(); } catch (e) { /* ignore */ } }
}

/* ====================================================================== meeting room (guest mode: nothing is stored) */
const R = { sinkId: '', micId: '', camId: '', host: '', id: '', name: '', ws: null, myId: null, links: new Map(), local: new Map(), cam: null, scr: null, fatal: false, leaving: false, retry: 0, lastScr: null, mine: {}, insBusy: false, insTimer: null };
function rToast(m, k) { toast(m, k); }
function rLog(who, text, cls) {
  const log = $('rlog'), d = el('div', 'msg' + (cls ? ' ' + cls : ''));
  if (cls !== 'sys') d.append(el('div', 'meta', who + ' · ' + fmtDT(Date.now())));
  d.append(document.createTextNode(text));
  if (cls === 'sys') d.style.whiteSpace = 'normal';
  log.append(d); log.scrollTop = log.scrollHeight;
}
function renderPeerbar() {
  const bar = $('peerbar'); bar.textContent = '';
  for (const l of R.links.values()) { const c = el('span', 'chip'); c.append(el('span', 'dot ' + l.state), document.createTextNode(l.name + ' · ' + l.state)); bar.append(c); }
  if (!R.links.size) bar.append(el('span', 'chip', 'Waiting for others to join...'));
}
function makeTile(label, o) {
  o = o || {};
  const root = el('div', 'tile' + (o.mirror ? ' mirror' : '')), video = el('video'), av = el('div', 'av'), cap = el('div', 'cap', label);
  video.autoplay = true; video.playsInline = true; video.muted = !!o.muted;
  root.append(video, av, cap);
  const t = { root, video, av, cap, audioOff: false, videoOff: false };
  t.setLabel = s => { cap.textContent = s; av.textContent = (s || '?').trim().charAt(0).toUpperCase(); };
  t.setLabel(label);
  t.apply = () => {
    const s = video.srcObject;
    if (!s) return;
    s.getAudioTracks().forEach(tr => { tr.enabled = !t.audioOff; });
    s.getVideoTracks().forEach(tr => { tr.enabled = !t.videoOff; });
    av.hidden = !!(!t.videoOff && s.getVideoTracks().some(tr => tr.readyState === 'live' && !tr.muted));
  };
  if (o.remote) {
    const ctl = el('div', 'tc'), bA = el('button', 'small', 'Mute audio'), bV = el('button', 'small', 'Hide video'), bF = el('button', 'small', 'Fullscreen');
    bA.onclick = () => { t.audioOff = !t.audioOff; bA.textContent = t.audioOff ? 'Unmute audio' : 'Mute audio'; t.apply(); };
    bV.onclick = () => { t.videoOff = !t.videoOff; bV.textContent = t.videoOff ? 'Show video' : 'Hide video'; t.apply(); };
    bF.onclick = () => { if (root.requestFullscreen) root.requestFullscreen().catch(() => {}); };
    ctl.append(bA, bV, bF);
    if (o.link) {
      const l = o.link, bVol = el('button', 'small', 'Volume'), pop = el('div', 'volpop'); pop.hidden = true;
      const slider = (label, init, max, set) => {
        const w = el('label', null, label), i = el('input'), v = el('span', 'dim', Math.round(init * 100) + '%');
        i.type = 'range'; i.min = 0; i.max = max; i.value = Math.round(init * 100);
        i.oninput = () => { set(i.value / 100); v.textContent = i.value + '%'; };
        w.append(i, v); return w;
      };
      pop.append(slider('Hear ' + l.name + ' (speaker volume for them)', l.inVol == null ? 1 : l.inVol, 100, v => RA.setIn(l, v)),
        slider('Send my voice to ' + l.name + ' (microphone volume for them)', l.outVol == null ? 1 : l.outVol, 150, v => RA.setOut(l, v)));
      bVol.onclick = () => { pop.hidden = !pop.hidden; };
      ctl.append(bVol); root.append(pop);
    }
    root.append(ctl);
  }
  if (R.sinkId && video.setSinkId) video.setSinkId(R.sinkId).catch(() => {});
  $('grid').append(root);
  return t;
}
/* Room audio. Incoming: each remote tile's <video>.volume = (that person's slider) x (speaker master).
   Outgoing: the microphone goes through a master gain (mic input volume) and then one gain node PER participant, each
   feeding its own track on that participant's connection, so you can turn your voice down for one person only. */
const RA = {
  ctx: null, micGain: null, src: null, micVol: 1, speaker: 1,
  ensure() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return false;
      this.ctx = new AC(); this.micGain = this.ctx.createGain(); this.micGain.gain.value = this.micVol;
    }
    if (this.ctx.state === 'suspended') this.ctx.resume();
    return true;
  },
  attachMic(track) {
    if (!this.ensure()) return;
    this.detachSrc();
    this.src = this.ctx.createMediaStreamSource(new MediaStream([track])); this.src.connect(this.micGain);
  },
  detachSrc() { if (this.src) { try { this.src.disconnect(); } catch (e) { /* ignore */ } this.src = null; } },
  outTrack(l) {  // the track we send to ONE participant
    if (!this.ctx) return null;
    if (!l.outNode) {
      const g = this.ctx.createGain(), d = this.ctx.createMediaStreamDestination();
      g.gain.value = l.outVol == null ? 1 : l.outVol; this.micGain.connect(g); g.connect(d); l.outNode = { g, d };
    }
    return l.outNode.d.stream.getAudioTracks()[0];
  },
  dropOut(l) { if (l.outNode) { try { l.outNode.g.disconnect(); this.micGain.disconnect(l.outNode.g); } catch (e) { /* ignore */ } l.outNode = null; } },
  setMicVol(v) { this.micVol = v; if (this.micGain) this.micGain.gain.value = v; },
  setOut(l, v) { l.outVol = v; if (l.outNode) l.outNode.g.gain.value = v; },
  setIn(l, v) { l.inVol = v; this.applyIn(l); },
  setSpeaker(v) { this.speaker = v; for (const l of R.links.values()) this.applyIn(l); },
  applyIn(l) { if (l.tiles) for (const t of l.tiles.values()) t.video.volume = Math.max(0, Math.min(1, (l.inVol == null ? 1 : l.inVol) * this.speaker)); }
};
const sendTrackFor = (l, key, track) => (key === 'mic' && RA.ctx ? (RA.outTrack(l) || track) : track);
let myTile = null, myScreenTile = null;
function refreshLocalTiles() {
  if (!myTile) myTile = makeTile('You', { muted: true, mirror: true });
  const cam = R.local.has('cam');
  myTile.video.srcObject = cam ? R.cam : null;
  myTile.av.hidden = cam;
  myTile.setLabel('You (' + R.name + ')');
  const sharing = R.local.has('screenV');
  if (sharing && !myScreenTile) { myScreenTile = makeTile('Your screen', { muted: true }); myScreenTile.root.classList.add('screen'); myScreenTile.video.srcObject = R.scr; myScreenTile.av.hidden = true; }
  else if (!sharing && myScreenTile) { myScreenTile.root.remove(); myScreenTile = null; }
}
function renderRemoteTiles(l) {
  l.tiles = l.tiles || new Map();
  for (const [sid, t] of l.tiles) { const s = l.streams.get(sid); if (!s || !s.getTracks().length) { t.root.remove(); l.tiles.delete(sid); } }
  for (const [sid, s] of l.streams) {
    if (!s.getTracks().length) continue;
    let t = l.tiles.get(sid);
    if (!t) { t = makeTile(l.name, { remote: true, link: l }); l.tiles.set(sid, t); RA.applyIn(l); }
    if (t.video.srcObject !== s) { t.video.srcObject = s; t.video.play().catch(() => {}); }
    const scr = sid === l.screenId;
    t.root.classList.toggle('screen', scr);
    t.setLabel(l.name + (scr ? ' (screen)' : ''));
    t.apply();
  }
}
const roomXferUi = { row: null, event: null };
roomXferUi.row = xferRowIn($('rxfers'));
function addRoomPeer(pid, initiator) {
  if (R.links.has(pid)) return R.links.get(pid);
  const link = new Link(pid, {
    initiator, polite: R.myId > pid, name: 'guest-' + pid.slice(0, 4), myName: () => R.name,
    extra: () => ({ screen: R.local.has('screenV') ? R.scr.id : null }),
    signal: d => { if (R.ws && R.ws.readyState === 1) R.ws.send(JSON.stringify({ type: 'signal', to: pid, data: d })); },
    onstate: l => { if (l.state === 'connected' && !l.announced) { l.announced = true; rLog('', l.name + ' connected (encrypted)', 'sys'); } renderPeerbar(); },
    ongiveup: l => rToast('Cannot reach ' + l.name + ' directly. A strict NAT or firewall is probably blocking peer-to-peer and this server has no TURN relay.', 'error'),
    onhello: (l, m) => { l.screenId = m.extra && typeof m.extra.screen === 'string' ? m.extra.screen : null; renderPeerbar(); renderRemoteTiles(l); },
    onctl: (m, l) => {
      if (m.t === 'chat' && typeof m.text === 'string') rLog(l.name, m.text.slice(0, 4000));
      else if (m.t === 'screen') { l.screenId = typeof m.id === 'string' ? m.id : null; renderRemoteTiles(l); }
    },
    ontrack: (e, l) => {
      const s = e.streams[0] || new MediaStream([e.track]);
      if (l.streams.get(s.id) !== s) { l.streams.set(s.id, s); s.onremovetrack = s.onaddtrack = () => renderRemoteTiles(l); }
      e.track.onmute = e.track.onunmute = e.track.onended = () => renderRemoteTiles(l);
      renderRemoteTiles(l);
    }
  });
  link.xf = new Xfer(link, roomXferUi);
  for (const [k, v] of R.local) link.addLocal(k, sendTrackFor(link, k, v.track), v.stream);
  R.links.set(pid, link); renderPeerbar();
  return link;
}
function removeRoomPeer(pid) {
  const l = R.links.get(pid);
  if (!l) return;
  l.xf.abortAll('Peer left');
  if (l.tiles) for (const t of l.tiles.values()) t.root.remove();
  RA.dropOut(l); l.close(); R.links.delete(pid);
  rLog('', l.name + ' left', 'sys'); renderPeerbar();
}
function roomConnect() {
  const ws = new WebSocket(wsUrl('/ws/room/' + R.id));
  R.ws = ws; $('rconn').textContent = 'connecting'; $('rconn').className = 'pill warn';
  ws.onmessage = e => {
    let m; try { m = JSON.parse(e.data); } catch (x) { return; }
    if (!m || typeof m !== 'object' || ws !== R.ws) return;
    if (m.type === 'welcome') { if (R.host) ws.send(JSON.stringify({ type: 'host', key: R.host })); R.myId = m.id; $('rconn').textContent = 'in meeting'; $('rconn').className = 'pill ok'; for (const p of m.peers) addRoomPeer(p, true); }
    else if (m.type === 'peer-joined') { addRoomPeer(m.id, false); rLog('', 'Someone joined', 'sys'); }
    else if (m.type === 'peer-left') removeRoomPeer(m.id);
    else if (m.type === 'host-ok') $('bEnd').hidden = false;
    else if (m.type === 'ended') { R.fatal = true; $('rconn').textContent = 'meeting ended'; $('rconn').className = 'pill bad'; toast('The host ended this meeting.', 'warn'); setTimeout(() => $('bLeave').onclick(), 2500); }
    else if (m.type === 'signal') {
      let l = R.links.get(m.from); const d = m.data || {};
      if (!l && d.description && d.description.type === 'offer') l = addRoomPeer(m.from, false);
      if (l) l.onSignal(d);
    } else if (m.type === 'error') {
      R.fatal = true; $('rconn').className = 'pill bad';
      $('rconn').textContent = m.reason === 'full' ? 'room full' : m.reason === 'not-found' ? 'meeting ended' : 'error';
      toast(m.reason === 'full' ? 'This meeting is full (max ' + ICE.maxPeers + ' people).' : m.reason === 'not-found' ? 'This meeting no longer exists. Ask the host for a new link.' : 'Server error: ' + m.reason, 'error');
    }
  };
  ws.onclose = () => {
    if (R.leaving || ws !== R.ws) return;
    for (const p of Array.from(R.links.keys())) removeRoomPeer(p);
    R.myId = null;
    if (R.fatal) return;
    $('rconn').textContent = 'signaling lost, retrying'; $('rconn').className = 'pill warn';
    setTimeout(roomConnect, Math.min(15000, 1000 * Math.pow(2, R.retry++)));
  };
  ws.onopen = () => { R.retry = 0; };
}
function afterRoomLocal() {
  $('bMic').classList.toggle('on', R.local.has('mic'));
  $('bCam').classList.toggle('on', R.local.has('cam'));
  $('bScr').classList.toggle('on', R.local.has('screenV'));
  refreshLocalTiles();
  const sid = R.local.has('screenV') ? R.scr.id : null;
  if (sid !== R.lastScr) { R.lastScr = sid; for (const l of R.links.values()) l.sendCtl({ t: 'screen', id: sid }); }
}
function startLocal(key, track, stream) {
  stream.addTrack(track); R.local.set(key, { track, stream });
  track.onended = () => { if (key.startsWith('screen')) { stopLocal('screenA'); stopLocal('screenV'); } else stopLocal(key); };
  if (key === 'mic') RA.attachMic(track);
  for (const l of R.links.values()) l.addLocal(key, sendTrackFor(l, key, track), stream);
  afterRoomLocal();
}
function stopLocal(key) {
  const v = R.local.get(key);
  if (!v) return;
  R.local.delete(key); v.track.onended = null; v.track.stop(); v.stream.removeTrack(v.track);
  for (const l of R.links.values()) l.removeLocal(key);
  if (key === 'mic') { RA.detachSrc(); for (const l of R.links.values()) RA.dropOut(l); }
  afterRoomLocal();
}
function mediaError(what, e) {
  const n = e && e.name;
  toast(n === 'NotAllowedError' || n === 'SecurityError' ? 'Permission denied for ' + what + '. Allow it via the lock icon in the address bar and try again.'
    : n === 'NotFoundError' || n === 'OverconstrainedError' ? 'No ' + what + ' found on this device.'
    : n === 'NotReadableError' || n === 'AbortError' ? 'The ' + what + ' is busy (used by another app?).'
    : 'Could not start ' + what + ': ' + ((e && e.message) || e), 'error');
}
const haveMedia = fn => { if (navigator.mediaDevices && navigator.mediaDevices[fn]) return true; toast('Media capture needs HTTPS and a modern browser.', 'error'); return false; };
$('bMic').onclick = async () => {
  if (R.local.has('mic')) return stopLocal('mic');
  if (!haveMedia('getUserMedia')) return;
  try { const s = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, ...(R.micId ? { deviceId: { exact: R.micId } } : {}) } }); startLocal('mic', s.getAudioTracks()[0], R.cam); } catch (e) { mediaError('microphone', e); }
};
$('bCam').onclick = async () => {
  if (R.local.has('cam')) return stopLocal('cam');
  if (!haveMedia('getUserMedia')) return;
  try { const s = await navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 1280 }, height: { ideal: 720 }, ...(R.camId ? { deviceId: { exact: R.camId } } : {}) } }); startLocal('cam', s.getVideoTracks()[0], R.cam); } catch (e) { mediaError('camera', e); }
};
$('bScr').onclick = async () => {
  if (R.local.has('screenV')) { stopLocal('screenA'); stopLocal('screenV'); return; }
  if (!haveMedia('getDisplayMedia')) return;
  try {
    const s = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true });
    s.getAudioTracks().forEach(t => startLocal('screenA', t, R.scr));
    startLocal('screenV', s.getVideoTracks()[0], R.scr);
  } catch (e) { if (e && e.name === 'NotAllowedError') toast('Screen sharing was cancelled or denied.', 'warn'); else mediaError('screen capture', e); }
};
/* ---------- audio / video device selection and master volumes ---------- */
async function switchDevice(kind, id) {  // swap the device of a running mic or camera without leaving the meeting
  if (kind === 'mic') {
    const old = R.local.get('mic'); if (!old) return;
    const s = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, deviceId: { exact: id } } });
    const t = s.getAudioTracks()[0];
    old.track.onended = null; old.track.stop(); old.stream.removeTrack(old.track); t.onended = () => stopLocal('mic');
    old.stream.addTrack(t); R.local.set('mic', { track: t, stream: old.stream }); RA.attachMic(t);  // per-person sender tracks stay: no renegotiation
  } else if (R.local.has('cam')) {
    const s = await navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 1280 }, height: { ideal: 720 }, deviceId: { exact: id } } });
    stopLocal('cam'); startLocal('cam', s.getVideoTracks()[0], R.cam);
  }
}
$('bAudio').onclick = () => {
  if (!navigator.mediaDevices || !navigator.mediaDevices.enumerateDevices) { toast('This browser cannot list audio devices here (needs HTTPS).', 'error'); return; }
  modal('Audio and video settings', body => {
    const box = el('div'); body.append(box);
    const slider = (label, help, max, init, set) => {
      const w = el('div'), i = el('input'), v = el('span', 'dim', Math.round(init * 100) + '%');
      i.type = 'range'; i.min = 0; i.max = max; i.value = Math.round(init * 100);
      i.oninput = () => { set(i.value / 100); v.textContent = i.value + '%'; };
      w.append(el('label', null, label), i, v, el('p', 'help', help)); return w;
    };
    const build = async () => {
      let list = [];
      try { list = await navigator.mediaDevices.enumerateDevices(); } catch (e) { /* denied */ }
      box.textContent = '';
      const pick = (label, kind, cur, onpick, note) => {
        const sel = el('select'), items = list.filter(d => d.kind === kind);
        const none = el('option', null, items.length ? 'System default' : 'None found'); none.value = ''; sel.append(none);
        items.forEach((d, n) => { const o = el('option', null, d.label || label + ' ' + (n + 1)); o.value = d.deviceId; sel.append(o); });
        sel.value = items.some(d => d.deviceId === cur) ? cur : '';
        sel.disabled = !items.length;
        sel.onchange = async () => { try { await onpick(sel.value); } catch (e) { mediaError(label.toLowerCase(), e); } };
        box.append(el('label', null, label), sel);
        if (note) box.append(el('p', 'help', note));
        if (items.length && !items[0].label) box.append(el('p', 'help', 'Names appear after you have allowed the microphone or camera once.'));
      };
      pick('Microphone', 'audioinput', R.micId, async id => { R.micId = id; if (R.local.has('mic') && id) await switchDevice('mic', id); else if (R.local.has('mic')) { stopLocal('mic'); $('bMic').click(); } });
      const canSink = !!(window.HTMLMediaElement && HTMLMediaElement.prototype.setSinkId);
      pick('Speakers / headphones', 'audiooutput', R.sinkId, async id => { R.sinkId = id; for (const v of document.querySelectorAll('#grid video')) if (v.setSinkId) await v.setSinkId(id); },
        canSink ? '' : 'This browser cannot choose the output device (Chrome, Edge and Opera can). It plays through the system default; change that in your operating system.');
      pick('Camera', 'videoinput', R.camId, async id => { R.camId = id; if (R.local.has('cam') && id) await switchDevice('cam', id); });
      box.append(slider('Microphone input volume', 'How loud your voice is before it is sent to anyone. Each person can also be set separately (Volume on their tile).', 200, RA.micVol, v => RA.setMicVol(v)),
        slider('Speaker output volume', 'Overall loudness of everyone you hear. Each person has their own slider on their tile (Volume).', 100, RA.speaker, v => RA.setSpeaker(v)));
    };
    RA.ensure();
    build();
    navigator.mediaDevices.ondevicechange = build;
  }, () => { navigator.mediaDevices.ondevicechange = null; });
};
$('bLink').onclick = () => copyText(location.origin + '/r/' + R.id, 'Meeting link copied. Anyone with it can join.');
$('bEnd').onclick = () => { if (confirm('End this meeting for everyone?')) { try { R.ws.send(JSON.stringify({ type: 'end' })); } catch (e) { /* ignore */ } } };
$('bLeave').onclick = () => {
  R.leaving = true;
  try { R.ws.close(); } catch (e) { /* ignore */ }
  for (const k of Array.from(R.local.keys())) stopLocal(k);
  for (const l of R.links.values()) l.close();
  window.close();
  setTimeout(() => { location.href = '/'; }, 150);
};
$('rform').onsubmit = e => {
  e.preventDefault();
  const text = $('rin').value.trim();
  if (!text) return;
  let n = 0;
  for (const l of R.links.values()) if (l.authed && l.sendCtl({ t: 'chat', text })) n++;
  if (!n) toast('Nobody is connected to receive this yet.', 'warn');
  rLog(R.name, text, 'out'); $('rin').value = '';
};
function roomSendFiles(files) {
  const ls = Array.from(R.links.values()).filter(l => l.xf.ready());
  if (!ls.length) { toast('Nobody is connected yet.', 'warn'); return; }
  for (const f of files) for (const l of ls) l.xf.offer(f);
}
$('rfile').onchange = e => { roomSendFiles(Array.from(e.target.files)); e.target.value = ''; };
window.addEventListener('dragenter', e => { if (!$('room').hidden && hasFiles(e)) { $('dropveil').textContent = 'Drop to send to everyone'; $('dropveil').hidden = false; } });
window.addEventListener('dragover', e => { if (!$('room').hidden && hasFiles(e)) e.preventDefault(); });
window.addEventListener('dragleave', e => { if (!$('room').hidden && !e.relatedTarget) $('dropveil').hidden = true; });
window.addEventListener('drop', e => {
  if ($('room').hidden || $('rapp').hidden) return;
  e.preventDefault(); $('dropveil').hidden = true;
  const files = [];
  for (const it of Array.from((e.dataTransfer && e.dataTransfer.items) || [])) {
    const en = it.webkitGetAsEntry && it.webkitGetAsEntry();
    if (en && en.isDirectory) { toast('Folders are not supported; drop individual files.', 'warn'); continue; }
    const f = it.getAsFile && it.getAsFile(); if (f) files.push(f);
  }
  if (files.length) roomSendFiles(files);
});
async function refreshRoomInspector() {
  if (R.insBusy) return;
  R.insBusy = true;
  try {
    const body = $('rinsbody'); body.textContent = '';
    const me = icard('You (' + R.name + ')'); renderKV(me.kv, deviceRows(deviceInfo())); body.append(me.root);
    let txt = rowsToText('Meeting telemetry ' + fmtDT(Date.now()), []) + rowsToText('You (' + R.name + ')', deviceRows(deviceInfo()).map(r => [r[0], r[1], null]));
    for (const l of R.links.values()) {
      const c = icard(l.name); let rows;
      try { rows = linkRows(l, await readLink(l)); rows.push(['Their device', null], ...deviceRows(l.device)); } catch (e) { rows = [['Closed', 'connection ended', null]]; }
      renderKV(c.kv, rows); body.append(c.root); txt += rowsToText(l.name, rows.map(r => [r[0], r[1], null]));
    }
    R.insText = txt;
  } finally { R.insBusy = false; }
}
function toggleRoomInspector(open) {
  const box = $('rinspect');
  box.hidden = open === undefined ? !box.hidden : !open;
  $('bIns').classList.toggle('on', !box.hidden);
  clearInterval(R.insTimer);
  if (!box.hidden) { refreshRoomInspector(); R.insTimer = setInterval(refreshRoomInspector, 1500); }
}
$('bIns').onclick = () => toggleRoomInspector();
$('rinsClose').onclick = () => toggleRoomInspector(false);
$('rinsCopy').onclick = () => copyText(R.insText || '', 'Telemetry copied to the clipboard');

function roomBoot(id) {
  R.id = id; R.cam = new MediaStream(); R.scr = new MediaStream();
  $('room').hidden = false;
  const nm = /[#&]n=([^&]*)/.exec(location.hash);
  if (nm) { try { $('rname').value = decodeURIComponent(nm[1]).slice(0, 24); } catch (e) { /* bad escape */ } }
  const hk = /[#&]h=([A-Za-z0-9_-]{16,64})/.exec(location.hash);
  if (hk) R.host = hk[1];
  history.replaceState(null, '', location.pathname);
  if (!window.RTCPeerConnection) $('rnote').textContent = 'This browser does not support WebRTC.';
  else if (!window.isSecureContext) $('rnote').textContent = 'This page is not served over HTTPS, so camera, microphone and screen sharing will be unavailable.';
  $('rjoinForm').onsubmit = async e => {
    e.preventDefault();
    if (!window.RTCPeerConnection) return;
    R.name = ($('rname').value.trim() || 'guest-' + hex(rnd(2))).slice(0, 24);
    await loadIce();
    $('rjoin').hidden = true; $('rapp').hidden = false;
    refreshLocalTiles(); renderPeerbar(); afterRoomLocal(); roomConnect();
  };
  setTimeout(() => $('rname').focus(), 30);
}

/* ====================================================================== boot */
(async function boot() {
  const m = /^\/r\/([A-Za-z0-9_-]{16,64})\/?$/.exec(location.pathname);
  if (m) { roomBoot(m[1]); }
  else if (!window.crypto || !crypto.subtle || !window.indexedDB) {
    $('lock').hidden = false; $('lockForm').hidden = true;
    $('lockText').textContent = 'This browser cannot encrypt local data here. Open the app over HTTPS (or on localhost) in a current browser.';
  } else await msgrBoot();
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('/sw.js').then(r => { SWI.ok = true; SWI.scope = r.scope; Log.i('sw', 'service worker registered', { scope: r.scope }); })
      .catch(e => { SWI.err = (e && e.name) + ': ' + (e && e.message); Log.err('sw', 'service worker NOT registered: ' + SWI.err + ' (self-signed/untrusted HTTPS certificate? then there is no push, no closed-app notifications, no offline shell)'); });
    navigator.serviceWorker.addEventListener('message', e => {
      const d = e.data || {};
      if (d.push) { Log.i('push', 'a push from the server arrived (the page is visible, so no notification was shown)'); toast('Push works: the server reached this device.'); }
      if (d.cid && M.acct && findContact(d.cid)) selectContact(d.cid);
    });
  } else Log.warn('sw', 'this browser has no service worker support');
})();
