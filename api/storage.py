"""Cloudflare R2 (S3 API). The browser/CLI never gets R2 keys, only presigned URLs."""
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


def presign_put(key: str, size: int, content_type: str, expires=3600) -> str:
    """The upload must have exactly this Content-Length and Content-Type (both are signed)."""
    return client().generate_presigned_url(
        "put_object", Params={"Bucket": bucket(), "Key": key, "ContentLength": size,
                              "ContentType": content_type}, ExpiresIn=expires)


def presign_get(key: str, expires=3 * 3600) -> str:
    return client().generate_presigned_url("get_object", Params={"Bucket": bucket(), "Key": key},
                                           ExpiresIn=expires)


def size_of(key: str) -> int | None:
    try:
        return client().head_object(Bucket=bucket(), Key=key)["ContentLength"]
    except client().exceptions.ClientError:
        return None
