"""Safe transport of a submission's outputs to the scorer: out of the sandbox, or uploaded by a
student after a practice run.

Only two formats exist, both free of code execution on load:
  <split>.npz   a numpy array (key "outputs") or a dict of arrays, loaded with allow_pickle=False
  <split>.json  anything JSON-serialisable (numbers, strings, lists, dicts)

Runs inside the sandbox (stdlib + numpy only), in the CLI and in the trusted scorer.
"""
import json
import zipfile
from pathlib import Path

import numpy as np

MAX_BYTES = 200 * 1024 * 1024  # per split, unpacked
SUFFIXES = (".npz", ".json")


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
        with zipfile.ZipFile(path) as z:  # an .npz is a zip: a small file can unpack to a huge one
            if sum(i.file_size for i in z.infolist()) > max_bytes:
                raise ValueError(f"{path.name} unpacks to more than {max_bytes // 2**20} MB")
        with np.load(path, allow_pickle=False) as z:
            arrays = {k: z[k] for k in z.files}
        return arrays["outputs"] if list(arrays) == ["outputs"] else arrays
    raise ValueError(f"unsupported outputs file {path.name}")


def find(split, out_dir):
    """The outputs file of a split, or None."""
    for suffix in SUFFIXES:
        p = Path(out_dir) / f"{split}{suffix}"
        if p.exists():
            return p
    return None


def pack(out_dir, splits, zip_path, *others):
    """One zip with each split's outputs, and other files. Fixed dates, so equal files make an equal zip."""
    with zipfile.ZipFile(zip_path, "w", zipfile.ZIP_DEFLATED) as z:
        for p in [*(find(split, out_dir) for split in sorted(splits)), *others]:
            info = zipfile.ZipInfo(p.name, date_time=(2000, 1, 1, 0, 0, 0))
            info.compress_type = zipfile.ZIP_DEFLATED
            z.writestr(info, p.read_bytes())
    return Path(zip_path)


def unpack(zip_path, splits, out_dir, max_bytes=MAX_BYTES):
    """The wanted splits' files out of an untrusted zip. Every other entry is ignored, so no path
    from the zip is ever used."""
    out_dir = Path(out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)
    wanted = {f"{s}{suffix}" for s in splits for suffix in SUFFIXES}
    with zipfile.ZipFile(zip_path) as z:
        for info in z.infolist():
            if info.filename not in wanted:
                continue
            if info.file_size > max_bytes:
                raise ValueError(f"{info.filename} is larger than {max_bytes // 2**20} MB")
            (out_dir / info.filename).write_bytes(z.read(info))
