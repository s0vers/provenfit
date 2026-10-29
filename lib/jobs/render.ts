/** Renders a page's JavaScript in a headless browser and returns the HTML it built. Throws with a short reason. */
export type RenderPage = (url: URL) => Promise<string>

/**
 * The ladder's third rung: a page that loaded but showed no posting is rendered, and its HTML is read again for
 * JSON-LD and text. No renderer exists yet, so the rung is skipped. The optional Lightpanda sidecar (#45) returns
 * one here when it is set up.
 */
export function pageRenderer(): RenderPage | null {
  return null
}
