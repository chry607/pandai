/** PUT straight to private storage (a presigned R2 URL), so files never pass through this website. */
export function put(
  url: string,
  file: Blob,
  headers: Record<string, string>,
  onProgress: (sent: number) => void,
) {
  return new Promise<void>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", url);
    for (const [k, v] of Object.entries(headers)) xhr.setRequestHeader(k, v);
    xhr.upload.onprogress = (e) => onProgress(e.loaded);
    xhr.onload = () =>
      xhr.status >= 200 && xhr.status < 300
        ? resolve()
        : reject(new Error(`Storage refused the upload (${xhr.status}).`));
    // A refused cross-origin request (the bucket's CORS rules) also lands here, without a status.
    xhr.onerror = () =>
      reject(
        new Error(
          "The upload could not reach storage. Check your connection; if it keeps failing, the storage bucket may not allow uploads from this site yet. Tell the admin.",
        ),
      );
    xhr.send(file);
  });
}
