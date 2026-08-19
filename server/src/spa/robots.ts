/**
 * `robots.txt`, served from a string rather than from the client bundle
 * (`architecture/05-server-runtime.md` § SPA and static serving).
 *
 * It is one of the three noindex layers of `functional/06-public-experience-and-pwa.md`
 * § Public-profile URL and discovery: the response header on `/api/*` and on the `/u/` shell, the
 * `<meta name="robots">` the profile route renders, and this file. Keeping it in the server means
 * the policy cannot be lost by a client build that forgets to copy a public file.
 *
 * There is deliberately no `Sitemap:` line and no listing anywhere: public means shareable by
 * link, not discoverable.
 */

/** `/api/` is disallowed too: crawlers have no business fetching JSON or photo bytes. */
export const ROBOTS_TXT = `User-agent: *
Disallow: /u/
Disallow: /api/
`;
