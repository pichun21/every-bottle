// 瓶瓶有期：靜態網頁，加上
//   /ics      把提醒轉成手機認得的行事曆檔
//   /auth/*   Google 登入與續期（這裡不存任何人的資料；續期憑證加密後只放在使用者自己瀏覽器的 cookie）
// 需要兩個 Secret：GOOGLE_CLIENT_ID、GOOGLE_CLIENT_SECRET。沒設定時網頁不會顯示登入。

const SCOPE = 'https://www.googleapis.com/auth/drive.appdata openid email';
const DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive.appdata';
const SESSION = '__Secure-eb-session', STATE = '__Secure-eb-state';
const YEAR = 60 * 60 * 24 * 365;
const enc = new TextEncoder(), dec = new TextDecoder();

const b64 = (u8) => btoa(String.fromCharCode(...u8)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64 = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
const random = () => b64(crypto.getRandomValues(new Uint8Array(32)));

async function key(env) {
  const h = await crypto.subtle.digest('SHA-256', enc.encode('every-bottle-session-v1:' + env.GOOGLE_CLIENT_SECRET));
  return crypto.subtle.importKey('raw', h, 'AES-GCM', false, ['encrypt', 'decrypt']);
}
async function seal(env, obj) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await key(env), enc.encode(JSON.stringify(obj)));
  return b64(iv) + '.' + b64(new Uint8Array(ct));
}
async function open(env, s) {
  try {
    const [iv, ct] = String(s).split('.');
    return JSON.parse(dec.decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(iv) }, await key(env), unb64(ct))));
  } catch { return null; }
}
function cookie(request, name) {
  for (const p of (request.headers.get('cookie') || '').split(/;\s*/)) {
    const i = p.indexOf('=');
    if (p.slice(0, i) === name) return p.slice(i + 1);
  }
  return '';
}
const setCookie = (name, value, age) => `${name}=${value}; Path=/auth; Max-Age=${age}; HttpOnly; Secure; SameSite=Lax`;
const json = (obj, status = 200, cookies = []) => {
  const h = new Headers({ 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  cookies.forEach((c) => h.append('set-cookie', c));
  return new Response(JSON.stringify(obj), { status, headers: h });
};
const go = (to, cookies = []) => {
  const h = new Headers({ location: to, 'cache-control': 'no-store', 'referrer-policy': 'no-referrer' });
  cookies.forEach((c) => h.append('set-cookie', c));
  return new Response(null, { status: 302, headers: h });
};
const google = (env, params) => fetch('https://oauth2.googleapis.com/token', {
  method: 'POST',
  headers: { 'content-type': 'application/x-www-form-urlencoded' },
  body: new URLSearchParams({ client_id: env.GOOGLE_CLIENT_ID, client_secret: env.GOOGLE_CLIENT_SECRET, ...params }),
});

async function auth(request, env, url) {
  const ready = !!(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET);
  const back = url.origin + '/auth/callback';

  if (url.pathname === '/auth/ready') return json({ ready });
  if (!ready) return json({ error: 'not_ready' }, 503);

  if (url.pathname === '/auth/login' && request.method === 'GET') {
    const state = random(), verifier = random();
    const challenge = b64(new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(verifier))));
    const q = new URLSearchParams({
      client_id: env.GOOGLE_CLIENT_ID, redirect_uri: back, response_type: 'code', scope: SCOPE, state,
      access_type: 'offline', prompt: 'consent select_account', code_challenge: challenge, code_challenge_method: 'S256',
    });
    return go('https://accounts.google.com/o/oauth2/v2/auth?' + q, [setCookie(STATE, state + '.' + verifier, 600)]);
  }

  if (url.pathname === '/auth/callback' && request.method === 'GET') {
    const [state, verifier] = cookie(request, STATE).split('.');
    const done = (r, more = []) => go('/#login-' + r, [setCookie(STATE, '', 0), ...more]);
    if (!state || url.searchParams.get('state') !== state) return done('fail');
    if (url.searchParams.get('error')) return done(url.searchParams.get('error') === 'access_denied' ? 'denied' : 'fail');
    const r = await google(env, { grant_type: 'authorization_code', code: url.searchParams.get('code') || '', redirect_uri: back, code_verifier: verifier });
    if (!r.ok) return done('fail');
    const t = await r.json();
    if (!String(t.scope || '').split(' ').includes(DRIVE_SCOPE)) return done('scope');
    if (!t.refresh_token) return done('fail');
    let email = '';
    try { email = JSON.parse(dec.decode(unb64(t.id_token.split('.')[1]))).email || ''; } catch {}
    return done('ok', [setCookie(SESSION, await seal(env, { r: t.refresh_token, e: email }), YEAR)]);
  }

  // 以下只接受自己網頁發出的請求
  if (request.method !== 'POST' || request.headers.get('origin') !== url.origin) return json({ error: 'bad_request' }, 400);

  if (url.pathname === '/auth/token') {
    const s = await open(env, cookie(request, SESSION));
    if (!s?.r) return json({ error: 'signed_out' }, 401, [setCookie(SESSION, '', 0)]);
    const r = await google(env, { grant_type: 'refresh_token', refresh_token: s.r });
    if (!r.ok) {
      const e = await r.json().catch(() => ({}));
      if (e.error === 'invalid_grant') return json({ error: 'signed_out' }, 401, [setCookie(SESSION, '', 0)]);
      return json({ error: 'google' }, 502);
    }
    const t = await r.json();
    return json({ token: t.access_token, expires: t.expires_in || 3600, email: s.e }, 200, [setCookie(SESSION, await seal(env, { r: t.refresh_token || s.r, e: s.e }), YEAR)]);
  }
  if (url.pathname === '/auth/logout') return json({ ok: true }, 200, [setCookie(SESSION, '', 0)]);
  return json({ error: 'not_found' }, 404);
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname.startsWith('/auth/')) {
      try { return await auth(request, env, url); } catch { return json({ error: 'server' }, 500); }
    }
    if (url.pathname === '/ics') {
      if (request.method === 'POST') {
        const form = await request.formData();
        const ics = String(form.get('ics') || '');
        if (!ics.startsWith('BEGIN:VCALENDAR') || ics.length > 200000) return new Response('格式不正確', { status: 400 });
        return new Response(ics, {
          headers: {
            'content-type': 'text/calendar; charset=utf-8',
            'content-disposition': 'inline; filename="every-bottle.ics"',
            'cache-control': 'no-store',
          },
        });
      }
      // 讓網頁確認這個功能有沒有啟用
      return new Response('ok', { headers: { 'x-bn-ics': '1', 'cache-control': 'no-store' } });
    }
    return env.ASSETS.fetch(request);
  },
};
