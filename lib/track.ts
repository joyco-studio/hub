import { getCache } from '@vercel/functions'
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
//
// The window lives in Vercel's Runtime Cache, which is shared by every instance
// in a region, so a dependency landing on a different instance than its parent
// still sees the run. The CLI only requests dependencies after it has received
// the parent's JSON, and the parent's write completes before that response is
// returned, so the dependency's read always comes after the write.
const CLI_RUN_WINDOW_SECONDS = 10
const cliRuns = getCache({ namespace: 'shadcn-cli-run' })

/**
 * Whether the request is a component install by the shadcn CLI. Since v4.3.1
 * the CLI sends `User-Agent: shadcn`; browsers, crawlers and older CLIs (which
 * send node-fetch's generic UA) are not counted. Await this before responding.
 */
export async function isRegistryDownload(request: NextRequest) {
  if (
    !REGISTRY_ITEM_PATH.test(request.nextUrl.pathname) ||
    request.headers.get('user-agent') !== 'shadcn'
  ) {
    return false
  }

  const ip =
    request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ?? 'unknown'

  try {
    const inRun = Boolean(await cliRuns.get(ip))
    await cliRuns.set(ip, true, { ttl: CLI_RUN_WINDOW_SECONDS })
    return !inRun
  } catch (error) {
    // Without the shared window we can't tell the item from its dependencies,
    // so skip rather than inflate the counts.
    console.error(
      '[Registry Download] Runtime Cache unavailable:',
      error instanceof Error ? error.message : String(error)
    )
    return false
  }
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
