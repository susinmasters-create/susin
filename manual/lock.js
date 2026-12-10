/* 『모소의 시간』 자물쇠(2026-12-10) — 책 파일은 잠가서(AES) 올려 두고, 여는 열쇠는 게시판 서버가 대사범·정예원우에게만 줍니다.
   앱이 받은 열쇠를 이 기기(localStorage)에 두면 여기서 풀어 보여 줍니다. 이 파일에는 열쇠가 없습니다. */
(function () {
  var K = "seojae-gen.bookKey", here = (document.currentScript && document.currentScript.src || location.href).replace(/[^\/]*$/, "");
  function key() { try { var k = localStorage.getItem(K) || ""; return /^[0-9a-f]{64}$/.test(k) ? k : ""; } catch (_) { return ""; } }
  function hex(h) { var a = new Uint8Array(h.length / 2); for (var i = 0; i < a.length; i++) a[i] = parseInt(h.substr(i * 2, 2), 16); return a; }
  async function open(name) {
    var k = key(); if (!k) throw new Error("nokey");
    var r = await fetch(here + name + ".enc"); if (!r.ok) throw new Error("net");
    var b = new Uint8Array(await r.arrayBuffer()), c = await crypto.subtle.importKey("raw", hex(k), "AES-CBC", false, ["decrypt"]);
    return new Uint8Array(await crypto.subtle.decrypt({ name: "AES-CBC", iv: b.slice(0, 16) }, c, b.slice(16)));
  }
  async function save(kind) {
    var d = await open(kind === "pdf" ? "book.pdf" : "book.epub"), name = "모소의 시간." + kind, f = new File([d], name, { type: kind === "pdf" ? "application/pdf" : "application/epub+zip" });
    if (matchMedia("(pointer:coarse)").matches && navigator.canShare && navigator.canShare({ files: [f] })) { try { await navigator.share({ files: [f], title: name }); return; } catch (e) { if (e.name === "AbortError") return; } }
    var a = document.createElement("a"); a.href = URL.createObjectURL(f); a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(function () { URL.revokeObjectURL(a.href); }, 20000);
  }
  window.susinBook = { has: function () { return !!key(); }, open: open, save: save };
  document.addEventListener("click", function (e) {
    var a = e.target.closest && e.target.closest("[data-dl]"); if (!a) return; e.preventDefault(); if (a.dataset.busy) return; a.dataset.busy = 1; var t = a.textContent; a.textContent = "받는 중…";
    save(a.dataset.dl).catch(function () { alert("책 파일을 받지 못했어요. 인터넷을 살펴보고 다시 해 주세요."); }).finally(function () { a.textContent = t; delete a.dataset.busy; });
  });
})();
