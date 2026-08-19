/**
 * The snapshot use cases of `functional/03-snapshots.md`, plus the per-request photo
 * authorization of `architecture/07-photos-and-media.md` § Serving and authorization.
 *
 * Four rules are load-bearing here and are asserted by `server/test/snapshots.test.ts`:
 *
 * 1. **A photo is required** for every interactive create and save; import is the sole exception
 *    and it does not come through this module (`functional/03` § Snapshot fields).
 * 2. **One snapshot per date, never merged.** A taken date is `snapshot_date_conflict` carrying
 *    the occupying snapshot, for a create and for a move alike (`functional/03` § Date behavior).
 * 3. **Blank is `null`, a tested zero is `0`.** Nothing here substitutes one for the other; the
 *    values arrive already parsed by the shared `snapshotInputSchema`.
 * 4. **Commit, then unlink.** Photo ids that become unreferenced are collected *inside* the
 *    transaction and the files are removed only after it commits
 *    (`architecture/02-data-model.md` § Deletion mechanics).
 *
 * No Fastify type appears here (`architecture/05-server-runtime.md` § Layering rules).
 */

import { isWithinProject, type ProjectDto, type SnapshotDto, type SnapshotInput } from '@ravifi/shared';
import { DomainError } from '../lib/errors.js';
import { requireActiveProject } from './project.js';
import type { PhotoRecord } from '../repositories/index.js';
import type { Deps, ProcessedImage } from '../types.js';

/** A processed image whose bytes are already in the store but whose row is not yet written. */
interface StagedPhoto {
  id: string;
  image: ProcessedImage;
}

export interface SnapshotService {
  /** The complete list, newest first, notes included — no pagination (`architecture/04`). */
  list(accountId: string): SnapshotDto[];
  get(accountId: string, snapshotId: string): SnapshotDto;
  /** `photo` is the raw uploaded bytes; `undefined` means the part was absent. */
  create(accountId: string, input: SnapshotInput, photo: Buffer | undefined): Promise<SnapshotDto>;
  update(
    accountId: string,
    snapshotId: string,
    input: SnapshotInput,
    photo: Buffer | undefined,
  ): Promise<SnapshotDto>;
  remove(accountId: string, snapshotId: string): Promise<void>;
}

export function createSnapshotService(deps: Deps): SnapshotService {
  const { media, repos, withTransaction } = deps;

  /** `functional/03` § Date behavior: dates outside the inclusive project range are rejected. */
  function assertWithinProject(date: string, project: ProjectDto): void {
    if (isWithinProject(date, project)) return;
    throw new DomainError('validation_failed', {
      message: 'That date is outside the active project.',
      fields: { date: 'date_outside_project' },
    });
  }

  /**
   * `functional/03` § Date behavior: the server never merges or overwrites implicitly, so an
   * occupied date is a conflict that names its occupant. `movingId` is the snapshot being saved,
   * which is allowed to keep its own date.
   */
  function assertDateFree(projectId: string, date: string, movingId: string | null): void {
    const occupant = repos.snapshots.findByDate(projectId, date);
    if (!occupant || occupant.id === movingId) return;
    throw new DomainError('snapshot_date_conflict', {
      details: { snapshotId: occupant.id, date: occupant.date },
    });
  }

  /**
   * Process and store the bytes *before* the transaction: image work is slow and must not hold a
   * write lock, and `architecture/07` § Storage requires the file to exist before the row that
   * points at it. A crash here leaves an unreferenced file, which `photo-gc` collects.
   */
  async function stagePhoto(data: Buffer): Promise<StagedPhoto> {
    const image = await media.process(data);
    const id = deps.ids.ulid();
    await media.writeToStore(id, image);
    return { id, image };
  }

  /** Bytes whose row was never committed: nothing can reference them, so remove them now. */
  async function discard(staged: StagedPhoto | null): Promise<void> {
    if (!staged) return;
    await media.unlink(staged.id).catch(() => undefined);
  }

  function insertPhotoRow(accountId: string, staged: StagedPhoto): string {
    repos.photos.create(accountId, {
      id: staged.id,
      byteSize: staged.image.byteSize,
      width: staged.image.width,
      height: staged.image.height,
      sha256: staged.image.sha256,
    });
    return staged.id;
  }

  /**
   * Step 1 of `architecture/02` § Deletion mechanics, run inside the transaction: of the photos
   * that *were* referenced, keep the ones something still points at and delete the rows of the
   * rest. The returned ids are the files step 3 unlinks after the commit.
   */
  function collectUnreferenced(accountId: string, candidates: (string | null)[]): string[] {
    const unreferenced: string[] = [];
    for (const photoId of candidates) {
      if (photoId === null) continue;
      if (repos.photos.isReferencedByAccount(accountId, photoId)) continue;
      repos.photos.deleteById(accountId, photoId);
      unreferenced.push(photoId);
    }
    return unreferenced;
  }

  /** Step 3: unlink after the commit, ignoring a file that is already gone. */
  async function unlinkAll(photoIds: string[]): Promise<void> {
    for (const photoId of photoIds) {
      // `media.unlink` already swallows ENOENT; anything else must not undo a committed delete.
      await media.unlink(photoId).catch(() => undefined);
    }
  }

  /** Cross-account ids are simply not found: the repository read is account-scoped, so a foreign
   * snapshot is indistinguishable from a missing one — a `404`, never a `403`. */
  function requireSnapshot(accountId: string, snapshotId: string): SnapshotDto {
    const snapshot = repos.snapshots.findById(accountId, snapshotId);
    if (!snapshot) throw new DomainError('not_found');
    return snapshot;
  }

  return {
    list(accountId) {
      const project = requireActiveProject(deps, accountId);
      return repos.snapshots.listByProject(project.id);
    },

    get(accountId, snapshotId) {
      return requireSnapshot(accountId, snapshotId);
    },

    async create(accountId, input, photo) {
      const project = requireActiveProject(deps, accountId);
      assertWithinProject(input.date, project);
      if (photo === undefined) throw new DomainError('photo_required');
      // Cheap pre-check so an obviously conflicting save does not pay for image processing; the
      // check that actually decides runs inside the transaction below.
      assertDateFree(project.id, input.date, null);

      const staged = await stagePhoto(photo);
      try {
        return withTransaction(() => {
          assertDateFree(project.id, input.date, null);
          const photoId = insertPhotoRow(accountId, staged);
          return repos.snapshots.create(project.id, { ...input, photoId });
        });
      } catch (error) {
        await discard(staged);
        throw error;
      }
    },

    async update(accountId, snapshotId, input, photo) {
      const project = requireActiveProject(deps, accountId);
      const existing = requireSnapshot(accountId, snapshotId);
      assertWithinProject(input.date, project);
      // `functional/03` § Viewing, editing, and deleting: an interactive edit of a photo-less
      // imported snapshot cannot be saved until the user adds a photo.
      if (photo === undefined && existing.photo === null) throw new DomainError('photo_required');
      assertDateFree(project.id, input.date, snapshotId);

      const staged = photo === undefined ? null : await stagePhoto(photo);
      let unreferenced: string[] = [];
      let snapshot: SnapshotDto;
      try {
        snapshot = withTransaction(() => {
          assertDateFree(project.id, input.date, snapshotId);
          const previousPhotoId = existing.photo?.id ?? null;
          const photoId = staged === null ? previousPhotoId : insertPhotoRow(accountId, staged);
          const updated = repos.snapshots.update(project.id, snapshotId, { ...input, photoId });
          if (!updated) throw new DomainError('not_found');
          if (staged !== null && previousPhotoId !== photoId) {
            unreferenced = collectUnreferenced(accountId, [previousPhotoId]);
          }
          return updated;
        });
      } catch (error) {
        await discard(staged);
        throw error;
      }

      await unlinkAll(unreferenced);
      return snapshot;
    },

    async remove(accountId, snapshotId) {
      const project = requireActiveProject(deps, accountId);
      const existing = requireSnapshot(accountId, snapshotId);

      let unreferenced: string[] = [];
      withTransaction(() => {
        if (!repos.snapshots.deleteById(project.id, snapshotId)) {
          throw new DomainError('not_found');
        }
        unreferenced = collectUnreferenced(accountId, [existing.photo?.id ?? null]);
      });

      await unlinkAll(unreferenced);
    },
  };
}

/* ------------------------------------------------------------------ *
 * Photo serving
 * ------------------------------------------------------------------ */

export interface PhotoAccessService {
  /**
   * The three-step authorization of `architecture/07-photos-and-media.md` § Serving and
   * authorization, evaluated per request so a visibility change takes effect on the next one.
   * Throws `not_found` for private, deleted and unreferenced alike — no branch reveals which.
   */
  viewable(viewerAccountId: string | null, photoId: string): PhotoRecord;
}

export function createPhotoAccessService(deps: Deps): PhotoAccessService {
  const { repos } = deps;

  return {
    viewable(viewerAccountId, photoId) {
      // (1) the row exists, else 404.
      const ownerAccountId = repos.photos.findOwnerAccountId(photoId);
      if (ownerAccountId === undefined) throw new DomainError('not_found');

      const photo = repos.photos.findById(ownerAccountId, photoId);
      if (!photo) throw new DomainError('not_found');

      // (2) the requester's session owns the photo.
      if (viewerAccountId !== null && viewerAccountId === ownerAccountId) return photo;

      // (3) otherwise the owner is public AND the photo is still referenced by a snapshot.
      const owner = repos.accounts.findById(ownerAccountId);
      if (!owner || !owner.profilePublic) throw new DomainError('not_found');
      if (!repos.photos.isReferencedByAccount(ownerAccountId, photoId)) {
        throw new DomainError('not_found');
      }
      return photo;
    },
  };
}
