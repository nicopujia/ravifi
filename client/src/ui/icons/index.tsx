/**
 * Hand-written inline SVG icons.
 *
 * Rules (architecture/11-visual-system.md § Iconography and assets):
 *  - one 24x24 view box, stroke-based, no filled shapes, no decorative flourish;
 *  - `currentColor` only, so an icon always matches the text it sits beside in either theme;
 *  - always `aria-hidden`: an icon never carries meaning on its own. The label beside it,
 *    or the `label` prop of IconButton, is what a screen reader reads.
 */
import type { ReactElement, ReactNode } from 'react';

export interface IconProps {
  /** Rendered size in px for both axes. Defaults to 20, which sits on a 1rem text line. */
  size?: number;
  className?: string;
}

const STROKE_WIDTH = 1.75;

function Icon({ size = 20, className, children }: IconProps & { children: ReactNode }): ReactElement {
  return (
    <svg
      className={className}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={STROKE_WIDTH}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {children}
    </svg>
  );
}

export function TimelineIcon(props: IconProps): ReactElement {
  return (
    <Icon {...props}>
      <path d="M7 4v16" />
      <circle cx="7" cy="8" r="2" />
      <circle cx="7" cy="16" r="2" />
      <path d="M12 8h8M12 16h5" />
    </Icon>
  );
}

export function CompareIcon(props: IconProps): ReactElement {
  return (
    <Icon {...props}>
      <rect x="3" y="5" width="7" height="14" rx="1.5" />
      <rect x="14" y="5" width="7" height="14" rx="1.5" />
    </Icon>
  );
}

export function ChartsIcon(props: IconProps): ReactElement {
  return (
    <Icon {...props}>
      <path d="M4 4v15a1 1 0 0 0 1 1h15" />
      <path d="M7 15l4-5 3 3 5-6" />
    </Icon>
  );
}

export function SettingsIcon(props: IconProps): ReactElement {
  return (
    <Icon {...props}>
      <path d="M4 7h10M18 7h2M4 17h2M10 17h10" />
      <circle cx="16" cy="7" r="2" />
      <circle cx="8" cy="17" r="2" />
    </Icon>
  );
}

export function PlusIcon(props: IconProps): ReactElement {
  return (
    <Icon {...props}>
      <path d="M12 5v14M5 12h14" />
    </Icon>
  );
}

export function CameraIcon(props: IconProps): ReactElement {
  return (
    <Icon {...props}>
      <path d="M4 8h3l1.5-2h7L17 8h3a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1Z" />
      <circle cx="12" cy="13" r="3.5" />
    </Icon>
  );
}

export function ImageIcon(props: IconProps): ReactElement {
  return (
    <Icon {...props}>
      <rect x="3" y="5" width="18" height="14" rx="1.5" />
      <path d="M3 16l4.5-4.5 4 4L15 12l6 5" />
      <circle cx="8.5" cy="9.5" r="1.25" />
    </Icon>
  );
}

export function CloseIcon(props: IconProps): ReactElement {
  return (
    <Icon {...props}>
      <path d="M6 6l12 12M18 6L6 18" />
    </Icon>
  );
}

export function ChevronLeftIcon(props: IconProps): ReactElement {
  return (
    <Icon {...props}>
      <path d="M14.5 5.5L8 12l6.5 6.5" />
    </Icon>
  );
}

export function InfoIcon(props: IconProps): ReactElement {
  return (
    <Icon {...props}>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 11v5M12 7.75v.25" />
    </Icon>
  );
}

export function ChevronDownIcon(props: IconProps): ReactElement {
  return (
    <Icon {...props}>
      <path d="m6 9 6 6 6-6" />
    </Icon>
  );
}

export function ChevronRightIcon(props: IconProps): ReactElement {
  return (
    <Icon {...props}>
      <path d="M9.5 5.5L16 12l-6.5 6.5" />
    </Icon>
  );
}

export function CheckIcon(props: IconProps): ReactElement {
  return (
    <Icon {...props}>
      <path d="M5 12.5l4.5 4.5L19 7" />
    </Icon>
  );
}

export function WarningIcon(props: IconProps): ReactElement {
  return (
    <Icon {...props}>
      <path d="M12 4.5L21 19.5H3L12 4.5Z" />
      <path d="M12 10v4" />
      <path d="M12 17h.01" />
    </Icon>
  );
}

export function TrashIcon(props: IconProps): ReactElement {
  return (
    <Icon {...props}>
      <path d="M4 7h16" />
      <path d="M9.5 7V5h5v2" />
      <path d="M6.5 7l.8 12a1 1 0 0 0 1 .95h7.4a1 1 0 0 0 1-.95l.8-12" />
      <path d="M10.5 11v5.5M13.5 11v5.5" />
    </Icon>
  );
}

export function EditIcon(props: IconProps): ReactElement {
  return (
    <Icon {...props}>
      <path d="M4 20h4l10-10a2.12 2.12 0 0 0-3-3L5 17v3Z" />
      <path d="M14.5 6.5l3 3" />
    </Icon>
  );
}

export function DownloadIcon(props: IconProps): ReactElement {
  return (
    <Icon {...props}>
      <path d="M12 4v11" />
      <path d="M7.5 10.5L12 15l4.5-4.5" />
      <path d="M4 19h16" />
    </Icon>
  );
}

export function UploadIcon(props: IconProps): ReactElement {
  return (
    <Icon {...props}>
      <path d="M12 15V4" />
      <path d="M7.5 8.5L12 4l4.5 4.5" />
      <path d="M4 19h16" />
    </Icon>
  );
}

export function CopyIcon(props: IconProps): ReactElement {
  return (
    <Icon {...props}>
      <rect x="9" y="9" width="11" height="11" rx="1.5" />
      <path d="M15 6.5V5.5a1.5 1.5 0 0 0-1.5-1.5h-8A1.5 1.5 0 0 0 4 5.5v8A1.5 1.5 0 0 0 5.5 15h1" />
    </Icon>
  );
}

export function CropIcon(props: IconProps): ReactElement {
  return (
    <Icon {...props}>
      <path d="M6 3v13a2 2 0 0 0 2 2h13" />
      <path d="M3 6h13a2 2 0 0 1 2 2v13" />
    </Icon>
  );
}

export function ShareIcon(props: IconProps): ReactElement {
  return (
    <Icon {...props}>
      <path d="M12 15V4" />
      <path d="M8 7.5L12 3.5l4 4" />
      <path d="M8.5 10.5H6a1 1 0 0 0-1 1V20a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-8.5a1 1 0 0 0-1-1h-2.5" />
    </Icon>
  );
}

export function BellIcon(props: IconProps): ReactElement {
  return (
    <Icon {...props}>
      <path d="M6.5 10a5.5 5.5 0 0 1 11 0c0 4 1.5 5.5 1.5 5.5H5S6.5 14 6.5 10Z" />
      <path d="M10 19a2.2 2.2 0 0 0 4 0" />
    </Icon>
  );
}

export function LinkIcon(props: IconProps): ReactElement {
  return (
    <Icon {...props}>
      <path d="M10.5 13.5a3.5 3.5 0 0 0 5 0l3-3a3.54 3.54 0 0 0-5-5l-1.6 1.6" />
      <path d="M13.5 10.5a3.5 3.5 0 0 0-5 0l-3 3a3.54 3.54 0 0 0 5 5l1.6-1.6" />
    </Icon>
  );
}

export function SignOutIcon(props: IconProps): ReactElement {
  return (
    <Icon {...props}>
      <path d="M14 5.5V4H5.5v16H14v-1.5" />
      <path d="M10 12h10" />
      <path d="M16.5 8.5L20 12l-3.5 3.5" />
    </Icon>
  );
}

export function OfflineIcon(props: IconProps): ReactElement {
  return (
    <Icon {...props}>
      <path d="M3.5 9.5a13 13 0 0 1 5-3.1" />
      <path d="M20.5 9.5a13 13 0 0 0-4.3-2.9" />
      <path d="M7 13a8.5 8.5 0 0 1 2.6-1.7" />
      <path d="M17 13a8.5 8.5 0 0 0-1.9-1.4" />
      <path d="M12 18h.01" />
      <path d="M4 4l16 16" />
    </Icon>
  );
}
