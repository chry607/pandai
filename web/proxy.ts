import { auth } from "@/lib/auth/server";

// Neon Auth's session check runs here, before any page renders, so an expiring session is
// refreshed where cookies may be written. Without it, auth.getSession() in a page fails once
// the session needs renewing ("Cookies can only be modified in a Server Action or Route Handler").
// Pages and actions still check the session and role themselves; this is not the authorization.
export default auth.middleware({
  loginUrl: "/",
  // The welcome page, the visit beacon (anyone's visit counts) and the health check.
  publicRoutes: ["/", "/api/track", "/api/status"],
});

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
