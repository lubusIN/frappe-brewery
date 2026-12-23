// Shared types matching shared/app.schema.json and shared/release.schema.json
// (official frappe/marketplace layout + optional Brewery extension fields)

export interface AppMeta {
  source?: 'manual' | 'extracted'
  verified?: boolean
  status?: 'active' | 'deprecated' | 'archived' | 'unmaintained'
  added_at?: string
  updated_at?: string
}

export interface AppRelease {
  version: string
  branch: string
  commit: string
  frappe_core: string
  dependencies?: Record<string, string>
  channel: 'stable' | 'beta' | 'nightly'
}

export interface AppReleaseManifest {
  name: string
  releases: AppRelease[]
}

export interface App {
  // Official frappe/marketplace fields
  name: string
  title: string
  description: string
  repo: string
  logo_url: string
  website: string
  documentation: string
  categories: string[]
  category: string
  stars: number
  releases: string

  // Optional Brewery extension fields
  license?: string
  frappe_versions?: string[]
  min_frappe_version?: string
  install_branches?: Record<string, string>
  required_apps?: string[]
  tags?: string[]
  install_commands?: string[]
  demo?: string
  screenshots?: string[]
  meta?: AppMeta
}

export interface IndexResponse {
  generated_at: string
  count: number
  apps: App[]
}

export interface CategoryEntry {
  name: string
  count: number
  apps: App[]
}

export interface CategoriesResponse {
  generated_at: string
  categories: CategoryEntry[]
}

export interface StatsResponse {
  generated_at: string
  total_apps: number
  total_categories: number
  by_frappe_version: Record<string, number>
  by_category: Record<string, number>
}
