/**
 * M13: response headers for every route (see docs/m13-release-design.md S1).
 * Kept pure so tests can check the policy. Next's hydration scripts are
 * inline and carry no nonce, so scripts and styles allow 'unsafe-inline';
 * everything else is same-origin only. Development adds 'unsafe-eval' for
 * React's dev tooling.
 */
export type SecurityHeader = { key: string; value: string };

export function contentSecurityPolicy(production: boolean): string {
  const directives: Array<[string, string[]]> = [
    ["default-src", ["'self'"]],
    [
      "script-src",
      production
        ? ["'self'", "'unsafe-inline'"]
        : ["'self'", "'unsafe-inline'", "'unsafe-eval'"],
    ],
    ["style-src", ["'self'", "'unsafe-inline'"]],
    ["img-src", ["'self'", "data:", "blob:"]],
    ["font-src", ["'self'", "data:"]],
    ["connect-src", ["'self'"]],
    ["worker-src", ["'self'"]],
    ["manifest-src", ["'self'"]],
    ["frame-src", ["'none'"]],
    ["frame-ancestors", ["'none'"]],
    ["object-src", ["'none'"]],
    ["base-uri", ["'self'"]],
    ["form-action", ["'self'"]],
  ];
  return directives
    .map(([name, values]) => `${name} ${values.join(" ")}`)
    .join("; ");
}

/**
 * Pages get the CSP; API routes do not, because some set their own (the
 * attachment download sends a stricter sandbox policy) and a config header
 * would replace it.
 */
export const PAGE_HEADER_SOURCE = "/:path((?!api/).*)";

export function pageSecurityHeaders(production: boolean): SecurityHeader[] {
  return [
    {
      key: "Content-Security-Policy",
      value: contentSecurityPolicy(production),
    },
  ];
}

/** Headers for every response, API routes included. */
export function securityHeaders(production: boolean): SecurityHeader[] {
  const headers: SecurityHeader[] = [
    { key: "X-Content-Type-Options", value: "nosniff" },
    { key: "X-Frame-Options", value: "DENY" },
    { key: "Referrer-Policy", value: "same-origin" },
    {
      key: "Permissions-Policy",
      value: "camera=(self), microphone=(), geolocation=(), payment=(), usb=()",
    },
    { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
  ];
  if (production) {
    headers.push({
      key: "Strict-Transport-Security",
      value: "max-age=31536000; includeSubDomains",
    });
  }
  return headers;
}
