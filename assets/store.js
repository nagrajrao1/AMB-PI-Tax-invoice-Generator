/*
 * Storage for saved invoices and clients.
 * - Hosted on claude.ai: kept in the artifact's online database, so the same
 *   data shows on every device you open it from.
 * - Opened as a local file: kept in this browser's localStorage.
 * The rest of the app reads the in-memory cache synchronously and calls
 * put/del to change it; onChange() fires whenever the data changes.
 */
window.AmbStore = (function () {
  "use strict";

  const K_RECS = "amb.history.v1";
  const K_CLIENTS = "amb.clients.v1";
  const lsGet = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
  const lsSet = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* ignore */ } };
  const clean = (o) => JSON.parse(JSON.stringify(o)); // drops undefined; db wants plain JSON
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  const slug = (s) =>
    String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 80) || "client-" + uid();

  let recs = [];
  let clients = [];
  let db = null;
  let mode = "local"; // "local" | "cloud"
  let status = "ready"; // "connecting" | "ready" | "offline"
  const listeners = [];
  const emit = () => listeners.forEach((f) => { try { f(); } catch (e) { console.error(e); } });
  const errorListeners = [];
  const fail = (msg) => errorListeners.forEach((f) => f(msg));

  function normalise() {
    recs.forEach((r, i) => {
      if (!r.id) r.id = uid() + i;
      if (!r.type) r.type = "tax";
      if (!r.createdAt) r.createdAt = Date.now() - i;
    });
    clients.forEach((c) => { if (!c.id) c.id = slug(c.name); });
  }

  function loadLocal() {
    recs = lsGet(K_RECS, []);
    clients = lsGet(K_CLIENTS, []);
    normalise();
  }
  const saveLocal = () => { lsSet(K_RECS, recs); lsSet(K_CLIENTS, clients); };

  async function connect() {
    const c = window.claude;
    if (!c || typeof c.use !== "function") return; // plain local file
    status = "connecting";
    emit();
    let d = null;
    try { d = await c.use("db"); } catch { d = null; }
    if (!d) { status = "offline"; emit(); return; }
    db = d;

    let gotR = false, gotC = false, migrated = false;
    const timer = setTimeout(() => {
      if (!(gotR && gotC)) { status = "offline"; emit(); fail("Couldn't reach your saved data. Check your connection; new saves will retry."); }
    }, 10000);
    const ready = () => {
      if (!(gotR && gotC)) return;
      clearTimeout(timer);
      if (mode !== "cloud") {
        mode = "cloud";
        // One-time move of anything saved in this browser before going online
        const localR = lsGet(K_RECS, []), localC = lsGet(K_CLIENTS, []);
        if (!migrated && !recs.length && !clients.length && (localR.length || localC.length)) {
          migrated = true;
          const tmpR = recs, tmpC = clients;
          recs = localR; clients = localC; normalise();
          const toR = recs, toC = clients;
          recs = tmpR; clients = tmpC;
          toR.forEach((r) => putRec(r));
          toC.forEach((x) => putClient(x));
        }
      }
      status = "ready";
      emit();
    };

    db.collection("invoices").onSnapshot(
      (snap) => { recs = snap.docs.map((x) => ({ ...x.data(), id: x.id })); gotR = true; ready(); },
      (e) => { clearTimeout(timer); status = "offline"; emit(); fail("Saved invoices couldn't load (" + (e && e.code) + ")."); }
    );
    db.collection("clients").onSnapshot(
      (snap) => { clients = snap.docs.map((x) => ({ ...x.data(), id: x.id })); gotC = true; ready(); },
      (e) => { clearTimeout(timer); status = "offline"; emit(); fail("Saved clients couldn't load (" + (e && e.code) + ")."); }
    );
  }

  function write(coll, id, data) {
    if (mode !== "cloud") { saveLocal(); return Promise.resolve(); }
    const ref = db.collection(coll).doc(id);
    return (data ? ref.set(clean(data)) : ref.delete()).catch((e) => {
      fail((data ? "Couldn't save" : "Couldn't delete") + " — " + ((e && e.message) || "please try again") + ".");
      throw e;
    });
  }

  function putRec(rec) {
    rec = clean(rec);
    if (!rec.id) rec.id = uid();
    const i = recs.findIndex((r) => r.id === rec.id);
    if (i >= 0) recs[i] = rec; else recs.unshift(rec);
    emit();
    return write("invoices", rec.id, rec).then(() => rec);
  }
  function delRec(id) {
    recs = recs.filter((r) => r.id !== id);
    emit();
    return write("invoices", id, null);
  }
  function putClient(cl) {
    cl = clean(cl);
    const existing = clients.find((c) => c.name.toLowerCase() === String(cl.name).toLowerCase());
    cl.id = existing ? existing.id : cl.id || slug(cl.name);
    cl.updatedAt = Date.now();
    clients = clients.filter((c) => c.id !== cl.id);
    clients.unshift(cl);
    emit();
    return write("clients", cl.id, cl).then(() => cl);
  }
  function delClient(id) {
    clients = clients.filter((c) => c.id !== id);
    emit();
    return write("clients", id, null);
  }

  loadLocal();
  connect();

  return {
    recs: () => recs.slice().sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0)).map((r) => clean(r)),
    clients: () => clients.slice().sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0)).map((c) => clean(c)),
    putRec, delRec, putClient, delClient, uid,
    onChange: (f) => listeners.push(f),
    onError: (f) => errorListeners.push(f),
    mode: () => mode,
    status: () => status,
  };
})();
