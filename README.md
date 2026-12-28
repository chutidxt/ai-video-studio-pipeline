# AI Video Studio Pipeline & Observability Dashboard

[![CI](https://github.com/chutidxt/ai-video-studio-pipeline/actions/workflows/ci.yml/badge.svg)](https://github.com/chutidxt/ai-video-studio-pipeline/actions/workflows/ci.yml)
[![Node.js 20+](https://img.shields.io/badge/Node.js-20%2B-339933?logo=node.js&logoColor=white)](https://nodejs.org/)
[![Python 3.11+](https://img.shields.io/badge/Python-3.11%2B-3776AB?logo=python&logoColor=white)](https://python.org/)
[![Three.js r188](https://img.shields.io/badge/Three.js-r188-000000?logo=three.js&logoColor=white)](https://threejs.org/)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](./LICENSE)

A **hardware-accelerated procedural 2D/3D video rendering pipeline** paired with a **broadcast-grade Python audio DSP mixer** and a **zero-dependency Node.js Studio Control observability dashboard**.

Designed to solve two real bottlenecks in AI-driven code-rendered video production:
1. **Render Latency:** Streams GPU-rendered WebGL / Canvas2D frames from headless Chromium directly into `FFmpeg` over `image2pipe` stdin (zero intermediate JPEG disk I/O), achieving **22.6–52.2 FPS at 1080×1920** on an RTX 5060 — cutting a 60-second video render from **~55 minutes to under 1 minute (~50× speedup)**.
2. **LLM Token Cost:** Decouples reusable rendering, audio DSP, subtitle, and QA modules (`engine/core/`) from lightweight per-episode scene specs, cutting LLM token consumption per generated episode by **~85%**.

---

## Studio Control Room Dashboard

![Studio Control Dashboard Preview](./docs/assets/dashboard-preview.png)

* **Zero-dependency Node.js HTTP server** (`dashboard/server.mjs`) — runs immediately in **Demo Mode** out of the box, or connects to local render folders + the **Facebook Graph API v21.0** via `.env`.
* **Security & Reliability:** Strict canonical-path media sandboxing (path-traversal protection), HTTP byte-range video streaming (`206 Partial Content`), strict CSP headers, graceful Graph API field-fallback retries, and **atomic temp-file + rename JSON state persistence**.

---

## System Architecture

```mermaid
flowchart LR
  A["Episode Script & Beat Spec"] --> B["TTS & Word-Sync<br/>Edge-TTS / Faster-Whisper"]
  B -->|"voice.mp3 + words.json"| C["Broadcast Audio DSP<br/>NumPy / SciPy (-14 LUFS)"]
  B -->|"word timestamps"| D["Pop-in Karaoke Subtitles<br/>ASS Generator"]
  A --> E["Procedural Scene Engine<br/>Three.js WebGL / Canvas2D"]
  E -->|"GPU D3D11 -> image2pipe"| F["FFmpeg Encoder<br/>1080x1920 H.264 + AAC"]
  C -->|"mix.wav (1-4kHz EQ + Ducking)"| F
  D -->|"captions.ass"| F
  F --> G["Final MP4 + 6-Frame QA Sheet"]
  G --> H["Studio Control Dashboard<br/>Node.js + Graph API Telemetry"]
```

---

## Measured RTX 5060 Benchmarks (`1080×1920 @ 30fps`)

All 6 procedural styles were benchmarked end-to-end (TTS synthesis + DSP audio mixing + karaoke caption burning + GPU piped H.264 encoding) on **NVIDIA GeForce RTX 5060 (ANGLE D3D11)**:

| # | Procedural Style | Render Backend | Measured Speed | Est. 60s Clip Time | Est. Token Footprint (Shared Core) |
| :-: | :--- | :--- | :-: | :-: | :-: |
| **01** | **2D Modern** *(Bean-Head + 3D Sobel Plum Ink + DOF)* | WebGL (RTX 5060) | **33.9 FPS** | **~53 sec** | Low (~85% reduction) |
| **02** | **3D Science Cutaway** *(Studio Clearcoat + Nerve Pulses)* | WebGL (RTX 5060) | **40.4 FPS** | **~44 sec** | Medium (reusable `.glb` kit) |
| **03** | **3D Atmospheric Documentary** *(Volumetric Fog + CCTV HUD)* | WebGL (RTX 5060) | **22.6 FPS** | **~1.3 min** | Low–Medium |
| **04** | **3D Voxel / Blocky Story** *(Dynamic Blackout Lighting)* | WebGL (RTX 5060) | **52.2 FPS** | **~35 sec** | Very Low |
| **05** | **2D Cream-Paper Whiteboard** *(Spring Pop-in Cards)* | Canvas2D | **41.1 FPS** | **~44 sec** | Lowest |
| **06** | **2D Atmospheric Night Comedy** *(Fireflies + Viral Banner)* | Canvas2D | **42.1 FPS** | **~43 sec** | Very Low |

> Full raw benchmark telemetry is stored in [`docs/assets/benchmarks.json`](./docs/assets/benchmarks.json).

---

## Visual Style Gallery (Automated 6-Frame QA Contact Sheets)

Every render automatically extracts 6 evenly-spaced frames into a contact sheet for automated or human-in-the-loop visual QA before publishing:

| 01. 2D Modern (3D Sobel Ink + DOF) | 02. 3D Science Cutaway Explainer |
| :---: | :---: |
| ![2D Modern](./docs/assets/sheet_01_2d_modern.jpg) | ![3D Science](./docs/assets/sheet_02_3d_zackd.jpg) |
| **03. 3D Atmospheric Documentary (CCTV HUD)** | **04. 3D Voxel / Blocky Storytelling** |
| ![3D Documentary](./docs/assets/sheet_03_3d_fern_netflix.jpg) | ![3D Voxel](./docs/assets/sheet_04_3d_voxel_roblox.jpg) |
| **05. 2D Cream-Paper Whiteboard** | **06. 2D Atmospheric Night Comedy** |
| ![2D Whiteboard](./docs/assets/sheet_05_2d_whiteboard.jpg) | ![2D Night Comedy](./docs/assets/sheet_06_2d_thai_spooky_comedy.jpg) |

---

## Key Engineering Highlights

* **Zero-Disk Piped GPU Rendering (`engine/core/render_fast.mjs`):** Eliminates the bottleneck of writing 1,800 temporary JPEGs to disk per minute of video by streaming JPEG buffers straight into `FFmpeg` via `stdin` (`image2pipe`) with automatic backpressure handling (`drain`).
* **Broadcast Voice-First Audio DSP (`engine/core/audio_mixer.py`):**
  * Synthesizes mood-matched procedural BGM (`playful`, `science`, `mystery`, `whiteboard`, `spooky_comedy`) and frame-accurate SFX (`pop`, `whoosh`, `ding`, `boom`, `tick`, `boing`, `sparkle`).
  * Applies a **Butterworth bandpass vocal-pocket EQ carve (-5 dB across 1–4 kHz)** to the music bus so speech cuts cleanly through phone speakers.
  * Computes an envelope follower on the narration track for **smooth -5 dB auto-ducking**, normalizes to **~-14 LUFS**, and applies a `-1 dBFS` soft limiter.
* **Word-Level Karaoke Subtitles (`engine/core/tts_and_sync.py`, `engine/core/captions.py`):** Captures native `WordBoundary` timestamps from `Edge-TTS` (or aligns external narration audio such as ElevenLabs via `Faster-Whisper`) and compiles styled `.ass` subtitles with active-word yellow highlighting and `90ms` pop-in easing.
* **Hardened Local Observability Server (`dashboard/server.mjs`):** Zero third-party runtime dependencies; enforces host/origin validation, canonical symlink-safe media access, 5-minute TTL Graph API caching, and crash-safe atomic override writes.

---

## Quick Start

### 1. Run the Studio Control Dashboard (Demo Mode — Zero Setup)
Requires **Node.js 20+** only (no `npm install` needed to run the dashboard or tests!):

```bash
git clone https://github.com/chutidxt/ai-video-studio-pipeline.git
cd ai-video-studio-pipeline

# Run automated API, security, and syntax tests
npm test

# Launch the Studio Control Room Dashboard at http://127.0.0.1:3737
npm run dashboard
```

### 2. Render All 6 Procedural Video Demos Locally
Requires **Node.js 20+**, **Python 3.11+**, and **FFmpeg** on `PATH`:

```bash
npm install
npx playwright install chromium
pip install -r requirements.txt

# Render all 6 procedural 1080x1920 demos + contact sheets + benchmarks
npm run render:demos
```

### 3. Optional Live Facebook Graph API Sync
Copy `.env.example` to `.env` and populate `FB_PAGE_ID`, `FB_PAGE_ACCESS_TOKEN`, and `RELEASES_DIR` to switch the dashboard from Demo Mode to live page analytics.

---

## Project Structure

```text
ai-video-studio-pipeline/
├── engine/
│   ├── core/
│   │   ├── render_fast.mjs        # Hardware WebGL/Canvas2D -> FFmpeg image2pipe renderer
│   │   ├── tts_and_sync.py        # Edge-TTS WordBoundary + Faster-Whisper alignment
│   │   ├── audio_mixer.py         # SciPy DSP mixer (EQ carve, auto-ducking, -14 LUFS)
│   │   ├── captions.py            # Karaoke pop-in ASS subtitle generator
│   │   └── sheet.py               # Automated 6-frame visual QA contact sheet builder
│   ├── styles/                    # 6 self-contained procedural 2D/3D styles
│   └── run_demos.mjs              # End-to-end batch runner & benchmark collector
├── dashboard/
│   ├── server.mjs                 # Zero-dependency Node.js API & Graph API telemetry server
│   ├── demo-data/releases.json    # Sanitized demo dataset for instant local preview
│   └── public/                    # Broadcast Control Room UI (HTML/CSS/JS)
├── tests/
│   └── smoke.test.mjs             # Automated API, path-traversal, and atomic write tests
└── docs/assets/                   # Dashboard screenshot, QA contact sheets & benchmarks
```

---

## License

MIT © [Chutidet Thoedsathitbunyarit](https://github.com/chutidxt)
