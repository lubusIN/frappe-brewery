/**
 * GET /api/apps/:slug
 * Returns full app details by slug from /apps/{slug}.json
 */

import schema from '../../../shared/app.schema.json'
import { jsonResponse } from '../../../shared/http'

const SLUG_PATTERN = new RegExp(schema.properties.slug.pattern)

export const onRequestGet: PagesFunction<Record<string, unknown>, 'slug'> = async ({ request, params }) => {
  const { slug } = params
  const url = new URL(request.url)

  if (!slug || typeof slug !== 'string' || !SLUG_PATTERN.test(slug)) {
    return jsonResponse({ error: 'Invalid slug' }, 400, 'public, max-age=300')
  }

  try {
    const assetUrl = new URL(`/apps/${slug}.json`, url.origin)
    const res = await fetch(assetUrl.toString())

    if (!res.ok) {
      return jsonResponse({ error: `App "${slug}" not found` }, 404, 'public, max-age=300')
    }

    const app = await res.json()
    return jsonResponse(app, 200, 'public, max-age=300')
  } catch {
    return jsonResponse({ error: 'Internal error' }, 500, 'public, max-age=300')
  }
}
