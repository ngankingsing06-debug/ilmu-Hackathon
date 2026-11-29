"""PROTOTYPE, throwaway. Answers one question: can ILMU vision models judge bakery
ingredient photos well enough (accuracy, latency, cost) to build the product on them?

Run:  python eval.py                 (all tasks, all models)
      python eval.py --dry-run       (no API calls: checks photos, labels and prompts)
      python eval.py --models ilmu-mini-v3.3 --tasks condition,expiry

Photos go in photos/<task>/ (jpg/png/webp). Optional ground truth in labels.csv.
API key: ILMU_API_KEY in the environment or in .env next to this file (never commit .env).
"""
import argparse, base64, csv, io, json, os, re, statistics, sys, time
from datetime import datetime
from pathlib import Path

HERE = Path(__file__).resolve().parent
BASE_URL = "https://api.ilmu.ai/v1"
# RM per 1M tokens (input, output), from https://docs.ilmu.ai/docs/models/pricing.md on 2026-11-28
PRICES = {"ilmu-mini-v3.3": (0.20, 1.20), "ilmu-v3.1": (4.00, 16.00), "ilmu-vision-v1.3": (1.60, 4.80)}
NO_JSON_MODE = {"ilmu-vision-v1.3"}  # model card: "No tool use and no JSON mode"

CTX = "You are helping a small bakery in Malaysia. Reply with one JSON object only, no prose."
TASKS = {
    "condition": {
        "prompt": CTX + """
Task: inspect this supplier delivery photo (e.g. eggs, fruit, butter, cream, flour bags).
For each distinct ingredient type you can see, judge its visible condition.
- "spoiled" only when a defect is clearly visible (mould, rot, cracked or leaking eggs, torn/wet packaging, crushed fruit).
- "questionable" when something looks off but you are not sure, or the item is partly hidden.
- Never guess about surfaces you cannot see; describe them in hidden_or_unclear.
JSON shape:
{"items":[{"name":str,"count_visible":int|null,"count_defective":int|null,"status":"fresh"|"questionable"|"spoiled","defects":[str],"evidence":str}],
 "overall":"fresh"|"questionable"|"spoiled","hidden_or_unclear":str,"confidence":number between 0 and 1}""",
        "required": ["items", "overall", "confidence"],
    },
    "expiry": {
        "prompt": CTX + """
Task: read the expiry / best-before date on this product label (dairy, cream, butter, chocolate, etc.).
Malaysian labels often use DD/MM/YYYY, DD.MM.YY, "EXP", "Best Before", "Guna Sebelum". Convert to ISO.
If the date is not legible, set expiry_date to null and legible to false. Do not invent a date.
JSON shape: {"product":str,"expiry_date":"YYYY-MM-DD"|null,"date_text_seen":str,"legible":bool}""",
        "required": ["expiry_date", "legible"],
    },
    "invoice": {
        "prompt": CTX + """
Task: read this supplier invoice / delivery order (may be handwritten, Malay or English, currency RM).
Extract every line. Use null for anything you cannot read; do not invent numbers.
JSON shape: {"supplier":str|null,"date":"YYYY-MM-DD"|null,
 "lines":[{"item":str,"quantity":number|null,"unit":str|null,"unit_price":number|null,"line_total":number|null}],
 "total":number|null}""",
        "required": ["lines", "total"],
    },
    "shelf": {
        "prompt": CTX + """
Task: this is the bakery display shelf/trays at closing time. Count how many pieces of each bread/pastry/cake are left.
Mark uncertain=true when items overlap, are hidden, or you cannot tell products apart.
JSON shape: {"products":[{"name":str,"count":int,"uncertain":bool}],"total":int,"notes":str}""",
        "required": ["products", "total"],
    },
    "scale": {
        "prompt": CTX + """
Task: read the weight shown on the digital scale display in this photo.
If the display is not readable (glare, angle, blur), set weight to null and legible to false. Do not guess.
JSON shape: {"weight":number|null,"unit":"kg"|"g"|"lb"|null,"display_text_seen":str,"legible":bool}""",
        "required": ["weight", "legible"],
    },
}


def load_key():
    if os.environ.get("ILMU_API_KEY"):
        return os.environ["ILMU_API_KEY"]
    env = HERE / ".env"
    if env.exists():
        for line in env.read_text(encoding="utf-8").splitlines():
            if line.strip().startswith("ILMU_API_KEY="):
                return line.split("=", 1)[1].strip().strip('"')
    return None


def encode_image(path, max_side=1600):
    """Phone photos: fix EXIF rotation, downscale, re-encode as JPEG -> data URI."""
    from PIL import Image, ImageOps
    img = ImageOps.exif_transpose(Image.open(path)).convert("RGB")
    img.thumbnail((max_side, max_side))
    buf = io.BytesIO()
    img.save(buf, "JPEG", quality=85)
    return "data:image/jpeg;base64," + base64.b64encode(buf.getvalue()).decode(), img.size


def parse_json(text):
    """Docs warn replies can come wrapped in ```json fences; strip, then take the outermost object."""
    text = re.sub(r"^```(?:json)?|```$", "", (text or "").strip(), flags=re.M).strip()
    start, end = text.find("{"), text.rfind("}")
    if start < 0 or end < 0:
        return None
    try:
        return json.loads(text[start:end + 1])
    except json.JSONDecodeError:
        return None


def load_labels():
    path = HERE / "labels.csv"
    if not path.exists():
        return {}
    with open(path, encoding="utf-8-sig", newline="") as f:
        return {(r["task"].strip(), r["file"].strip()): r["expected"].strip() for r in csv.DictReader(f) if r.get("expected", "").strip()}


def is_correct(task, out, expected):
    """Compare the model's answer with labels.csv. Returns True/False, or None when it cannot be compared."""
    if out is None:
        return False
    try:
        if task == "condition":
            return str(out.get("overall", "")).lower() == expected.lower()
        if task == "expiry":
            return str(out.get("expiry_date")) == expected or (expected.lower() == "null" and out.get("expiry_date") is None)
        if task == "invoice":
            return out.get("total") is not None and abs(float(out["total"]) - float(expected)) < 0.01
        if task == "shelf":
            return int(out.get("total", -1)) == int(expected)
        if task == "scale":
            return out.get("weight") is not None and abs(float(out["weight"]) - float(expected)) < 1e-6
    except (TypeError, ValueError):
        return False
    return None


def call(client, model, prompt, data_uri, detail):
    kwargs = dict(model=model, messages=[{"role": "user", "content": [
        {"type": "text", "text": prompt},
        {"type": "image_url", "image_url": {"url": data_uri, "detail": detail}},
    ]}], timeout=120)
    if model not in NO_JSON_MODE:
        kwargs["response_format"] = {"type": "json_object"}
    t0 = time.perf_counter()
    resp = client.chat.completions.create(**kwargs)
    latency = time.perf_counter() - t0
    u = resp.usage
    return resp.choices[0].message.content, latency, (u.prompt_tokens if u else 0), (u.completion_tokens if u else 0)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--models", default=",".join(PRICES))
    ap.add_argument("--tasks", default=",".join(TASKS))
    ap.add_argument("--detail", default="auto", choices=["auto", "low", "high", "original"])
    ap.add_argument("--dry-run", action="store_true")
    a = ap.parse_args()
    models, tasks = a.models.split(","), a.tasks.split(",")
    labels = load_labels()

    jobs = []
    for task in tasks:
        if task not in TASKS:
            sys.exit(f"unknown task {task}; choose from {list(TASKS)}")
        folder = HERE / "photos" / task
        photos = sorted(p for p in folder.glob("*") if p.suffix.lower() in {".jpg", ".jpeg", ".png", ".webp"}) if folder.exists() else []
        print(f"[{task}] {len(photos)} photos, {sum((task, p.name) in labels for p in photos)} labelled")
        jobs += [(task, p) for p in photos]
    if a.dry_run or not jobs:
        print("dry run: no API calls" if a.dry_run else "no photos found: put them in photos/<task>/")
        return

    key = load_key()
    if not key:
        sys.exit("ILMU_API_KEY missing: set it in the environment or in .env next to eval.py")
    from openai import OpenAI
    client = OpenAI(api_key=key, base_url=BASE_URL)

    stamp = datetime.now().strftime("%Y%m%d-%H%M%S")
    out_dir = HERE / "results"
    out_dir.mkdir(exist_ok=True)
    rows = []
    with open(out_dir / f"run-{stamp}.jsonl", "w", encoding="utf-8") as log:
        for task, photo in jobs:
            data_uri, size = encode_image(photo)
            for model in models:
                row = {"task": task, "file": photo.name, "model": model, "size": size}
                try:
                    text, lat, pin, pout = call(client, model, TASKS[task]["prompt"], data_uri, a.detail)
                    out = parse_json(text)
                    row.update(latency=round(lat, 2), prompt_tokens=pin, completion_tokens=pout, raw=text, output=out,
                               schema_ok=bool(out) and all(k in out for k in TASKS[task]["required"]))
                    exp = labels.get((task, photo.name))
                    row["expected"], row["correct"] = exp, (is_correct(task, out, exp) if exp else None)
                except Exception as e:  # prototype: record the failure and keep going
                    row.update(error=f"{type(e).__name__}: {e}", schema_ok=False, correct=None)
                rows.append(row)
                log.write(json.dumps(row, ensure_ascii=False) + "\n")
                print(f"{task:9} {photo.name[:28]:28} {model:17} "
                      + (f"ERROR {row['error'][:80]}" if "error" in row else
                         f"{row['latency']:5.1f}s schema={'ok' if row['schema_ok'] else 'BAD'} correct={row['correct']}  {json.dumps(row['output'], ensure_ascii=False)[:120]}"))

    # Summary table: one line per model x task
    lines = ["| task | model | n | schema ok | correct / labelled | median latency (s) | avg tokens in/out | est. RM per photo |", "|---|---|---|---|---|---|---|---|"]
    for task in tasks:
        for model in models:
            rs = [r for r in rows if r["task"] == task and r["model"] == model]
            if not rs:
                continue
            ok = [r for r in rs if "error" not in r]
            lab = [r for r in rs if r.get("correct") is not None]
            lat = statistics.median(r["latency"] for r in ok) if ok else float("nan")
            pin = statistics.mean(r["prompt_tokens"] for r in ok) if ok else 0
            pout = statistics.mean(r["completion_tokens"] for r in ok) if ok else 0
            cost = (pin * PRICES[model][0] + pout * PRICES[model][1]) / 1e6 if model in PRICES else float("nan")
            lines.append(f"| {task} | {model} | {len(rs)} | {sum(r['schema_ok'] for r in rs)}/{len(rs)} | "
                         f"{sum(r['correct'] for r in lab)}/{len(lab)} | {lat:.1f} | {pin:.0f}/{pout:.0f} | {cost:.4f} |")
    summary = "\n".join(lines)
    (out_dir / f"run-{stamp}.md").write_text(f"# CV eval run {stamp}\n\ndetail={a.detail}\n\n{summary}\n", encoding="utf-8")
    print("\n" + summary + f"\n\nsaved: results/run-{stamp}.md and .jsonl")


if __name__ == "__main__":
    main()
