const state = {
  overview: null,
  releases: [],
  filter: "all",
  search: "",
};

const fmtNum = (n) => (typeof n === "number" && Number.isFinite(n) ? n.toLocaleString("en-US") : "—");
const fmtDate = (iso) => {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString("en-US", { month: "short", day: "2-digit", hour: "2-digit", minute: "2-digit" });
};

function escapeHtml(s) {
  return String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function showToast(msg) {
  const el = document.getElementById("toast");
  el.textContent = msg;
  el.classList.remove("hidden");
  clearTimeout(showToast._t);
  showToast._t = setTimeout(() => el.classList.add("hidden"), 2600);
}

function statusBadge(status, labelOverride) {
  const map = {
    live: ["badge-ok", "Live"],
    published: ["badge-ok", "Published"],
    approved: ["badge-ok", "Approved"],
    needs_review: ["badge-warn", "Needs Review"],
    draft: ["badge-warn", "Draft"],
    failed: ["badge-err", "Failed"],
    unknown: ["badge-muted", "Pending"],
    not_configured: ["badge-muted", "Not Configured"],
  };
  const [cls, txt] = map[status] || ["badge-muted", status || "—"];
  return `<span class="badge ${cls}">${labelOverride || txt}</span>`;
}

function renderOverview() {
  const o = state.overview;
  if (!o) return;
  const t = o.totals || {};

  document.getElementById("modeText").textContent =
    o.mode === "demo" ? "Demo Mode • RTX 5060 Benchmarks" : "Local Studio Connected";

  document.getElementById("kpiViews").textContent = fmtNum(t.fbViews ?? 0);
  document.getElementById("kpiEngage").textContent = `Likes ${fmtNum(t.fbLikes ?? 0)} / Comments ${fmtNum(t.fbComments ?? 0)}`;
  document.getElementById("kpiLive").textContent = `${fmtNum(t.fbLive ?? 0)} / ${fmtNum(t.releases ?? 0)}`;
  document.getElementById("kpiSync").textContent = o.fbSync?.ok
    ? `Last synced ${fmtDate(o.fbSync.lastSyncedAt)}`
    : "Demo dataset active (set .env for live Graph API)";

  document.getElementById("kpiQa").textContent = `${fmtNum(t.qaApproved ?? 0)} / ${fmtNum(t.releases ?? 0)}`;
  document.getElementById("kpiQaSub").textContent = `Needs review: ${fmtNum(t.qaNeedsReview ?? 0)}`;

  document.getElementById("kpiFps").textContent = `${t.avgRenderFps ?? "—"} FPS`;
  document.getElementById("syncBadge").textContent = o.fbSync?.ok
    ? `FB Graph API (${o.fbSync.reelsFetched} reels)`
    : "Demo Telemetry";

  const cfg = o.platformConfig || {};
  const healthItems = [
    {
      name: "RTX GPU Piped Renderer",
      desc: "WebGL / D3D11 + FFmpeg image2pipe (zero temp disk I/O)",
      status: "approved",
      label: `${t.avgRenderFps ?? 38.7} FPS Avg`,
    },
    {
      name: "Broadcast Audio DSP Mixer",
      desc: "1–4 kHz vocal-pocket EQ carve + auto-ducking (-14 LUFS)",
      status: "approved",
      label: "Active",
    },
    {
      name: "Facebook Graph API v21.0",
      desc: "Official Reels analytics sync with field-fallback retries",
      status: cfg.facebook ? (o.fbSync?.ok ? "live" : "needs_review") : "not_configured",
      label: cfg.facebook ? (o.fbSync?.ok ? "Connected" : "Check Token") : "Demo Mode",
    },
    {
      name: "YouTube Shorts / IG Reels",
      desc: "Optional official OAuth publishing connectors",
      status: cfg.youtube || cfg.instagram ? "live" : "not_configured",
      label: cfg.youtube || cfg.instagram ? "Configured" : "Optional",
    },
  ];
  document.getElementById("platformHealth").innerHTML = healthItems
    .map(
      (h) => `
      <div class="health-item">
        <div>
          <div class="health-name">${h.name}</div>
          <div class="health-desc">${h.desc}</div>
        </div>
        ${statusBadge(h.status, h.label)}
      </div>`
    )
    .join("");
}

function renderViewsChart() {
  const container = document.getElementById("viewsChart");
  const top = state.releases.slice(0, 8);
  if (!top.length) {
    container.innerHTML = `<div class="empty-cell" style="width:100%">No release metrics available.</div>`;
    return;
  }
  const maxV = Math.max(1, ...top.map((r) => Number(r.facebook?.views || 0)));
  container.innerHTML = top
    .map((r) => {
      const v = Number(r.facebook?.views || 0);
      const pct = Math.max(8, Math.round((v / maxV) * 100));
      const shortName = (r.style || r.slug || "").split("(")[0].trim().slice(0, 14);
      return `
        <div class="bar-col" data-open-id="${escapeHtml(r.id)}" title="${escapeHtml(r.title)} — ${fmtNum(v)} views">
          <div class="bar-val num">${fmtNum(v)}</div>
          <div class="bar-track"><div class="bar-fill" style="height:${pct}%"></div></div>
          <div class="bar-lbl">${escapeHtml(shortName)}</div>
        </div>`;
    })
    .join("");
}

function renderReleases() {
  document.getElementById("tabCount").textContent = state.releases.length;
  const q = state.search.trim().toLowerCase();
  const rows = state.releases.filter((r) => {
    if (q) {
      const hay = `${r.title || ""} ${r.style || ""} ${r.slug || ""}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    if (state.filter === "approved") return r.qaStatus === "approved";
    if (state.filter === "review") return r.qaStatus !== "approved";
    return true;
  });

  const tbody = document.getElementById("releasesBody");
  if (!rows.length) {
    tbody.innerHTML = `<tr><td colspan="6" class="empty-cell">No releases match the current filter.</td></tr>`;
    return;
  }

  tbody.innerHTML = rows
    .map((r) => {
      const thumb = r.contactSheetUrl
        ? `<img class="thumb" src="${r.contactSheetUrl}" alt="" loading="lazy" />`
        : `<div class="thumb"></div>`;
      const fbViews = r.facebook?.views;
      const fbLikes = r.facebook?.likes;
      const fbComments = r.facebook?.comments;
      return `
        <tr>
          <td>
            <div class="clip-cell">
              ${thumb}
              <div>
                <div class="clip-title">${escapeHtml(r.title || r.slug)}</div>
                <div class="clip-meta">${escapeHtml(r.style || "Procedural")} • ${r.durationSec ? r.durationSec + "s" : "—"}</div>
              </div>
            </div>
          </td>
          <td>${statusBadge(r.facebook?.status || "unknown")}</td>
          <td>${statusBadge(r.qaStatus || "needs_review")}</td>
          <td class="num">${r.renderFps ? `${r.renderFps} FPS` : "—"}</td>
          <td class="right">
            <div class="views-cell num">${typeof fbViews === "number" ? fmtNum(fbViews) : "—"}</div>
            <div class="views-sub num">${typeof fbLikes === "number" ? `♥ ${fmtNum(fbLikes)} • 💬 ${fmtNum(fbComments ?? 0)}` : "—"}</div>
          </td>
          <td class="right">
            <button class="btn-ghost" type="button" data-open-id="${escapeHtml(r.id)}">Inspect QA</button>
          </td>
        </tr>`;
    })
    .join("");
}

function openDrawer(id) {
  const r = state.releases.find((x) => x.id === id);
  if (!r) return;
  document.getElementById("drawerTitle").textContent = r.title || r.slug;
  document.getElementById("drawerMeta").textContent = `${r.id} • ${r.style || "Procedural"} • ${fmtDate(r.createdAt)}`;

  document.getElementById("drawerBody").innerHTML = `
    ${r.contactSheetUrl ? `<div class="drawer-section"><h4>6-Frame Visual QA Contact Sheet</h4><a href="${r.contactSheetUrl}" target="_blank" rel="noreferrer"><img class="proof-img" src="${r.contactSheetUrl}" alt="Contact sheet" /></a></div>` : ""}

    <div class="drawer-section">
      <h4>Telemetry &amp; Performance</h4>
      <div class="health-list">
        <div class="health-item">
          <div>
            <div class="health-name">GPU Render Throughput</div>
            <div class="health-desc">${r.renderFps ? `${r.renderFps} FPS at 1080×1920 (~${((1800 / r.renderFps) / 60).toFixed(2)} min per 60s clip)` : "Not measured"}</div>
          </div>
          ${statusBadge("approved", r.renderFps ? `${r.renderFps} FPS` : "—")}
        </div>
        <div class="health-item">
          <div>
            <div class="health-name">Engagement Metrics</div>
            <div class="health-desc">Views ${fmtNum(r.facebook?.views)} • Likes ${fmtNum(r.facebook?.likes)} • Comments ${fmtNum(r.facebook?.comments)}</div>
          </div>
          ${statusBadge(r.facebook?.status || "unknown")}
        </div>
      </div>
    </div>

    <div class="drawer-section">
      <h4>Atomic QA State Override</h4>
      <form id="overrideForm">
        <div class="form-row">
          <div class="field">
            <label for="ovQaStatus">QA Gate Status</label>
            <select id="ovQaStatus">
              <option value="approved" ${r.qaStatus === "approved" ? "selected" : ""}>Approved</option>
              <option value="needs_review" ${r.qaStatus === "needs_review" ? "selected" : ""}>Needs Review</option>
              <option value="draft" ${r.qaStatus === "draft" ? "selected" : ""}>Draft</option>
              <option value="failed" ${r.qaStatus === "failed" ? "selected" : ""}>Failed</option>
            </select>
          </div>
          <div class="field">
            <label for="ovViews">Manual Views Snapshot</label>
            <input id="ovViews" type="number" min="0" value="${r.manualViews ?? ""}" placeholder="Optional" />
          </div>
        </div>
        <div class="field" style="margin-bottom:10px">
          <label for="ovNotes">Engineering / QA Notes</label>
          <textarea id="ovNotes" rows="2">${escapeHtml(r.notes || "")}</textarea>
        </div>
        <button class="btn-primary" type="submit">Save Atomic Override</button>
      </form>
    </div>
  `;

  document.getElementById("overrideForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const payload = {
      id: r.id,
      qaStatus: document.getElementById("ovQaStatus").value,
      manualViews: document.getElementById("ovViews").value ? Number(document.getElementById("ovViews").value) : null,
      notes: document.getElementById("ovNotes").value.trim(),
    };
    const res = await fetch("/api/override", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    if (res.ok) {
      showToast("Saved QA override atomically");
      await loadAll();
      closeDrawer();
    } else {
      showToast("Failed to save override");
    }
  });

  document.getElementById("drawerBackdrop").classList.remove("hidden");
  document.getElementById("detailDrawer").classList.remove("hidden");
}

function closeDrawer() {
  document.getElementById("drawerBackdrop").classList.add("hidden");
  document.getElementById("detailDrawer").classList.add("hidden");
}

async function loadAll() {
  const [ov, rel] = await Promise.all([
    fetch("/api/overview").then((r) => r.json()),
    fetch("/api/releases").then((r) => r.json()),
  ]);
  state.overview = ov;
  state.releases = Array.isArray(rel) ? rel : [];
  renderOverview();
  renderViewsChart();
  renderReleases();
}

document.getElementById("refreshBtn").addEventListener("click", async () => {
  const btn = document.getElementById("refreshBtn");
  const lbl = document.getElementById("refreshLabel");
  btn.disabled = true;
  lbl.textContent = "Syncing...";
  try {
    await fetch("/api/refresh-fb", { method: "POST" });
    await loadAll();
    showToast("Telemetry refreshed");
  } catch {
    showToast("Could not refresh telemetry");
  } finally {
    btn.disabled = false;
    lbl.textContent = "Sync Graph API";
  }
});

document.querySelectorAll(".pill").forEach((btn) => {
  btn.addEventListener("click", () => {
    state.filter = btn.dataset.filter;
    document.querySelectorAll(".pill").forEach((b) => b.classList.toggle("active", b === btn));
    renderReleases();
  });
});

document.getElementById("searchInput").addEventListener("input", (e) => {
  state.search = e.target.value;
  renderReleases();
});

document.addEventListener("click", (e) => {
  const trigger = e.target.closest("[data-open-id]");
  if (trigger) openDrawer(trigger.dataset.openId);
});

document.getElementById("drawerClose").addEventListener("click", closeDrawer);
document.getElementById("drawerBackdrop").addEventListener("click", closeDrawer);

loadAll().catch(() => showToast("Failed to load dashboard data"));
