"""ทดสอบด้วยข้อมูลสังเคราะห์ (สุ่มใหม่ ไม่ใช่ผลจริง) — ตรวจว่าโค้ดทำงานและไม่หลอกว่ามีสัญญาณในข้อมูลสุ่ม"""
import datetime as dt
import json
import os
import random
import subprocess
import sys
import tempfile
from pathlib import Path

P = Path(__file__).resolve().parent.parent.parent


def synth(n=480, seed=7):
    rng = random.Random(seed)
    rows, d = [], dt.date(2016, 1, 1)
    while len(rows) < n:
        for day in (1, 16):
            x = dt.date(d.year, d.month, day)
            pr = {"FIRST": [f"{rng.randrange(10**6):06d}"], "TWO": [f"{rng.randrange(100):02d}"],
                  "THREE_FIRST": [f"{rng.randrange(1000):03d}" for _ in range(2)],
                  "THREE_LAST": [f"{rng.randrange(1000):03d}" for _ in range(2)]}
            rows.append({"date": x.isoformat(), "prizes": pr, "source": {"sourceId": "synthetic"}})
        d = (d.replace(day=1) + dt.timedelta(days=32)).replace(day=1)
    return rows[:n]


def run(script, env):
    r = subprocess.run([sys.executable, str(P / "pipeline" / script), *([] if script != "ingest.py" else ["--offline"])],
                       env=env, capture_output=True, text=True, cwd=P / "pipeline")
    assert r.returncode == 0, r.stdout + r.stderr
    return r.stdout


def main():
    with tempfile.TemporaryDirectory() as t:
        raw = Path(t) / "draws.json"
        raw.write_text(json.dumps(synth()))
        env = {**os.environ, "LOTTO_RAW_FILE": str(raw), "LOTTO_OUT_DIR": t}
        print(run("ingest.py", env)); print(run("analyze.py", env)); print(run("backtest.py", env))
        docs = Path(t) / "docs"
        ov = json.loads((docs / "analyses" / "overview.json").read_text())
        assert ov["nDraws"] == 480
        a = json.loads((docs / "analyses" / "bottom2__all.json").read_text())
        assert len(a["counts"]) == 100 and sum(a["counts"].values()) == 480 and a["flags"]["sparseCells"]
        assert all(len(k) == 2 for k in a["counts"])  # ศูนย์นำหน้า
        a3 = json.loads((docs / "analyses" / "top3__all.json").read_text())
        assert len(a3["counts"]) == 1000
        rd = json.loads((docs / "analyses" / "run_top3__all.json").read_text())
        assert len(rd["counts"]) == 10
        bt = json.loads((docs / "model_runs" / "latest.json").read_text())
        print("conclusion:", bt["conclusion"])
        for r in bt["results"]:
            for s, x in r["strategies"].items():
                print(f'{r["metric"]:8s}{s:15s} hit={x["hitRate"]:.3f} exp={x["expected"]:.3f} p={x["pValue"]:.3f}')
        pr = json.loads((docs / "predictions" / "latest.json").read_text())
        assert pr["targetDate"] > ov["dateTo"] and len(pr["rankings"]["bottom2"]["freq"]) == 10
    print("OK")


if __name__ == "__main__":
    main()
