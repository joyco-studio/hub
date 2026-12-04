const JOYCO_WORKERS_HUB_TOKEN = process.env.JOYCO_WORKERS_HUB_TOKEN || ''
const BASE_URL = 'https://workers.joyco.studio'

export async function getPageViews(pagePath: string): Promise<number | null> {
  if (!JOYCO_WORKERS_HUB_TOKEN) return null

  const headers = { Authorization: `Bearer ${JOYCO_WORKERS_HUB_TOKEN}` }
  const params = new URLSearchParams({
    path: pagePath,
  })

  try {
    const res = await fetch(`${BASE_URL}/analytics/count?${params}`, {
      headers,
    })

    if (!res.ok) return null

    const json = await res.json()
    if (!json.success) return null

    return json.data.count
  } catch (error) {
    console.error(
      `[Stats] Failed to fetch page views for ${pagePath}:`,
      error instanceof Error ? error.message : String(error)
    )
    return null
  }
}
