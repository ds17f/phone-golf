import Fastify, { type FastifyInstance, type FastifyRequest } from "fastify";
import fastifyStatic from "@fastify/static";
import QRCode from "qrcode";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { loadCatalog, type Layout } from "./catalog.js";
import { openDb, type DB } from "./db.js";
import { addDays, isDate, isWeekend, utcToday } from "./dates.js";
import {
  buildCard,
  DIFFICULTIES,
  normalDayOf,
  rankCards,
  suggestHandicap,
  SUGGESTION_WINDOW_DAYS,
  type Difficulty,
  type HandicapRow,
  type HoleDef,
  type ScoreRow,
} from "./scoring.js";

export interface AppOptions {
  dbPath: string;
  webDir?: string;
  logger?: boolean;
  /** courses/catalog.json. The default is the file in the repository. */
  catalogPath?: string;
  /** For Universal Links: "TEAMID.com.phonegolf.app". Without it, there is no AASA file. */
  appleAppIds?: string[];
  /** For Android App Links: SHA-256 certificate fingerprints. Without them, there is no assetlinks.json. */
  androidCertFingerprints?: string[];
  /** The App Store page of the app. Without it, the homepage says "coming soon". */
  appStoreUrl?: string;
  /** The Google Play page of the app. Without it, the homepage says "coming soon". */
  playStoreUrl?: string;
  /** The F-Droid page of the app. Without it, the homepage shows no F-Droid link. */
  fdroidUrl?: string;
  /**
   * The GitHub repository ("owner/name") with the Android releases. /android.apk
   * sends the browser to the APK of the newest android/v* release. Without it,
   * there is no /android.apk.
   */
  apkRepo?: string;
  /** Behind a proxy (Caddy): read the client address from X-Forwarded-For, for the rate limits. */
  trustProxy?: boolean;
  /** The most guesses from one address in one minute, for the codes that need no key. */
  guessLimit?: number;
}

interface Player {
  id: string;
  name: string;
  platform: string;
  created_at: string;
}

declare module "fastify" {
  interface FastifyRequest {
    player: Player;
    tokenHash: string;
  }
}

const HOLES_PER_COURSE = 18;

interface CourseRow {
  id: string;
  name: string;
  start_date: string;
  layout?: string | null;
}

/** The round that a player sees: the active course, else the next one, else the last one. */
function featuredCourse<T extends { status: string; startDate: string }>(courses: T[]): T | null {
  const by = (s: string) => courses.filter((c) => c.status === s).sort((a, b) => a.startDate.localeCompare(b.startDate));
  return by("active").pop() ?? by("upcoming")[0] ?? by("finished").pop() ?? null;
}
const INVITE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // no 0/O/1/I
const MAX_COUNT = 10_000;
const LOGIN_CODE_MINUTES = 10;

const hashToken = (t: string) => createHash("sha256").update(t).digest("hex");
const now = () => new Date().toISOString();

function inviteCode(length = 6): string {
  const bytes = randomBytes(length);
  return Array.from(bytes, (b) => INVITE_ALPHABET[b % INVITE_ALPHABET.length]).join("");
}

/** A login code as the app shows it: "ABCD-EFGH". The server ignores the dash and the case. */
const normalizeLoginCode = (c: string) => c.toUpperCase().replace(/[^A-Z0-9]/g, "");

class HttpError extends Error {
  constructor(public statusCode: number, message: string) {
    super(message);
  }
}

/** The client's local calendar day, sent in X-Local-Date. Falls back to UTC. */
function localToday(req: FastifyRequest): string {
  const h = req.headers["x-local-date"];
  return isDate(h) ? h : utcToday();
}

const nameSchema = { type: "string", minLength: 1, maxLength: 40 } as const;
const handicapSchema = { type: "integer", minimum: 0, maximum: MAX_COUNT } as const;
const parSchema = { type: "integer", minimum: -MAX_COUNT, maximum: MAX_COUNT } as const;
const difficultySchema = { type: "string", enum: DIFFICULTIES } as const;
const dateSchema = { type: "string", pattern: "^\\d{4}-\\d{2}-\\d{2}$" } as const;

export function buildApp(opts: AppOptions): { app: FastifyInstance; db: DB } {
  const db = openDb(opts.dbPath);
  const app = Fastify({ logger: opts.logger ?? false, trustProxy: opts.trustProxy ?? false });

  // A small rate limit for the routes that a script could use to guess a code:
  // the sign-in code and the invite codes. One window of one minute for each address.
  const guessLimit = opts.guessLimit ?? 30;
  const guesses = new Map<string, { start: number; n: number }>();
  const limitGuesses = (req: FastifyRequest) => {
    const t = Date.now();
    if (guesses.size > 10_000) for (const [k, v] of guesses) if (t - v.start > 60_000) guesses.delete(k);
    const g = guesses.get(req.ip);
    if (!g || t - g.start > 60_000) guesses.set(req.ip, { start: t, n: 1 });
    else if (++g.n > guessLimit) throw new HttpError(429, "Too many tries. Wait one minute, then try again.");
  };
  const catalog = loadCatalog(opts.catalogPath);
  const layoutById = new Map(catalog.map((c) => [c.id, c]));

  const tx = <T>(fn: () => T): T => {
    db.exec("BEGIN");
    try {
      const r = fn();
      db.exec("COMMIT");
      return r;
    } catch (e) {
      db.exec("ROLLBACK");
      throw e;
    }
  };

  // Android's HttpURLConnection adds this content type to a DELETE that has no
  // body. Without a parser, Fastify answers 415.
  app.addContentTypeParser("application/x-www-form-urlencoded", { parseAs: "string" }, (_req, _body, done) =>
    done(null, undefined),
  );

  app.setErrorHandler((err: Error & { statusCode?: number; validation?: unknown }, _req, reply) => {
    if (err instanceof HttpError) return reply.code(err.statusCode).send({ error: err.message });
    if (err.validation) return reply.code(400).send({ error: err.message });
    app.log.error(err);
    return reply.code(err.statusCode ?? 500).send({ error: "Internal error" });
  });

  // ---- auth -------------------------------------------------------------

  const authenticate = async (req: FastifyRequest) => {
    const auth = req.headers.authorization ?? "";
    const token = auth.startsWith("Bearer ") ? auth.slice(7).trim() : "";
    if (!token) throw new HttpError(401, "Missing player key");
    const hash = hashToken(token);
    const p = (db
      .prepare("SELECT id, name, platform, created_at FROM players WHERE token_hash = ?")
      .get(hash) ??
      db
        .prepare(
          `SELECT p.id, p.name, p.platform, p.created_at FROM sessions s JOIN players p ON p.id = s.player_id
           WHERE s.token_hash = ?`,
        )
        .get(hash)) as Player | undefined;
    if (!p) throw new HttpError(401, "Unknown player key");
    req.player = p;
    req.tokenHash = hash;
  };

  const requireMember = (groupId: string, playerId: string) => {
    const m = db
      .prepare("SELECT 1 FROM memberships WHERE group_id = ? AND player_id = ?")
      .get(groupId, playerId);
    if (!m) throw new HttpError(404, "Group not found");
  };

  const courseRow = (courseId: string) => {
    const c = db.prepare("SELECT * FROM courses WHERE id = ?").get(courseId) as
      | { id: string; group_id: string; name: string; start_date: string; created_by: string; layout: string | null }
      | undefined;
    if (!c) throw new HttpError(404, "Course not found");
    return c;
  };

  /** The difficulty of the last hole: the setting of the round from tomorrow. */
  const difficultyOf = (courseId: string): Difficulty =>
    ((db.prepare("SELECT difficulty FROM holes WHERE course_id = ? ORDER BY hole DESC LIMIT 1").get(courseId) as
      | { difficulty: Difficulty }
      | undefined)?.difficulty ?? "normal");

  const courseInfo = (c: CourseRow, today: string) => {
    const endDate = addDays(c.start_date, HOLES_PER_COURSE - 1);
    const status = today < c.start_date ? "upcoming" : today > endDate ? "finished" : "active";
    const currentHole =
      status === "active" ? Math.round((Date.parse(today) - Date.parse(c.start_date)) / 86_400_000) + 1 : null;
    return {
      id: c.id, name: c.name, startDate: c.start_date, endDate, status, currentHole, layout: c.layout ?? null,
      difficulty: difficultyOf(c.id),
    };
  };

  /** Pars for a new course: from the catalog, or a weekday par and a weekend par. */
  const parsFor = (startDate: string, b: { layout?: string; weekdayPar?: number; weekendPar?: number }) => {
    if (b.layout !== undefined) {
      const l = layoutById.get(b.layout);
      if (!l) throw new HttpError(400, "No course has that id");
      return { layout: l as Layout | null, pars: l.pars };
    }
    if (b.weekdayPar === undefined || b.weekendPar === undefined) {
      throw new HttpError(400, "Send a layout, or a weekdayPar and a weekendPar");
    }
    const pars = Array.from({ length: HOLES_PER_COURSE }, (_, i) =>
      isWeekend(addDays(startDate, i)) ? b.weekendPar! : b.weekdayPar!,
    );
    return { layout: null, pars };
  };

  const insertCourse = (
    groupId: string, name: string, startDate: string, layout: string | null, pars: number[], by: string,
    difficulty?: Difficulty,
  ) => {
    // With no difficulty, the next round of a group keeps the difficulty of the last round.
    const last = db
      .prepare("SELECT id FROM courses WHERE group_id = ? ORDER BY start_date DESC LIMIT 1")
      .get(groupId) as { id: string } | undefined;
    const level = difficulty ?? (last ? difficultyOf(last.id) : "normal");
    const id = randomUUID();
    db.prepare(
      "INSERT INTO courses (id, group_id, name, start_date, layout, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
    ).run(id, groupId, name.trim(), startDate, layout, by, now());
    const ins = db.prepare("INSERT INTO holes (course_id, hole, date, par, difficulty) VALUES (?, ?, ?, ?, ?)");
    pars.forEach((par, i) => ins.run(id, i + 1, addDays(startDate, i), par, level));
    return id;
  };

  // ---- routes -----------------------------------------------------------

  app.get("/api/health", async () => ({ ok: true }));

  // The store pages of the apps, for the homepage. Null: not in the store yet.
  app.get("/api/apps", async () => ({
    ios: opts.appStoreUrl || null,
    android: opts.playStoreUrl || null,
    fdroid: opts.fdroidUrl || null,
    apk: opts.apkRepo ? "/android.apk" : null,
  }));

  // The APK for Android with no Google Play: the asset of the newest android/v*
  // release on GitHub. The address is kept 10 minutes, so that the GitHub API
  // gets few requests.
  if (opts.apkRepo) {
    let apk: { url: string; at: number } | undefined;
    app.get("/android.apk", async (_req, reply) => {
      if (!apk || Date.now() - apk.at > 10 * 60_000) {
        const res = await fetch(`https://api.github.com/repos/${opts.apkRepo}/releases?per_page=30`, {
          headers: { accept: "application/vnd.github+json", "user-agent": "phone-golf-server" },
        }).catch(() => undefined);
        const releases = res?.ok
          ? ((await res.json()) as { tag_name: string; draft: boolean; prerelease: boolean; assets: { name: string; browser_download_url: string }[] }[])
          : [];
        const url = releases
          .filter((r) => r.tag_name.startsWith("android/v") && !r.draft && !r.prerelease)
          .flatMap((r) => r.assets.filter((a) => a.name.endsWith(".apk")))[0]?.browser_download_url;
        if (url) apk = { url, at: Date.now() };
      }
      if (!apk) throw new HttpError(503, "The APK is not available now. Try again later.");
      return reply.redirect(apk.url, 302);
    });
  }

  // The QR code of the homepage. It sends a phone to its store with /get.
  // Thus one code is good for iPhone and Android.
  app.get("/get", async (req, reply) => {
    const ua = req.headers["user-agent"] ?? "";
    const store = /iPhone|iPad|iPod/i.test(ua) ? opts.appStoreUrl : /Android/i.test(ua) ? opts.playStoreUrl : undefined;
    return reply.redirect(store || "/#get", 302);
  });

  // The QR code for <this site>/get. The address comes from the request, so
  // prod, dev and a local server each give their own code.
  const origin = (req: FastifyRequest) =>
    `${String(req.headers["x-forwarded-proto"] ?? req.protocol).split(",")[0].trim()}://${req.host}`;
  const qrColor = { dark: "#142019", light: "#fbfaf4" };
  app.get("/get/qr.svg", async (req, reply) => {
    const svg = await QRCode.toString(`${origin(req)}/get`, { type: "svg", margin: 1, errorCorrectionLevel: "M", color: qrColor });
    return reply.type("image/svg+xml").header("cache-control", "public, max-age=3600").send(svg);
  });

  // The QR code of an invite link (<this site>/r/<code>). A friend scans it
  // with the camera of the phone. The apps show the PNG, the website the SVG.
  app.get<{ Params: { code: string; ext: string } }>("/r/:code/qr.:ext", async (req, reply) => {
    const code = req.params.code.toUpperCase();
    if (!/^[A-Z0-9]{4,12}$/.test(code)) throw new HttpError(404, "Not found");
    const url = `${origin(req)}/r/${code}`;
    const cache = "public, max-age=86400";
    if (req.params.ext === "svg") {
      const svg = await QRCode.toString(url, { type: "svg", margin: 1, errorCorrectionLevel: "M", color: qrColor });
      return reply.type("image/svg+xml").header("cache-control", cache).send(svg);
    }
    if (req.params.ext === "png") {
      const png = await QRCode.toBuffer(url, { type: "png", width: 600, margin: 2, errorCorrectionLevel: "M", color: qrColor });
      return reply.type("image/png").header("cache-control", cache).send(png);
    }
    throw new HttpError(404, "Not found");
  });

  // The courses that a player can pick for a round.
  app.get("/api/catalog", async () => ({ courses: catalog }));

  // What an invite link shows before the friend has a player: the round, the
  // host and the players. No key is necessary. It shows no scores.
  app.get<{ Params: { code: string } }>("/api/invites/:code", async (req) => {
    limitGuesses(req);
    const g = db
      .prepare("SELECT id, name, owner_id FROM groups WHERE invite_code = ?")
      .get(req.params.code.trim().toUpperCase()) as { id: string; name: string; owner_id: string } | undefined;
    if (!g) throw new HttpError(404, "This invite link is not correct, or the round was deleted");
    const today = localToday(req);
    const host = db.prepare("SELECT name FROM players WHERE id = ?").get(g.owner_id) as { name: string } | undefined;
    const players = (
      db
        .prepare(
          `SELECT p.name FROM memberships m JOIN players p ON p.id = m.player_id WHERE m.group_id = ? ORDER BY m.joined_at`,
        )
        .all(g.id) as { name: string }[]
    ).map((r) => r.name);
    const courses = (
      db
        .prepare("SELECT id, name, start_date, layout FROM courses WHERE group_id = ? ORDER BY start_date DESC")
        .all(g.id) as unknown as CourseRow[]
    ).map((c) => courseInfo(c, today));
    return {
      invite: {
        code: req.params.code.trim().toUpperCase(),
        groupName: g.name,
        host: host?.name ?? null,
        players,
        course: featuredCourse(courses),
      },
    };
  });

  // A browser signs in with a short code that the app shows (POST /api/login-codes).
  // The browser gets its own key. The code works one time.
  app.post<{ Body: { code: string } }>(
    "/api/login",
    { schema: { body: { type: "object", required: ["code"], properties: { code: { type: "string", maxLength: 20 } } } } },
    async (req) => {
      limitGuesses(req);
      const hash = hashToken(normalizeLoginCode(req.body.code));
      const row = db
        .prepare("SELECT player_id, expires_at FROM login_codes WHERE code_hash = ?")
        .get(hash) as { player_id: string; expires_at: string } | undefined;
      if (!row || row.expires_at < now()) throw new HttpError(401, "That code is not correct, or it is too old. Get a new code in the app.");
      const token = randomBytes(24).toString("base64url");
      tx(() => {
        db.prepare("DELETE FROM login_codes WHERE code_hash = ?").run(hash);
        db.prepare("INSERT INTO sessions (token_hash, player_id, label, created_at) VALUES (?, ?, 'web', ?)").run(
          hashToken(token),
          row.player_id,
          now(),
        );
      });
      const p = db.prepare("SELECT id, name, platform FROM players WHERE id = ?").get(row.player_id);
      return { player: p, token };
    },
  );

  app.post<{ Body: { name: string; platform: string } }>(
    "/api/players",
    {
      schema: {
        body: {
          type: "object",
          required: ["name", "platform"],
          properties: { name: nameSchema, platform: { enum: ["ios", "android", "web"] } },
        },
      },
    },
    async (req, reply) => {
      const token = randomBytes(24).toString("base64url");
      const id = randomUUID();
      const name = req.body.name.trim();
      if (!name) throw new HttpError(400, "Name is required");
      db.prepare(
        "INSERT INTO players (id, name, token_hash, platform, created_at) VALUES (?, ?, ?, ?, ?)",
      ).run(id, name, hashToken(token), req.body.platform, now());
      return reply.code(201).send({ player: { id, name, platform: req.body.platform }, token });
    },
  );

  app.register(async (authed) => {
    authed.addHook("preHandler", authenticate);

    // A code for a browser (POST /api/login). It works for 10 minutes, one time.
    authed.post("/api/login-codes", async (req, reply) => {
      const code = inviteCode(8);
      const expires = new Date(Date.now() + LOGIN_CODE_MINUTES * 60_000).toISOString();
      db.prepare("DELETE FROM login_codes WHERE player_id = ? OR expires_at < ?").run(req.player.id, now());
      db.prepare("INSERT INTO login_codes (code_hash, player_id, expires_at) VALUES (?, ?, ?)").run(
        hashToken(code),
        req.player.id,
        expires,
      );
      return reply.code(201).send({ code: `${code.slice(0, 4)}-${code.slice(4)}`, expiresAt: expires });
    });

    // A browser signs out. Only a key from POST /api/login is deleted: the key
    // of the app stays.
    authed.delete("/api/session", async (req, reply) => {
      db.prepare("DELETE FROM sessions WHERE token_hash = ?").run(req.tokenHash);
      return reply.code(204).send();
    });

    authed.get("/api/me", async (req) => ({
      player: { id: req.player.id, name: req.player.name, platform: req.player.platform },
    }));

    // PUT and PATCH both rename. Android's HttpURLConnection cannot send PATCH.
    for (const method of ["PATCH", "PUT"] as const) {
      authed.route<{ Body: { name: string } }>({
        method,
        url: "/api/me",
        schema: { body: { type: "object", required: ["name"], properties: { name: nameSchema } } },
        handler: async (req) => {
          const name = req.body.name.trim();
          if (!name) throw new HttpError(400, "Name is required");
          db.prepare("UPDATE players SET name = ? WHERE id = ?").run(name, req.player.id);
          return { player: { id: req.player.id, name, platform: req.player.platform } };
        },
      });
    }

    // Deletes the player and all data of the player: scores, memberships and
    // handicaps. A group of the player goes to the member who joined first. A
    // group with no other member is deleted.
    authed.delete("/api/me", async (req, reply) => {
      const me = req.player.id;
      tx(() => {
        const owned = db.prepare("SELECT id FROM groups WHERE owner_id = ?").all(me) as { id: string }[];
        for (const g of owned) {
          const next = db
            .prepare(
              "SELECT player_id FROM memberships WHERE group_id = ? AND player_id != ? ORDER BY joined_at, player_id LIMIT 1",
            )
            .get(g.id, me) as { player_id: string } | undefined;
          if (next) db.prepare("UPDATE groups SET owner_id = ? WHERE id = ?").run(next.player_id, g.id);
          else db.prepare("DELETE FROM groups WHERE id = ?").run(g.id);
        }
        // A course stays with its group. The group owner gets the courses that the player made.
        db.prepare(
          "UPDATE courses SET created_by = (SELECT owner_id FROM groups WHERE id = courses.group_id) WHERE created_by = ?",
        ).run(me);
        db.prepare("DELETE FROM players WHERE id = ?").run(me);
      });
      return reply.code(204).send();
    });

    // -- scores --

    authed.put<{
      Params: { date: string };
      Body: { count: number; metric: string; source: string };
    }>(
      "/api/scores/:date",
      {
        schema: {
          params: { type: "object", properties: { date: dateSchema } },
          body: {
            type: "object",
            required: ["count", "metric", "source"],
            properties: {
              count: { type: "integer", minimum: 0, maximum: MAX_COUNT },
              metric: { enum: ["unlocks", "pickups"] },
              source: { enum: ["auto", "manual"] },
            },
          },
        },
      },
      async (req) => {
        const { date } = req.params;
        if (!isDate(date)) throw new HttpError(400, "Bad date");
        // Allow one day of slack for time zones ahead of the client's own clock.
        if (date > addDays(localToday(req), 1)) throw new HttpError(400, "Date is in the future");
        const { count, metric, source } = req.body;
        const existing = db
          .prepare("SELECT source FROM scores WHERE player_id = ? AND date = ?")
          .get(req.player.id, date) as { source: string } | undefined;
        // A number the player typed in wins over a later automatic sync.
        if (existing?.source === "manual" && source === "auto") {
          return { saved: false, reason: "manual score kept" };
        }
        db.prepare(
          `INSERT INTO scores (player_id, date, count, metric, source, updated_at)
           VALUES (?, ?, ?, ?, ?, ?)
           ON CONFLICT (player_id, date) DO UPDATE SET
             count = excluded.count, metric = excluded.metric,
             source = excluded.source, updated_at = excluded.updated_at`,
        ).run(req.player.id, date, count, metric, source, now());
        return { saved: true };
      },
    );

    authed.get<{ Querystring: { from?: string; to?: string } }>("/api/scores", async (req) => {
      const to = isDate(req.query.to) ? req.query.to : localToday(req);
      const from = isDate(req.query.from) ? req.query.from : addDays(to, -30);
      const rows = db
        .prepare(
          "SELECT date, count, metric, source FROM scores WHERE player_id = ? AND date BETWEEN ? AND ? ORDER BY date DESC",
        )
        .all(req.player.id, from, to);
      return { scores: rows };
    });

    // -- groups --

    const groupSummary = (groupId: string, today: string) => {
      const g = db
        .prepare("SELECT id, name, invite_code, owner_id, created_at FROM groups WHERE id = ?")
        .get(groupId) as { id: string; name: string; invite_code: string; owner_id: string };
      const members = (
        db
          .prepare(
            `SELECT p.id, p.name, p.platform FROM memberships m JOIN players p ON p.id = m.player_id
             WHERE m.group_id = ? ORDER BY p.name`,
          )
          .all(groupId) as { id: string; name: string; platform: string }[]
      ).map((m) => ({ ...m, handicap: currentHandicap(groupId, m.id, today) }));
      const courses = (
        db
          .prepare("SELECT id, name, start_date, layout, created_by FROM courses WHERE group_id = ? ORDER BY start_date DESC")
          .all(groupId) as unknown as (CourseRow & { created_by: string })[]
      ).map((c) => ({ ...courseInfo(c, today), createdBy: c.created_by }));
      return {
        id: g.id,
        name: g.name,
        inviteCode: g.invite_code,
        ownerId: g.owner_id,
        members,
        courses,
      };
    };

    const currentHandicap = (groupId: string, playerId: string, today: string) => {
      // The latest value, including one that starts tomorrow, so the player sees their change.
      const r = db
        .prepare(
          `SELECT value, effective_date FROM handicaps WHERE group_id = ? AND player_id = ?
           ORDER BY effective_date DESC LIMIT 1`,
        )
        .get(groupId, playerId) as { value: number; effective_date: string } | undefined;
      return r ? r.value : 0;
    };


    const addMember = (groupId: string, playerId: string, handicap: number) => {
      db.prepare("INSERT INTO memberships (group_id, player_id, joined_at) VALUES (?, ?, ?)").run(
        groupId,
        playerId,
        now(),
      );
      // The starting handicap applies to every day, including days before joining.
      db.prepare(
        `INSERT INTO handicaps (group_id, player_id, effective_date, value, source, created_at)
         VALUES (?, ?, '0000-01-01', ?, 'start', ?)`,
      ).run(groupId, playerId, handicap, now());
    };

    // A player plays one round at a time: when the player joins or starts a
    // round, the player leaves each other group with a round that is not
    // finished. A finished round stays in the history.
    const leaveOpenRounds = (playerId: string, exceptGroupId: string, today: string) => {
      db.prepare(
        `DELETE FROM memberships WHERE player_id = ? AND group_id <> ? AND group_id IN (
           SELECT c.group_id FROM courses c JOIN holes h ON h.course_id = c.id
           GROUP BY c.id HAVING MAX(h.date) >= ?)`,
      ).run(playerId, exceptGroupId, today);
    };

    authed.get("/api/groups", async (req) => {
      const today = localToday(req);
      const ids = db
        .prepare(
          `SELECT g.id FROM groups g JOIN memberships m ON m.group_id = g.id
           WHERE m.player_id = ? ORDER BY g.name`,
        )
        .all(req.player.id) as { id: string }[];
      return { groups: ids.map((r) => groupSummary(r.id, today)) };
    });

    authed.post<{ Body: { name: string; handicap: number } }>(
      "/api/groups",
      {
        schema: {
          body: {
            type: "object",
            required: ["name", "handicap"],
            properties: { name: nameSchema, handicap: handicapSchema },
          },
        },
      },
      async (req, reply) => {
        const id = randomUUID();
        tx(() => {
          let code = inviteCode();
          while (db.prepare("SELECT 1 FROM groups WHERE invite_code = ?").get(code)) code = inviteCode();
          db.prepare(
            "INSERT INTO groups (id, name, invite_code, owner_id, created_at) VALUES (?, ?, ?, ?, ?)",
          ).run(id, req.body.name.trim(), code, req.player.id, now());
          addMember(id, req.player.id, req.body.handicap);
        });
        return reply.code(201).send({ group: groupSummary(id, localToday(req)) });
      },
    );

    authed.post<{ Body: { code: string; handicap: number } }>(
      "/api/groups/join",
      {
        schema: {
          body: {
            type: "object",
            required: ["code", "handicap"],
            properties: { code: { type: "string", minLength: 4, maxLength: 12 }, handicap: handicapSchema },
          },
        },
      },
      async (req) => {
        const code = req.body.code.trim().toUpperCase();
        const g = db.prepare("SELECT id FROM groups WHERE invite_code = ?").get(code) as
          | { id: string }
          | undefined;
        if (!g) throw new HttpError(404, "No group has that invite code");
        const already = db
          .prepare("SELECT 1 FROM memberships WHERE group_id = ? AND player_id = ?")
          .get(g.id, req.player.id);
        if (!already) {
          tx(() => {
            addMember(g.id, req.player.id, req.body.handicap);
            leaveOpenRounds(req.player.id, g.id, localToday(req));
          });
        }
        return { group: groupSummary(g.id, localToday(req)) };
      },
    );

    authed.get<{ Params: { id: string } }>("/api/groups/:id", async (req) => {
      requireMember(req.params.id, req.player.id);
      return { group: groupSummary(req.params.id, localToday(req)) };
    });

    authed.delete<{ Params: { id: string } }>("/api/groups/:id/membership", async (req, reply) => {
      requireMember(req.params.id, req.player.id);
      db.prepare("DELETE FROM memberships WHERE group_id = ? AND player_id = ?").run(
        req.params.id,
        req.player.id,
      );
      return reply.code(204).send();
    });

    // -- handicaps --

    authed.get<{ Params: { id: string } }>("/api/groups/:id/handicap", async (req) => {
      requireMember(req.params.id, req.player.id);
      const today = localToday(req);
      const history = db
        .prepare(
          `SELECT effective_date AS effectiveDate, value, source FROM handicaps
           WHERE group_id = ? AND player_id = ? ORDER BY effective_date`,
        )
        .all(req.params.id, req.player.id);
      // Suggestion window: the last N complete days (today is still in progress).
      const to = addDays(today, -1);
      const from = addDays(today, -SUGGESTION_WINDOW_DAYS);
      // Each day counts as the normal day that it shows: the count scaled back
      // from the target of that day in this group. A day with no course counts as it is.
      const rows = db
        .prepare(
          `SELECT s.count, h.par, h.difficulty FROM scores s
           LEFT JOIN holes h ON h.date = s.date AND h.course_id =
             (SELECT c.id FROM holes h2 JOIN courses c ON c.id = h2.course_id
               WHERE c.group_id = ? AND h2.date = s.date ORDER BY c.start_date DESC LIMIT 1)
           WHERE s.player_id = ? AND s.date BETWEEN ? AND ?`,
        )
        .all(req.params.id, req.player.id, from, to) as {
        count: number;
        par: number | null;
        difficulty: Difficulty | null;
      }[];
      const counts = rows.map((r) => normalDayOf(r.count, r.par ?? 0, r.difficulty ?? "normal"));
      const s = suggestHandicap(counts);
      return {
        current: currentHandicap(req.params.id, req.player.id, today),
        history,
        suggestion: s
          ? {
              value: s.suggested,
              daysUsed: s.used,
              daysAvailable: counts.length,
              explanation: `Average of your best ${s.used} of the last ${counts.length} days you scored, scaled by the target of each day.`,
            }
          : null,
        suggestionNeedsDays: s ? 0 : 3 - counts.length,
      };
    });

    authed.put<{ Params: { id: string }; Body: { handicap: number; source: string } }>(
      "/api/groups/:id/handicap",
      {
        schema: {
          body: {
            type: "object",
            required: ["handicap", "source"],
            properties: { handicap: handicapSchema, source: { enum: ["manual", "suggestion"] } },
          },
        },
      },
      async (req) => {
        requireMember(req.params.id, req.player.id);
        // Changes start tomorrow, so nobody can rescue a bad day after the fact.
        const effective = addDays(localToday(req), 1);
        db.prepare(
          `INSERT INTO handicaps (group_id, player_id, effective_date, value, source, created_at)
           VALUES (?, ?, ?, ?, ?, ?)
           ON CONFLICT (group_id, player_id, effective_date) DO UPDATE SET
             value = excluded.value, source = excluded.source, created_at = excluded.created_at`,
        ).run(req.params.id, req.player.id, effective, req.body.handicap, req.body.source, now());
        return { handicap: req.body.handicap, effectiveDate: effective };
      },
    );

    // -- courses --

    authed.post<{
      Params: { id: string };
      Body: {
        name?: string; startDate: string; layout?: string; weekdayPar?: number; weekendPar?: number; difficulty?: Difficulty;
      };
    }>(
      "/api/groups/:id/courses",
      {
        schema: {
          body: {
            type: "object",
            required: ["startDate"],
            properties: {
              name: nameSchema,
              startDate: dateSchema,
              layout: { type: "string", maxLength: 40 },
              weekdayPar: parSchema,
              weekendPar: parSchema,
              difficulty: difficultySchema,
            },
          },
        },
      },
      async (req, reply) => {
        requireMember(req.params.id, req.player.id);
        const { startDate } = req.body;
        if (!isDate(startDate)) throw new HttpError(400, "Bad start date");
        const { layout, pars } = parsFor(startDate, req.body);
        const name = req.body.name ?? layout?.name;
        if (!name) throw new HttpError(400, "Name is required");
        const id = tx(() =>
          insertCourse(req.params.id, name, startDate, layout?.id ?? null, pars, req.player.id, req.body.difficulty),
        );
        return reply
          .code(201)
          .send({ course: courseInfo({ id, name, start_date: startDate, layout: layout?.id ?? null }, localToday(req)) });
      },
    );

    // A new round with a new group: the player can then invite friends. The
    // group is not a thing that players see. They see the round.
    authed.post<{ Body: { layout: string; startDate: string; handicap: number; difficulty?: Difficulty } }>(
      "/api/rounds",
      {
        schema: {
          body: {
            type: "object",
            required: ["layout", "startDate", "handicap"],
            properties: {
              layout: { type: "string", maxLength: 40 },
              startDate: dateSchema,
              handicap: handicapSchema,
              difficulty: difficultySchema,
            },
          },
        },
      },
      async (req, reply) => {
        const { startDate, handicap } = req.body;
        if (!isDate(startDate)) throw new HttpError(400, "Bad start date");
        const { layout, pars } = parsFor(startDate, req.body);
        const groupId = randomUUID();
        const courseId = tx(() => {
          let code = inviteCode();
          while (db.prepare("SELECT 1 FROM groups WHERE invite_code = ?").get(code)) code = inviteCode();
          db.prepare(
            "INSERT INTO groups (id, name, invite_code, owner_id, created_at) VALUES (?, ?, ?, ?, ?)",
          ).run(groupId, `${req.player.name}'s round`.slice(0, 40), code, req.player.id, now());
          addMember(groupId, req.player.id, handicap);
          leaveOpenRounds(req.player.id, groupId, localToday(req));
          return insertCourse(groupId, layout!.name, startDate, layout!.id, pars, req.player.id, req.body.difficulty);
        });
        const group = groupSummary(groupId, localToday(req));
        return reply.code(201).send({ group, course: group.courses.find((c) => c.id === courseId) });
      },
    );

    authed.patch<{ Params: { id: string; hole: string }; Body: { par: number } }>(
      "/api/courses/:id/holes/:hole",
      { schema: { body: { type: "object", required: ["par"], properties: { par: parSchema } } } },
      async (req) => {
        const c = courseRow(req.params.id);
        requireMember(c.group_id, req.player.id);
        if (c.created_by !== req.player.id) throw new HttpError(403, "Only the course creator can change par");
        // A round on a course of the catalog has the pars of the real holes.
        if (c.layout) throw new HttpError(403, "The pars of a real course do not change");
        const hole = Number(req.params.hole);
        const r = db
          .prepare("UPDATE holes SET par = ? WHERE course_id = ? AND hole = ?")
          .run(req.body.par, c.id, hole);
        if (r.changes === 0) throw new HttpError(404, "Hole not found");
        return { hole, par: req.body.par };
      },
    );

    // The difficulty of a round. As a handicap change, it starts on the next
    // day: the holes that are finished and the hole of today keep their targets.
    authed.put<{ Params: { id: string }; Body: { difficulty: Difficulty } }>(
      "/api/courses/:id/difficulty",
      { schema: { body: { type: "object", required: ["difficulty"], properties: { difficulty: difficultySchema } } } },
      async (req) => {
        const c = courseRow(req.params.id);
        requireMember(c.group_id, req.player.id);
        if (c.created_by !== req.player.id) {
          throw new HttpError(403, "Only the player who started the round can change its difficulty");
        }
        const today = localToday(req);
        const r = db.prepare("UPDATE holes SET difficulty = ? WHERE course_id = ? AND date > ?").run(req.body.difficulty, c.id, today);
        if (r.changes === 0) throw new HttpError(409, "The round has no more holes after today. Change the difficulty of the next round.");
        const next = addDays(today, 1);
        return { difficulty: req.body.difficulty, effectiveDate: next < c.start_date ? c.start_date : next };
      },
    );

    authed.get<{ Params: { id: string } }>("/api/courses/:id/leaderboard", async (req) => {
      const c = courseRow(req.params.id);
      requireMember(c.group_id, req.player.id);
      const holes = db
        .prepare("SELECT hole, date, par, difficulty FROM holes WHERE course_id = ? ORDER BY hole")
        .all(c.id) as unknown as HoleDef[];
      const first = holes[0].date;
      const last = holes[holes.length - 1].date;
      const members = db
        .prepare(
          `SELECT p.id, p.name FROM memberships m JOIN players p ON p.id = m.player_id WHERE m.group_id = ?`,
        )
        .all(c.group_id) as { id: string; name: string }[];
      const hcpStmt = db.prepare(
        `SELECT effective_date AS effectiveDate, value FROM handicaps
         WHERE group_id = ? AND player_id = ? ORDER BY effective_date`,
      );
      const scoreStmt = db.prepare(
        "SELECT date, count, metric, source FROM scores WHERE player_id = ? AND date BETWEEN ? AND ?",
      );
      const cards = members.map((m) => {
        const history = hcpStmt.all(c.group_id, m.id) as unknown as HandicapRow[];
        const scores = scoreStmt.all(m.id, first, last) as unknown as ScoreRow[];
        return buildCard(m, holes, history, new Map(scores.map((s) => [s.date, s])));
      });
      return {
        course: { ...courseInfo(c, localToday(req)), createdBy: c.created_by, groupId: c.group_id },
        holes,
        leaderboard: rankCards(cards),
      };
    });
  });

  // ---- links into the apps ---------------------------------------------

  // Universal Links: iOS opens /r/<code> in the app when the app is on the phone.
  if (opts.appleAppIds?.length) {
    app.get("/.well-known/apple-app-site-association", async (_req, reply) =>
      reply.type("application/json").send({
        applinks: { details: [{ appIDs: opts.appleAppIds, components: [{ "/": "/r/*", comment: "Round invites" }] }] },
      }),
    );
  }

  // Android App Links: the same for Android.
  if (opts.androidCertFingerprints?.length) {
    app.get("/.well-known/assetlinks.json", async () => [
      {
        relation: ["delegate_permission/common.handle_all_urls"],
        target: {
          namespace: "android_app",
          package_name: "com.phonegolf.app",
          sha256_cert_fingerprints: opts.androidCertFingerprints,
        },
      },
    ]);
  }

  // ---- web leaderboard (static files) ----------------------------------

  if (opts.webDir && existsSync(opts.webDir)) {
    app.register(fastifyStatic, { root: opts.webDir });
    const page = readFileSync(join(opts.webDir, "index.html"), "utf8");
    const attr = (v: string) => v.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
    // The page with a preview for chat apps and social sites: "Join Ann's round".
    // The image and the page address must be absolute, so they come from the request.
    const withPreview = (req: FastifyRequest, title: string, description: string) => {
      const base = origin(req);
      const url = base + req.url.split("?")[0];
      const tags = [
        `<meta property="og:type" content="website">`,
        `<meta property="og:site_name" content="Phone Golf">`,
        `<meta property="og:title" content="${attr(title)}">`,
        `<meta property="og:description" content="${attr(description)}">`,
        `<meta property="og:url" content="${attr(url)}">`,
        `<meta property="og:image" content="${attr(base)}/img/og.png">`,
        `<meta property="og:image:width" content="1200">`,
        `<meta property="og:image:height" content="630">`,
        `<meta property="og:image:alt" content="Phone Golf: a golf flag on a green">`,
        `<meta name="twitter:card" content="summary_large_image">`,
        `<meta name="twitter:title" content="${attr(title)}">`,
        `<meta name="twitter:description" content="${attr(description)}">`,
        `<meta name="twitter:image" content="${attr(base)}/img/og.png">`,
      ].join("\n  ");
      // A function: "$" in a name is text, not a replacement pattern.
      return page.replace("<!--preview-->", () => tags);
    };
    const tagline = "Each day is a hole. Fewest phone pickups wins.";

    // The homepage, with the preview. fastify-static gives the other files.
    app.get("/", async (req, reply) => reply.type("text/html").send(withPreview(req, "Phone Golf", tagline)));

    // The invite link. The web page shows the round and a way to join.
    app.get<{ Params: { code: string } }>("/r/:code", async (req, reply) => {
      const g = db
        .prepare(
          "SELECT g.id, p.name AS host FROM groups g JOIN players p ON p.id = g.owner_id WHERE g.invite_code = ?",
        )
        .get(req.params.code.toUpperCase()) as { id: string; host: string } | undefined;
      const course = g
        ? (db
            .prepare("SELECT name FROM courses WHERE group_id = ? ORDER BY start_date DESC LIMIT 1")
            .get(g.id) as { name: string } | undefined)
        : undefined;
      const html = g
        ? withPreview(
            req,
            `Join ${g.host}'s round of Phone Golf`,
            `${course ? course.name + ". " : ""}${tagline}`,
          )
        : withPreview(req, "Phone Golf", tagline);
      return reply.type("text/html").send(html);
    });

    // The privacy policy and the terms of use. The apps and the store pages link here.
    app.get("/privacy", async (_req, reply) => reply.type("text/html").sendFile("privacy.html"));
    app.get("/terms", async (_req, reply) => reply.type("text/html").sendFile("terms.html"));

    // A browser signs in with a code from the app.
    app.get("/link", async (req, reply) =>
      reply.type("text/html").send(withPreview(req, "Phone Golf", "Use Phone Golf on your computer.")),
    );
  }

  return { app, db };
}
