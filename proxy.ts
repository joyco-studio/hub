import { NextResponse } from 'next/server'
import type { NextFetchEvent, NextRequest } from 'next/server'
import { isRegistryDownload, trackRegistryDownload } from '@/lib/track'

export async function proxy(request: NextRequest, event: NextFetchEvent) {
  const pathname = request.nextUrl.pathname

  if (await isRegistryDownload(request)) {
    event.waitUntil(trackRegistryDownload(request))
  }

  if (request.nextUrl.searchParams.get('joyco') === '1') {
    const response = NextResponse.next()
    response.cookies.set('joyco-team', '1', {
      maxAge: 60 * 60 * 24 * 365,
      path: '/',
      sameSite: 'lax',
    })
    return response
  }

  const JOYCO_TEAM_ONLY_PATHS = ['/toolbox/ui', '/diagram-comparison']
  if (
    JOYCO_TEAM_ONLY_PATHS.includes(pathname) &&
    !request.cookies.has('joyco-team')
  ) {
    return NextResponse.redirect(new URL('/', request.url))
  }

  return NextResponse.next()
}

export const config = {
  matcher: '/((?!api|_next/static|_next/image|.*\\.png$).*)',
}
