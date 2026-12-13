/** Liveness for the container and the suite's smoke test: the server answers. Reads nothing, so it is prerendered. */
export function GET() {
  return Response.json({ ok: true });
}
