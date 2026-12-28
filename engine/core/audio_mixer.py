import argparse
import json
import os
import subprocess
import numpy as np
from scipy.io import wavfile
from scipy.signal import butter, sosfilt

SR = 48000


def note_freq(midi: float) -> float:
    return 440.0 * (2.0 ** ((midi - 69.0) / 12.0))


def synth_bgm(n: int, mood: str) -> np.ndarray:
    duration = n / SR
    t = np.arange(n, dtype=np.float64) / SR
    out = np.zeros((n, 2), dtype=np.float64)

    if mood == "playful":
        bpm = 116.0
        chords = [(60, 64, 67), (65, 69, 72), (67, 71, 74), (60, 64, 67)]
        beat = 60.0 / bpm
        for bi in range(int(duration / (beat / 2)) + 1):
            st = int(bi * (beat / 2) * SR)
            if st >= n:
                break
            ch = chords[(bi // 4) % len(chords)]
            midi = ch[bi % 3] + (12 if bi % 2 == 1 else 0)
            dur = min(int(0.26 * SR), n - st)
            tt = np.arange(dur) / SR
            env = np.exp(-tt * 14.0) * (1.0 - np.exp(-tt * 220.0))
            f = note_freq(midi)
            sig = (np.sin(2 * np.pi * f * tt) + 0.35 * np.sin(4 * np.pi * f * tt)) * env * 0.22
            pan = 0.45 if bi % 2 == 0 else 0.55
            out[st : st + dur, 0] += sig * (1.0 - pan) * 1.6
            out[st : st + dur, 1] += sig * pan * 1.6
            if bi % 2 == 0:
                fb = note_freq(ch[0] - 12)
                bdur = min(int(0.32 * SR), n - st)
                btt = np.arange(bdur) / SR
                bsig = np.sin(2 * np.pi * fb * btt) * np.exp(-btt * 7.5) * 0.20
                out[st : st + bdur, 0] += bsig
                out[st : st + bdur, 1] += bsig

    elif mood == "science":
        bpm = 110.0
        beat = 60.0 / bpm
        arp = [62, 69, 74, 76, 65, 69, 72, 76]
        # Warm subtle pad
        pad = (
            0.07 * np.sin(2 * np.pi * note_freq(50) * t)
            + 0.05 * np.sin(2 * np.pi * note_freq(57) * t)
            + 0.04 * np.sin(2 * np.pi * note_freq(62) * t)
        )
        out[:, 0] += pad
        out[:, 1] += pad
        for bi in range(int(duration / (beat / 2)) + 1):
            st = int(bi * (beat / 2) * SR)
            if st >= n:
                break
            dur = min(int(0.22 * SR), n - st)
            tt = np.arange(dur) / SR
            f = note_freq(arp[bi % len(arp)])
            env = np.exp(-tt * 16.0) * (1.0 - np.exp(-tt * 250.0))
            sig = np.sin(2 * np.pi * f * tt) * env * 0.18
            out[st : st + dur, 0] += sig * (0.6 if bi % 2 == 0 else 0.4)
            out[st : st + dur, 1] += sig * (0.4 if bi % 2 == 0 else 0.6)

    elif mood == "mystery":
        # Deep cinematic documentary drone + tense heartbeat pulse + sparse high piano notes
        lfo = 0.75 + 0.25 * np.sin(2 * np.pi * 0.22 * t)
        drone = (
            0.18 * np.sin(2 * np.pi * 55.0 * t)
            + 0.10 * np.sin(2 * np.pi * 82.4 * t)
            + 0.05 * np.sin(2 * np.pi * 110.5 * t)
        ) * lfo
        out[:, 0] += drone
        out[:, 1] += drone * 0.96
        pulse_step = 0.85
        for bi in range(int(duration / pulse_step) + 1):
            st = int(bi * pulse_step * SR)
            if st >= n:
                break
            dur = min(int(0.24 * SR), n - st)
            tt = np.arange(dur) / SR
            sweep = 72.0 * np.exp(-tt * 10.0) + 36.0
            ph = 2 * np.pi * np.cumsum(sweep) / SR
            thump = np.sin(ph) * np.exp(-tt * 14.0) * 0.25
            out[st : st + dur, 0] += thump
            out[st : st + dur, 1] += thump
        notes = [(0.6, 76), (2.4, 75), (4.8, 71), (7.0, 76), (9.2, 79)]
        for nt, midi in notes:
            st = int(nt * SR)
            if st >= n:
                continue
            dur = min(int(1.8 * SR), n - st)
            tt = np.arange(dur) / SR
            f = note_freq(midi)
            sig = (np.sin(2 * np.pi * f * tt) + 0.2 * np.sin(4 * np.pi * f * tt)) * np.exp(-tt * 2.3) * 0.14
            out[st : st + dur, 0] += sig * 0.85
            out[st : st + dur, 1] += sig * 1.05

    elif mood == "whiteboard":
        bpm = 122.0
        beat = 60.0 / bpm
        prog = [64, 67, 71, 69, 64, 67, 74, 71]
        for bi in range(int(duration / (beat / 2)) + 1):
            st = int(bi * (beat / 2) * SR)
            if st >= n:
                break
            dur = min(int(0.20 * SR), n - st)
            tt = np.arange(dur) / SR
            f = note_freq(prog[bi % len(prog)])
            env = np.exp(-tt * 18.0) * (1.0 - np.exp(-tt * 300.0))
            sig = (np.sin(2 * np.pi * f * tt) + 0.25 * np.sin(6 * np.pi * f * tt)) * env * 0.20
            out[st : st + dur, 0] += sig
            out[st : st + dur, 1] += sig

    else:  # spooky_comedy (Thai pentatonic spooky-playful vibe)
        bpm = 108.0
        beat = 60.0 / bpm
        scale = [62, 65, 67, 69, 72, 69, 67, 65]
        pad = 0.09 * np.sin(2 * np.pi * 73.4 * t) + 0.06 * np.sin(2 * np.pi * 110.0 * t)
        out[:, 0] += pad
        out[:, 1] += pad
        for bi in range(int(duration / (beat / 2)) + 1):
            st = int(bi * (beat / 2) * SR)
            if st >= n:
                break
            dur = min(int(0.24 * SR), n - st)
            tt = np.arange(dur) / SR
            f = note_freq(scale[bi % len(scale)])
            env = np.exp(-tt * 15.0) * (1.0 - np.exp(-tt * 260.0))
            sig = (np.sin(2 * np.pi * f * tt) + 0.45 * np.sin(3 * np.pi * f * tt)) * env * 0.20
            out[st : st + dur, 0] += sig * 0.9
            out[st : st + dur, 1] += sig * 1.1

    # Gentle fade in/out
    fade = min(int(0.35 * SR), n // 4)
    if fade > 0:
        out[:fade] *= np.linspace(0, 1, fade)[:, None]
        out[-fade:] *= np.linspace(1, 0, fade)[:, None]
    return out


def synth_sfx(n: int, cues: list) -> np.ndarray:
    out = np.zeros((n, 2), dtype=np.float64)
    rng = np.random.default_rng(42)
    for cue in cues:
        t0 = float(cue["t"])
        kind = cue.get("type", "pop")
        gain = float(cue.get("gain", 0.55))
        st = int(t0 * SR)
        if st < 0 or st >= n:
            continue
        if kind == "pop":
            dur = min(int(0.11 * SR), n - st)
            tt = np.arange(dur) / SR
            f = 260.0 + 520.0 * np.exp(-tt * 35.0)
            sig = np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-tt * 34.0) * gain
        elif kind == "whoosh":
            dur = min(int(0.28 * SR), n - st)
            tt = np.arange(dur) / SR
            noise = rng.normal(0, 1, dur)
            sos = butter(3, [350 / (SR / 2), 2600 / (SR / 2)], btype="band", output="sos")
            env = np.sin(np.pi * tt / (dur / SR)) ** 1.5
            sig = sosfilt(sos, noise) * env * gain * 0.9
        elif kind == "ding":
            dur = min(int(0.55 * SR), n - st)
            tt = np.arange(dur) / SR
            sig = (np.sin(2 * np.pi * 1318.5 * tt) + 0.4 * np.sin(2 * np.pi * 2637.0 * tt)) * np.exp(-tt * 7.5) * gain * 0.7
        elif kind == "boom":
            dur = min(int(0.65 * SR), n - st)
            tt = np.arange(dur) / SR
            f = 120.0 * np.exp(-tt * 6.5) + 38.0
            sig = np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-tt * 5.0) * gain * 1.15
        elif kind == "tick":
            dur = min(int(0.06 * SR), n - st)
            tt = np.arange(dur) / SR
            sig = np.sin(2 * np.pi * 1850.0 * tt) * np.exp(-tt * 85.0) * gain * 0.75
        elif kind == "boing":
            dur = min(int(0.38 * SR), n - st)
            tt = np.arange(dur) / SR
            f = 240.0 + 180.0 * np.sin(2 * np.pi * 14.0 * tt) * np.exp(-tt * 4.0) + 120.0 * tt
            sig = np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-tt * 6.0) * gain * 0.85
        elif kind == "sparkle":
            dur = min(int(0.45 * SR), n - st)
            tt = np.arange(dur) / SR
            sig = (
                np.sin(2 * np.pi * 1760 * tt) * np.exp(-tt * 9)
                + np.sin(2 * np.pi * 2349 * tt) * np.exp(-np.maximum(0, tt - 0.08) * 9) * (tt >= 0.08)
                + np.sin(2 * np.pi * 3136 * tt) * np.exp(-np.maximum(0, tt - 0.16) * 9) * (tt >= 0.16)
            ) * gain * 0.45
        else:  # thud
            dur = min(int(0.22 * SR), n - st)
            tt = np.arange(dur) / SR
            f = 150.0 * np.exp(-tt * 16.0) + 45.0
            sig = np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-tt * 14.0) * gain
        out[st : st + len(sig), 0] += sig
        out[st : st + len(sig), 1] += sig
    return out


def mix_voice_first(voice_mp3: str, out_wav: str, mood: str, sfx_cues: list):
    tmp_voice = out_wav + ".voice48.wav"
    subprocess.run(
        ["ffmpeg", "-v", "error", "-y", "-i", voice_mp3, "-ar", str(SR), "-ac", "2", tmp_voice],
        check=True,
    )
    sr, vraw = wavfile.read(tmp_voice)
    os.remove(tmp_voice)
    voice = vraw.astype(np.float64) / 32768.0
    if voice.ndim == 1:
        voice = np.stack([voice, voice], axis=1)
    n = len(voice)
    dur = n / SR

    bgm = synth_bgm(n, mood)
    sfx = synth_sfx(n, sfx_cues)

    # 1. Vocal-pocket EQ carve on BGM (-5 dB dip at 1-4 kHz)
    sos_band = butter(2, [1000 / (SR / 2), 4000 / (SR / 2)], btype="band", output="sos")
    for ch in range(2):
        mid = sosfilt(sos_band, bgm[:, ch])
        bgm[:, ch] -= 0.44 * mid  # ~ -5 dB dip in speech band

    # 2. Match BGM level to -16 dB under voice + smooth -5 dB auto-ducking during speech
    v_rms = float(np.sqrt(np.mean(voice**2)) + 1e-9)
    b_rms = float(np.sqrt(np.mean(bgm**2)) + 1e-9)
    bgm *= (v_rms * (10 ** (-16.0 / 20.0))) / b_rms

    # Smooth speech activity envelope (20ms window)
    v_abs = np.mean(np.abs(voice), axis=1)
    win = int(0.08 * SR)
    env = np.convolve(v_abs, np.ones(win) / win, mode="same")
    speaking = np.clip((env - v_rms * 0.14) / (v_rms * 0.35), 0.0, 1.0)
    duck_gain = 1.0 - speaking * (1.0 - 10 ** (-5.0 / 20.0))
    bgm *= duck_gain[:, None]

    # 3. Cap SFX peak to <= 0.45x voice peak and set level ~ -11 dB
    v_peak = float(np.max(np.abs(voice)) + 1e-9)
    s_peak = float(np.max(np.abs(sfx)) + 1e-9)
    if s_peak > 1e-6:
        target_peak = min(v_peak * 0.45, v_rms * (10 ** (-6.0 / 20.0)) * 2.5)
        sfx *= min(1.0, target_peak / s_peak)

    mix = voice + bgm + sfx
    # Normalize to broadcast loudness (-14 LUFS approx via RMS + soft limiter at -1 dBFS)
    m_rms = float(np.sqrt(np.mean(mix**2)) + 1e-9)
    target_rms = 10 ** (-14.5 / 20.0)
    mix *= target_rms / m_rms
    peak_lim = 10 ** (-1.0 / 20.0)
    mix = np.tanh(mix / peak_lim) * peak_lim

    pcm16 = np.clip(mix * 32767.0, -32768, 32767).astype(np.int16)
    wavfile.write(out_wav, SR, pcm16)
    print(f"MIX OK: {out_wav} ({dur:.2f}s, mood={mood}, sfx={len(sfx_cues)})")


def main():
    p = argparse.ArgumentParser()
    p.add_argument("--voice", required=True)
    p.add_argument("--out", required=True)
    p.add_argument("--mood", default="playful")
    p.add_argument("--sfx-json", default="[]")
    args = p.parse_args()
    cues = json.loads(args.sfx_json) if not os.path.isfile(args.sfx_json) else json.load(open(args.sfx_json, encoding="utf-8"))
    mix_voice_first(args.voice, args.out, args.mood, cues)


if __name__ == "__main__":
    main()
