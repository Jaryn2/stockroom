"""Emit a machine-readable readiness sample for a scheduler. No credentials."""
import json
import sys
import time
from urllib.request import urlopen

target = sys.argv[1] if len(sys.argv) > 1 else "http://127.0.0.1:5401"
start = time.monotonic()
try:
    with urlopen(target.rstrip("/") + "/api/health", timeout=5) as r:
        ready = r.status == 200 and json.load(r).get("status") == "ok"
except (OSError, ValueError, AttributeError):
    ready = False
print(json.dumps({"ready": ready, "duration_ms": round((time.monotonic() - start) * 1000, 1)}))
sys.exit(0 if ready else 1)
