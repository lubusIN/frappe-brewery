/**
 * GET /api/apps/:slug
 * Returns full app details from /apps.json matched by name (or kebab-case slug)
 */

import { jsonResponse } from '../../../shared/http'
import type { IndexResponse } from '../../../shared/types'

export const onRequestGet: PagesFunction<Record<string, unknown>, 'slug'> = async ({ request, params }) => {
  const { slug } = params
  const url = new URL(request.url)

  if (!slug || typeof slug !== 'string' || !/^[a-z0-9]+(?:[-_][a-z0-9]+)*$/.test(slug)) {
    return jsonResponse({ error: 'Invalid app name' }, 400, 'public, max-age=300')
  }

  try {
    const assetUrl = new URL('/index/apps.json', url.origin)
    const res = await fetch(assetUrl.toString())

    if (!res.ok) {
      return jsonResponse({ error: 'Registry unavailable' }, 503, 'public, max-age=60')
    }

    const indexData = (await res.json()) as IndexResponse
    const normalized = slug.replace(/-/g, '_')
    const app = indexData.apps.find((entry) => entry.name === slug || entry.name === normalized)

    if (!app) {
      return jsonResponse({ error: `App "${slug}" not found` }, 404, 'public, max-age=300')
    }

    return jsonResponse(app, 200, 'public, max-age=300')
  } catch {
    return jsonResponse({ error: 'Internal error' }, 500, 'public, max-age=300')
  }
}
