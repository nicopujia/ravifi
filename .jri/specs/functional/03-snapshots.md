---
summary: Defines the fixed photo-first snapshot form, field semantics and standards, date uniqueness, save and discard behavior, safe Markdown, photo handling, editing, and deletion.
---

# Snapshot behavior

## Snapshot fields and blank semantics

Every interactive snapshot form presents the same fields in this order:

1. photo;
2. snapshot date;
3. weight;
4. pull-ups;
5. strict push-ups;
6. pistol squats, left;
7. pistol squats, right;
8. 1 km run time; and
9. notes.

A photo is required for every interactive create or save operation. The import flow is the sole exception and may create a photo-less snapshot.

All numeric fields are optional. A blank numeric field means the measurement was not tested for that snapshot. It is stored and displayed as missing, never as zero. One or both pistol-squat fields may be blank.

A deliberately entered rep value of `0` is valid and means the test was performed with zero successful repetitions.

## Numeric input and validation

- Weight is entered in kilograms and accepts a positive decimal value. Zero and negative weights are rejected.
- Pull-ups, push-ups, and each pistol-squat value accept nonnegative whole numbers only.
- Run time is entered and displayed as minutes and seconds in `m:ss` form. Seconds must be from `00` through `59`, and total time must be greater than zero.
- Run distance is fixed at 1 km and is not editable.
- The app uses input controls and mobile keyboard hints suited to decimals, whole-number reps, and time respectively.

Validation errors identify the affected field and do not erase other entered values.

## Test standards

The following standards are available through unobtrusive contextual help beside the corresponding fields. They are not repeated as dominant instructions on every form.

- Pull-ups: maximum chest-to-bar repetitions from a dead hang, without kipping.
- Push-ups: maximum strict floor repetitions, chest to floor and full lockout.
- Pistols: maximum repetitions per leg at full depth, with hamstring reaching the calf.
- Run: a 1 km time trial rather than the time from an arbitrary training run.

The metrics represent measurement-day tests of current performance. A user who did not test a metric leaves it blank rather than backfilling an unrelated workout result. On a bad-foot day, the run field may be blank.

## Photo selection and processing

Photo selection is the first part of the mobile form. The user can:

- invoke a supported device camera to take a new photo; or
- choose a photo from the device's library or file picker.

After selection, Ravifi shows a preview before save. Replacing a photo updates the preview but does not alter the stored snapshot until the user explicitly saves.

Ravifi accepts still images the active browser can decode. It corrects captured orientation, preserves the complete frame and aspect ratio, and never stretches or crops the image as part of ingestion.

Oversized images are downscaled and compressed before server persistence. Processing must avoid upscaling smaller source images and retain comparison-worthy visual quality without conspicuous compression artifacts at normal in-app display size. The resulting image must use a browser-displayable still-image representation and be the image used by timeline, detail, comparison, public-profile, and ZIP-export views.

If a selected image cannot be decoded or processed, the form shows a photo-specific error and remains unsaved.

## Date behavior and uniqueness

For a new snapshot:

- the date defaults to the user's current local calendar date when that date is within the active project;
- if today precedes the project, the initial valid date is Day 1;
- if today follows the project, the initial valid date is the project's last day; and
- the user may choose any calendar date inside the project, including a future in-range date.

Dates outside the active project's inclusive range are rejected.

A project has at most one snapshot per calendar date. If the user selects a date that already has a snapshot, Ravifi does not create a duplicate or overwrite immediately. It identifies the existing snapshot and offers to open that snapshot for editing. Leaving dirty form values to open the existing entry invokes the unsaved-change warning.

When editing a snapshot, changing its date to an unoccupied in-range date moves the snapshot to that date after save. Choosing another occupied date offers to open the destination snapshot instead; Ravifi does not merge two entries automatically.

Changing a snapshot date recalculates its project day from the active project calendar.

## Explicit save and unsaved changes

There is no autosave. Creation and editing require an explicit `Save` action.

A successful save commits the photo, date, metrics, and Markdown source as one logical update. The UI must not show a success state while validation or server persistence has failed.

A form becomes dirty after any change to its photo, date, metric, or notes. If the user attempts app navigation, back navigation, cancellation, reload, or closing while dirty, Ravifi warns that unsaved changes will be discarded. Platform-native browser confirmation may be used for reload or close. No warning is shown after a successful save or when nothing changed.

If connectivity is lost or save fails, the form remains dirty so the user can retry after reconnecting.

## Notes and safe Markdown

Notes are optional free text. Ravifi preserves the Markdown source for subsequent editing.

Viewing a snapshot renders commonly expected Markdown structures, including paragraphs, emphasis, strong emphasis, headings, lists, block quotes, code, and links. Rendering must not execute raw HTML, scripts, event handlers, embedded active content, or unsafe URL schemes. Raw HTML is escaped or removed. Safe links may use `http`, `https`, or `mailto` destinations.

Notes do not contribute to metric deltas or charts.

## Viewing, editing, and deleting

Opening a snapshot shows its photo or a clear no-photo state for an imported photo-less entry, project day, calendar date, all filled metrics, and rendered notes.

From the detail view, the owner can:

- edit metrics or notes;
- change the date;
- replace the photo; or
- delete the snapshot.

A photo-less imported snapshot remains viewable and deletable. Because import is the only photo exception, an interactive edit of that snapshot cannot be saved until the user adds a photo.

Deletion requires explicit confirmation. Successful deletion removes the snapshot from timeline, comparison selectors, charts, public-profile views, and live photo storage. Replacing a photo removes the prior photo from live storage after the update succeeds.
