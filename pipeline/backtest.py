"""Walk-forward backtest + สร้างหน้าคาดการณ์เชิงทดลอง
เทียบกับ baseline สุ่ม (K/N) และตัวควบคุมแบบสุ่มด้วย seed คงที่ ใช้การทดสอบ binomial แบบแม่นยำ
และปรับ Bonferroni ตามจำนวนการทดสอบ — ถ้าไม่ดีกว่าสุ่ม จะบันทึกข้อสรุปตามจริง"""
import datetime as dt
import math
import os
import random

from common import DEFS, binom_sf, load_draws, metric_values, next_draw_date, wilson, write_doc
from models import Ranker

CFG = DEFS["backtest"]
STRATS = ["freq", "ewma", "gap"]


def run_metric(seq, digits):
    K, min_train = CFG["k"], CFG["min_train"]
    N = 10 ** digits
    r = Ranker(digits, CFG["ewma_half_life"])
    rng = random.Random(CFG["random_seed"])
    hits = {s: 0 for s in STRATS + ["random_control"]}
    ll = {"freq": 0.0, "ewma": 0.0}
    tests = 0
    for t, actual in enumerate(seq):
        if t >= min_train:
            tests += 1
            top = r.top(K)
            top["random_control"] = rng.sample(r.keys, K)
            for s, picks in top.items():
                hits[s] += actual in picks
            ll["freq"] += -math.log(r.prob_freq(actual))
            ll["ewma"] += -math.log(r.prob_ewma(actual))
        r.update(actual)
    exp = K / N
    res = {}
    for s, h in hits.items():
        lo, hi = wilson(h, tests)
        res[s] = {"hits": h, "nTests": tests, "hitRate": h / tests if tests else None, "expected": exp,
                  "ci95": [lo, hi], "pValue": binom_sf(h, tests, exp) if tests else None}
        if s in ll and tests:
            res[s]["meanLogLoss"] = ll[s] / tests
            res[s]["uniformLogLoss"] = math.log(N)
    return res, r


def main():
    draws = load_draws()
    if not draws:
        raise SystemExit("ไม่มีข้อมูล")
    metrics = CFG["metrics"]
    alpha = CFG["alpha"] / (len(metrics) * len(STRATS))  # Bonferroni
    results, preds, any_sig = [], {}, False
    for m in metrics:
        spec = DEFS["metrics"][m]
        seq = [v[0] for d in draws if (v := metric_values(d["prizes"], spec))]
        if len(seq) <= CFG["min_train"] + 30:
            results.append({"metric": m, "label": spec["label"], "skipped": f"ข้อมูลน้อยเกินไป ({len(seq)} งวด)"})
            continue
        res, ranker = run_metric(seq, spec["digits"])
        for s in STRATS:
            x = res[s]
            x["significant"] = bool(x["pValue"] is not None and x["pValue"] < alpha and x["hitRate"] > x["expected"])
            any_sig |= x["significant"]
        results.append({"metric": m, "label": spec["label"], "nSeq": len(seq), "strategies": res})
        top, sc = ranker.top(CFG["k"]), ranker.scores()
        preds[m] = {s: [{"num": k, "score": round(sc[s][k], 6)} for k in top[s]] for s in STRATS}
    conclusion = "weak_signal_needs_scrutiny" if any_sig else "no_evidence_better_than_random"
    text = ("พบบางกลยุทธ์ผ่านเกณฑ์ที่ปรับแล้ว แต่ต้องตรวจซ้ำกับข้อมูลชุดอื่นก่อนสรุปใดๆ (อาจเป็นผลจากการทดสอบหลายครั้ง)"
            if any_sig else "ไม่มีหลักฐานว่ากลยุทธ์ใดทำนายได้ดีกว่าการสุ่ม (อัตราโดนอยู่ในช่วงที่คาดจากการสุ่ม)")
    now = dt.datetime.now(dt.timezone.utc).isoformat()
    last = draws[-1]["dateObj"]
    run_id = f"bt_{last.isoformat()}"
    run = {"runId": run_id, "createdAt": now, "gitCommit": os.environ.get("GITHUB_SHA", "")[:10],
           "dataRange": {"from": draws[0]["date"], "to": draws[-1]["date"], "nDraws": len(draws)},
           "config": {**CFG, "alphaCorrected": alpha, "type": "walk_forward"},
           "results": results, "conclusion": conclusion, "conclusionText": text}
    write_doc("model_runs", run_id, run)
    write_doc("model_runs", "latest", run)
    override = DEFS.get("nextDrawDate")
    target = dt.date.fromisoformat(override) if override else next_draw_date(last)
    if target <= last:
        target, override = next_draw_date(last), None
    pred = {"targetDate": target.isoformat(), "targetDateEstimated": not override, "modelRunId": run_id,
            "k": CFG["k"], "rankings": preds, "status": "published", "createdAt": now,
            "backtestConclusion": conclusion, "backtestText": text,
            "disclaimer": "ผลเชิงทดลองเพื่อการศึกษาสถิติเท่านั้น สลากเป็นการสุ่ม ไม่ได้ทำให้เลขใดมีโอกาสถูกรางวัลมากขึ้นอย่างพิสูจน์ได้ ไม่ใช่คำแนะนำให้ซื้อ"}
    write_doc("predictions", target.isoformat(), pred)
    write_doc("predictions", "latest", pred)
    print("backtest:", conclusion, "| next draw (est.):", target)


if __name__ == "__main__":
    main()
