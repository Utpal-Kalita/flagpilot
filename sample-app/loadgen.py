"""Load generator for DemoShop: drives N distinct shoppers through checkout+pay.

Each shopper is a distinct Flagsmith identity, so the rollout segment's
percentage split decides who gets the new checkout. Run this after a rollout
stage is approved to produce realistic, flag-correlated telemetry.

Usage: python loadgen.py [--users 200] [--base http://127.0.0.1:5000]
"""
import argparse
import concurrent.futures as cf

import httpx


def shopper(i, base):
    uid = f"loadgen-{i}"
    with httpx.Client(base_url=base, timeout=15) as c:
        r = c.get("/checkout", params={"uid": uid})
        new_checkout = "New checkout experience" in r.text
        r = c.post("/pay", cookies={"demoshop_uid": uid})
        failed = "Payment failed" in r.text
        return uid, new_checkout, failed


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--users", type=int, default=200)
    ap.add_argument("--workers", type=int, default=16)
    ap.add_argument("--start", type=int, default=0)
    ap.add_argument("--base", default="http://127.0.0.1:5000")
    args = ap.parse_args()

    with cf.ThreadPoolExecutor(max_workers=args.workers) as ex:
        results = list(ex.map(lambda i: shopper(i, args.base), range(args.start, args.start + args.users)))

    on = [r for r in results if r[1]]
    off = [r for r in results if not r[1]]
    on_fail = sum(1 for r in on if r[2])
    off_fail = sum(1 for r in off if r[2])
    print(f"shoppers: {len(results)}")
    print(f"  new checkout (flag ON):  {len(on):4d} ({100.0*len(on)/len(results):.1f}%), "
          f"payment failures: {on_fail} ({100.0*on_fail/max(len(on),1):.1f}%)")
    print(f"  legacy checkout (OFF):   {len(off):4d} ({100.0*len(off)/len(results):.1f}%), "
          f"payment failures: {off_fail} ({100.0*off_fail/max(len(off),1):.1f}%)")


if __name__ == "__main__":
    main()
