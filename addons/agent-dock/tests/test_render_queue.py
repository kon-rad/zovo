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


def test_idle_unload(monkeypatch):
    import runpy
    from unittest.mock import MagicMock

    check = runpy.run_path(str(CLI))["check_with_recovery"]
    module = check.__globals__
    post = MagicMock()
    monkeypatch.setattr(module["urllib"].request, "urlopen", post)
    monkeypatch.setattr(module["time"], "sleep", lambda _: None)
    high = "High compressed memory"
    job = {"disk_gb": 4}
    available = MagicMock(return_value=high)
    monkeypatch.setitem(module, "available", available)
    for idle in (False, None):
        monkeypatch.setitem(module, "comfy_idle", lambda: idle)
        assert check(job) == high
    monkeypatch.setitem(module, "comfy_idle", lambda: True)
    available.return_value = "GPU busy"
    assert check(job) == "GPU busy"
    post.assert_not_called()
    available.side_effect = [high, "GPU busy (20% or higher)"]
    monkeypatch.setitem(module, "pressure", MagicMock(side_effect=[high, None]))
    assert check(job) == "GPU busy (20% or higher)"
    post.assert_called_once()
    request = post.call_args.args[0]
    assert request.full_url == "http://127.0.0.1:8188/free"
    assert json.loads(request.data) == {"free_memory": True, "unload_models": True}
    available.side_effect = None
    available.return_value = high
    post.side_effect = TimeoutError()
    assert check(job) == high
    post.side_effect = None
    monkeypatch.setitem(module, "pressure", lambda *_: high)
    assert check(job) == high
    assert post.call_count == 3


def test_interactive_use_does_not_block_legacy_jobs(monkeypatch):
    import runpy
    from unittest.mock import MagicMock

    scope = runpy.run_path(str(CLI))
    available = scope["available"]
    module = available.__globals__
    job = dict(scope["EXAMPLE"], idle_minutes=5)
    monkeypatch.setitem(module, "pressure", lambda _: None)
    monkeypatch.setattr(module["time"], "sleep", lambda _: None)
    monkeypatch.setattr(module["shutil"], "which", lambda _: None)
    metrics = {"IOAccelerator": '"Device Utilization %"=0',
               "memory_pressure": "free percentage: 80", "sysctl": str(64 * 2**30)}
    read = MagicMock(side_effect=lambda *args: metrics[args[args.index("-c") + 1] if args[0].endswith("ioreg") else Path(args[0]).name])
    monkeypatch.setitem(module, "read", read)
    assert available(job) is None
    metrics["IOAccelerator"] = '"Device Utilization %"=50'
    assert available(job).startswith("GPU busy")
    assert scope["EXAMPLE"]["idle_minutes"] == 0


def test_running_render_tolerates_brief_compression(monkeypatch):
    import runpy
    from types import SimpleNamespace

    scope = runpy.run_path(str(CLI))
    pressure = scope["pressure"]
    module = pressure.__globals__
    monkeypatch.setattr(module["shutil"], "disk_usage", lambda _: SimpleNamespace(free=100 * 2**30))
    values = {"hw.memsize": str(64 * 2**30), "kern.memorystatus_vm_pressure_level": "1"}
    monkeypatch.setitem(module, "read", lambda *args: values[args[-1]])
    values["/usr/bin/vm_stat"] = "page size of 16384 occupied by compressor: 1638400"
    assert pressure() == "High compressed memory"
    assert pressure(transient=True) is None
    values["kern.memorystatus_vm_pressure_level"] = "2"
    assert pressure(transient=True) == "Memory pressure warning"
    values["kern.memorystatus_vm_pressure_level"] = "1"
    values["/usr/bin/vm_stat"] = "page size of 16384 occupied by compressor: 1835008"
    assert pressure(transient=True) == "High compressed memory"
