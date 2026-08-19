/**
 * Release identity reported by `GET /api/health` and used by the deploy health check
 * (`architecture/12-operations-and-deployment.md` § Release procedure).
 *
 * Read once at module load, never inside `buildApp`, so the app factory itself stays free of
 * environment access.
 */
export const BUILD_ID: string = process.env['RAVIFI_BUILD_ID'] ?? 'dev';
