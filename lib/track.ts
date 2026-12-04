import type { NextRequest } from 'next/server'
import { APP_BASE_URL } from './constants'

const JOYCO_WORKERS_HUB_TOKEN = process.env.JOYCO_WORKERS_HUB_TOKEN || ''

// Component JSONs like /r/button.json, excluding the /r/registry.json catalog.
const REGISTRY_ITEM_PATH = /^\/r\/(?!registry\.json$)[\w-]+\.json$/

// One `shadcn add` fetches the requested item, then every registryDependency
// (recursively), then the requested item again, all within milliseconds and
// with identical headers. Only the first request of that burst is the item the
// user asked for, so later requests from the same IP inside this sliding window
// are treated as part of the same run.
const CLI_RUN_WINDOW = 10_000
const lastCliRequestAt = new Map<string, number>()

/**
 * Whether the request is a component install by the shadcn CLI. Since v4.3.1
 * the CLI sends `User-Agent: shadcn`; browsers, crawlers and older CLIs (which
 * send node-fetch's generic UA) are not counted.
 */
export function isRegistryDownload(request: NextRequest) {
  return (
    REGISTRY_ITEM_PATH.test(request.nextUrl.pathname) &&
    request.headers.get('user-agent') === 'shadcn' &&
    isFirstRequestOfCliRun(request)
  )
}

function isFirstRequestOfCliRun(request: NextRequest) {
  const ip =
    request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ?? 'unknown'
  const now = Date.now()
  const last = lastCliRequestAt.get(ip)
  lastCliRequestAt.set(ip, now)

  if (lastCliRequestAt.size > 1000) {
    for (const [key, at] of lastCliRequestAt) {
      if (now - at > CLI_RUN_WINDOW) lastCliRequestAt.delete(key)
    }
  }

  return last === undefined || now - last > CLI_RUN_WINDOW
}

export async function trackRegistryDownload(request: NextRequest) {
  const path = request.nextUrl.pathname
  const component = path.replace(/^\/r\//, '').replace(/\.json$/, '')

  if (!JOYCO_WORKERS_HUB_TOKEN) {
    console.info(`[Registry Download] ${component} (not sent: no worker token)`)
    return
  }

  try {
    const response = await fetch('https://workers.joyco.studio/ingest/event', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${JOYCO_WORKERS_HUB_TOKEN}`,
      },
      body: JSON.stringify({
        event_type: 'download',
        // New namespace: `registry:*` events counted every fetch of the file.
        event_name: `shadcn:${component}`,
        origin: APP_BASE_URL,
        path,
        country: request.headers.get('x-vercel-ip-country') ?? undefined,
      }),
    })

    if (!response.ok) {
      console.error(
        `[Registry Download] Failed to track ${component}:`,
        await response.text()
      )
    }
  } catch (error) {
    console.error(
      `[Registry Download] Failed to track ${component}:`,
      error instanceof Error ? error.message : String(error)
    )
  }
}
