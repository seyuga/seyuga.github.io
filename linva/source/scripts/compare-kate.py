#!/usr/bin/env python3
"""Compare visible document startup and idle PSS in the same isolated KWin session."""

import json
import os
from pathlib import Path
import re
import statistics
import subprocess
import tempfile
import time


ROOT = Path(__file__).resolve().parents[1]
BINARY = Path(os.environ.get("EDITOR_BINARY", ROOT / "target/release/linva"))
KWIN_LOG = Path(os.environ["EDITOR_QA_KWIN_LOG"])
MAPPED_WINDOW = re.compile(r"EDITOR_QA\|(\d+)\|(\d+)\|([^\r\n]*)")


def measure(app, file, title, env):
    offset = KWIN_LOG.stat().st_size
    with tempfile.TemporaryFile() as logs:
        start = time.time_ns() / 1e6
        process = subprocess.Popen(app + ([str(file)] if file else []), env=env,
                                   stdin=subprocess.DEVNULL, stdout=logs, stderr=logs)
        try:
            with KWIN_LOG.open() as winlog:
                winlog.seek(offset)
                until = time.monotonic() + 10
                while time.monotonic() < until:
                    prior = winlog.tell()
                    line = winlog.readline()
                    if not line.endswith("\n"):
                        winlog.seek(prior)
                        time.sleep(0.005)
                        continue
                    found = MAPPED_WINDOW.search(line)
                    if found and int(found[1]) == process.pid and title in found[3]:
                        visible = int(found[2]) - start
                        break
                else:
                    logs.seek(0)
                    raise RuntimeError(f"No window for {app}: {logs.read().decode(errors='replace')}")
            time.sleep(0.65)
            pss = Path(f"/proc/{process.pid}/smaps_rollup").read_text()
            return round(visible, 2), round(int(re.search(r"^Pss:\s+(\d+)", pss, re.M)[1]) / 1024, 2)
        finally:
            if process.poll() is None:
                process.terminate()
                process.wait(timeout=5)


def report(rows):
    def summary(samples):
        return {
            "first_ms": samples[0][0],
            "median_repeat_ms": round(statistics.median(row[0] for row in samples[1:]), 2),
            "median_repeat_pss_mib": round(statistics.median(row[1] for row in samples[1:]), 2),
            "measurements": samples,
        }
    return {name: summary(samples) for name, samples in rows.items()}


with tempfile.TemporaryDirectory(prefix="editor-compare-") as directory:
    config = Path(directory) / "settings.toml"
    config.write_text('[server]\nport = 8080\n# кириллица\n' * 64, encoding="utf-8")
    all_results = {}
    for label, file in (("blank", None), ("settings", config)):
        names = {
            "editor": ([str(BINARY)], file.name if file else "Без имени"),
            "kate": (["kate", "--startanon"] + ([] if file else ["--stdin"]), file.name if file else "Kate"),
        }
        rows = {name: [] for name in names}
        profiles = {}
        for name in names:
            profiles[name] = os.environ.copy()
            for variable, folder in (("XDG_CONFIG_HOME", "config"), ("XDG_CACHE_HOME", "cache"),
                                     ("XDG_STATE_HOME", "state"), ("XDG_DATA_HOME", "data")):
                path = Path(directory) / label / name / folder
                path.mkdir(parents=True)
                profiles[name][variable] = str(path)
        for attempt in range(7):
            for name in (("editor", "kate") if attempt % 2 == 0 else ("kate", "editor")):
                app, title = names[name]
                rows[name].append(measure(app, file, title, profiles[name]))
        all_results[label] = report(rows)
        print(label, json.dumps(all_results[label], ensure_ascii=False), flush=True)
