/**
 * The first part of the snapshot form: the photo
 * (`functional/03-snapshots.md` § Photo selection and processing).
 *
 * Two separate affordances, because they are two different intentions on a phone: "Take photo"
 * opens the camera, "Choose from library" opens the picker. Both end in the same place —
 * `processSelectedFile` in `lib/photo.ts`, the only code in the client that touches a canvas.
 *
 * A selection changes the PREVIEW and nothing else. The stored snapshot changes when the person
 * presses Save and the server answers 2xx, never before, so this component reports its result
 * upward and stores nothing itself. A file the browser cannot decode produces a photo-specific
 * error here and leaves the rest of the form untouched.
 */

import { useEffect, useRef, useState } from 'react';
import type { ChangeEvent, ReactElement } from 'react';
import type { PhotoDto } from '@ravifi/shared';
import { Button, CameraIcon, CropIcon, ImageIcon, Photo, Spinner, WarningIcon } from '../../ui';
import {
  PHOTO_INPUT_ACCEPT,
  PhotoProcessingError,
  fetchStoredPhoto,
  loadForCropping,
  processSelectedFile,
  type PhotoCrop,
  type SelectedPhoto,
} from '../../lib/photo';
import { CropDialog } from './CropDialog';
import styles from './PhotoPicker.module.css';

export interface PhotoPickerProps {
  /** Ids inside this section are derived from this, so two forms on one page cannot collide. */
  idPrefix: string;
  /** The photo already stored on the snapshot being edited, or `null`. */
  existing: PhotoDto | null;
  /** The photo chosen in this session and not yet saved, or `null`. */
  selected: SelectedPhoto | null;
  onSelected(photo: SelectedPhoto): void;
  /** Drops an unsaved selection and goes back to the stored photo, or to none. */
  onCleared(): void;
  /** A photo-specific error: undecodable file, or the server refusing the image. */
  error?: string;
  onError(message: string | null): void;
  disabled?: boolean;
  /** Used in the alt text, so the photo is described by the day it belongs to. */
  dateLabel: string;
  /** Moves focus to this section when the view was opened specifically to replace the photo. */
  autoFocus?: boolean;
}

const GENERIC_FAILURE = 'That image could not be processed. Choose a different photo.';

export function PhotoPicker({
  idPrefix,
  existing,
  selected,
  onSelected,
  onCleared,
  error,
  onError,
  disabled = false,
  dateLabel,
  autoFocus = false,
}: PhotoPickerProps): ReactElement {
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const libraryInputRef = useRef<HTMLInputElement>(null);
  const sectionRef = useRef<HTMLFieldSetElement>(null);
  const [busy, setBusy] = useState(false);
  // The photo open in the crop view: the file it is cut from, and the whole upright image to show.
  const [cropping, setCropping] = useState<{
    file: File;
    previous: PhotoCrop | null;
    image: { url: string; width: number; height: number };
  } | null>(null);
  const [applyingCrop, setApplyingCrop] = useState(false);

  // The crop view's image is an object URL of its own; it is released when the view closes.
  useEffect(() => {
    if (cropping === null) return;
    const { url } = cropping.image;
    return () => {
      URL.revokeObjectURL(url);
    };
  }, [cropping]);

  /** Opens the crop view on the chosen photo, or on the stored one when nothing new is chosen. */
  async function startCrop(): Promise<void> {
    setBusy(true);
    onError(null);
    try {
      const file =
        selected !== null
          ? selected.original
          : existing !== null
            ? await fetchStoredPhoto(existing.url)
            : null;
      if (file === null) return;
      const image = await loadForCropping(file);
      setCropping({ file, previous: selected?.crop ?? null, image });
    } catch (failure) {
      onError(failure instanceof PhotoProcessingError ? failure.message : GENERIC_FAILURE);
    } finally {
      setBusy(false);
    }
  }

  async function applyCrop(crop: PhotoCrop | null): Promise<void> {
    if (cropping === null) return;
    setApplyingCrop(true);
    onError(null);
    try {
      onSelected(await processSelectedFile(cropping.file, crop));
      setCropping(null);
    } catch (failure) {
      onError(failure instanceof PhotoProcessingError ? failure.message : GENERIC_FAILURE);
      setCropping(null);
    } finally {
      setApplyingCrop(false);
    }
  }

  // "Replace the photo" is a link from the detail view, so the view it opens moves focus to this
  // section rather than to a single button: the legend, the state and both affordances are
  // announced together.
  useEffect(() => {
    if (autoFocus) sectionRef.current?.focus();
  }, [autoFocus]);

  async function handleFile(event: ChangeEvent<HTMLInputElement>): Promise<void> {
    const file = event.target.files?.[0];
    // The same file chosen twice must fire again: the input is emptied before anything else.
    event.target.value = '';
    if (file === undefined) return;

    setBusy(true);
    onError(null);
    try {
      onSelected(await processSelectedFile(file));
    } catch (failure) {
      onError(failure instanceof PhotoProcessingError ? failure.message : GENERIC_FAILURE);
    } finally {
      setBusy(false);
    }
  }

  const errorId = `${idPrefix}-photo-error`;
  const statusId = `${idPrefix}-photo-status`;
  const hasError = error !== undefined && error.length > 0;
  const describedBy = hasError ? `${statusId} ${errorId}` : statusId;

  const hasPhoto = selected !== null || existing !== null;

  let status: string;
  if (selected !== null) {
    const what = selected.crop === null ? 'New photo' : 'Cropped photo';
    status =
      existing === null
        ? `${what} ready. It is stored when you save.`
        : `${what} ready. It replaces what is stored when you save.`;
  } else if (existing !== null) {
    status = 'This is the stored photo. Choosing a new one replaces it when you save.';
  } else {
    status = 'Add one, or save only your numbers or a note.';
  }

  return (
    <fieldset
      ref={sectionRef}
      tabIndex={-1}
      className={styles.section}
      aria-describedby={describedBy}
    >
      <legend className={styles.legend}>
        Photo
        {existing === null ? <span className={styles.requirement}> (optional)</span> : null}
      </legend>

      {/* With no photo yet there is no empty print to scroll past: one short dashed box says it
          can be left out and holds the two ways to add it. */}
      <div className={hasPhoto ? styles.filled : styles.blank}>
        {selected ? (
          <Photo
            className={styles.photo}
            src={selected.previewUrl}
            width={selected.width}
            height={selected.height}
            alt={`Preview of the photo selected for ${dateLabel}`}
            loading="eager"
          />
        ) : existing !== null ? (
          <Photo
            className={styles.photo}
            src={existing.url}
            width={existing.width}
            height={existing.height}
            alt={`The photo stored for ${dateLabel}`}
            loading="eager"
          />
        ) : null}

        <p className={styles.status} id={statusId}>
          {busy ? (
            <>
              <Spinner label="Processing the photo" />
              <span>Processing the photo…</span>
            </>
          ) : (
            <span>{status}</span>
          )}
        </p>

        {selected ? (
          <p className={styles.source}>
            {selected.crop === null ? 'Chosen file' : 'Cropped from'}: {selected.sourceName}
          </p>
        ) : null}

        {hasError ? (
          <p className={styles.error} id={errorId} role="alert">
            <WarningIcon size={16} className={styles.errorIcon} />
            <span>{error}</span>
          </p>
        ) : null}

        <div className={styles.actions}>
          <Button
            variant="quiet"
            disabled={disabled || busy}
            onClick={() => cameraInputRef.current?.click()}
          >
            <CameraIcon size={18} />
            Take photo
          </Button>
          <Button
            variant="quiet"
            disabled={disabled || busy}
            onClick={() => libraryInputRef.current?.click()}
          >
            <ImageIcon size={18} />
            Choose from library
          </Button>
          {hasPhoto ? (
            <Button
              variant="quiet"
              disabled={disabled || busy}
              onClick={() => {
                void startCrop();
              }}
            >
              <CropIcon size={18} />
              {selected?.crop ? 'Change crop' : 'Crop'}
            </Button>
          ) : null}
          {selected ? (
            <Button variant="quiet" disabled={disabled || busy} onClick={onCleared}>
              {existing === null ? 'Remove this photo' : 'Keep the stored photo'}
            </Button>
          ) : null}
        </div>
      </div>

      <CropDialog
        open={cropping !== null}
        image={cropping?.image ?? null}
        previous={cropping?.previous ?? null}
        busy={applyingCrop}
        onCancel={() => {
          if (!applyingCrop) setCropping(null);
        }}
        onApply={(crop) => {
          void applyCrop(crop);
        }}
      />

      {/* Real file inputs, driven by the two buttons above so each intention gets its own control
          with its own accessible name. They are never the thing a person tabs to. */}
      <input
        ref={cameraInputRef}
        className={styles.fileInput}
        type="file"
        accept={PHOTO_INPUT_ACCEPT}
        capture="environment"
        tabIndex={-1}
        aria-hidden="true"
        onChange={(event) => {
          void handleFile(event);
        }}
      />
      <input
        ref={libraryInputRef}
        className={styles.fileInput}
        type="file"
        accept={PHOTO_INPUT_ACCEPT}
        tabIndex={-1}
        aria-hidden="true"
        onChange={(event) => {
          void handleFile(event);
        }}
      />
    </fieldset>
  );
}
