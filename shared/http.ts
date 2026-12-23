export function corsHeaders(
  cacheControl = 'public, max-age=300, stale-while-revalidate=60',
): Record<string, string> {
  return {
    'Content-Type': 'application/json',
    'Access-Control-Allow-Origin': '*',
    'Cache-Control': cacheControl,
  }
}

export function jsonResponse(
  body: unknown,
  status = 200,
  cacheControl?: string,
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: corsHeaders(cacheControl),
  })
}
