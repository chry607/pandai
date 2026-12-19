"""The task package: task.yaml schema, package checks and the content version.

Layout (docs/coach.md):
  task.yaml  statement.md  grader.py  starter/<entry>  baseline.<ext>  reference.<ext>
  data/public/                 training data, plus a labelled dev split in dev/{inputs,labels}
  data/private/<split>/{inputs,labels}/   for every split in SPLITS
"""
import ast
import hashlib
import re
import stat
import zipfile
from pathlib import Path
from typing import Literal

import yaml
from pydantic import BaseModel, Field, ValidationError, field_validator

SPLITS = ("prevalidation", "validation", "test")
GRADER_FUNCTIONS = ("load_inputs", "run", "validate", "score")
IGNORED = {"__pycache__", ".DS_Store", ".ipynb_checkpoints", ".pytest_cache", ".git"}


class TaskSpec(BaseModel):
    id: str
    title: str
    metric: str
    direction: Literal["higher", "lower"]
    time_limit_s: int = Field(gt=0, le=3600)
    size_limit_mb: int = Field(default=10, gt=0, le=10)
    gpu: bool = False
    test_visibility: Literal["hidden", "after_submission", "after_date"] = "after_date"
    entry: Literal["solution.py", "solution.ipynb"] = "solution.py"

    @field_validator("id")
    @classmethod
    def _slug(cls, v):
        if not re.fullmatch(r"[a-z0-9][a-z0-9-]{1,40}", v):
            raise ValueError("id must be lowercase letters, digits and dashes (2-41 chars)")
        return v

    @property
    def ext(self):
        return Path(self.entry).suffix


def load_spec(task_dir) -> TaskSpec:
    return TaskSpec.model_validate(yaml.safe_load((Path(task_dir) / "task.yaml").read_text()))


def files(task_dir):
    """Every file of the package, sorted, skipping caches."""
    root = Path(task_dir)
    return sorted(p for p in root.rglob("*")
                  if p.is_file() and not IGNORED.intersection(p.relative_to(root).parts))


def version(task_dir) -> str:
    """sha256 over every file's path and bytes: any change makes a new version."""
    h = hashlib.sha256()
    root = Path(task_dir)
    for p in files(root):
        h.update(p.relative_to(root).as_posix().encode() + b"\0")
        h.update(hashlib.sha256(p.read_bytes()).digest())
    return h.hexdigest()


def _digest(p):
    return hashlib.sha256(p.read_bytes()).hexdigest()


def check_package(task_dir) -> list[str]:
    """Problems that make the package unpublishable; empty when it is fine."""
    root = Path(task_dir)
    try:
        spec = load_spec(root)
    except FileNotFoundError:
        return ["task.yaml is missing"]
    except (ValidationError, yaml.YAMLError) as exc:
        return [f"task.yaml: {exc}"]

    problems = []
    if spec.id != root.name:
        problems.append(f"task.yaml id {spec.id!r} must match the folder name {root.name!r}")
    required = ["statement.md", "grader.py", f"starter/{spec.entry}",
                f"baseline{spec.ext}", f"reference{spec.ext}"]
    problems += [f"missing {r}" for r in required if not (root / r).is_file()]
    dirs = ["data/public/dev/inputs", "data/public/dev/labels"]
    dirs += [f"data/private/{s}/{k}" for s in SPLITS for k in ("inputs", "labels")]
    for d in dirs:
        if not (root / d).is_dir() or not any((root / d).iterdir()):
            problems.append(f"missing or empty {d}/")

    if (root / "grader.py").is_file():
        try:
            tree = ast.parse((root / "grader.py").read_text())
            defined = {n.name for n in tree.body if isinstance(n, ast.FunctionDef)}
            problems += [f"grader.py does not define {f}()" for f in GRADER_FUNCTIONS if f not in defined]
        except SyntaxError as exc:
            problems.append(f"grader.py: {exc}")

    # Hidden files must never be published: no hidden labels or inputs copied into public data.
    private = root / "data" / "private"
    if private.is_dir() and (root / "data" / "public").is_dir():
        hidden = {_digest(p): p for p in files(private)}
        for p in files(root / "data" / "public"):
            if (d := _digest(p)) in hidden:
                problems.append(f"{p.relative_to(root)} is identical to hidden file "
                                f"{hidden[d].relative_to(root)}")
    for p in files(root):
        rel = p.relative_to(root)
        if rel.parts[:2] != ("data", "private") and rel.suffix in {".py", ".ipynb"} \
                and re.match(r"(make|gen(erate)?)_", rel.stem):
            problems.append(f"{rel}: data generators must stay outside the task folder")
    return problems


# --- transport: the coach's CLI packs a task folder, the publisher unpacks it ---------------

MAX_UNPACKED = 20 * 2**30
MAX_FILES = 200_000


def pack(task_dir, zip_path) -> Path:
    """Zip every package file, paths relative to the task folder (no top-level folder)."""
    root = Path(task_dir)
    with zipfile.ZipFile(zip_path, "w", zipfile.ZIP_DEFLATED, allowZip64=True) as z:
        for p in files(root):
            z.write(p, p.relative_to(root).as_posix())
    return Path(zip_path)


def unpack(zip_path, parent) -> Path:
    """Extract an uploaded package into parent/<task id> and return that folder.
    The zip is untrusted input: no absolute paths, no '..', no links, bounded size and count."""
    parent = Path(parent)
    staging = parent / ".unpack"
    with zipfile.ZipFile(zip_path) as z:
        infos = z.infolist()
        if len(infos) > MAX_FILES:
            raise ValueError(f"package has {len(infos)} files (limit {MAX_FILES})")
        if sum(i.file_size for i in infos) > MAX_UNPACKED:
            raise ValueError("package is larger than 20 GiB unpacked")
        for i in infos:
            parts = Path(i.filename).parts
            if i.filename.startswith(("/", "\\")) or ".." in parts or ":" in i.filename:
                raise ValueError(f"unsafe path in package: {i.filename!r}")
            if stat.S_ISLNK(i.external_attr >> 16):
                raise ValueError(f"links are not allowed in a package: {i.filename!r}")
        z.extractall(staging)
    spec = load_spec(staging)  # task.yaml must be at the top of the zip
    dest = parent / spec.id
    staging.rename(dest)
    return dest
