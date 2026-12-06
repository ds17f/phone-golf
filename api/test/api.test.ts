import { beforeEach, describe, expect, it, vi } from "vitest";
import type { FastifyInstance } from "fastify";
import { buildApp } from "../src/app.js";

let app: FastifyInstance;
const TODAY = "2026-11-14";

beforeEach(() => {
  app = buildApp({ dbPath: ":memory:" }).app;
});

async function call(method: string, url: string, token?: string, body?: unknown, today = TODAY) {
  const res = await app.inject({
    method: method as "GET",
    url,
    headers: {
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      "x-local-date": today,
    },
    ...(body !== undefined ? { payload: body as object } : {}),
  });
  return { status: res.statusCode, body: res.body ? res.json() : null };
}

async function newPlayer(name: string, platform = "android") {
  const r = await call("POST", "/api/players", undefined, { name, platform });
  expect(r.status).toBe(201);
  return r.body.token as string;
}

describe("api", () => {
  it("rejects requests without a key", async () => {
    expect((await call("GET", "/api/me")).status).toBe(401);
    expect((await call("GET", "/api/me", "nope")).status).toBe(401);
  });

  it("plays a full round", async () => {
    const alice = await newPlayer("Alice", "android");
    const bob = await newPlayer("Bob", "ios");

    const g = await call("POST", "/api/groups", alice, { name: "Family", handicap: 40 });
    expect(g.status).toBe(201);
    const { id: groupId, inviteCode } = g.body.group;
    expect(inviteCode).toMatch(/^[A-Z2-9]{6}$/);

    const j = await call("POST", "/api/groups/join", bob, { code: inviteCode.toLowerCase(), handicap: 20 });
    expect(j.status).toBe(200);
    expect(j.body.group.members.map((m: { name: string }) => m.name)).toEqual(["Alice", "Bob"]);

    const c = await call("POST", `/api/groups/${groupId}/courses`, alice, {
      name: "November Open",
      startDate: "2026-11-13", // Friday
      weekdayPar: 10,
      weekendPar: 5,
    });
    expect(c.status).toBe(201);
    expect(c.body.course).toMatchObject({ status: "active", currentHole: 2, endDate: "2026-11-30" });
    const courseId = c.body.course.id;

    await call("PUT", "/api/scores/2026-11-13", alice, { count: 52, metric: "unlocks", source: "auto" });
    await call("PUT", "/api/scores/2026-11-14", alice, { count: 41, metric: "unlocks", source: "auto" });
    await call("PUT", "/api/scores/2026-11-13", bob, { count: 25, metric: "pickups", source: "manual" });

    const lb = await call("GET", `/api/courses/${courseId}/leaderboard`, bob);
    expect(lb.status).toBe(200);
    const [first, second] = lb.body.leaderboard;
    // Par 5 and more: the target is the handicap.
    // Alice: 52 on 40 is 30% over (+2), 41 on 40 is over (+1): +3. Bob: 25 on 20 is 25% over: +2.
    expect(first).toMatchObject({ name: "Bob", thru: 1, totalToPar: 2 });
    expect(second).toMatchObject({ name: "Alice", thru: 2, totalToPar: 3 });
    expect(second.holes[0]).toMatchObject({ target: 40, toPar: 2 });
    expect(lb.body.holes[1]).toMatchObject({ hole: 2, date: "2026-11-14", par: 5 });
  });

  it("keeps a manual score over a later auto sync", async () => {
    const t = await newPlayer("A");
    await call("PUT", "/api/scores/2026-11-13", t, { count: 30, metric: "unlocks", source: "manual" });
    const r = await call("PUT", "/api/scores/2026-11-13", t, { count: 45, metric: "unlocks", source: "auto" });
    expect(r.body.saved).toBe(false);
    const s = await call("GET", "/api/scores", t);
    expect(s.body.scores[0]).toMatchObject({ date: "2026-11-13", count: 30 });
  });

  it("rejects future dates", async () => {
    const t = await newPlayer("A");
    const r = await call("PUT", "/api/scores/2026-11-20", t, { count: 1, metric: "unlocks", source: "manual" });
    expect(r.status).toBe(400);
  });

  it("suggests a handicap and applies changes from tomorrow", async () => {
    const t = await newPlayer("A");
    const g = await call("POST", "/api/groups", t, { name: "G", handicap: 50 });
    const gid = g.body.group.id;

    let h = await call("GET", `/api/groups/${gid}/handicap`, t);
    expect(h.body.suggestion).toBeNull();

    for (const [d, n] of [["2026-11-10", 30], ["2026-11-11", 40], ["2026-11-12", 20], ["2026-11-13", 60]] as const) {
      await call("PUT", `/api/scores/${d}`, t, { count: n, metric: "unlocks", source: "auto" });
    }
    h = await call("GET", `/api/groups/${gid}/handicap`, t);
    expect(h.body.suggestion).toMatchObject({ value: 25, daysUsed: 2, daysAvailable: 4 });

    const p = await call("PUT", `/api/groups/${gid}/handicap`, t, { handicap: 25, source: "suggestion" });
    expect(p.body.effectiveDate).toBe("2026-11-15");

    const c = await call("POST", `/api/groups/${gid}/courses`, t, {
      name: "C", startDate: "2026-11-14", weekdayPar: 0, weekendPar: 0,
    });
    await call("PUT", "/api/scores/2026-11-14", t, { count: 50, metric: "unlocks", source: "auto" });
    await call("PUT", "/api/scores/2026-11-15", t, { count: 25, metric: "unlocks", source: "auto" }, "2026-11-15");
    const lb = await call("GET", `/api/courses/${c.body.course.id}/leaderboard`, t);
    const holes = lb.body.leaderboard[0].holes;
    expect(holes[0]).toMatchObject({ handicap: 50, toPar: 0 });
    expect(holes[1]).toMatchObject({ handicap: 25, toPar: 0 });
  });

  it("hides groups from non-members and limits par edits to the creator", async () => {
    const a = await newPlayer("A");
    const b = await newPlayer("B");
    const g = await call("POST", "/api/groups", a, { name: "G", handicap: 10 });
    expect((await call("GET", `/api/groups/${g.body.group.id}`, b)).status).toBe(404);

    await call("POST", "/api/groups/join", b, { code: g.body.group.inviteCode, handicap: 10 });
    const c = await call("POST", `/api/groups/${g.body.group.id}/courses`, a, {
      name: "C", startDate: "2026-11-14", weekdayPar: 0, weekendPar: 0,
    });
    const cid = c.body.course.id;
    expect((await call("PATCH", `/api/courses/${cid}/holes/3`, b, { par: 7 })).status).toBe(403);
    expect((await call("PATCH", `/api/courses/${cid}/holes/3`, a, { par: 7 })).status).toBe(200);
    expect((await call("PATCH", `/api/courses/${cid}/holes/19`, a, { par: 7 })).status).toBe(404);
  });

  it("deletes a player and gives the group to the next member", async () => {
    const a = await newPlayer("A");
    const b = await newPlayer("B");
    const g = await call("POST", "/api/groups", a, { name: "G", handicap: 10 });
    const gid = g.body.group.id;
    await call("POST", "/api/groups/join", b, { code: g.body.group.inviteCode, handicap: 20 });
    const c = await call("POST", `/api/groups/${gid}/courses`, a, {
      name: "C", startDate: TODAY, weekdayPar: 0, weekendPar: 0,
    });
    const cid = c.body.course.id;
    await call("PUT", `/api/scores/${TODAY}`, a, { count: 5, metric: "unlocks", source: "auto" });
    await call("PUT", `/api/scores/${TODAY}`, b, { count: 7, metric: "unlocks", source: "auto" });
    const bId = (await call("GET", "/api/me", b)).body.player.id;

    expect((await call("DELETE", "/api/me", a)).status).toBe(204);
    expect((await call("GET", "/api/me", a)).status).toBe(401);

    const after = (await call("GET", `/api/groups/${gid}`, b)).body.group;
    expect(after.ownerId).toBe(bId);
    expect(after.members.map((m: { name: string }) => m.name)).toEqual(["B"]);
    const board = (await call("GET", `/api/courses/${cid}/leaderboard`, b)).body.leaderboard;
    expect(board.map((p: { name: string }) => p.name)).toEqual(["B"]);
    // B has the course now, thus B can change a par.
    expect((await call("PATCH", `/api/courses/${cid}/holes/3`, b, { par: 7 })).status).toBe(200);
  });

  it("accepts a DELETE with the content type that Android adds", async () => {
    const a = await newPlayer("A");
    const res = await app.inject({
      method: "DELETE",
      url: "/api/me",
      headers: { authorization: `Bearer ${a}`, "content-type": "application/x-www-form-urlencoded" },
    });
    expect(res.statusCode).toBe(204);
  });

  it("deletes the group when the last member deletes the player", async () => {
    const a = await newPlayer("A");
    const g = await call("POST", "/api/groups", a, { name: "G", handicap: 10 });
    await call("POST", `/api/groups/${g.body.group.id}/courses`, a, {
      name: "C", startDate: TODAY, weekdayPar: 0, weekendPar: 0,
    });
    expect((await call("DELETE", "/api/me", a)).status).toBe(204);
    const b = await newPlayer("B");
    const join = await call("POST", "/api/groups/join", b, { code: g.body.group.inviteCode, handicap: 10 });
    expect(join.status).toBe(404);
  });

  it("lists the course catalog with 18 pars for each course", async () => {
    const r = await call("GET", "/api/catalog");
    expect(r.status).toBe(200);
    const sawgrass = r.body.courses.find((c: { id: string }) => c.id === "sawgrass");
    expect(sawgrass.pars).toHaveLength(18);
    expect(sawgrass.pars.reduce((a: number, b: number) => a + b, 0)).toBe(72);
  });

  it("starts a round on a real course, and a friend joins with the invite link", async () => {
    const ann = await newPlayer("Ann", "ios");
    const r = await call("POST", "/api/rounds", ann, { layout: "sawgrass", startDate: "2026-11-12", handicap: 76 });
    expect(r.status).toBe(201);
    expect(r.body.course).toMatchObject({ name: "Sawdust Stadium", layout: "sawgrass", currentHole: 3 });
    const code = r.body.group.inviteCode;

    // The invite page works with no key and shows no scores.
    const inv = await call("GET", `/api/invites/${code.toLowerCase()}`);
    expect(inv.status).toBe(200);
    expect(inv.body.invite).toMatchObject({ host: "Ann", players: ["Ann"], course: { name: "Sawdust Stadium", currentHole: 3 } });
    expect((await call("GET", "/api/invites/NOPE99")).status).toBe(404);

    const ben = await newPlayer("Ben", "web");
    expect((await call("POST", "/api/groups/join", ben, { code, handicap: 60 })).status).toBe(200);
    await call("PUT", "/api/scores/2026-11-14", ben, { count: 47, metric: "pickups", source: "manual" });
    const lb = await call("GET", `/api/courses/${r.body.course.id}/leaderboard`, ann);
    // Hole 3 of Sawgrass is a par 3: target 80% of 60 = 48. 47 is under: -1.
    expect(lb.body.holes.map((h: { par: number }) => h.par).slice(0, 3)).toEqual([4, 5, 3]);
    expect(lb.body.leaderboard[0]).toMatchObject({ name: "Ben", totalToPar: -1 });

    // The next round goes in the same group, so the friends stay.
    const next = await call("POST", `/api/groups/${r.body.group.id}/courses`, ben, { layout: "augusta", startDate: "2026-11-30" });
    expect(next.status).toBe(201);
    expect(next.body.course).toMatchObject({ name: "Augustus Regional", status: "upcoming" });
    expect((await call("POST", "/api/rounds", ann, { layout: "nope", startDate: TODAY, handicap: 1 })).status).toBe(400);
  });

  it("scales each day by its par for the handicap suggestion", async () => {
    const t = await newPlayer("A");
    const r = await call("POST", "/api/rounds", t, { layout: "sawgrass", startDate: "2026-11-10", handicap: 50 });
    // Holes 1-4 of Sawgrass: par 4, 5, 3, 4.
    for (const [d, n] of [["2026-11-10", 36], ["2026-11-11", 40], ["2026-11-12", 32], ["2026-11-13", 72]] as const) {
      await call("PUT", `/api/scores/${d}`, t, { count: n, metric: "pickups", source: "manual" });
    }
    const h = await call("GET", `/api/groups/${r.body.group.id}/handicap`, t);
    // Each day divided by its target percent (90, 100, 80, 90): 40, 40, 40, 80. The best half: 40 and 40.
    expect(h.body.suggestion).toMatchObject({ value: 40, daysUsed: 2 });
  });

  it("changes the difficulty of a round from the next day", async () => {
    const ann = await newPlayer("Ann");
    const r = await call("POST", "/api/rounds", ann, { layout: "sawgrass", startDate: "2026-11-12", handicap: 80, difficulty: "hard" });
    expect(r.body.course).toMatchObject({ difficulty: "hard" });
    const id = r.body.course.id;
    // Hole 3 (today, ${TODAY}) is a par 3: hard is 60% of 80.
    let lb = await call("GET", `/api/courses/${id}/leaderboard`, ann);
    expect(lb.body.leaderboard[0].holes[2]).toMatchObject({ par: 3, difficulty: "hard", target: 48 });

    const ben = await newPlayer("Ben");
    await call("POST", "/api/groups/join", ben, { code: r.body.group.inviteCode, handicap: 50 });
    expect((await call("PUT", `/api/courses/${id}/difficulty`, ben, { difficulty: "easy" })).status).toBe(403);
    expect((await call("PUT", `/api/courses/${id}/difficulty`, ann, { difficulty: "silly" })).status).toBe(400);

    const ch = await call("PUT", `/api/courses/${id}/difficulty`, ann, { difficulty: "easy" });
    expect(ch.body).toEqual({ difficulty: "easy", effectiveDate: "2026-11-15" });
    lb = await call("GET", `/api/courses/${id}/leaderboard`, ann);
    const holes = lb.body.leaderboard[0].holes;
    expect(holes[2]).toMatchObject({ difficulty: "hard", target: 48 }); // today stays
    expect(holes[3]).toMatchObject({ par: 4, difficulty: "easy", target: 76 }); // 95% of 80
    expect(lb.body.course.difficulty).toBe("easy");

    // The next round of the group keeps the difficulty.
    const next = await call("POST", `/api/groups/${r.body.group.id}/courses`, ann, { layout: "augusta", startDate: "2026-11-30" });
    expect(next.body.course).toMatchObject({ difficulty: "easy" });

    // On the last hole, no hole is after today: nothing changes.
    const late = await call("PUT", `/api/courses/${id}/difficulty`, ann, { difficulty: "hard" }, "2026-11-29");
    expect(late.status).toBe(409);
  });

  it("does not change the pars of a real course", async () => {
    const ann = await newPlayer("Ann");
    const r = await call("POST", "/api/rounds", ann, { layout: "pebble", startDate: TODAY, handicap: 80 });
    expect((await call("PATCH", `/api/courses/${r.body.course.id}/holes/3`, ann, { par: 9 })).status).toBe(403);
  });

  it("plays one round at a time: a join or a new round leaves the open rounds", async () => {
    const ann = await newPlayer("Ann");
    const ben = await newPlayer("Ben");
    const a = await call("POST", "/api/rounds", ann, { layout: "pebble", startDate: TODAY, handicap: 80 });
    const b = await call("POST", "/api/rounds", ben, { layout: "augusta", startDate: TODAY, handicap: 40 });
    // A finished round stays in the history.
    const old = await call("POST", "/api/rounds", ben, { layout: "augusta", startDate: "2026-10-01", handicap: 40 });

    await call("POST", "/api/groups/join", ben, { code: a.body.group.inviteCode, handicap: 40 });
    const ids = (await call("GET", "/api/groups", ben)).body.groups.map((g: { id: string }) => g.id);
    expect(ids).toContain(a.body.group.id);
    expect(ids).not.toContain(b.body.group.id);
    expect(ids).toContain(old.body.group.id);

    // A new round leaves the round of Ann.
    const c = await call("POST", "/api/rounds", ben, { layout: "sawgrass", startDate: TODAY, handicap: 40 });
    const after = (await call("GET", "/api/groups", ben)).body.groups.map((g: { id: string }) => g.id);
    expect(after).toContain(c.body.group.id);
    expect(after).not.toContain(a.body.group.id);
  });

  it("limits the guesses of codes from one address", async () => {
    const limited = buildApp({ dbPath: ":memory:", guessLimit: 3 }).app;
    const codes = await Promise.all([1, 2, 3, 4].map(() => limited.inject({ url: "/api/invites/ZZZZZZ" })));
    expect(codes.map((r) => r.statusCode)).toEqual([404, 404, 404, 429]);
    const login = await limited.inject({ method: "POST", url: "/api/login", payload: { code: "AAAA-BBBB" } });
    expect(login.statusCode).toBe(429);
  });

  it("keeps a $ in a name as text in the preview of an invite", async () => {
    const withWeb = buildApp({ dbPath: ":memory:", webDir: new URL("../../web", import.meta.url).pathname }).app;
    const p = await withWeb.inject({ method: "POST", url: "/api/players", payload: { name: "Ann $' $&", platform: "ios" } });
    const t = p.json().token;
    const r = await withWeb.inject({
      method: "POST", url: "/api/rounds", headers: { authorization: `Bearer ${t}`, "x-local-date": TODAY },
      payload: { layout: "pebble", startDate: TODAY, handicap: 80 },
    });
    const page = await withWeb.inject({ url: `/r/${r.json().group.inviteCode}` });
    expect(page.body).toContain("Join Ann $' $&#38;'s round of Phone Golf");
  });

  it("gives the privacy policy and the terms of use", async () => {
    const withWeb = buildApp({ dbPath: ":memory:", webDir: new URL("../../web", import.meta.url).pathname }).app;
    const privacy = await withWeb.inject({ url: "/privacy" });
    expect(privacy.statusCode).toBe(200);
    expect(privacy.headers["content-type"]).toContain("text/html");
    expect(privacy.body).toContain("Phone Golf privacy policy");
    const terms = await withWeb.inject({ url: "/terms" });
    expect(terms.statusCode).toBe(200);
    expect(terms.body).toContain("Phone Golf terms of use");
  });

  it("signs a browser in with a one-time code from the app", async () => {
    const app1 = await newPlayer("Ann", "ios");
    const c = await call("POST", "/api/login-codes", app1);
    expect(c.status).toBe(201);
    expect(c.body.code).toMatch(/^[A-Z2-9]{4}-[A-Z2-9]{4}$/);

    const login = await call("POST", "/api/login", undefined, { code: c.body.code.toLowerCase().replace("-", " ") });
    expect(login.status).toBe(200);
    expect(login.body.player.name).toBe("Ann");
    const web = login.body.token as string;
    expect((await call("GET", "/api/me", web)).body.player.name).toBe("Ann");

    // One use only.
    expect((await call("POST", "/api/login", undefined, { code: c.body.code })).status).toBe(401);

    // The browser signs out. The key of the app still works.
    expect((await call("DELETE", "/api/session", web)).status).toBe(204);
    expect((await call("GET", "/api/me", web)).status).toBe(401);
    expect((await call("GET", "/api/me", app1)).status).toBe(200);
  });
});

describe("migration", () => {
  it("adds the average par to the handicaps from before version 1", async () => {
    const { mkdtempSync } = await import("node:fs");
    const { tmpdir } = await import("node:os");
    const { join } = await import("node:path");
    const { DatabaseSync } = await import("node:sqlite");
    const path = join(mkdtempSync(join(tmpdir(), "golf-")), "db.sqlite");
    const first = buildApp({ dbPath: path });
    const p = await first.app.inject({ method: "POST", url: "/api/players", payload: { name: "Old", platform: "ios" } });
    const r = await first.app.inject({
      method: "POST", url: "/api/rounds", headers: { authorization: `Bearer ${p.json().token}`, "x-local-date": TODAY },
      payload: { layout: "sawgrass", startDate: TODAY, handicap: 76 },
    });
    expect(r.statusCode).toBe(201);
    first.db.exec("PRAGMA user_version = 0"); // As before the change.
    first.db.close();
    buildApp({ dbPath: path }).db.close();
    const db = new DatabaseSync(path);
    expect(db.prepare("SELECT value FROM handicaps").get()).toMatchObject({ value: 80 });
    expect(db.prepare("PRAGMA user_version").get()).toMatchObject({ user_version: 1 });
    db.close();
  });
});

describe("links", () => {
  it("serves the Universal Links file only when app ids are set", async () => {
    expect((await app.inject({ url: "/.well-known/apple-app-site-association" })).statusCode).toBe(404);
    const linked = buildApp({ dbPath: ":memory:", appleAppIds: ["TEAM.com.phonegolf.app"] }).app;
    const res = await linked.inject({ url: "/.well-known/apple-app-site-association" });
    expect(res.statusCode).toBe(200);
    expect(res.headers["content-type"]).toMatch(/application\/json/);
    expect(res.json().applinks.details[0]).toMatchObject({ appIDs: ["TEAM.com.phonegolf.app"] });
  });

  it("sends a phone to its store with /get, and a computer to the homepage", async () => {
    const stores = buildApp({
      dbPath: ":memory:",
      appStoreUrl: "https://apps.apple.com/app/id1",
      playStoreUrl: "https://play.google.com/store/apps/details?id=com.phonegolf.app",
    }).app;
    const get = (ua: string) => stores.inject({ url: "/get", headers: { "user-agent": ua } });
    expect((await get("Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)")).headers.location).toBe("https://apps.apple.com/app/id1");
    expect((await get("Mozilla/5.0 (Linux; Android 15; Pixel 9)")).headers.location).toMatch(/^https:\/\/play\.google\.com\//);
    expect((await get("Mozilla/5.0 (X11; Linux x86_64)")).headers.location).toBe("/#get");
    expect((await stores.inject({ url: "/api/apps" })).json()).toEqual({
      ios: "https://apps.apple.com/app/id1",
      android: "https://play.google.com/store/apps/details?id=com.phonegolf.app",
      fdroid: null,
      apk: null,
    });
    // No store link: a phone also goes to the homepage.
    expect((await app.inject({ url: "/get", headers: { "user-agent": "iPhone" } })).headers.location).toBe("/#get");
    expect((await app.inject({ url: "/api/apps" })).json()).toEqual({ ios: null, android: null, fdroid: null, apk: null });
  });

  it("sends /android.apk to the APK of the newest Android release", async () => {
    const releases = [
      { tag_name: "ios/v1.2.0", draft: false, prerelease: false, assets: [] },
      { tag_name: "android/v1.2.0", draft: true, prerelease: false, assets: [{ name: "phone-golf-1.2.0.apk", browser_download_url: "https://x/draft.apk" }] },
      { tag_name: "android/v1.1.0", draft: false, prerelease: false, assets: [
        { name: "app-play-release.aab", browser_download_url: "https://x/app.aab" },
        { name: "phone-golf-1.1.0.apk", browser_download_url: "https://x/phone-golf-1.1.0.apk" },
      ] },
    ];
    const fetch = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(JSON.stringify(releases), { status: 200 }));
    try {
      const withApk = buildApp({ dbPath: ":memory:", apkRepo: "ds17f/phone-golf" }).app;
      expect((await withApk.inject({ url: "/api/apps" })).json().apk).toBe("/android.apk");
      const res = await withApk.inject({ url: "/android.apk" });
      expect(res.statusCode).toBe(302);
      expect(res.headers.location).toBe("https://x/phone-golf-1.1.0.apk");
      await withApk.inject({ url: "/android.apk" });
      expect(fetch).toHaveBeenCalledTimes(1); // The second request uses the kept address.
      expect(fetch.mock.calls[0][0]).toBe("https://api.github.com/repos/ds17f/phone-golf/releases?per_page=30");
    } finally {
      fetch.mockRestore();
    }
    expect((await app.inject({ url: "/android.apk" })).statusCode).toBe(404);
  });

  it("serves a QR code of an invite link", async () => {
    const png = await app.inject({ url: "/r/abc234/qr.png", headers: { host: "phonegolf.com", "x-forwarded-proto": "https" } });
    expect(png.statusCode).toBe(200);
    expect(png.headers["content-type"]).toBe("image/png");
    expect(png.rawPayload.subarray(1, 4).toString()).toBe("PNG");
    const svg = await app.inject({ url: "/r/ABC234/qr.svg" });
    expect(svg.body).toContain("<svg");
    expect((await app.inject({ url: "/r/ABC234/qr.gif" })).statusCode).toBe(404);
    expect((await app.inject({ url: "/r/no!/qr.png" })).statusCode).toBe(404);
  });

  it("serves a QR code of /get for the host of the request", async () => {
    const res = await app.inject({ url: "/get/qr.svg", headers: { host: "phonegolf.com", "x-forwarded-proto": "https" } });
    expect(res.statusCode).toBe(200);
    expect(res.headers["content-type"]).toMatch(/image\/svg\+xml/);
    expect(res.body).toContain("<svg");
  });

  it("serves the invite page with a preview for chat apps", async () => {
    const web = buildApp({ dbPath: ":memory:", webDir: new URL("../../web", import.meta.url).pathname }).app;
    const p = await web.inject({ method: "POST", url: "/api/players", payload: { name: "Ann", platform: "ios" } });
    const token = p.json().token;
    const r = await web.inject({
      method: "POST", url: "/api/rounds", headers: { authorization: `Bearer ${token}`, "x-local-date": TODAY },
      payload: { layout: "pebble", startDate: TODAY, handicap: 70 },
    });
    const page = await web.inject({ url: `/r/${r.json().group.inviteCode}` });
    expect(page.statusCode).toBe(200);
    expect(page.body).toContain(`<meta property="og:title" content="Join Ann's round of Phone Golf">`);
    expect(page.body).toContain("Rock Beach");
  });

  it("gives an image and an icon in the preview of each short link", async () => {
    const web = buildApp({ dbPath: ":memory:", webDir: new URL("../../web", import.meta.url).pathname }).app;
    const headers = { host: "phonegolf.com", "x-forwarded-proto": "https" };
    for (const url of ["/", "/r/NOSUCH", "/link"]) {
      const page = await web.inject({ url, headers });
      expect(page.statusCode).toBe(200);
      expect(page.body).toContain(`<meta property="og:image" content="https://phonegolf.com/img/og.png">`);
      expect(page.body).toContain(`<meta property="og:url" content="https://phonegolf.com${url}">`);
      expect(page.body).toContain(`<meta name="twitter:card" content="summary_large_image">`);
      expect(page.body).toContain(`<link rel="apple-touch-icon" href="/img/apple-touch-icon.png">`);
    }
    for (const img of ["/img/og.png", "/img/apple-touch-icon.png", "/img/icon-192.png", "/img/favicon-32.png"]) {
      const res = await web.inject({ url: img });
      expect(res.statusCode).toBe(200);
      expect(res.headers["content-type"]).toBe("image/png");
    }
  });
});
