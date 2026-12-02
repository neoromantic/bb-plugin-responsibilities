"""Compile the FSEvents module once per source revision into MGR_HOME/state/signals/files."""

import hashlib
import os
import subprocess
import sys
from pathlib import Path

SOURCE = Path(__file__).with_name("fsevents.m")


def target(directory):
    digest = hashlib.sha256(SOURCE.read_bytes()).hexdigest()[:16]
    return directory / f"fsevents-{digest}.dylib"


def ensure(directory):
    module = target(directory)
    if module.exists():
        return module
    directory.mkdir(parents=True, mode=0o700, exist_ok=True)
    partial = module.with_suffix(".build")
    subprocess.run(
        ["/usr/bin/clang", "-O2", "-Wall", "-Werror", "-fobjc-arc", "-dynamiclib", str(SOURCE),
         "-framework", "Foundation", "-framework", "CoreServices", "-o", str(partial)],
        check=True, capture_output=True,
    )
    partial.replace(module)
    for old in directory.glob("fsevents-*.dylib"):
        if old != module:
            old.unlink()
    return module


if __name__ == "__main__":
    if sys.platform != "darwin":
        sys.exit("Files need macOS")
    os.umask(0o077)
    try:
        print(ensure(Path(os.environ["MGR_HOME"]) / "state/signals/files"))
    except OSError as exc:
        sys.exit(f"cannot build the watcher: {exc}")
    except subprocess.CalledProcessError as exc:
        sys.exit("cannot build the watcher: " + exc.stderr.decode(errors="replace").strip())
