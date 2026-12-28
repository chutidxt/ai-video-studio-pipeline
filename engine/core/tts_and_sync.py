import argparse
import asyncio
import json
import os
import re
import subprocess
import urllib.parse
import urllib.request


def get_duration(path: str) -> float:
    out = subprocess.check_output(
        [
            "ffprobe",
            "-v",
            "error",
            "-show_entries",
            "format=duration",
            "-of",
            "default=nw=1:nk=1",
            path,
        ],
        text=True,
    ).strip()
    return float(out)


def split_thai_chunks(text: str):
    """Split Thai text cleanly on spaces/punctuation into natural caption chunks (1-3 short phrases)."""
    tokens = [t.strip() for t in re.split(r"\s+", text.strip()) if t.strip()]
    out = []
    for tok in tokens:
        if len(tok) <= 16:
            out.append(tok)
        else:
            # Break long unspaced Thai string into balanced chunks ~10-14 chars
            step = 11
            for i in range(0, len(tok), step):
                part = tok[i : i + step]
                if out and len(part) < 4:
                    out[-1] += part
                else:
                    out.append(part)
    return out


async def try_edge_tts(text: str, out_mp3: str, voice: str, rate: str):
    import edge_tts

    clean_text = text.replace("|", " ")
    com = edge_tts.Communicate(clean_text, voice, rate=rate, boundary="WordBoundary")
    bounds = []
    with open(out_mp3, "wb") as f:
        async for ch in com.stream():
            if ch["type"] == "audio":
                f.write(ch["data"])
            elif ch["type"] == "WordBoundary":
                bounds.append(
                    (
                        ch["text"],
                        ch["offset"] / 1e7,
                        (ch["offset"] + ch["duration"]) / 1e7,
                    )
                )
    if not os.path.exists(out_mp3) or os.path.getsize(out_mp3) < 1000:
        raise RuntimeError("Edge-TTS produced empty audio")
    return bounds


def google_thai_tts(text: str, out_mp3: str, tempo: float = 1.18):
    """Reliable unlimited Thai female TTS fallback with consistent natural pitch (no asetrate warping)."""
    segments = [s.strip() for s in re.split(r"[|\n]+", text) if s.strip()]
    tmp_dir = os.path.dirname(os.path.abspath(out_mp3))
    part_files = []
    part_texts = []
    for idx, seg in enumerate(segments):
        # Google translate_tts max ~180 chars per request
        sub_segs = []
        if len(seg) <= 150:
            sub_segs.append(seg)
        else:
            words = seg.split(" ")
            cur = ""
            for w in words:
                if len(cur) + len(w) + 1 > 140 and cur:
                    sub_segs.append(cur)
                    cur = w
                else:
                    cur = (cur + " " + w).strip()
            if cur:
                sub_segs.append(cur)
        for j, sub in enumerate(sub_segs):
            raw_mp3 = os.path.join(tmp_dir, f"_gtts_{idx}_{j}.mp3")
            q = urllib.parse.quote(sub)
            url = f"https://translate.google.com/translate_tts?ie=UTF-8&tl=th&client=tw-ob&q={q}"
            req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
            with urllib.request.urlopen(req, timeout=20) as resp:
                data = resp.read()
            with open(raw_mp3, "wb") as f:
                f.write(data)
            fast_wav = os.path.join(tmp_dir, f"_gtts_{idx}_{j}.wav")
            subprocess.run(
                [
                    "ffmpeg",
                    "-v",
                    "error",
                    "-y",
                    "-i",
                    raw_mp3,
                    "-af",
                    f"silenceremove=start_periods=1:start_silence=0.04:start_threshold=-42dB,areverse,silenceremove=start_periods=1:start_silence=0.04:start_threshold=-42dB,areverse,atempo={tempo:.2f}",
                    "-ar",
                    "48000",
                    "-ac",
                    "1",
                    fast_wav,
                ],
                check=True,
            )
            os.remove(raw_mp3)
            part_files.append(fast_wav)
            part_texts.append(sub)

    # Measure exact duration of each phrase and concat with tiny 0.10s breath gap
    gap_wav = os.path.join(tmp_dir, "_gap.wav")
    subprocess.run(
        [
            "ffmpeg",
            "-v",
            "error",
            "-y",
            "-f",
            "lavfi",
            "-i",
            "anullsrc=r=48000:cl=mono",
            "-t",
            "0.10",
            gap_wav,
        ],
        check=True,
    )

    concat_list = os.path.join(tmp_dir, "_concat.txt")
    words_out = []
    t_cursor = 0.0
    with open(concat_list, "w", encoding="utf-8") as cf:
        for i, (wf, ptxt) in enumerate(zip(part_files, part_texts)):
            dur = get_duration(wf)
            cf.write(f"file '{wf.replace(os.sep, '/')}'\n")
            chunks = split_thai_chunks(ptxt)
            total_chars = max(1, sum(len(c) for c in chunks))
            c_cur = t_cursor
            for ch in chunks:
                cdur = dur * (len(ch) / total_chars)
                words_out.append({"w": ch, "s": round(c_cur, 3), "e": round(c_cur + cdur, 3)})
                c_cur += cdur
            t_cursor += dur
            if i < len(part_files) - 1:
                cf.write(f"file '{gap_wav.replace(os.sep, '/')}'\n")
                t_cursor += 0.10

    subprocess.run(
        [
            "ffmpeg",
            "-v",
            "error",
            "-y",
            "-f",
            "concat",
            "-safe",
            "0",
            "-i",
            concat_list,
            "-c:a",
            "libmp3lame",
            "-q:a",
            "2",
            out_mp3,
        ],
        check=True,
    )
    for f in part_files + [gap_wav, concat_list]:
        if os.path.exists(f):
            os.remove(f)
    return words_out


def whisper_align(audio_path: str, lang: str = "th"):
    import numpy as np
    from faster_whisper import WhisperModel

    m = WhisperModel("small", device="cpu", compute_type="int8")
    pcm = subprocess.run(
        ["ffmpeg", "-v", "error", "-i", audio_path, "-ac", "1", "-ar", "16000", "-f", "f32le", "-"],
        capture_output=True,
        check=True,
    ).stdout
    segs, _ = m.transcribe(
        np.frombuffer(pcm, np.float32),
        word_timestamps=True,
        beam_size=5,
        language=None if lang == "auto" else lang,
        condition_on_previous_text=False,
    )
    words = []
    for s in segs:
        for w in s.words:
            t = w.word.strip()
            if t:
                words.append({"w": t, "s": round(w.start, 3), "e": round(w.end, 3)})
    return words


def main():
    p = argparse.ArgumentParser()
    p.add_argument("--text", help="Script text or file path (use | between phrases)")
    p.add_argument("--audio", help="Existing voiceover audio file (ElevenLabs etc.)")
    p.add_argument("--out-audio", required=True)
    p.add_argument("--out-words", required=True)
    p.add_argument("--voice", default="th-TH-NiwatNeural")
    p.add_argument("--rate", default="+10%")
    p.add_argument("--tempo", type=float, default=1.18)
    args = p.parse_args()

    os.makedirs(os.path.dirname(os.path.abspath(args.out_audio)), exist_ok=True)
    os.makedirs(os.path.dirname(os.path.abspath(args.out_words)), exist_ok=True)

    provider = "external"
    if args.audio:
        if os.path.abspath(args.audio) != os.path.abspath(args.out_audio):
            subprocess.run(
                ["ffmpeg", "-v", "error", "-y", "-i", args.audio, "-c:a", "libmp3lame", "-q:a", "2", args.out_audio],
                check=True,
            )
        words = whisper_align(args.out_audio, "th")
    else:
        raw_text = open(args.text, encoding="utf-8-sig").read() if os.path.isfile(args.text) else args.text
        try:
            bounds = asyncio.run(asyncio.wait_for(try_edge_tts(raw_text, args.out_audio, args.voice, args.rate), timeout=8.0))
            if bounds:
                words = [{"w": w, "s": round(s, 3), "e": round(e, 3)} for w, s, e in bounds]
                provider = f"edge-tts ({args.voice})"
            else:
                dur = get_duration(args.out_audio)
                chunks = split_thai_chunks(raw_text.replace("|", " "))
                tot = max(1, sum(len(c) for c in chunks))
                cur = 0.0
                words = []
                for c in chunks:
                    d = dur * (len(c) / tot)
                    words.append({"w": c, "s": round(cur, 3), "e": round(cur + d, 3)})
                    cur += d
                provider = f"edge-tts-prop ({args.voice})"
        except Exception as exc:
            print(f"[tts] edge-tts unavailable ({type(exc).__name__}), using consistent Google Thai TTS")
            words = google_thai_tts(raw_text, args.out_audio, tempo=args.tempo)
            provider = "google-thai-tts"

    dur = get_duration(args.out_audio)
    frames = round(dur * 30)
    meta = {"provider": provider, "duration": round(dur, 3), "frames": frames, "words": words}
    with open(args.out_words, "w", encoding="utf-8") as f:
        json.dump(meta, f, ensure_ascii=False, indent=2)
    print(f"TTS OK: provider={provider}, duration={dur:.2f}s, frames={frames}, words={len(words)}")


if __name__ == "__main__":
    main()
