'use client';

// System / Day / Night. The server already rendered <html> in the saved mode
// (see theme/appearance.ts), so this only has to react to a click: write the
// cookie for the next page load and update the two attributes for this one.
//
// 2026-12-08 redesign: a segmented chip with an icon per mode. Below lg only
// the icons show; the words are still there for a screen reader. The words
// arrive as props, already translated — a client component is given strings
// and never imports the dictionary.

import { useState } from 'react';
import {
  APPEARANCE_MODES,
  appearanceAttributes,
  appearanceCookie,
  type AppearanceMode,
} from '../theme/appearance';
import Icon, { type IconName } from './ui/Icon';

export interface AppearanceLabels {
  /** The accessible name of the whole control. */
  group: string;
  /** The word on each button. */
  modes: Readonly<Record<AppearanceMode, string>>;
  /** The longer hint each button shows on hover. */
  titles: Readonly<Record<AppearanceMode, string>>;
}

interface AppearanceControlsProps {
  /** The mode the server rendered this page in, read from the cookie. */
  initial: AppearanceMode;
  /** Translated words. English when omitted. */
  labels?: AppearanceLabels;
}

const ENGLISH_LABELS: AppearanceLabels = {
  group: 'Appearance',
  modes: { system: 'System', day: 'Day', night: 'Night' },
  titles: {
    system: 'Follow your device appearance',
    day: 'Use day mode',
    night: 'Use night mode',
  },
};

const MODE_ICONS: Readonly<Record<AppearanceMode, IconName>> = {
  system: 'monitor',
  day: 'sun',
  night: 'moon',
};

function applyToDocument(mode: AppearanceMode): void {
  const root = document.documentElement;
  const attributes = appearanceAttributes(mode);
  root.setAttribute('data-appearance', attributes['data-appearance']);
  if (attributes['data-theme']) root.setAttribute('data-theme', attributes['data-theme']);
  else root.removeAttribute('data-theme');
  document.cookie = appearanceCookie(mode, window.location.protocol === 'https:');
}

export default function AppearanceControls({
  initial,
  labels = ENGLISH_LABELS,
}: AppearanceControlsProps) {
  const [mode, setMode] = useState<AppearanceMode>(initial);

  const choose = (next: AppearanceMode): void => {
    applyToDocument(next);
    setMode(next);
  };

  return (
    <div className="admin-segment admin-appearance" role="group" aria-label={labels.group}>
      {APPEARANCE_MODES.map((choice) => (
        <button
          key={choice}
          type="button"
          data-appearance-choice={choice}
          aria-pressed={choice === mode}
          title={labels.titles[choice]}
          onClick={() => choose(choice)}
        >
          <Icon name={MODE_ICONS[choice]} size={16} />
          <span className="admin-segment-label">{labels.modes[choice]}</span>
        </button>
      ))}
    </div>
  );
}
