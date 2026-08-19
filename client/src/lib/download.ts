/**
 * Handing a generated file to the browser (the ZIP export of `functional/07-import-export.md`).
 *
 * The export arrives through `api.blob()` as an authenticated response, so the download is started
 * from the blob rather than by navigating to the endpoint: a navigation would lose the response
 * already paid for and, on some browsers, open the archive instead of saving it.
 */

/** Saves `blob` under `filename`, using a temporary object URL that is released afterwards. */
export function triggerDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.rel = 'noopener';
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  // Revoked on the next frame: revoking synchronously can cancel the download in some browsers.
  window.setTimeout(() => {
    URL.revokeObjectURL(url);
  }, 0);
}
