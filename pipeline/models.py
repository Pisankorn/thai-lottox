"""ตัวจัดอันดับเชิงทดลอง 3 แบบ (ไม่ใช่โมเดลที่พิสูจน์ว่าทำนายได้)
 - freq : ความถี่สะสม
 - ewma : ความถี่แบบถ่วงน้ำหนักงวดล่าสุด (half-life เป็นจำนวนงวด)
 - gap  : เลขที่ไม่ออกมานานที่สุด
ทุกตัวใช้เฉพาะข้อมูลก่อนงวดที่ทดสอบ (walk-forward จึงไม่มี look-ahead)
"""
import math


class Ranker:
    def __init__(self, digits: int, half_life: int):
        self.n_keys = 10 ** digits
        self.keys = [f"{i:0{digits}d}" for i in range(self.n_keys)]
        self.decay = 0.5 ** (1 / half_life)
        self.counts = {k: 0 for k in self.keys}
        self.ew = {k: 0.0 for k in self.keys}
        self.last = {k: -1 for k in self.keys}
        self.t = 0
        self.ew_total = 0.0

    def update(self, actual: str):
        for k in self.keys:
            self.ew[k] *= self.decay
        self.ew_total *= self.decay
        self.ew[actual] += 1
        self.ew_total += 1
        self.counts[actual] += 1
        self.last[actual] = self.t
        self.t += 1

    def top(self, k: int):
        c, e, l = self.counts, self.ew, self.last
        return {
            "freq": sorted(self.keys, key=lambda x: (-c[x], x))[:k],
            "ewma": sorted(self.keys, key=lambda x: (-e[x], x))[:k],
            "gap": sorted(self.keys, key=lambda x: (l[x], x))[:k],  # last=-1 (ไม่เคยออก) มาก่อน
        }

    def prob_freq(self, key: str) -> float:  # Laplace smoothing
        return (self.counts[key] + 1) / (self.t + self.n_keys)

    def prob_ewma(self, key: str) -> float:
        return (self.ew[key] + 1) / (self.ew_total + self.n_keys)

    def scores(self):
        """คะแนนสำหรับแสดงผลหน้าคาดการณ์ (freq/ewma = สัดส่วนที่ปรับเรียบ, gap = จำนวนงวดที่ไม่ออก)"""
        return {"freq": {k: self.prob_freq(k) for k in self.keys},
                "ewma": {k: self.prob_ewma(k) for k in self.keys},
                "gap": {k: (self.t - self.last[k] - 1) if self.last[k] >= 0 else self.t for k in self.keys}}


def log_loss(p: float) -> float:
    return -math.log(p)
