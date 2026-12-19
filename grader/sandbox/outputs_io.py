"""Safe transport of a submission's outputs from the sandbox to the scorer.

Only two formats exist, both free of code execution on load:
  <split>.npz   a numpy array (key "outputs") or a dict of arrays, loaded with allow_pickle=False
  <split>.json  anything JSON-serialisable (numbers, strings, lists, dicts)

Runs inside the sandbox (stdlib + numpy only) and in the trusted scorer.
"""
import json
from pathlib import Path

import numpy as np

MAX_BYTES = 200 * 1024 * 1024  # per split


def save(split, outputs, out_dir):
    out_dir = Path(out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)
    if isinstance(outputs, np.ndarray):
        if outputs.dtype == object:
            raise TypeError("object arrays are not allowed; return numbers or strings")
        np.savez(out_dir / f"{split}.npz", outputs=outputs)
    elif isinstance(outputs, dict) and outputs and all(isinstance(v, np.ndarray) for v in outputs.values()):
        if any(v.dtype == object for v in outputs.values()):
            raise TypeError("object arrays are not allowed; return numbers or strings")
        np.savez(out_dir / f"{split}.npz", **{str(k): v for k, v in outputs.items()})
    else:
        (out_dir / f"{split}.json").write_text(json.dumps(outputs))


def load(path, max_bytes=MAX_BYTES):
    path = Path(path)
    if path.stat().st_size > max_bytes:
        raise ValueError(f"{path.name} is larger than {max_bytes // 2**20} MB")
    if path.suffix == ".json":
        return json.loads(path.read_text())
    if path.suffix == ".npz":
        with np.load(path, allow_pickle=False) as z:
            arrays = {k: z[k] for k in z.files}
        return arrays["outputs"] if list(arrays) == ["outputs"] else arrays
    raise ValueError(f"unsupported outputs file {path.name}")


def find(split, out_dir):
    """The outputs file of a split, or None."""
    for suffix in (".npz", ".json"):
        p = Path(out_dir) / f"{split}{suffix}"
        if p.exists():
            return p
    return None
