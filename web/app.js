// Phone Golf web client. No build step: plain ES modules.
//
// Paths: /r/<code> is an invite link, /link signs a browser in with a code
// from the app. /get sends a phone to its store. All other pages use hash
// routes: #/ (the round), #/settings, #/course/<id> (a past round), #/about
// (the homepage, for a player). A visitor with no player sees the homepage.
const $app = document.getElementById("app");
const $who = document.getElementById("who");
const KEY = "phonegolf.token";

// ---- helpers -------------------------------------------------------------

const store = {
  get() { try { return localStorage.getItem(KEY); } catch { return null; } },
  set(v) { try { v ? localStorage.setItem(KEY, v) : localStorage.removeItem(KEY); } catch {} },
};

function localDate(offsetDays = 0) {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

const esc = (s) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

function fmtToPar(n) {
  if (n === null || n === undefined) return '<span class="muted">–</span>';
  if (n === 0) return '<span class="even">E</span>';
  return n < 0 ? `<span class="under">${n}</span>` : `<span class="over">+${n}</span>`;
}

function fmtDate(d) {
  return new Date(d + "T12:00:00").toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" });
}

async function api(method, path, body) {
  const headers = { "x-local-date": localDate() };
  const token = store.get();
  if (token) headers.authorization = `Bearer ${token}`;
  if (body !== undefined) headers["content-type"] = "application/json";
  const res = await fetch(path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  if (res.status === 204) return null;
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error || `Request failed (${res.status})`);
    err.status = res.status;
    throw err;
  }
  return data;
}

function form(el, handler) {
  el.addEventListener("submit", async (e) => {
    e.preventDefault();
    const msg = el.querySelector(".msg");
    const btn = el.querySelector("button[type=submit]");
    if (msg) msg.textContent = "";
    btn && (btn.disabled = true);
    try {
      await handler(Object.fromEntries(new FormData(el)));
    } catch (err) {
      if (msg) { msg.className = "msg err"; msg.textContent = err.message; }
    } finally {
      btn && (btn.disabled = false);
    }
  });
}

/** Go to the round page. Also leaves /r/<code> and /link. */
function goHome() {
  if (location.pathname !== "/") location.href = "/#/";
  else if (location.hash !== "#/") location.hash = "#/";
  else route();
}

let me = null;
let catalog = null;

async function getCatalog() {
  catalog ??= (await api("GET", "/api/catalog")).courses;
  return catalog;
}

const parTotal = (pars) => pars.reduce((a, b) => a + b, 0);

/** The handicap is the normal day: the count on a normal day for the player. */
const handicapFor = (normalDay) => Math.max(0, Math.round(normalDay));

// The difficulty of a round: the percent of the handicap for par 3, 4 and 5.
// The server has the rules (api/src/scoring.ts). This copy is for the text and
// the sample card only.
const DIFFICULTY = {
  easy: { label: "Easy", pct: [90, 95, 100] },
  normal: { label: "Normal", pct: [80, 90, 100] },
  hard: { label: "Hard", pct: [60, 80, 100] },
};
const levelOf = (d) => DIFFICULTY[d] ?? DIFFICULTY.normal;
const sampleTarget = (handicap, par, d = "normal") =>
  Math.floor((handicap * (par >= 3 && par <= 5 ? levelOf(d).pct[par - 3] : 100) + 50) / 100);
// The same score for a hole as api/src/scoring.ts (holeScore). For the sample card only.
const sampleScore = (gross, target) => {
  if (gross === target) return 0;
  const big = Math.abs(gross - target) * 4 >= target;
  return gross < target ? (big ? -2 : -1) : big ? 2 : 1;
};
const legendHtml = () => `
      <div class="legend">
        <span><span class="mk eagle">6</span> eagle −2</span>
        <span><span class="mk birdie">8</span> birdie −1</span>
        <span><span class="mk bogey">10</span> bogey +1</span>
        <span><span class="mk double">12</span> double +2</span>
      </div>`;
const difficultyText = (d) => {
  const [p3, p4] = levelOf(d).pct;
  return `${levelOf(d).label}: a par 5 is your handicap, a par 4 is ${p4}% of it and a par 3 is ${p3}%.`;
};

/** What the player counts: Android counts unlocks, iPhone counts pickups. */
const metric = () => (me?.platform === "android" ? "unlocks" : "pickups");

// The round that the home page shows. A player plays one round at a time:
// the active course, else the next course, else the last course.
function featuredRound(groups) {
  const all = groups.flatMap((g) => g.courses.map((c) => ({ group: g, course: c })));
  const by = (status) => all.filter((x) => x.course.status === status).sort((a, b) => a.course.startDate.localeCompare(b.course.startDate));
  return by("active").pop() ?? by("upcoming")[0] ?? by("finished").pop();
}

const inviteUrl = (group) => `${location.origin}/r/${group.inviteCode}`;

// ---- course picker ----------------------------------------------------------

/**
 * The list of real courses and the normal day. The handicap is the normal day.
 * With `normalDay` null, the form has no normal day field (the player keeps
 * the handicap).
 */
function pickerHtml(courses, normalDay) {
  return `
    <fieldset class="picker">
      <legend>Course</legend>
      ${courses.map((c, i) => `
        <label class="pick">
          <input type="radio" name="layout" value="${esc(c.id)}" ${i === 0 ? "checked" : ""}>
          <span><b>${esc(c.name)}</b><small>${esc(c.detail)}</small></span>
          <span class="par">par ${parTotal(c.pars)}</span>
        </label>`).join("")}
    </fieldset>
    ${normalDay === null ? "" : `
    <div class="row" style="margin-top:12px">
      <div><label for="nd">Your handicap: your normal day (${metric()})</label>
        <input id="nd" name="normalDay" type="number" min="0" max="10000" required inputmode="numeric" value="${normalDay}"></div>
    </div>`}
    <div class="row" style="margin-top:12px">
      <div><label for="diff">Difficulty</label>
        <select id="diff" name="difficulty">${Object.entries(DIFFICULTY).map(([k, v]) =>
          `<option value="${k}" ${k === "normal" ? "selected" : ""}>${v.label}</option>`).join("")}</select></div>
    </div>
    <p class="muted fineprint" id="diff-text">${difficultyText("normal")}</p>`;
}

/** Shows the rule of the difficulty that the picker has. */
function wirePicker(el) {
  const sel = el.querySelector("#diff");
  sel?.addEventListener("change", () => { el.querySelector("#diff-text").textContent = difficultyText(sel.value); });
}

// ---- views: signed out -------------------------------------------------------

function codeForm(id) {
  return `
    <form class="card" id="${id}">
      <h2>Already play on your phone?</h2>
      <p class="muted">In the app, open Settings and tap <b>Use on your computer</b>. Type the code here.</p>
      <div class="row">
        <div><label for="${id}-code">Code from the app</label>
          <input id="${id}-code" name="code" required autocomplete="one-time-code" placeholder="ABCD-EFGH" style="text-transform:uppercase"></div>
        <div style="flex:0 0 auto"><button type="submit">Sign in</button></div>
      </div>
      <p class="msg"></p>
    </form>`;
}

function wireCodeForm(id, next) {
  form(document.getElementById(id), async ({ code }) => {
    const r = await api("POST", "/api/login", { code });
    store.set(r.token);
    // Only a path on this site: "next" comes from the address, and a
    // "javascript:" or "//other.site" value would run code or leave the site.
    if (next && /^\/(?![\/\\])/.test(next)) location.href = next;
    else goHome();
    await boot();
  });
}

// ---- homepage -------------------------------------------------------------

// The homepage explains the game. A visitor with no player sees it at "/".
// A player sees it at #/about. "Tee off" opens the store on a phone, and a QR
// code on a computer.

let apps = null;
async function getApps() {
  apps ??= await api("GET", "/api/apps").catch(() => ({ ios: null, android: null, fdroid: null, apk: null }));
  return apps;
}

const phoneOs = () => (/iPhone|iPad|iPod/i.test(navigator.userAgent) ? "ios" : /Android/i.test(navigator.userAgent) ? "android" : null);

function storeLinks(a) {
  const link = (url, name, sub) => url
    ? `<a class="store" href="${esc(url)}" rel="noopener"><small>${sub}</small><b>${name}</b></a>`
    : `<span class="store soon" aria-disabled="true"><small>Soon on</small><b>${name}</b></span>`;
  // Android with no Google Play: F-Droid, or the APK from this site.
  const other = [
    a.fdroid ? `<a href="${esc(a.fdroid)}" rel="noopener">F-Droid</a>` : "",
    a.apk ? `<a href="${esc(a.apk)}">the APK</a>` : "",
  ].filter(Boolean).join(" or ");
  return `<div class="stores">${link(a.ios, "App Store", "iPhone")}${link(a.android, "Google Play", "Android")}</div>` +
    (other ? `<p class="fineprint">Android with no Google Play: get ${other}.</p>` : "");
}

// A sample front nine at Rock Beach (the pebble layout), with the real pars. Handicap 76.
function sampleHtml(course) {
  const handicap = 80;
  const counts = [70, 80, 66, 74, 47, 79, 58, 69, 75];
  const holes = counts.map((gross, i) => {
    const par = course.pars[i];
    const target = sampleTarget(handicap, par);
    return { hole: i + 1, date: localDate(i - 9), par, handicap, target, gross, toPar: sampleScore(gross, target), metric: "pickups" };
  });
  const board = [{ playerId: "sample", name: "You", handicap, holes }];
  const today = localDate(1);
  const thru = holes.length;
  const totalToPar = holes.reduce((a, h) => a + h.toPar, 0);
  const plaque = (label, value, sub) => `<div><span class="lbl">${label}</span><div class="plq"><b>${value}</b><small>${sub}</small></div></div>`;
  return `
    <section class="strip" aria-label="Sample scoreboard">
      ${plaque("Hole", 10, `par ${course.pars[9]}`)}
      ${plaque("Target", sampleTarget(handicap, course.pars[9]), `par ${course.pars[9]} today`)}
      ${plaque("Round", fmtToPar(totalToPar), `thru ${thru}`)}
    </section>
    <section class="paper" aria-label="Sample scorecard">
      <div class="paper-head">
        <div><div class="paper-title">${esc(course.name)}</div><div class="paper-sub">A sample round · handicap ${handicap}</div></div>
        <div class="paper-badge">⛳ Scorecard</div>
      </div>
      <div class="half">${scorecardHalf("Out", 1, 9, holes, board, today, false)}</div>
      ${legendHtml()}
      <p class="fine">Handicap 80: the target is 80 on a par 5, 72 on a par 4 and 64 on a par 3.</p>
    </section>`;
}

function homeHtml(signedIn, sample) {
  return `
    <section class="hero">
      <p class="eyebrow">A golf game for your phone habit</p>
      <h1>Pick up your phone less.<br>Shoot under par.</h1>
      <p class="lead">Each day is one hole. Your score is the number of times that you pick up your phone.
        The lowest score wins, as in golf.</p>
      <div class="cta">
        <button type="button" class="tee" id="tee">⛳ Tee off</button>
        <a class="ghostlink" href="#how" data-scroll>How it works ↓</a>
      </div>
      <p class="fineprint hero-note">For iPhone and Android. Play alone, or send a link to your friends.</p>
    </section>

    <section class="block goal">
      <h2>Our goal</h2>
      <p>Most of us pick up our phones too often. A normal day can have 80 pickups or more.
        Many of them are a habit, not a need.</p>
      <p>A promise to yourself is easy to break. A game is easier to keep. Phone Golf gives each day a target and a scorecard.
        If you want, it also gives you friends on a leaderboard.</p>
      <p><b>The goal is not zero.</b> The goal is fewer pickups than your normal day, one hole at a time.</p>
    </section>

    <section class="block" id="how">
      <h2>How it works</h2>
      <ol class="steps">
        <li><b>Pick a course.</b> A round is 18 days on a golf course, for example Rock Beach or St Stephens.
          Each day is one hole, with the par of the real hole.</li>
        <li><b>Type your normal day.</b> This is the number of pickups on a normal day for you. It is your handicap.</li>
        <li><b>Play the hole.</b> A par 5 is your normal day. A shorter hole asks for less: a par 4 is 90% of it,
          and a par 3 is 80%. Each day asks you to do a bit better than normal. Stay below the target, and you are under par.
          For more of a challenge, set the round to Hard.</li>
        <li><b>Score the hole.</b> The scorecard shows the real count of each day. Under the target is a birdie (−1, a circle).
          Over is a bogey (+1, a square). 25% under is an eagle (−2), and 25% over is a double bogey (+2).
          The lowest total wins.</li>
      </ol>
    </section>

    ${sample ? `<section class="block sample">${sampleHtml(sample)}</section>` : ""}

    <section class="block grid2">
      <div>
        <h2>Play with friends</h2>
        <p>Tap <b>Invite</b> in the app and send the link. Your friends join your round, also after hole 1.
          The leaderboard shows the total to par of each player. A player with 10 pickups a day and a player with 80
          play on equal terms, because each hole scores from −2 to +2 against your own target.</p>
        <p class="muted">Golf uses the honor system, and Phone Golf does too. Each player keeps a true card.</p>
      </div>
      <div>
        <h2>On each device</h2>
        <ul class="plain">
          <li><b>Android.</b> The app counts your unlocks. You type nothing.</li>
          <li><b>iPhone.</b> iOS shows your pickups on the card. Apple does not let an app read Screen Time data.
            Thus, in a round with friends, you type each count to sign your card.</li>
          <li><b>Computer.</b> See the hole, the par and the target of today here. You do not pick up your phone to look.</li>
        </ul>
      </div>
    </section>

    <section class="block">
      <h2>Your data</h2>
      <p>The game uses one number for each day: your count. A solo round stays on your phone and needs no account.
        A round with friends puts the counts on the Phone Golf server, so that the leaderboard can show them.
        <a href="/privacy">Privacy policy</a>. <a href="/terms">Terms of use</a>.</p>
    </section>

    <section class="block finale">
      <h2>Ready for hole 1?</h2>
      <button type="button" class="tee" id="tee2">⛳ Tee off</button>
    </section>

    ${signedIn ? `<p class="center"><a href="/#/">← Back to your round</a></p>` : `
    <section class="block" id="play">
      ${codeForm("f-code")}
      <form class="card" id="f-new">
        <h2>No app? Play on the web</h2>
        <p class="muted">You type your count each day. The app counts for you.</p>
        <div class="row">
          <div><label for="name">Your name</label><input id="name" name="name" maxlength="40" required autocomplete="nickname"></div>
          <div style="flex:0 0 auto"><button type="submit" class="ghost">Start</button></div>
        </div>
        <p class="msg"></p>
      </form>
      <details class="fineprint"><summary>Sign in with a player key</summary>
        <form id="f-key" class="row" style="margin-top:8px">
          <div><label for="key">Player key</label><input id="key" name="key" required autocomplete="off"></div>
          <div style="flex:0 0 auto"><button type="submit" class="ghost">Sign in</button></div>
          <p class="msg"></p>
        </form>
      </details>
    </section>`}

    <footer class="foot">
      <a href="/privacy">Privacy</a>
      <a href="/terms">Terms</a>
      <a href="https://github.com/ds17f/phone-golf">Source code</a>
      <a href="https://github.com/ds17f/phone-golf/issues">Questions and problems</a>
    </footer>

    <dialog id="teeoff" class="teeoff" aria-labelledby="teeoff-h">
      <form method="dialog" class="x"><button aria-label="Close">✕</button></form>
      <h2 id="teeoff-h">Tee off on your phone</h2>
      <p class="muted">Scan the code with the camera of your phone. It opens the store for your phone.</p>
      <img class="qr" src="/get/qr.svg" width="220" height="220" alt="QR code: get the Phone Golf app">
      <div id="teeoff-stores"></div>
      ${signedIn ? "" : `<p class="fineprint"><a href="#play" id="teeoff-web">No phone with you? Play on the web.</a></p>`}
    </dialog>`;
}

async function viewHomepage(signedIn) {
  const [a, courses] = await Promise.all([getApps(), getCatalog().catch(() => [])]);
  const sample = courses.find((c) => c.id === "pebble") ?? courses.find((c) => c.pars.some((p) => p > 0));
  $app.innerHTML = homeHtml(signedIn, sample);
  document.getElementById("teeoff-stores").innerHTML = storeLinks(a);
  if (!a.ios && !a.android) {
    document.getElementById("teeoff-stores").insertAdjacentHTML("afterend",
      `<p class="fineprint muted">The apps are not in the stores yet. The code opens this page until they are.</p>`);
  }

  const dialog = document.getElementById("teeoff");
  const scrollTo = (id) => document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" });
  // On a phone, "Tee off" goes to the store. With no store link yet, it goes to web play.
  // On a computer, it shows the QR code.
  const teeOff = () => {
    const os = phoneOs();
    if (os && a[os]) location.href = a[os];
    else if (os && !signedIn) scrollTo("play");
    else dialog.showModal();
  };
  document.getElementById("tee").addEventListener("click", teeOff);
  document.getElementById("tee2").addEventListener("click", teeOff);
  // Close the dialog with a click on the backdrop.
  dialog.addEventListener("click", (e) => { if (e.target === dialog) dialog.close(); });
  $app.querySelectorAll("a[data-scroll]").forEach((l) =>
    l.addEventListener("click", (e) => { e.preventDefault(); scrollTo(l.getAttribute("href").slice(1)); }));
  document.getElementById("teeoff-web")?.addEventListener("click", (e) => { e.preventDefault(); dialog.close(); scrollTo("play"); });

  if (!signedIn) {
    wireCodeForm("f-code");
    form(document.getElementById("f-new"), async ({ name }) => {
      const r = await api("POST", "/api/players", { name, platform: "web" });
      store.set(r.token);
      await boot();
    });
    form(document.getElementById("f-key"), async ({ key }) => {
      store.set(key.trim());
      try { await api("GET", "/api/me"); } catch { store.set(null); throw new Error("That key does not match a player."); }
      await boot();
    });
  }
  // /get sends a computer here with #get: show the store links.
  if (location.hash === "#get") {
    if (phoneOs() && !signedIn) scrollTo("play");
    else dialog.showModal();
  }
}

function viewLanding() {
  $who.textContent = "";
  return viewHomepage(false);
}

// /link: a browser signs in with a code from the app.
function viewLink() {
  $app.innerHTML = `<h1>Use Phone Golf on this computer</h1>
    <p class="sub">See your hole, your target and the leaderboard here, with no pickup of your phone.</p>
    ${codeForm("f-code")}`;
  wireCodeForm("f-code", new URLSearchParams(location.search).get("next"));
  document.getElementById("f-code-code").focus();
}

// /r/<code>: the invite link.
async function viewInvite(code) {
  const [{ invite }, courses] = await Promise.all([api("GET", `/api/invites/${encodeURIComponent(code)}`), getCatalog()]);
  const c = invite.course;
  const pars = courses.find((x) => x.id === c?.layout)?.pars ?? Array(18).fill(0);
  const host = invite.host ?? "A friend";
  let inRound = false;
  if (me) {
    const { groups } = await api("GET", "/api/groups");
    inRound = groups.some((g) => g.inviteCode === invite.code);
  }
  const where = !c ? "" : c.status === "active" ? `Hole ${c.currentHole} of 18`
    : c.status === "upcoming" ? `Starts ${fmtDate(c.startDate)}` : "This round is finished";
  $app.innerHTML = `
    <section class="invite">
      <p class="eyebrow">You are invited</p>
      <h1>Join ${esc(host)}'s round</h1>
      ${c ? `<p class="course">${esc(c.name)} · par ${parTotal(pars)}</p><p class="muted">${where} · ${invite.players.length} player${invite.players.length === 1 ? "" : "s"}: ${invite.players.map(esc).join(", ")}</p>` : ""}
    </section>
    ${inRound ? `<section class="card"><h2>You are in this round</h2><button id="go">Go to the round</button></section>` : `
    <section class="card">
      <h2>Have the Phone Golf app?</h2>
      ${phoneOs() ? `<p class="muted">Join in the app. The app counts for you.</p>
        <p><a class="button" href="phonegolf://r/${esc(invite.code)}">Open in the app</a>
          <a class="button ghost" href="/get">Get the app</a></p>`
      : `<p class="muted">Open this link on your phone, or scan the code with the camera of the phone. The app opens and you join there. The app counts for you.</p>
        <img class="qr invite-qr" src="/r/${esc(invite.code)}/qr.svg" width="180" height="180" alt="QR code of this invite link">`}
    </section>
    <form class="card" id="f-join">
      <h2>${me ? "Join on the web" : "Or join on the web"}</h2>
      ${me ? `<p class="muted">You play as <b>${esc(me.name)}</b>.</p>` : `
        <label for="jn">Your name</label><input id="jn" name="name" maxlength="40" required autocomplete="nickname">`}
      <div class="row" style="margin-top:8px">
        <div><label for="nd">Your handicap: your normal day (${metric()})</label>
          <input id="nd" name="normalDay" type="number" min="0" max="10000" required inputmode="numeric" value="80"></div>
      </div>
      <p class="muted fineprint">${c ? difficultyText(c.difficulty) : ""} You can change your handicap later.</p>
      <button type="submit">Join the round</button>
      <p class="msg"></p>
    </form>
    ${me ? "" : `<p class="muted">Do you play in the app already? <a href="/link?next=${encodeURIComponent(location.pathname)}">Sign in with a code from the app</a>, then come back to this link.</p>`}`}`;

  document.getElementById("go")?.addEventListener("click", goHome);
  const f = document.getElementById("f-join");
  if (!f) return;
  form(f, async ({ name, normalDay }) => {
    if (!me) {
      const r = await api("POST", "/api/players", { name, platform: "web" });
      store.set(r.token);
      me = r.player;
    }
    await api("POST", "/api/groups/join", { code: invite.code, handicap: handicapFor(Number(normalDay)) });
    goHome();
  });
}

// ---- views: signed in ----------------------------------------------------------

async function viewNoRound(group) {
  const courses = await getCatalog();
  const hcp = group ? (await api("GET", `/api/groups/${group.id}/handicap`)).current : null;
  $app.innerHTML = `
    <h1>${group ? "Start the next round" : "Tee off"}</h1>
    <p class="sub">A round is 18 days on a real course. Hole 1 is today.
      ${group ? "Your friends from the last round are in it." : "Then send the link to your friends."}</p>
    <form class="card" id="f-round">
      ${pickerHtml(courses, group ? null : 80)}
      <button type="submit" style="margin-top:12px">Tee off</button>
      <p class="msg"></p>
    </form>
    ${group ? `<p class="muted">Your handicap stays ${hcp}. Change it in <a href="#/settings">Settings</a>.</p>` : ""}`;
  const f = document.getElementById("f-round");
  wirePicker(f);
  form(f, async ({ layout, normalDay, difficulty }) => {
    if (group) {
      await api("POST", `/api/groups/${group.id}/courses`, { layout, startDate: localDate(), difficulty });
    } else {
      await api("POST", "/api/rounds", { layout, startDate: localDate(), handicap: handicapFor(Number(normalDay)), difficulty });
    }
    await viewHome();
  });
}

/** One row of the sign table: the hole, the target, and a field for the count. */
function signRow(h, today) {
  const isToday = h.date === today;
  return `
    <form class="signrow" data-date="${h.date}">
      <span class="h"><b>Hole ${h.hole}</b><small>${isToday ? "today, so far" : fmtDate(h.date)} · par ${h.par}</small></span>
      <span class="t"><small>target</small><b>${h.target}</b></span>
      <input name="count" type="number" min="0" max="10000" inputmode="numeric" required
        value="${h.gross ?? ""}" placeholder="${metric()}" aria-label="${metric()} on hole ${h.hole}">
      <button type="submit" class="${isToday ? "ghost" : ""}">Sign</button>
      <span class="msg"></span>
    </form>`;
}

// The home page: today on the course, the sign table, the card and the board.
async function viewHome() {
  const { groups } = await api("GET", "/api/groups");
  const pick = featuredRound(groups);
  if (!pick) return viewNoRound(groups[0] ?? null);
  const today = localDate();
  const data = await api("GET", `/api/courses/${pick.course.id}/leaderboard`);
  const mine = data.leaderboard.find((p) => p.playerId === me.id);
  const holes = mine?.holes ?? [];
  const todayHole = holes.find((h) => h.date === today);
  const unsigned = holes.filter((h) => h.date < today && h.gross === null);
  const c = data.course;

  const headline = c.status === "active" && todayHole
    ? `<h1>Hole ${todayHole.hole} · par ${todayHole.par}</h1>
       <p class="sub">${esc(c.name)}. Make par today with <b>${todayHole.target}</b> ${metric()} or fewer.</p>`
    : c.status === "upcoming" ? `<h1>${esc(c.name)}</h1><p class="sub">Hole 1 is ${fmtDate(c.startDate)}.</p>`
    : `<h1>${esc(c.name)} · final</h1><p class="sub">The round is finished.</p>`;

  const signRows = [...unsigned, ...(todayHole ? [todayHole] : [])];
  // Friends join with a link. As in the apps, the round shows only the Invite
  // button at the top left. The link and the QR code are in a dialog.
  const invite = c.status === "finished" ? "" : `
    <p class="invite-bar"><button id="invite-open" class="small">＋ Invite</button></p>
    <dialog id="invite-d" class="teeoff invite-row" aria-labelledby="invite-h">
      <form method="dialog" class="x"><button aria-label="Close">✕</button></form>
      <h2 id="invite-h">Invite friends</h2>
      <p class="muted">Send this link, or let a friend scan the code with the camera of the phone.
        Your friends join this round, and the leaderboard shows all of you.</p>
      <img class="qr invite-qr" src="/r/${esc(pick.group.inviteCode)}/qr.svg" width="180" height="180" alt="QR code of the invite link">
      <div class="row"><div><input readonly id="invite" value="${esc(inviteUrl(pick.group))}" aria-label="Invite link"></div>
        <div style="flex:0 0 auto"><button id="copy" class="ghost">Copy link</button></div></div>
    </dialog>`;
  $app.innerHTML = `
    ${invite}
    ${headline}
    ${stripHtml(c, mine, today)}
    ${signRows.length ? `<section class="card sign">
      <h2>${unsigned.length ? `Sign your card · ${unsigned.length} hole${unsigned.length === 1 ? "" : "s"}` : "Today"}</h2>
      ${signRows.map((h) => signRow(h, today)).join("")}
      ${me.platform !== "android" ? `<p class="muted fineprint">On a Mac, System Settings › Screen Time shows the pickups of your iPhone. Pick the iPhone at the top.</p>` : ""}
    </section>` : ""}
    ${paperHtml(data, today)}
    ${data.leaderboard.length > 1 ? boardHtml(data, today) : ""}
    ${c.status === "finished" ? `<p><button id="next">Start the next round</button></p>` : ""}`;

  $app.querySelectorAll("form.signrow").forEach((f) =>
    form(f, async ({ count }) => {
      await api("PUT", `/api/scores/${f.dataset.date}`, { count: Number(count), metric: metric(), source: "manual" });
      await viewHome();
    }),
  );
  wirePar(pick.course.id, viewHome);
  const dialog = document.getElementById("invite-d");
  document.getElementById("invite-open")?.addEventListener("click", () => dialog.showModal());
  dialog?.addEventListener("click", (e) => { if (e.target === dialog) dialog.close(); });
  document.getElementById("copy")?.addEventListener("click", async (e) => {
    const input = document.getElementById("invite");
    input.select();
    try { await navigator.clipboard.writeText(input.value); } catch { document.execCommand("copy"); }
    e.target.textContent = "Copied";
  });
  document.getElementById("next")?.addEventListener("click", () => viewNoRound(pick.group));
}

// Tournament positions with ties: 1, T2, T2, 4. Players with no holes get no position.
function positions(board) {
  const out = [];
  board.forEach((p, i) => {
    if (!p.thru) return out.push("");
    const first = board.findIndex((q) => q.thru && q.totalToPar === p.totalToPar);
    const tied = board.filter((q) => q.thru && q.totalToPar === p.totalToPar).length > 1;
    out.push((tied ? "T" : "") + (first + 1));
  });
  return out;
}

// One scorecard cell: the literal count, circled when under target, boxed when over.
function scoreCell(h, today, mine) {
  const cls = ["sc"];
  if (h.date === today) cls.push("now");
  // A dash: a different player has no score for a finished hole.
  if (h.gross === null) return `<td class="${cls.join(" ")}">${!mine && h.date < today ? '<span class="muted">–</span>' : ""}</td>`;
  // toPar is the score of the hole: -2 eagle, -1 birdie, 0 par, +1 bogey, +2 double bogey.
  const mark = h.toPar < 0 ? (h.toPar <= -2 ? "eagle" : "birdie") : h.toPar > 0 ? (h.toPar >= 2 ? "double" : "bogey") : "par";
  const tip = `${fmtDate(h.date)}: ${h.gross} ${h.metric ?? ""}, handicap ${h.handicap}, par ${h.par} → ${h.toPar === 0 ? "E" : h.toPar > 0 ? "+" + h.toPar : h.toPar}`;
  return `<td class="${cls.join(" ")}" title="${esc(tip)}"><span class="mk ${mark}">${h.gross}</span></td>`;
}

function nine(holes, from, to) {
  return holes.filter((h) => h.hole >= from && h.hole <= to);
}

function sumGross(hs) {
  const played = hs.filter((h) => h.gross !== null);
  return played.length ? played.reduce((a, h) => a + h.gross, 0) : "";
}

function scorecardHalf(label, from, to, holes, board, today, mine) {
  const hs = nine(holes, from, to);
  const dow = (d) => new Date(d + "T12:00:00").toLocaleDateString(undefined, { weekday: "narrow" });
  return `
    <table class="scorecard">
      <thead>
        <tr class="r-hole"><th>Hole</th>${hs.map((h) => `<th class="${h.date === today ? "now" : ""}">${h.hole}</th>`).join("")}
          <th class="tot">${label}</th></tr>
        <tr class="r-day"><th>Day</th>${hs.map((h) => `<th title="${fmtDate(h.date)}">${dow(h.date)}</th>`).join("")}
          <th class="tot"></th></tr>
        <tr class="r-par"><th>Par</th>${hs.map((h) => `<th>${mine
          ? `<button class="parbtn" data-hole="${h.hole}" data-par="${h.par}" title="Change par for hole ${h.hole}">${h.par}</button>`
          : h.par}</th>`).join("")}
          <th class="tot">${hs.reduce((a, h) => a + h.par, 0)}</th></tr>
      </thead>
      <tbody>${board.map((p) => {
        const mineHs = nine(p.holes, from, to);
        return `<tr class="${p.playerId === me?.id ? "me" : ""}">
          <td class="pname"><span>${esc(p.name)}</span><small>hcp ${p.handicap}</small></td>
          ${mineHs.map((h) => scoreCell(h, today, p.playerId === me?.id)).join("")}
          <td class="tot">${sumGross(mineHs)}</td>
        </tr>`;
      }).join("")}</tbody>
    </table>`;
}

// The total to par of the finished days. Today is not over, so it is not in it. Null with no finished day.
function recordedToPar(p, today) {
  const done = p.holes.filter((x) => x.date < today && x.toPar !== null);
  return done.length ? done.reduce((a, x) => a + x.toPar, 0) : null;
}

// Out, In, Tot and the total to par for each player. The total to par leaves out today.
function totalsHtml(board, today) {
  return `
    <table class="scorecard totals">
      <thead><tr class="r-hole"><th></th><th class="tot">Out</th><th class="tot">In</th><th class="tot">Tot</th><th class="tot">±</th></tr></thead>
      <tbody>${board.map((p) => `<tr class="${p.playerId === me?.id ? "me" : ""}">
          <td class="pname"><span>${esc(p.name)}</span><small>hcp ${p.handicap}</small></td>
          <td>${sumGross(nine(p.holes, 1, 9))}</td><td>${sumGross(nine(p.holes, 10, 18))}</td>
          <td class="tot">${sumGross(p.holes)}</td><td class="tot">${((n) => (n === null ? "" : fmtToPar(n)))(recordedToPar(p, today))}</td>
        </tr>`).join("")}</tbody>
    </table>`;
}

// The paper scorecard: two nines and the totals. It fits the width of a phone.
function paperHtml({ course, holes, leaderboard }, today) {
  // Only a course with no real layout has pars that the creator can change.
  const mine = course.createdBy === me.id && !course.layout;
  return `
    <section class="paper" aria-label="Scorecard">
      <div class="paper-head">
        <div>
          <div class="paper-title">${esc(course.name)}</div>
          <div class="paper-sub">${fmtDate(course.startDate)} – ${fmtDate(course.endDate)}</div>
        </div>
        <div class="paper-badge">⛳ Scorecard</div>
      </div>
      <div class="half">${scorecardHalf("Out", 1, 9, holes, leaderboard, today, mine)}</div>
      <div class="half">${scorecardHalf("In", 10, 18, holes, leaderboard, today, mine)}</div>
      <div class="half">${totalsHtml(leaderboard, today)}</div>
      ${legendHtml()}
      <p class="fine">Numbers are literal unlocks or pickups. Under the target is a birdie, 25% under is an eagle. ${difficultyText(course.difficulty)}
        ${mine ? "You made this course: tap a par to change it." : ""}</p>
    </section>`;
}

function wirePar(courseId, rerender) {
  $app.querySelectorAll("button.parbtn").forEach((b) =>
    b.addEventListener("click", async () => {
      const v = prompt(`Par for hole ${b.dataset.hole}`, b.dataset.par);
      if (v === null || v.trim() === "" || Number.isNaN(Number(v))) return;
      await api("PATCH", `/api/courses/${courseId}/holes/${b.dataset.hole}`, { par: Math.round(Number(v)) });
      await rerender();
    }),
  );
}

// Three plaques on the green board: the hole, today (or the target), and the round to par.
function stripHtml(course, p, today) {
  const h = p?.holes.find((x) => x.date === today);
  const plaque = (label, value, sub) => `<div><span class="lbl">${label}</span><div class="plq"><b>${value}</b><small>${sub}</small></div></div>`;
  const hole = course.status === "active" ? plaque("Hole", course.currentHole, h ? `par ${h.par}` : "of 18")
    : course.status === "upcoming" ? plaque("Hole", "–", `starts ${fmtDate(course.startDate)}`) : plaque("Hole", "F", "final");
  const mid = !h ? plaque("Handicap", p ? p.handicap : "–", "a day")
    : h.gross !== null ? plaque("Today", `<span class="${h.toPar < 0 ? "under" : h.toPar === 0 ? "even" : "over"}">${h.gross}</span>`, `target ${h.target}`)
    : plaque("Target", h.target, "today");
  // Today is not over: the big number counts the finished days only.
  // The small line also shows the round score if the day ends now.
  let round;
  if (course.status === "finished") {
    round = plaque("Round", p?.thru ? fmtToPar(p.totalToPar) : "–", "final");
  } else {
    const done = (p?.holes ?? []).filter((x) => x.date < today && x.toPar !== null);
    const recorded = done.reduce((a, x) => a + x.toPar, 0);
    const now = h && h.toPar !== null ? ` · now ${fmtToPar(recorded + h.toPar)}` : "";
    round = plaque("Round", done.length ? fmtToPar(recorded) : "–", `thru ${done.length}${now}`);
  }
  return `<section class="strip" aria-label="Scoreboard">${hole}${mid}${round}</section>`;
}

// The green tournament board. Used on the course page and the group page.
function boardHtml({ course, leaderboard }, today) {
  const pos = positions(leaderboard);
  const thruLabel = (p) => {
    if (!p.thru) return "–";
    if (course.status === "finished" || p.holes[17].gross !== null) return "F";
    return p.thru;
  };
  return `
    <section class="board" aria-label="Leaderboard">
      <div class="board-head">
        <div class="board-title">Leaderboard</div>
        <div class="board-sub">${esc(course.name)} · ${course.status === "active" ? `Hole ${course.currentHole} of 18` : course.status === "upcoming" ? `Starts ${fmtDate(course.startDate)}` : "Final"}</div>
      </div>
      <table class="board-table">
        <thead><tr><th>Pos</th><th class="l">Player</th><th>To par</th><th>Today</th><th>Thru</th></tr></thead>
        <tbody>${leaderboard.map((p, i) => {
          const t = p.holes.find((h) => h.date === today);
          return `<tr class="${p.playerId === me.id ? "me" : ""}">
            <td class="pos">${pos[i]}</td>
            <td class="l plaque">${esc(p.name)}</td>
            <td class="big">${p.thru ? fmtToPar(p.totalToPar) : '<span class="muted">–</span>'}</td>
            <td>${t?.toPar != null ? fmtToPar(t.toPar) : "–"}</td>
            <td>${thruLabel(p)}</td>
          </tr>`;
        }).join("")}</tbody>
      </table>
    </section>
`;
}

async function viewCourse(id) {
  const data = await api("GET", `/api/courses/${id}/leaderboard`);
  const today = localDate();
  $app.innerHTML = `
    <p><a href="#/settings">← Settings</a></p>
    ${stripHtml(data.course, data.leaderboard.find((p) => p.playerId === me.id), today)}
    ${paperHtml(data, today)}
    ${data.leaderboard.length > 1 ? boardHtml(data, today) : ""}`;
  wirePar(id, () => viewCourse(id));
}

async function viewSettings() {
  const { groups } = await api("GET", "/api/groups");
  const pick = featuredRound(groups);
  const g = pick?.group;
  const hcp = g ? await api("GET", `/api/groups/${g.id}/handicap`) : null;
  const past = groups.flatMap((x) => x.courses).filter((c) => c.status === "finished" && c.id !== pick?.course.id)
    .sort((a, b) => b.startDate.localeCompare(a.startDate));
  $app.innerHTML = `
    <p><a href="#/">← Round</a></p>
    <h1>Settings</h1>
    ${hcp ? `<section class="card">
      <h2>Your handicap: ${hcp.current}</h2>
      ${hcp.suggestion ? `<p>Suggested: <strong>${hcp.suggestion.value}</strong> <span class="muted">— ${esc(hcp.suggestion.explanation)}</span></p>
        ${hcp.suggestion.value !== hcp.current ? `<button id="accept">Use ${hcp.suggestion.value}</button>` : `<p class="ok">Your handicap matches the suggestion.</p>`}`
        : `<p class="muted">Score ${hcp.suggestionNeedsDays} more day${hcp.suggestionNeedsDays === 1 ? "" : "s"} to get a suggested handicap.</p>`}
      <details><summary>Set a different number</summary>
        <form id="f-hcp" class="row">
          <div><label for="hv">Handicap</label><input id="hv" name="handicap" type="number" min="0" required value="${hcp.current}"></div>
          <div style="flex:0 0 auto"><button type="submit" class="ghost">Save</button></div>
          <p class="msg"></p>
        </form>
      </details>
      <p class="muted fineprint">Your handicap is your normal day. Lower it to make the game harder. A change starts tomorrow.</p>
    </section>` : ""}

    ${g ? `<section class="card">
      <h2>This round: ${esc(pick.course.name)}</h2>
      ${pick.course.status === "finished" ? "" : pick.course.createdBy === me.id ? `
      <form id="f-diff" class="row">
        <div><label for="diff">Difficulty</label>
          <select id="diff" name="difficulty">${Object.entries(DIFFICULTY).map(([k, v]) =>
            `<option value="${k}" ${k === pick.course.difficulty ? "selected" : ""}>${v.label}</option>`).join("")}</select></div>
        <div style="flex:0 0 auto"><button type="submit" class="ghost">Save</button></div>
        <p class="msg"></p>
      </form>
      <p class="muted fineprint" id="diff-text">${difficultyText(pick.course.difficulty)} A change starts tomorrow, for all players.</p>`
      : `<p class="muted fineprint">${difficultyText(pick.course.difficulty)} The player who started the round can change it.</p>`}
      <ul class="list">${g.members.map((m) => `<li><span>${esc(m.name)}${m.id === me.id ? " (you)" : ""}</span>
        <span class="muted">handicap ${m.handicap}</span></li>`).join("")}</ul>
      <p class="muted fineprint">Invite link: <a href="${esc(inviteUrl(g))}">${esc(inviteUrl(g))}</a></p>
      <button class="ghost small" id="leave">Leave this round</button>
    </section>` : ""}

    ${past.length ? `<section class="card"><h2>Past rounds</h2><ul class="list">${past.map((c) => `<li>
      <a href="#/course/${c.id}">${esc(c.name)}</a><span class="muted">${fmtDate(c.startDate)} – ${fmtDate(c.endDate)}</span></li>`).join("")}</ul></section>` : ""}

    <form class="card" id="f-name">
      <h2>Name</h2>
      <div class="row"><div><input name="name" value="${esc(me.name)}" maxlength="40" required aria-label="Name"></div>
      <div style="flex:0 0 auto"><button type="submit">Save</button></div></div><p class="msg"></p>
    </form>

    <section class="card">
      <h2>This browser</h2>
      <button class="ghost" id="signout">Sign out</button>
      <details style="margin-top:12px"><summary>Player key</summary>
        <p class="muted">The key is your login. Keep it private.</p>
        <p><input readonly value="${esc(store.get())}" aria-label="Player key" onclick="this.select()"></p>
      </details>
      <details style="margin-top:8px"><summary>Delete my player</summary>
        <p class="muted">This deletes your player, your scores and your handicaps from the server. You leave all your rounds. You cannot get this player back.</p>
        <button class="ghost" id="delete-player">Delete my player</button>
      </details>
    </section>`;

  form(document.getElementById("f-name"), async ({ name }) => {
    const r = await api("PATCH", "/api/me", { name });
    me = r.player;
    $who.textContent = me.name;
  });
  const f = document.getElementById("f-hcp");
  if (f) form(f, async ({ handicap }) => {
    await api("PUT", `/api/groups/${g.id}/handicap`, { handicap: Number(handicap), source: "manual" });
    await viewSettings();
  });
  const fd = document.getElementById("f-diff");
  if (fd) {
    wirePicker(fd.parentElement);
    form(fd, async ({ difficulty }) => {
      await api("PUT", `/api/courses/${pick.course.id}/difficulty`, { difficulty });
      await viewSettings();
    });
  }
  document.getElementById("accept")?.addEventListener("click", async () => {
    await api("PUT", `/api/groups/${g.id}/handicap`, { handicap: hcp.suggestion.value, source: "suggestion" });
    await viewSettings();
  });
  document.getElementById("leave")?.addEventListener("click", async () => {
    if (!confirm(`Leave ${pick.course.name}? Your scores stay, but you leave the leaderboard.`)) return;
    await api("DELETE", `/api/groups/${g.id}/membership`);
    goHome();
  });
  document.getElementById("signout").addEventListener("click", async () => {
    // Deletes the key of this browser on the server. The app keeps its key.
    try { await api("DELETE", "/api/session"); } catch {}
    store.set(null);
    me = null;
    goHome();
    boot();
  });
  document.getElementById("delete-player").addEventListener("click", async () => {
    if (!confirm("Delete your player? You cannot get it back.")) return;
    try {
      await api("DELETE", "/api/me");
    } catch (e) {
      alert(`Could not delete the player: ${e.message}`);
      return;
    }
    store.set(null);
    me = null;
    goHome();
    boot();
  });
}

// ---- router --------------------------------------------------------------

async function route() {
  try {
    const invite = location.pathname.match(/^\/r\/([A-Za-z0-9]+)\/?$/);
    if (invite) return await viewInvite(invite[1]);
    if (location.pathname === "/link") return me ? goHome() : viewLink();
    if (!me) return await viewLanding();
    const [, view, id] = location.hash.replace(/^#/, "").split("/");
    if (view === "about" || location.hash === "#get") await viewHomepage(true);
    else if (view === "course" && id) await viewCourse(id);
    else if (view === "settings") await viewSettings();
    else await viewHome();
  } catch (err) {
    $app.innerHTML = `<p class="err">${esc(err.message)}</p><p><a href="/#/">Go home</a></p>`;
  }
}

async function boot() {
  me = null;
  if (store.get()) {
    try {
      me = (await api("GET", "/api/me")).player;
    } catch (err) {
      if (err.status === 401) store.set(null);
    }
  }
  $who.textContent = me ? me.name : "";
  document.getElementById("about").hidden = !me;
  await route();
}

window.addEventListener("hashchange", route);
boot();
