// Shared constants
import schema from '../shared/app.schema.json'

export const PRIMARY_CATEGORY_ICONS: Record<string, string> = {
  'Applications': 'lucide-app-window',
  'Compliance': 'lucide-shield-check',
  'Developer Tools': 'lucide-code',
  'Extensions': 'lucide-puzzle',
  'Integrations': 'lucide-plug',
  'Utilities': 'lucide-wrench',
}

export const PRIMARY_CATEGORIES = schema.properties.category.enum as string[]
export const FRAPPE_VERSIONS = ['14', '15', '16', 'develop']
export const LICENSES = schema.properties.license.enum as string[]

export function formatFrappeVersion(version: string): string {
  return version === 'develop' ? 'Develop' : version
}

export function formatFrappeVersionBadge(version: string): string {
  return version === 'develop' ? 'Develop' : `v${version}`
}
