#!/usr/bin/env python3
"""Exercise the release window via actual keyboard events on an isolated X11 display."""

import os
import hashlib
from pathlib import Path
import re
import subprocess
import sys
import tempfile
import time


ROOT = Path(__file__).resolve().parents[1]
BINARY = Path(os.environ.get("EDITOR_BINARY", ROOT / "target/release/rievy"))
XDO = os.environ.get("EDITOR_TEST_XDOTOOL", "xdotool")
MARKER = b"SEARCH-UNIQUE-401"


def command(*args):
    return subprocess.run(args, text=True, capture_output=True, timeout=15, check=True).stdout.strip()


def wait_until(check, description, timeout=15):
    finish = time.monotonic() + timeout
    while time.monotonic() < finish:
        result = check()
        if result:
            return result
        time.sleep(0.02)
    raise RuntimeError(f"Timed out: {description}")


def window(pid, title):
    flags = ("--all", "--pid", str(pid)) if pid else ()
    return subprocess.run(
        (XDO, "search", "--onlyvisible", *flags, "--name", title),
        text=True,
        capture_output=True,
    ).stdout.splitlines()


def key(*keys):
    command(XDO, "key", "--clearmodifiers", *keys)


def type_text(text):
    command(XDO, "type", "--clearmodifiers", "--delay", "1", text)


def fixture(path, size):
    line = "2026-12-06 INFO Тестовая запись для проверки поиска и сохранения\r\n".encode()
    block = line * 8192
    trailer = b"\r\n" + MARKER + b"\r\n"
    remaining = size - len(trailer)
    count, rest = divmod(remaining, len(block))
    with path.open("wb") as stream:
        for _ in range(count):
            stream.write(block)
        filler = block[:rest].decode(errors="ignore").encode()
        stream.write(filler + b"x" * (rest - len(filler)) + trailer)


def memory(pid):
    lines = Path(f"/proc/{pid}/smaps_rollup").read_text()
    return int(re.search(r"^Pss:\s+(\d+)", lines, re.M)[1]) / 1024


def assert_file_head_and_tail(path, size, marker):
    with path.open("rb") as stream:
        assert stream.read(1024).startswith(b"2026-12-06 INFO")
        stream.seek(-len(marker) - 2, os.SEEK_END)
        assert stream.read() == marker + b"\r\n"
    assert path.stat().st_size == size + len(marker) - len(MARKER)


def digest(path, replace_tail=False):
    with path.open("rb") as stream:
        if not replace_tail:
            return hashlib.file_digest(stream, "sha256").digest()
        keep = path.stat().st_size - len(MARKER) - 2
        sha = hashlib.sha256()
        while keep:
            chunk = stream.read(min(keep, 1024 * 1024))
            sha.update(chunk)
            keep -= len(chunk)
        sha.update(b"\r\n")
        return sha.digest()


def primary_selection():
    try:
        return subprocess.run(("xclip", "-selection", "primary", "-o"),
                              capture_output=True, timeout=1).stdout
    except subprocess.TimeoutExpired:
        return b""


def round_trip(size):
    with tempfile.TemporaryDirectory(prefix="editor-ui-") as directory:
        path = Path(directory) / "app.log"
        fixture(path, size)
        original_digest = digest(path)
        edited_digest = digest(path, replace_tail=True)
        log = Path(directory) / "app-output.log"
        with log.open("w+") as output:
            start = time.monotonic()
            app = subprocess.Popen([BINARY, path], stdout=output, stderr=output)
            try:
                target = wait_until(lambda: window(app.pid, "app.log"), "log window")[0]
                print(f"{size:,}: window ready in {time.monotonic() - start:.2f} s", flush=True)
                command(XDO, "windowfocus", "--sync", target)
                key("ctrl+f")
                time.sleep(0.23)
                type_text(MARKER.decode())
                search_started = time.monotonic()
                key("Return")
                wait_until(lambda: primary_selection() == MARKER, "search selects the final match")
                search_seconds = time.monotonic() - search_started
                key("Escape")
                key("Delete")
                save_started = time.monotonic()
                key("ctrl+s")
                wait_until(lambda: path.stat().st_size == size - len(MARKER),
                           "changed text saved", timeout=30)
                save_seconds = time.monotonic() - save_started
                assert_file_head_and_tail(path, size, b"")
                assert digest(path) == edited_digest
                time.sleep(0.10)
                key("ctrl+z")
                key("ctrl+s")
                wait_until(lambda: path_tail(path) == MARKER, "undo saved", timeout=30)
                assert_file_head_and_tail(path, size, MARKER)
                assert digest(path) == original_digest
                command(str(BINARY), str(path))
                wait_until(lambda: window(app.pid, "app.log"), "existing app handles open")
                peak = Path(f"/proc/{app.pid}/status").read_text()
                peak = int(re.search(r"^VmHWM:\s+(\d+)", peak, re.M)[1]) / 1024
                print(f"{size:,}: edit, undo, CRLF and save passed; search {search_seconds:.2f} s, "
                      f"save {save_seconds:.2f} s, idle PSS {memory(app.pid):.1f} MiB, peak RSS {peak:.1f} MiB",
                      flush=True)
                key("ctrl+q")
                app.wait(timeout=5)
                app = subprocess.Popen([BINARY, path], stdout=output, stderr=output)
                wait_until(lambda: window(app.pid, "app.log"), "reopen file after closing editor")
            finally:
                if app.poll() is None:
                    app.terminate()
                    app.wait(timeout=5)
                output.seek(0)
                if app.returncode != 0:
                    print(output.read(), file=sys.stderr)


def path_tail(path):
    with path.open("rb") as stream:
        stream.seek(-len(MARKER) - 2, os.SEEK_END)
        return stream.read()[:-2]


def ordinary_file():
    with tempfile.TemporaryDirectory(prefix="editor-ui-") as directory:
        path = Path(directory) / "settings.toml"
        original = "port = 8080\r\n# Кириллица\r\n"
        path.write_bytes(original.encode())
        with tempfile.TemporaryFile() as logs:
            app = subprocess.Popen([BINARY], stdout=logs, stderr=logs)
            try:
                root = wait_until(lambda: window(app.pid, "Без имени"), "blank document")[0]
                command(XDO, "windowfocus", "--sync", root)
                key("ctrl+o")
                chooser = wait_until(lambda: window(None, "Открыть файл"), "open dialog")[0]
                command(XDO, "windowmove", chooser, "50", "50")
                command(XDO, "windowfocus", "--sync", chooser)
                key("ctrl+l")
                time.sleep(0.15)
                subprocess.run(("xclip", "-selection", "clipboard", "-i"), input=str(path),
                               text=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                               check=True, timeout=5)
                key("ctrl+a", "ctrl+v")
                time.sleep(0.2)
                key("Return")
                time.sleep(0.35)
                if window(None, "Открыть файл"):
                    geometry = dict(line.split("=", 1) for line in
                                    command(XDO, "getwindowgeometry", "--shell", chooser).splitlines())
                    command(XDO, "mousemove", "--window", chooser,
                            str(int(geometry["WIDTH"]) - 40), str(int(geometry["HEIGHT"]) - 24), "click", "1")
                root = wait_until(lambda: window(app.pid, path.name), "config document", 5)[0]
                command(XDO, "windowfocus", "--sync", root)
                key("ctrl+g")
                go = wait_until(lambda: window(None, "Перейти к строке"), "go to line dialog", 5)[0]
                command(XDO, "windowfocus", "--sync", go)
                type_text("2")
                key("Return")
                wait_until(lambda: not window(None, "Перейти к строке"), "go to line confirmed", 5)
                command(XDO, "windowfocus", "--sync", root)
                time.sleep(0.12)
                type_text("VALID ")
                key("ctrl+s")
                expected = original.replace("# Кириллица", "VALID # Кириллица").encode()
                try:
                    wait_until(lambda: path.read_bytes() == expected, "config saves CRLF and Cyrillic", 4)
                except RuntimeError as error:
                    raise AssertionError(f"saved {path.read_bytes()!r}; expected {expected!r}") from error
                geometry = dict(line.split("=", 1) for line in
                                command(XDO, "getwindowgeometry", "--shell", root).splitlines())
                command(XDO, "mousemove", "--window", root,
                        str(int(geometry["WIDTH"]) - 19), str(int(geometry["HEIGHT"]) - 14), "click", "1")
                time.sleep(0.24)
                type_text("8080")
                key("Return")
                wait_until(lambda: primary_selection() == b"8080", "bottom search finds text in current tab")
                key("Escape")
                key("ctrl+n")
                wait_until(lambda: window(app.pid, "Без имени"), "shortcut creates new tab")
                type_text("draft")
                key("ctrl+w")
                wait_until(lambda: any(win != root for win in window(app.pid, ".*")),
                           "unsaved tab prompt")
                key("Escape")
                time.sleep(0.12)
                assert window(app.pid, "Без имени")
                print("blank, open dialog, go to line, save, and unsaved tab passed", flush=True)
            finally:
                if app.poll() is None:
                    app.terminate()
                    app.wait(timeout=5)


def desktop_launch(desktop_file):
    with tempfile.TemporaryDirectory(prefix="editor-desktop-") as directory:
        path = Path(directory) / "из-файлового-менеджера.txt"
        path.write_text("Запуск файла через Desktop Entry\n")
        env = os.environ.copy()
        env["PATH"] = f"{BINARY.parent}:{env['PATH']}"
        command_line = ("gio", "launch", desktop_file, str(path))
        subprocess.run(command_line, env=env, check=True, timeout=5)
        opened = wait_until(lambda: window(None, path.name), "Desktop Entry opens the requested file")[0]
        command(XDO, "windowfocus", "--sync", opened)
        key("ctrl+q")
        wait_until(lambda: not window(None, path.name), "desktop-launched editor quits")
        print("Desktop Entry opens the requested file", flush=True)


if __name__ == "__main__":
    ordinary_file()
    if desktop_file := os.environ.get("EDITOR_DESKTOP_FILE"):
        desktop_launch(desktop_file)
    if sys.argv[1:] != ["--small-only"]:
        for argument in sys.argv[1:] or ["200000000", "1000000000"]:
            round_trip(int(argument))
