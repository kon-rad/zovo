import json
import subprocess
import sys
from pathlib import Path

CLI = Path(__file__).parents[1] / "bin/render-queue"


def test_batch_and_cancel(tmp_path):
    def run(*args):
        return subprocess.run([sys.executable, CLI, *args], env={"HOME": str(tmp_path)},
                              capture_output=True, text=True)
    spec = tmp_path / "jobs.json"
    spec.write_text(run("example").stdout)
    jobs = json.loads(spec.read_text())
    spec.write_text(json.dumps(jobs + [{}]))
    assert run("submit", spec).returncode
    assert json.loads(run("list", "--json").stdout) == []
    spec.write_text(json.dumps(jobs * 2))
    assert run("submit", spec).returncode == 0
    rows = json.loads(run("list", "--json").stdout)
    assert len(rows) == 2
    assert run("cancel", rows[0]["id"]).returncode == 0
    assert run("cancel", rows[0]["id"]).returncode != 0


def test_worker_handoff(tmp_path, monkeypatch):
    import runpy
    import sqlite3

    monkeypatch.setenv("HOME", str(tmp_path))
    scope = runpy.run_path(str(CLI))
    main = scope["main"]
    module = main.__globals__
    monkeypatch.setitem(module, "available", lambda *args, **kwargs: None)
    monkeypatch.setitem(module, "pressure", lambda: None)
    monkeypatch.setitem(module, "comfy_idle", lambda: None)

    def call(*args):
        monkeypatch.setattr(sys, "argv", [str(CLI), *args])
        main()

    source = tmp_path / "source.txt"
    source.write_text("before")
    manifest = tmp_path / "batch.json"
    sample = scope["EXAMPLE"]
    manifest.write_text(json.dumps([dict(sample, inputs=[str(source)]), sample, sample]))
    call("submit", str(manifest))
    source.write_text("after")
    root = scope["ROOT"]
    db = sqlite3.connect(root / "jobs.sqlite")
    call("tick")
    assert db.execute("SELECT state FROM jobs ORDER BY rowid").fetchall() == [
        ("failed",), ("queued",), ("queued",)]
    call("tick")
    key, = db.execute("SELECT id FROM jobs WHERE state='done'").fetchone()
    assert (root / key / "sample.txt").read_text() == "Ready"
    db.execute("UPDATE jobs SET state='running' WHERE state='queued'")
    db.commit()
    call("tick")
    assert db.execute("SELECT count(*) FROM jobs WHERE state='interrupted'").fetchone() == (1,)
