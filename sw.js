// 수신록 — 오프라인에서도 앱 화면이 열리게 (2026-10-30)
// 네트워크를 먼저 쓰고(새 버전이 늘 바로 옴), 끊겼거나 2초 넘게 늦으면 이 기기에 둔 마지막 판을 먼저 보여 줌(2026-11-14).
// 같은 사이트의 GET 만 다룸 — 구글 서버(Apps Script)·노션 같은 바깥 요청은 건드리지 않음. 자료의 원본은 구글 드라이브.
const APPF = /\/app\.(js|css)$/;   // 2026-11-18 index.html 에서 꺼낸 앱 코드·화면 모양
const C = "seojae-gen-v1";   // 일반판: 공개판(seojae-open-v2)·개인용과 캐시 이름을 나눔
// 처음 설치할 때 앱 뼈대·이번 달과 다음 달 묵상 자료를 미리 받아 둠 — 처음 연 뒤 바로 인터넷이 끊겨도 열리게(2026-12-07 전문가 점검)
self.addEventListener("install", e => e.waitUntil((async () => {
  try {
    const c = await caches.open(C), L = ["index.html", "manifest.webmanifest", "icon.svg", "books-rec.json", "virtue-months.json", "plans.js"];
    const html = await (await fetch("index.html", { cache: "no-store" })).text();
    (html.match(/(?:app\.(?:js|css)|plans\.js)\?v=\w+/g) || []).forEach(x => L.push(x));
    const d = new Date(), ym = x => x.getFullYear() + "-" + String(x.getMonth() + 1).padStart(2, "0");
    L.push("med/" + ym(d) + ".json", "med/" + ym(new Date(d.getFullYear(), d.getMonth() + 1, 1)) + ".json");
    await Promise.all(L.map(u => c.add(u).catch(() => {})));
  } catch (_) {}
})().then(() => self.skipWaiting())));
self.addEventListener("activate", e => e.waitUntil(self.clients.claim()));
self.addEventListener("fetch", e => {
  const r = e.request, u = new URL(r.url);
  // 다른 앱에서 「공유 → 수신록」으로 보낸 책 파일(안드로이드): 이 기기 보관함에 잠깐 두고 이북 리더기로 엶 (2026-12-10)
  if (r.method === "POST" && u.origin === location.origin && u.pathname.endsWith("/share-ebook")) {
    e.respondWith((async () => {
      try {
        const F = (await r.formData()).getAll("file").filter(f => f && f.size), L = [];
        for (const f of F.slice(0, 20)) L.push({ name: f.name, type: f.type, blob: new Blob([await f.arrayBuffer()], { type: f.type }) });
        if (L.length) await new Promise((ok, no) => { const q = indexedDB.open("seojae-gen", 1); q.onupgradeneeded = () => q.result.createObjectStore("kv"); q.onerror = () => no(q.error); q.onsuccess = () => { const db = q.result, t = db.transaction("kv", "readwrite"); t.objectStore("kv").put(L, "share:ebook"); t.oncomplete = () => { db.close(); ok(); }; t.onerror = () => no(t.error); }; });
      } catch (_) {}
      return Response.redirect(new URL("./?go=ebook", self.registration.scope).href, 303);
    })());
    return;
  }
  if (r.method !== "GET" || u.origin !== location.origin) return;
  // 2026-11-14 빠르게 열기: 인터넷을 먼저 기다리되 2초가 넘으면 이 기기에 둔 판으로 먼저 열고, 받는 것은 뒤에서 마저 받아 다음에 씀
  // (version.json·manifest 는 늘 인터넷 — 새 판 알림과 새 아이콘이 늦지 않게)
  const net = fetch(r).then(res => {
    if (res.ok && !u.pathname.endsWith("version.json") && !/\/manual\/.*\.(pdf|epub)(\.enc)?$/.test(u.pathname)) { const cp = res.clone(); caches.open(C).then(c => c.put(r, cp).then(() => APPF.test(u.pathname) && u.search ? tidy(c) : 0)); }
    return res;
  });
  // loose = 인터넷이 끊겼을 때만: 앱 코드·모양은 판(?v=)이 달라도 기기에 둔 마지막 것으로 (2초 늦을 때는 같은 판만 — 화면과 코드가 엇갈리지 않게)
  const fromCache = loose => caches.match(r, { ignoreSearch: r.mode === "navigate" }).then(m => m || (r.mode === "navigate" ? caches.match("index.html", { ignoreSearch: true }) : loose && APPF.test(u.pathname) ? caches.match(r, { ignoreSearch: true }) : null));
  // 같은 이름의 옛 판(app.js?v=옛 지문)은 새 판을 둔 뒤 지움 — 배포마다 기기 저장이 쌓이지 않게
  const tidy = c => c.keys().then(ks => ks.forEach(k => { const ku = new URL(k.url); if (ku.pathname === u.pathname && ku.search !== u.search) c.delete(k); }));
  if (/(version\.json|manifest\.webmanifest)$/.test(u.pathname)) { e.respondWith(net.catch(() => fromCache())); return; }
  e.waitUntil(net.catch(() => {}));
  e.respondWith(new Promise(done => {
    let settled = false; const give = x => { if (!settled && x) { settled = true; done(x); } };
    const t = setTimeout(() => fromCache(false).then(m => m ? give(m) : null), 2000);
    net.then(res => { clearTimeout(t); give(res); }).catch(() => { clearTimeout(t); fromCache(true).then(m => give(m || Response.error())); });
  }));
});

// 하루 세 번 알림(2026-12-08) — 게시판 일꾼이 보낸 것을 띄우고, 누르면 그 글을 쓰는 곳으로(이미 열린 수신록이 있으면 그 창으로)
self.addEventListener("push", e => {
  let m = {}; try { m = e.data ? e.data.json() : {}; } catch (_) { m = { title: "수신록", body: e.data ? e.data.text() : "" }; }
  e.waitUntil(self.registration.showNotification(m.title || "수신록", { body: m.body || "", icon: "icon-192.png", badge: "badge-96.png", tag: "susin-" + (m.slot || "x"), renotify: true, data: { url: m.url || "./" } }));
});
self.addEventListener("notificationclick", e => {
  e.notification.close();
  const want = new URL((e.notification.data && e.notification.data.url) || "./", self.registration.scope);
  if (want.origin !== location.origin) return;
  e.waitUntil((async () => {
    const L = await clients.matchAll({ type: "window", includeUncontrolled: true });
    const w = L.find(c => new URL(c.url).origin === location.origin);
    if (w) { try { await w.focus(); return w.navigate ? w.navigate(want.href) : null; } catch (_) {} }
    return clients.openWindow(want.href);
  })());
});
