import argparse
import json


def ts(t: float) -> str:
    t = max(0.0, t)
    h = int(t // 3600)
    m = int((t % 3600) // 60)
    s = t % 60.0
    return f"{h}:{m:02d}:{s:05.2f}"


def main():
    p = argparse.ArgumentParser()
    p.add_argument("words_json")
    p.add_argument("out_ass")
    p.add_argument("--font", default="Leelawadee UI")
    p.add_argument("--margin-v", type=int, default=420)
    p.add_argument("--size", type=int, default=84)
    p.add_argument("--highlight", default="&H0000EAFF&")  # Bright Yellow (ASS BGR)
    args = p.parse_args()

    data = json.load(open(args.words_json, encoding="utf-8"))
    words = data["words"] if isinstance(data, dict) else data

    # Group into crisp 1-3 short Thai chunks (max ~22 chars per line)
    chunks, cur = [], []
    for w in words:
        cur_txt = " ".join(x["w"] for x in cur + [w])
        if cur and (len(cur) >= 3 or len(cur_txt) > 22):
            chunks.append(cur)
            cur = []
        cur.append(w)
    if cur:
        chunks.append(cur)

    head = (
        "[Script Info]\n"
        "ScriptType: v4.00+\n"
        "PlayResX: 1080\n"
        "PlayResY: 1920\n"
        "WrapStyle: 2\n\n"
        "[V4+ Styles]\n"
        "Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, "
        "Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, "
        "Alignment, MarginL, MarginR, MarginV, Encoding\n"
        f"Style: Cap,{args.font},{args.size},&H00FFFFFF,&H00FFFFFF,&H00180F14,&H96000000,"
        f"-1,0,0,0,100,100,1,0,1,8,4,2,60,60,{args.margin_v},1\n\n"
        "[Events]\n"
        "Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\n"
    )

    events = []
    for ci, chunk in enumerate(chunks):
        c_end = min(chunk[-1]["e"] + 0.35, chunks[ci + 1][0]["s"]) if ci + 1 < len(chunks) else chunk[-1]["e"] + 0.5
        for wi, w in enumerate(chunk):
            a = w["s"] if wi else chunk[0]["s"]
            b = chunk[wi + 1]["s"] if wi + 1 < len(chunk) else c_end
            if b <= a:
                b = a + 0.08
            txt = " ".join(
                (f"{{\\c{args.highlight}}}" + x["w"] + "{\\c&HFFFFFF&}") if j == wi else x["w"]
                for j, x in enumerate(chunk)
            )
            pop = "{\\fscx86\\fscy86\\t(0,85,\\fscx100\\fscy100)}" if wi == 0 else ""
            events.append(f"Dialogue: 0,{ts(a)},{ts(b)},Cap,,0,0,0,,{pop}{txt}")

    with open(args.out_ass, "w", encoding="utf-8") as f:
        f.write(head + "\n".join(events) + "\n")
    print(f"CAPTIONS OK: {args.out_ass} ({len(events)} events)")


if __name__ == "__main__":
    main()
