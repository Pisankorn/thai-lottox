"""รันทั้งสายงาน: ingest → analyze → backtest [→ publish]"""
import argparse
import subprocess
import sys
from pathlib import Path

here = Path(__file__).parent
ap = argparse.ArgumentParser()
ap.add_argument("--push", action="store_true", help="อัปโหลดขึ้น Firestore")
ap.add_argument("--offline", action="store_true")
a = ap.parse_args()
steps = [["ingest.py"] + (["--offline"] if a.offline else []), ["analyze.py"], ["backtest.py"]]
if a.push:
    steps.append(["publish.py"])
for s in steps:
    print(f"\n=== {s[0]} ===")
    r = subprocess.run([sys.executable, str(here / s[0]), *s[1:]], cwd=here)
    if r.returncode:
        sys.exit(r.returncode)
