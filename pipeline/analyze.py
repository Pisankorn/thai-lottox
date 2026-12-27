"""สร้างสถิติเชิงพรรณนา → out/docs/analyses/{metric}__{scope}.json และ analyses/overview"""
import datetime as dt
from collections import Counter

from common import DEFS, chi2_sf, load_draws, metric_values, write_doc

SCOPES = ["all"] + [f"wd{i}" for i in range(1, 8)]
TOPN = DEFS["hotCold"]["top_n"]


def analyze_one(draws, metric, spec, scope):
    sel = draws if scope == "all" else [d for d in draws if d["weekday"] == int(scope[2:])]
    typ, digits = spec["type"], spec["digits"]
    counts = Counter()
    last_idx, n, obs = {}, 0, 0
    for i, d in enumerate(sel):
        vals = metric_values(d["prizes"], spec)
        if not vals:
            continue
        n += 1
        if typ == "digits":
            items = set(vals[0])
        else:
            items = vals
        for v in items:
            counts[v] += 1
            obs += 1
        for v in set(items):
            last_idx[v] = n  # n = ลำดับงวดที่มีข้อมูล
    keys = [str(x) for x in range(10)] if typ == "digits" else [f"{i:0{digits}d}" for i in range(10 ** digits)]
    full = {k: counts.get(k, 0) for k in keys}
    doc = {"metric": metric, "scope": scope, "label": spec["label"], "type": typ, "nDraws": n,
           "dateFrom": sel[0]["date"] if sel else None, "dateTo": sel[-1]["date"] if sel else None,
           "counts": full, "gaps": {k: (n - last_idx[k]) if k in last_idx else n for k in keys}}
    if n == 0:
        doc.update(expected=0, flags={"lowSample": True, "sparseCells": True}, empty=True)
    else:
        if typ == "digits":
            doc["expected"] = n * (1 - 0.9 ** digits)   # P(หลักหนึ่งปรากฏอย่างน้อย 1 ครั้งใน N หลัก)
            doc["flags"] = {"lowSample": n < 30, "sparseCells": False}
        else:
            e = obs / len(keys)
            doc["expected"] = e
            doc["nObservations"] = obs
            sparse = e < 5
            doc["flags"] = {"lowSample": n < 30, "sparseCells": sparse}
            stat = sum((c - e) ** 2 / e for c in full.values())
            doc["chi2"] = {"stat": stat, "df": len(keys) - 1, "p": chi2_sf(stat, len(keys) - 1), "valid": not sparse}
    ranked = sorted(keys, key=lambda k: (-full[k], k))
    doc["topFreq"] = [{"key": k, "count": full[k]} for k in ranked[:TOPN]]
    doc["bottomFreq"] = [{"key": k, "count": full[k]} for k in ranked[::-1][:TOPN]]
    gap_ranked = sorted(keys, key=lambda k: (-doc["gaps"][k], k))
    doc["longestGap"] = [{"key": k, "gap": doc["gaps"][k]} for k in gap_ranked[:TOPN]]
    doc["generatedAt"] = dt.datetime.now(dt.timezone.utc).isoformat()
    return doc


def main():
    draws = load_draws()
    if not draws:
        raise SystemExit("ไม่มีข้อมูล")
    n = 0
    for metric, spec in DEFS["metrics"].items():
        for scope in SCOPES:
            doc = analyze_one(draws, metric, spec, scope)
            if doc["nDraws"] == 0 and scope != "all":
                continue
            write_doc("analyses", f"{metric}__{scope}", doc)
            n += 1
    recent = [{"dateStr": d["date"], "weekday": d["weekday"],
               "first": (d["prizes"].get("FIRST") or [""])[0], "bottom2": (d["prizes"].get("TWO") or [""])[0],
               "front3": d["prizes"].get("THREE_FIRST", []), "last3": d["prizes"].get("THREE_LAST", [])}
              for d in draws[-5:][::-1]]
    wd = Counter(d["weekday"] for d in draws)
    write_doc("analyses", "overview", {
        "nDraws": len(draws), "dateFrom": draws[0]["date"], "dateTo": draws[-1]["date"],
        "recent": recent, "weekdayDraws": {str(k): wd.get(k, 0) for k in range(1, 8)},
        "metrics": {m: s["label"] for m, s in DEFS["metrics"].items()},
        "generatedAt": dt.datetime.now(dt.timezone.utc).isoformat()})
    print(f"สร้าง analyses {n} เอกสาร จาก {len(draws)} งวด")


if __name__ == "__main__":
    main()
