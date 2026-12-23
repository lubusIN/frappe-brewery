/**
 * GET /api/categories
 * Returns all categories with their app lists from /index/categories.json
 */

import { jsonResponse } from '../../shared/http'

export const onRequestGet: PagesFunction = async ({ request }) => {
  const url = new URL(request.url)

  try {
    const assetUrl = new URL('/index/categories.json', url.origin)
    const res = await fetch(assetUrl.toString())

    if (!res.ok) throw new Error('Not found')

    const data = await res.json()
    return jsonResponse(data)
  } catch {
    return jsonResponse({ error: 'Categories unavailable' }, 503)
  }
}
