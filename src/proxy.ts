import { NextResponse, type NextRequest } from 'next/server';
import { decodeSession, SESSION_COOKIE } from '@/lib/session';
import { canAccess, homeOf } from '@/lib/access';

export const config = {
  matcher: ['/((?!api|_next/static|_next/image|favicon.ico|icon.png|apple-icon.png|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)'],
};

export function proxy(req: NextRequest) {
  const { pathname } = req.nextUrl;
  const user = decodeSession(req.cookies.get(SESSION_COOKIE)?.value);

  if (pathname === '/login') {
    if (user) return NextResponse.redirect(new URL(homeOf(user.role), req.url));
    return NextResponse.next();
  }

  if (!user) return NextResponse.redirect(new URL('/login', req.url));

  if (pathname === '/') return NextResponse.redirect(new URL(homeOf(user.role), req.url));

  if (!canAccess(user.role, pathname)) return NextResponse.redirect(new URL(homeOf(user.role), req.url));

  return NextResponse.next();
}
