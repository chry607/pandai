"""Cloudflare R2 (S3 API). The browser/CLI never gets R2 keys, only presigned URLs.

    submissions/<id>/<entry>        a solution: submitted to a contest, or practice on an interactive problem
    predictions/<id>.zip            other practice: the solution and its outputs
    inputs/<task>/<version>/*.zip   hidden inputs for practice, made on the first request
    task-packages/<job>.zip         a coach's upload, deleted once Modal has taken it: it holds labels
"""
import io
import os
from functools import cache

import boto3
from botocore.config import Config


@cache
def client():
    return boto3.client(
        "s3", endpoint_url=f"https://{os.environ['R2_ACCOUNT_ID']}.r2.cloudflarestorage.com",
        aws_access_key_id=os.environ["R2_ACCESS_KEY_ID"],
        aws_secret_access_key=os.environ["R2_SECRET_ACCESS_KEY"],
        region_name="auto", config=Config(signature_version="s3v4"))


def bucket() -> str:
    return os.environ["R2_BUCKET"]


def presign_put(key: str, size: int | None, content_type: str, expires=3600) -> str:
    """The upload must have exactly this Content-Type and Content-Length (both are signed).
    size=None leaves the length open, for uploads by our own Modal functions."""
    params = {"Bucket": bucket(), "Key": key, "ContentType": content_type}
    if size is not None:
        params["ContentLength"] = size
    return client().generate_presigned_url("put_object", Params=params, ExpiresIn=expires)


def presign_get(key: str, expires=3 * 3600, filename: str | None = None) -> str:
    params = {"Bucket": bucket(), "Key": key}
    if filename:  # browsers save it under this name instead of the storage key
        params["ResponseContentDisposition"] = f'attachment; filename="{filename}"'
    return client().generate_presigned_url("get_object", Params=params, ExpiresIn=expires)


def size_of(key: str) -> int | None:
    try:
        return client().head_object(Bucket=bucket(), Key=key)["ContentLength"]
    except client().exceptions.ClientError:
        return None


def chunks(key: str, size=2**20):
    """An object's bytes, a piece at a time. FileNotFoundError if there is none."""
    try:
        body = client().get_object(Bucket=bucket(), Key=key)["Body"]
    except client().exceptions.ClientError:
        raise FileNotFoundError(key) from None
    return body.iter_chunks(size)


def read(key: str) -> bytes:
    return b"".join(chunks(key))


class _Object(io.RawIOBase):
    """An object that is read where it is needed, so that looking into a large zip doesn't load it."""

    def __init__(self, key: str, size: int):
        self.key, self.size, self.at = key, size, 0

    def readable(self):
        return True

    def seekable(self):
        return True

    def seek(self, offset, whence=io.SEEK_SET):
        self.at = offset + {io.SEEK_SET: 0, io.SEEK_CUR: self.at, io.SEEK_END: self.size}[whence]
        return self.at

    def readinto(self, buffer):
        end = min(self.at + len(buffer), self.size)
        if end <= self.at:
            return 0
        got = client().get_object(Bucket=bucket(), Key=self.key, Range=f"bytes={self.at}-{end - 1}")["Body"].read()
        buffer[:len(got)] = got
        self.at += len(got)
        return len(got)


def open_file(key: str, size: int):
    return io.BufferedReader(_Object(key, size), 2**18)


def delete(key: str):
    client().delete_object(Bucket=bucket(), Key=key)
