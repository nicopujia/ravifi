/**
 * The public-profile use case of `functional/06-public-experience-and-pwa.md` § Public-profile URL
 * and discovery and § Public-profile content.
 *
 * Two rules are load-bearing here and are asserted by `server/test/public.test.ts`:
 *
 * 1. **The projection is a dedicated serializer that cannot see account fields.**
 *    {@link serializePublicProfile} takes {@link PublicProfileSource}, a type that structurally
 *    *refuses* every never-public field, so handing it an `AccountRow` — or anything else
 *    carrying an email, a password hash or a settings flag — is a compile error rather than a
 *    filtering mistake waiting to happen (`architecture/10-security-and-privacy.md`
 *    § Authorization enforcement points, point 2).
 * 2. **One uniform 404.** Private, unknown, obsolete and deleted resolve through the same throw,
 *    so the response is byte-identical and no branch reveals which case it was (point 4 of the
 *    same section, and `functional/06`: "returns a generic unavailable result").
 *
 * Visibility is read per request, which is what makes a public -> private switch effective for
 * the very next request (`functional/06` § Profile privacy).
 *
 * No Fastify type appears here and no SQL is written here
 * (`architecture/05-server-runtime.md` § Layering rules).
 */

import {
  normalizeUsername,
  type ProjectDto,
  type PublicProfileDto,
  type SnapshotDto,
} from '@ravifi/shared';
import { DomainError } from '../lib/errors.js';
import type { Deps } from '../types.js';

/**
 * The never-public list of `functional/06` § Public-profile content, written as types.
 *
 * Every entry is optional-`never`: a value that actually carries the property cannot be assigned,
 * so `serializePublicProfile(account)` and `serializePublicProfile({ ...account, project })` both
 * fail to compile. This is the difference between "we remembered to strip email" and "email
 * cannot get in here".
 */
interface NeverPublic {
  /** Account identity and credentials. */
  id?: never;
  accountId?: never;
  email?: never;
  emailLower?: never;
  emailVerified?: never;
  emailVerifiedAt?: never;
  password?: never;
  passwordHash?: never;
  /** Session and token material. */
  sessionId?: never;
  sessionToken?: never;
  tokenHash?: never;
  /** Privacy, notification and other account settings. */
  profilePublic?: never;
  publicProfileUrl?: never;
  settings?: never;
  timeZone?: never;
  pushSubscriptions?: never;
}

/**
 * Everything a public profile may contain: the display username and the two already-public
 * projections of `architecture/04-api-contract.md`. `ProjectDto` and `SnapshotDto` are the same
 * shapes the owner sees — the difference between owner and visitor is the *controls*, which are a
 * client concern, not extra fields.
 */
export type PublicProfileSource = {
  username: string;
  project: ProjectDto;
  /** Newest first, exactly as `GET /api/snapshots` returns them. */
  snapshots: readonly SnapshotDto[];
} & NeverPublic;

/**
 * The only function allowed to build a `PublicProfileDto`. It copies rather than aliases so a
 * later mutation of a repository result cannot reach a response that was already serialized.
 */
export function serializePublicProfile(source: PublicProfileSource): PublicProfileDto {
  return {
    username: source.username,
    project: { ...source.project },
    snapshots: source.snapshots.map((snapshot) => ({ ...snapshot })),
  };
}

export interface PublicProfileService {
  /**
   * The profile behind a public URL. Throws `not_found` — the same error, the same message — for
   * an unknown username, a private profile, a deleted account and a public account that has no
   * project to show.
   */
  byUsername(username: string): PublicProfileDto;
}

export function createPublicProfileService(deps: Deps): PublicProfileService {
  const { repos } = deps;

  /** One throw site, so every unavailable reason produces identical bytes. */
  function unavailable(): never {
    throw new DomainError('not_found');
  }

  return {
    byUsername(username) {
      // Lookup is by the lower-cased uniqueness key, so `/u/Nico` and `/u/nico` resolve to the
      // same account and a username change simply stops matching (`functional/06`: the old URL
      // does not redirect).
      const account = repos.accounts.findByUsernameLower(normalizeUsername(username));
      if (!account || !account.profilePublic) unavailable();

      const project = repos.projects.findByAccountId(account.id);
      if (!project) unavailable();

      // From here on the account row is out of scope on purpose: only the display username, the
      // project and the snapshots cross into the serializer.
      return serializePublicProfile({
        username: account.username,
        project,
        snapshots: repos.snapshots.listByProject(project.id),
      });
    },
  };
}
