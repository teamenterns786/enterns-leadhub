import { NextRequest, NextResponse } from "next/server";

const protectedPaths = ["/setup-admin", "/api/auth/owner-setup"];
const setupUsername = "owner-setup";

export function middleware(request: NextRequest) {
  if (!protectedPaths.some(path => request.nextUrl.pathname === path || request.nextUrl.pathname.startsWith(`${path}/`))) {
    return NextResponse.next();
  }

  const secret = process.env.OWNER_SETUP_ACCESS_SECRET;
  if (!secret || secret.length < 32 || secret.startsWith("replace_with_")) {
    return NextResponse.json({ error: "Owner setup is disabled until a 32-character OWNER_SETUP_ACCESS_SECRET is configured." }, { status: 503 });
  }

  const authorization = request.headers.get("authorization") || "";
  let supplied = "";
  if (authorization.startsWith("Basic ")) {
    try {
      supplied = atob(authorization.slice(6));
    } catch {
      supplied = "";
    }
  }
  const expected = `${setupUsername}:${secret}`;
  const suppliedBytes = new TextEncoder().encode(supplied);
  const expectedBytes = new TextEncoder().encode(expected);
  let difference = suppliedBytes.length ^ expectedBytes.length;
  for (let i = 0; i < Math.max(suppliedBytes.length, expectedBytes.length); i++) {
    difference |= (suppliedBytes[i] || 0) ^ (expectedBytes[i] || 0);
  }
  if (difference !== 0) {
    return new NextResponse("Owner setup authorization required.", {
      status: 401,
      headers: { "WWW-Authenticate": 'Basic realm="EnternS Owner setup", charset="UTF-8"' }
    });
  }

  return NextResponse.next();
}

export const config = {
  matcher: ["/setup-admin", "/setup-admin/:path*", "/api/auth/owner-setup", "/api/auth/owner-setup/:path*"]
};
