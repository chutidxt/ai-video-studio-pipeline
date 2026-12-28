import http from "node:http";
import fs from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";

const dashboardDir = import.meta.dirname;
const repoRoot = path.resolve(dashboardDir, "..");

try {
  process.loadEnvFile(path.join(repoRoot, ".env"));
} catch (error) {
  if (error.code !== "ENOENT") console.warn("Could not load .env configuration.");
}

const env = (key) => process.env[key]?.trim();
const port = Number(process.env.PORT || 3737);
const releasesDir = env("RELEASES_DIR") ? path.resolve(env("RELEASES_DIR")) : null;
const overridesPath = env("OVERRIDES_PATH")
  ? path.resolve(env("OVERRIDES_PATH"))
  : path.join(dashboardDir, "data", "overrides.json");
const demoReleasesPath = path.join(dashboardDir, "demo-data", "releases.json");

const roots = {
  assets: path.join(repoRoot, "docs", "assets"),
  ...(releasesDir ? { releases: releasesDir } : {}),
};

const pageId = env("FB_PAGE_ID");
const pageToken = env("FB_PAGE_ACCESS_TOKEN");
const facebookConfigured = Boolean(pageId && pageToken);

const mime = new Map([
  [".mp4", "video/mp4"],
  [".png", "image/png"],
  [".jpg", "image/jpeg"],
  [".jpeg", "image/jpeg"],
  [".html", "text/html; charset=utf-8"],
  [".css", "text/css; charset=utf-8"],
  [".js", "text/javascript; charset=utf-8"],
]);

const qaStatuses = new Set(["approved", "needs_review", "failed", "draft"]);
const count = (value) => (Number.isSafeInteger(value) && value >= 0 ? value : null);
const text = (value) => (typeof value === "string" ? value : null);

async function readJson(file, fallback, strict = false) {
  try {
    return JSON.parse((await fs.readFile(file, "utf8")).replace(/^\uFEFF/, ""));
  } catch (error) {
    if (strict && error.code !== "ENOENT") throw error;
    return fallback;
  }
}

async function entries(dir) {
  try {
    return await fs.readdir(dir, { withFileTypes: true });
  } catch (error) {
    if (error.code === "ENOENT") return [];
    throw error;
  }
}

const basicFields = ["id", "title", "description", "created_time", "permalink_url"];
const fullFields = [...basicFields, "views", "likes.summary(true)", "comments.summary(true)", "length", "thumbnails"];

async function graphEdge(edge, signal) {
  let fields = [...fullFields];
  while (true) {
    const url = new URL("https://graph.facebook.com/v21.0/" + encodeURIComponent(pageId) + "/" + edge);
    url.search = new URLSearchParams({ fields: fields.join(","), limit: "50" });
    const response = await fetch(url, {
      headers: { Authorization: "Bearer " + pageToken },
      redirect: "error",
      signal,
    });
    const body = await response.json();
    if (response.ok && !body.error && Array.isArray(body.data)) return { videos: body.data };
    const code = Number(body.error?.code);
    if (code === 100) {
      const rejected = /nonexisting field \(([a-z_]+)\)/i.exec(body.error?.message ?? "")?.[1];
      const remaining = fields.filter((field) => field.split(".")[0] !== rejected);
      if (remaining.length < fields.length && remaining.includes("id")) {
        fields = remaining;
        continue;
      }
      if (fields.some((field) => !basicFields.includes(field))) {
        fields = basicFields;
        continue;
      }
    }
    return {
      error: "Facebook Graph API request failed (HTTP " + response.status
        + (Number.isSafeInteger(code) && code > 0 ? ", code " + code : "") + ").",
    };
  }
}

let facebookCache;
let facebookRequest;
async function fetchFacebook() {
  let error = "Demo mode (configure FB_PAGE_ID and FB_PAGE_ACCESS_TOKEN in .env for live Graph API sync).";
  let videos = [];
  if (facebookConfigured) {
    try {
      const signal = AbortSignal.timeout(15000);
      const primary = await graphEdge("videos", signal);
      const result = primary.videos?.length ? primary : await graphEdge("video_reels", signal).catch(() => ({}));
      videos = result.videos ?? primary.videos ?? [];
      error = result.videos || primary.videos ? null : primary.error ?? result.error ?? error;
    } catch {
      error = "Facebook Graph API request could not be completed.";
    }
  }
  const ok = error === null;
  facebookCache = {
    expiresAt: Date.now() + 5 * 60_000,
    videos,
    fbSync: {
      ok,
      mode: facebookConfigured ? "live" : "demo",
      lastSyncedAt: ok ? new Date().toISOString() : facebookCache?.fbSync.lastSyncedAt ?? null,
      error,
      reelsFetched: videos.length,
    },
  };
  return facebookCache;
}

function facebookSnapshot(refresh = false) {
  if (facebookRequest) return facebookRequest;
  if (!refresh && facebookCache?.expiresAt > Date.now()) return Promise.resolve(facebookCache);
  facebookRequest = fetchFacebook().finally(() => { facebookRequest = null; });
  return facebookRequest;
}

function mediaUrl(root, rel) {
  return "/api/media?root=" + root + "&rel=" + encodeURIComponent(rel);
}

function facebookPermalink(value) {
  try {
    const url = new URL(value, "https://www.facebook.com");
    if (value && url.protocol === "https:" && /^(?:[a-z0-9-]+\.)?facebook\.com$/i.test(url.host)) {
      const videoId = url.searchParams.get("v");
      return url.origin + url.pathname + (/^\d+$/.test(videoId ?? "") ? "?v=" + videoId : "");
    }
  } catch {
    // Missing or invalid Graph permalink.
  }
  return null;
}

async function loadReleases() {
  const overrides = await readJson(overridesPath, {});

  // Built-in Demo Mode when RELEASES_DIR is not configured
  if (!releasesDir) {
    const demo = await readJson(demoReleasesPath, []);
    return demo.map((item) => {
      const ov = Object.hasOwn(overrides ?? {}, item.id) ? overrides[item.id] : null;
      return {
        ...item,
        qaStatus: qaStatuses.has(ov?.qaStatus) ? ov.qaStatus : item.qaStatus,
        manualViews: count(ov?.manualViews) ?? item.manualViews ?? null,
        notes: text(ov?.notes) ?? item.notes ?? null,
        contactSheetUrl: item.contactSheet ? mediaUrl("assets", item.contactSheet) : null,
      };
    });
  }

  const directories = await entries(releasesDir);
  const releases = await Promise.all(directories.filter((entry) => entry.isDirectory()).map(async ({ name: id }) => {
    const dir = path.join(releasesDir, id);
    const [meta, status, files, info] = await Promise.all([
      readJson(path.join(dir, "meta.json"), {}),
      readJson(path.join(dir, "publish-status.json"), {}),
      entries(dir),
      fs.stat(dir),
    ]);
    const names = new Set(files.filter((file) => file.isFile()).map((file) => file.name));
    const videos = [...names].filter((name) => /\.mp4$/i.test(name)).sort();
    if (!meta?.slug && !videos.length) return null;
    const media = (file) => (names.has(file) ? mediaUrl("releases", id + "/" + file) : null);
    const ov = Object.hasOwn(overrides ?? {}, id) ? overrides[id] : null;
    const recordedFb = status?.facebook;
    return {
      id,
      slug: text(meta?.slug) ?? id,
      title: text(meta?.title) ?? id,
      style: text(meta?.style) ?? "procedural",
      renderFps: Number.isFinite(meta?.renderFps) ? meta.renderFps : null,
      durationSec: Number.isFinite(meta?.durationSec) ? meta.durationSec : null,
      createdAt: Number.isFinite(Date.parse(meta?.createdAt)) ? meta.createdAt : info.mtime.toISOString(),
      qaStatus: qaStatuses.has(ov?.qaStatus) ? ov.qaStatus : (names.has("contact-sheet.png") ? "approved" : "needs_review"),
      manualViews: count(ov?.manualViews),
      notes: text(ov?.notes),
      facebook: {
        status: ["published", "failed", "live"].includes(recordedFb?.status) ? recordedFb.status : "unknown",
        videoId: /^\d+$/.test(String(recordedFb?.videoId)) ? String(recordedFb.videoId) : null,
        permalink: facebookPermalink(recordedFb?.permalink),
        views: null,
        likes: null,
        comments: null,
      },
      contactSheetUrl: media("contact-sheet.png") ?? media("contact-sheet.jpg"),
      videoUrl: media(videos.includes(meta?.files?.video) ? meta.files.video : videos[0]),
    };
  }));
  return releases.filter(Boolean).sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
}

const normalize = (value) => String(value ?? "").normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{M}\p{N}]/gu, "");

function matchFacebook(releases, videos) {
  if (!videos.length) return 0;
  const graph = new Map(videos.filter((video) => /^\d+$/.test(String(video?.id))).map((video) => [String(video.id), video]));
  const assigned = new Set();
  let matchedCount = 0;

  for (const release of releases) {
    const direct = graph.get(release.facebook?.videoId);
    if (direct && !assigned.has(String(direct.id))) {
      assigned.add(String(direct.id));
      Object.assign(release.facebook, {
        status: "live",
        videoId: String(direct.id),
        permalink: facebookPermalink(direct.permalink_url) ?? release.facebook.permalink,
        views: count(direct.views),
        likes: count(direct.likes?.summary?.total_count),
        comments: count(direct.comments?.summary?.total_count),
      });
      matchedCount++;
    }
  }

  for (const release of releases.filter((item) => !item.facebook?.videoId)) {
    const needles = [release.title, release.slug].map(normalize).filter(Boolean);
    const hit = [...graph.values()].find((v) => {
      if (assigned.has(String(v.id))) return false;
      const hay = normalize((v.title ?? "") + " " + (v.description ?? ""));
      return needles.some((n) => hay.includes(n));
    });
    if (hit) {
      assigned.add(String(hit.id));
      Object.assign(release.facebook, {
        status: "live",
        videoId: String(hit.id),
        permalink: facebookPermalink(hit.permalink_url) ?? release.facebook.permalink,
        views: count(hit.views),
        likes: count(hit.likes?.summary?.total_count),
        comments: count(hit.comments?.summary?.total_count),
      });
      matchedCount++;
    }
  }
  return matchedCount;
}

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function json(res, status, value) {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
  res.end(JSON.stringify(value));
}

function inside(root, file) {
  const relative = path.relative(root, file);
  return relative !== ".." && !relative.startsWith(".." + path.sep) && !path.isAbsolute(relative);
}

function safeSegment(segment) {
  return segment && segment !== "." && !/[. ]$/.test(segment)
    && !/[<>:"|?*\u0000-\u001f]/.test(segment)
    && !/^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(segment);
}

function byteRange(header, size) {
  const match = /^bytes=(\d*)-(\d*)$/.exec(header);
  if (!match || !size || (!match[1] && !match[2])) return null;
  const start = match[1] ? Number(match[1]) : Math.max(0, size - Number(match[2]));
  const end = match[1] && match[2] ? Math.min(size - 1, Number(match[2])) : size - 1;
  return start < size && start <= end ? { start, end } : null;
}

async function sendFile(req, res, file, type) {
  const handle = await fs.open(file, "r");
  let stream;
  try {
    const info = await handle.stat();
    if (!info.isFile()) throw new HttpError(404, "File not found.");
    const headers = { "Content-Type": type, "Accept-Ranges": "bytes", "Content-Length": info.size };
    const range = req.headers.range;
    const part = range ? byteRange(range, info.size) : undefined;
    if (range && !part) {
      res.writeHead(416, { "Content-Range": "bytes */" + info.size });
      return res.end();
    }
    if (part) {
      headers["Content-Range"] = "bytes " + part.start + "-" + part.end + "/" + info.size;
      headers["Content-Length"] = part.end - part.start + 1;
    }
    res.writeHead(part ? 206 : 200, headers);
    if (req.method === "HEAD" || !info.size) return res.end();
    stream = handle.createReadStream(part);
    res.on("close", () => stream.destroy());
    stream.on("error", () => res.destroy());
    stream.pipe(res);
  } finally {
    if (!stream) await handle.close();
  }
}

async function serveMedia(req, res, params) {
  const key = params.get("root");
  const rel = params.get("rel");
  if (!Object.hasOwn(roots, key) || !rel || !rel.split(/[/\\]/).every(safeSegment)) {
    throw new HttpError(403, "Media path is outside permitted roots.");
  }
  const root = roots[key];
  const file = path.resolve(root, rel);
  if (!inside(root, file)) throw new HttpError(403, "Media path is outside permitted roots.");
  const [canonicalRoot, canonicalFile] = await Promise.all([fs.realpath(root), fs.realpath(file)]);
  if (!inside(canonicalRoot, canonicalFile)) throw new HttpError(403, "Media path is outside permitted roots.");
  const ext = path.extname(file).toLowerCase();
  if (![".mp4", ".png", ".jpg", ".jpeg"].includes(ext) || path.extname(canonicalFile).toLowerCase() !== ext) {
    throw new HttpError(403, "Media type is not permitted.");
  }
  return sendFile(req, res, canonicalFile, mime.get(ext));
}

async function readBodyJson(req) {
  if (req.headers["content-type"]?.split(";")[0].trim().toLowerCase() !== "application/json") {
    throw new HttpError(415, "Expected application/json.");
  }
  const chunks = [];
  let bytes = 0;
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    bytes += chunk.length;
    if (bytes > 16_384) {
      req.resume();
      throw new HttpError(413, "Request body too large.");
    }
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw new HttpError(400, "Invalid JSON.");
  }
}

let overrideWrite = Promise.resolve();
async function saveOverride(req) {
  const body = await readBodyJson(req);
  const fields = ["qaStatus", "manualViews", "notes"];
  if (!body || Array.isArray(body) || typeof body.id !== "string" || !safeSegment(body.id) || /[/\\]/.test(body.id)
    || !fields.some((key) => Object.hasOwn(body, key))
    || Object.keys(body).some((key) => key !== "id" && !fields.includes(key))
    || (Object.hasOwn(body, "qaStatus") && !qaStatuses.has(body.qaStatus))
    || (body.manualViews != null && count(body.manualViews) === null)
    || (Object.hasOwn(body, "notes") && (typeof body.notes !== "string" || body.notes.length > 4000))) {
    throw new HttpError(400, "Invalid override fields.");
  }
  if (!(await loadReleases()).some((release) => release.id === body.id)) {
    throw new HttpError(404, "Release not found.");
  }
  const { id, ...patch } = body;
  const write = overrideWrite.then(async () => {
    const overrides = await readJson(overridesPath, {}, true);
    const saved = { ...(Object.hasOwn(overrides, id) ? overrides[id] : {}), ...patch };
    await fs.mkdir(path.dirname(overridesPath), { recursive: true });
    const tmp = overridesPath + "." + randomUUID() + ".tmp";
    try {
      await fs.writeFile(tmp, JSON.stringify({ ...overrides, [id]: saved }, null, 2) + "\n", { flag: "wx" });
      await fs.rename(tmp, overridesPath);
    } finally {
      await fs.rm(tmp, { force: true });
    }
    return { ok: true, id, ...saved };
  });
  overrideWrite = write.catch(() => {});
  return write;
}

async function overview() {
  const [releases, facebook] = await Promise.all([loadReleases(), facebookSnapshot()]);
  matchFacebook(releases, facebook.videos);
  const sum = (key) => releases.reduce((total, release) => total + (release.facebook?.[key] ?? 0), 0);
  const avgFps = releases.filter((r) => r.renderFps).reduce((s, r, _, a) => s + r.renderFps / a.length, 0);
  return {
    mode: releasesDir ? "local" : "demo",
    totals: {
      releases: releases.length,
      fbLive: releases.filter((r) => ["live", "published"].includes(r.facebook?.status)).length,
      fbViews: sum("views"),
      fbLikes: sum("likes"),
      fbComments: sum("comments"),
      qaApproved: releases.filter((r) => r.qaStatus === "approved").length,
      qaNeedsReview: releases.filter((r) => r.qaStatus !== "approved").length,
      avgRenderFps: Number(avgFps.toFixed(1)),
    },
    fbSync: facebook.fbSync,
    platformConfig: {
      facebook: facebookConfigured,
      instagram: Boolean(env("IG_USER_ID") && facebookConfigured),
      youtube: Boolean(env("YOUTUBE_CLIENT_ID") && env("YOUTUBE_CLIENT_SECRET") && env("YOUTUBE_REFRESH_TOKEN")),
      gpuPipeline: true,
    },
  };
}

const staticFiles = new Map([
  ["/", "index.html"],
  ["/index.html", "index.html"],
  ["/styles.css", "styles.css"],
  ["/app.js", "app.js"],
]);
const apiMethods = new Map([
  ["/api/overview", "GET"],
  ["/api/releases", "GET"],
  ["/api/benchmarks", "GET"],
  ["/api/media", "GET"],
  ["/api/override", "POST"],
  ["/api/refresh-fb", "POST"],
]);

export function createDashboardServer() {
  return http.createServer(async (req, res) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader(
      "Content-Security-Policy",
      "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; frame-ancestors 'none'"
    );
    try {
      const host = req.headers.host ?? "";
      if (!/^(?:127\.0\.0\.1|localhost)(?::\d+)?$/i.test(host)
        || (req.headers.origin && req.headers.origin !== "http://" + host)) {
        throw new HttpError(403, "Only local dashboard requests are permitted.");
      }
      const url = new URL(req.url, "http://localhost");
      const route = url.pathname;
      const method = apiMethods.get(route);
      const canHead = route === "/api/media" || staticFiles.has(route);
      if ((method || canHead) && req.method !== (method ?? "GET") && !(canHead && req.method === "HEAD")) {
        res.setHeader("Allow", canHead ? "GET, HEAD" : method);
        throw new HttpError(405, "Method not allowed.");
      }
      switch (route) {
        case "/api/overview":
          return json(res, 200, await overview());
        case "/api/releases": {
          const [releases, facebook] = await Promise.all([loadReleases(), facebookSnapshot()]);
          matchFacebook(releases, facebook.videos);
          return json(res, 200, releases);
        }
        case "/api/benchmarks": {
          const data = await readJson(path.join(repoRoot, "docs", "assets", "benchmarks.json"), []);
          return json(res, 200, data);
        }
        case "/api/refresh-fb": {
          const [releases, facebook] = await Promise.all([loadReleases(), facebookSnapshot(true)]);
          return json(res, 200, {
            ok: facebook.fbSync.ok,
            fbSync: facebook.fbSync,
            matchedCount: matchFacebook(releases, facebook.videos),
          });
        }
        case "/api/override":
          return json(res, 200, await saveOverride(req));
        case "/api/media":
          return await serveMedia(req, res, url.searchParams);
        default: {
          const name = staticFiles.get(route);
          if (!name) throw new HttpError(404, "Route not found.");
          return await sendFile(req, res, path.join(dashboardDir, "public", name), mime.get(path.extname(name)));
        }
      }
    } catch (error) {
      if (res.headersSent) return res.destroy();
      if (error instanceof HttpError) return json(res, error.status, { error: error.message });
      if (error.code === "ENOENT" || error.code === "ENOTDIR") return json(res, 404, { error: "File not found." });
      return json(res, 500, { error: "Internal server error." });
    }
  });
}

if (import.meta.url === "file:///" + process.argv[1].replace(/\\/g, "/") || process.argv[1]?.endsWith("server.mjs")) {
  const server = createDashboardServer();
  server.listen(port, "127.0.0.1", () => {
    console.log(`Studio Control Dashboard listening on http://127.0.0.1:${server.address().port} (${releasesDir ? "local" : "demo"} mode)`);
  });
  for (const signal of ["SIGINT", "SIGTERM"]) {
    process.on(signal, () => server.close());
  }
}
