// ?lang=en|es fija el idioma, para poder compartir un enlace ya traducido.
import { NextResponse, type NextRequest } from "next/server";
import { LOCALE_COOKIE } from "./lib/locale";

export function proxy(request: NextRequest) {
  const lang = request.nextUrl.searchParams.get("lang");
  if (lang !== "es" && lang !== "en") return NextResponse.next();
  request.cookies.set(LOCALE_COOKIE, lang);
  const response = NextResponse.next({ request });
  response.cookies.set(LOCALE_COOKIE, lang, { path: "/", maxAge: 60 * 60 * 24 * 365, sameSite: "lax" });
  return response;
}

export const config = { matcher: ["/((?!api|_next).*)"] };
