/**
 * Which entries belong to the photo views.
 *
 * Timeline and Compare are about photographs, so they hold only the entries that have one. An entry
 * without a photo, which only an import can create, still counts in Charts and is listed there.
 */

import type { PhotoDto, SnapshotDto } from '@ravifi/shared';

/** A snapshot that certainly has its photo, so a view that draws it needs no missing state. */
export type PhotoSnapshot = SnapshotDto & { photo: PhotoDto };

export function hasPhoto(snapshot: SnapshotDto): snapshot is PhotoSnapshot {
  return snapshot.photo !== null;
}
