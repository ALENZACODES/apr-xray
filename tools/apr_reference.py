#!/usr/bin/env python3
"""Independent reference for APR X-Ray's engine. Standard library only.

Reads tests/golden_vectors.json, recomputes every vector with a different
method from the JavaScript engine (Newton iteration from many starting points
plus a closed-form check where one exists), and prints a pass or fail line for
each. Exit code 1 on any mismatch.

Usage: python3 tools/apr_reference.py [path/to/golden_vectors.json]
"""
import calendar
import json
import math
import sys
from datetime import date, timedelta

TOL_PP = 1e-4  # tolerance in percentage points when matching expected APRs
LIMIT = 0.35
LIMIT_TOL = 1e-11  # one billionth of a percentage point, as a fraction


def add_months(d, n, anchor_day):
    y, m = divmod(d.month - 1 + n, 12)
    y += d.year
    m += 1
    last = calendar.monthrange(y, m)[1]
    return date(y, m, min(anchor_day, last))


def schedule(start, count, freq):
    if freq == "monthly":
        return [add_months(start, k, start.day) for k in range(1, count + 1)]
    step = {"weekly": 7, "biweekly": 14}[freq]
    return [start + timedelta(days=step * k) for k in range(1, count + 1)]


def years_actual_actual(d0, d1):
    total = 0.0
    cur = d0
    while cur.year < d1.year:
        end = date(cur.year + 1, 1, 1)
        total += (end - cur).days / (366 if calendar.isleap(cur.year) else 365)
        cur = end
    total += (d1 - cur).days / (366 if calendar.isleap(cur.year) else 365)
    return total


PER_YEAR = {"weekly": 52, "biweekly": 26, "monthly": 12}


def flows_for(v):
    """Return list of (amount, t_years). Advance is positive, payments negative."""
    if "flows" in v:  # explicit (amount, t) pairs
        return [(a, t) for a, t in v["flows"]]
    conv = v["convention"]
    flows = [(v["received"], 0.0)]
    if "dated_payments" in v:
        d0 = date.fromisoformat(v["funded"])
        for ds, amt in v["dated_payments"]:
            d = date.fromisoformat(ds)
            t = (d - d0).days / 365 if conv == "days365" else years_actual_actual(d0, d)
            flows.append((-amt, t))
        return flows
    pays = []
    for block in v["payments"]:
        pays += [block["amount"]] * block["count"]
    freq = v["frequency"]
    if conv == "equal":
        for k, amt in enumerate(pays, 1):
            flows.append((-amt, k / PER_YEAR[freq]))
        return flows
    d0 = date.fromisoformat(v["funded"])
    if "days" in v:  # single payment after N days
        d = d0 + timedelta(days=v["days"])
        dates = [d]
    else:
        dates = schedule(d0, len(pays), freq)
    for d, amt in zip(dates, pays):
        t = (d - d0).days / 365 if conv == "days365" else years_actual_actual(d0, d)
        flows.append((-amt, t))
    return flows


def npv(flows, i):
    return sum(a * (1 + i) ** (-t) for a, t in flows)


def dnpv(flows, i):
    return sum(-t * a * (1 + i) ** (-t - 1) for a, t in flows)


def roots(flows):
    """Newton from many starts; keep distinct converged roots."""
    found = []
    for s in [x / 10 for x in range(-9, 10)] + [2, 5, 10, 20, 50, 100, 500]:
        i = s
        for _ in range(200):
            f, d = npv(flows, i), dnpv(flows, i)
            if d == 0:
                break
            step = f / d
            nxt = i - step
            if nxt <= -0.999:
                nxt = (i - 0.999) / 2
            if abs(nxt - i) < 1e-15 * max(1, abs(i)):
                i = nxt
                break
            i = nxt
        if i > -0.999 and abs(npv(flows, i)) < 1e-7 * sum(abs(a) for a, _ in flows):
            if all(abs(i - r) > 1e-9 for r in found):
                found.append(i)
    return sorted(found)


def apr_from_effective(i):
    return 12 * ((1 + i) ** (1 / 12) - 1)


def verdict(aprs):
    if len(aprs) == 0:
        return "no_rate"
    if len(aprs) > 1:
        return "multiple"
    a = aprs[0]
    if abs(a - LIMIT) <= LIMIT_TOL:
        return "at_limit"
    return "above" if a > LIMIT else "below"


def evaluate(v):
    r = roots(flows_for(v))
    if len(r) > 1:
        r = [x for x in r if x >= 0]
    aprs = [apr_from_effective(x) for x in r]
    return aprs, verdict(aprs)


def closed_form_check(v):
    """Second method: level equal-period annuity solved by bisection on the payment formula."""
    if v.get("convention") != "equal" or "payments" not in v or len(v["payments"]) != 1:
        return None
    n, pmt, pv = v["payments"][0]["count"], v["payments"][0]["amount"], v["received"]
    m = PER_YEAR[v["frequency"]]
    if abs(n * pmt - pv) < 1e-12:
        return 0.0

    def g(r):
        return pmt * (1 - (1 + r) ** -n) / r - pv if abs(r) > 1e-14 else pmt * n - pv

    lo, hi = -0.99, 10.0
    for _ in range(300):
        mid = (lo + hi) / 2
        if (g(lo) > 0) == (g(mid) > 0):
            lo = mid
        else:
            hi = mid
    r = (lo + hi) / 2
    return apr_from_effective((1 + r) ** m - 1)


def main():
    path = sys.argv[1] if len(sys.argv) > 1 else "tests/golden_vectors.json"
    vectors = json.load(open(path))["vectors"]
    bad = 0
    second = 0
    for v in vectors:
        aprs, verd = evaluate(v)
        exp = v["expected_apr_pct"]
        ok = len(aprs) == len(exp) and all(abs(a * 100 - e) <= TOL_PP for a, e in zip(aprs, exp))
        ok = ok and verd == v["expected_verdict"]
        cf = closed_form_check(v)
        cf_ok = None
        if cf is not None:
            second += 1
            cf_ok = abs(cf * 100 - exp[0]) <= TOL_PP
            ok = ok and cf_ok
        bad += not ok
        got = ", ".join(f"{a*100:.4f}%" for a in aprs)
        print(f"{'PASS' if ok else 'FAIL'} {v['id']}: {got} {verd}" + ("" if cf_ok is None else f" (annuity check {'ok' if cf_ok else 'FAIL'})"))
    print(f"{len(vectors) - bad}/{len(vectors)} vectors match; annuity check run on {second}")
    sys.exit(1 if bad else 0)


if __name__ == "__main__":
    main()
