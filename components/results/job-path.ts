/**
 * Where a job's own page is, for someone who wants it on a screen of its own. It is in a file of its own
 * because pages drawn on the server use it too, and a server page cannot call into a client component's file.
 */
export const jobPath = (search: string, jobId: string) =>
  `/jobs/${encodeURIComponent(search)}/${jobId}`
