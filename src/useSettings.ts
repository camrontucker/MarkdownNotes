import { useEffect, useState } from 'react';
import type { DiagramStyle } from './mermaidRender';
import { DEFAULT_FONT, fontByName } from './previewFonts';
import { useStoredNumber, useStoredString } from './storage';
import { useTheme } from './useTheme';

export const DEFAULT_FONT_SIZE = 16;
export const DEFAULT_LINE_HEIGHT = 1.6;

/** App-wide preferences: theme and preview typography. Applied as CSS variables on the root element. */
export function useSettings() {
  const { theme, themeChoice, setThemeChoice } = useTheme();
  const [fontName, setFontName] = useStoredString('mdnotes.previewFont', DEFAULT_FONT);
  const [fontSize, setFontSize] = useStoredNumber('mdnotes.previewFontSize', DEFAULT_FONT_SIZE);
  const [lineHeight, setLineHeight] = useStoredNumber('mdnotes.previewLineHeight', DEFAULT_LINE_HEIGHT);
  const [diagramStyle, setDiagramStyle] = useStoredString('mdnotes.diagramStyle', 'app') as [DiagramStyle, (s: DiagramStyle) => void];
  /** A font shown while hovering it in the picker, without choosing it. */
  const [trialFont, setTrialFont] = useState<string | null>(null);

  useEffect(() => {
    const root = document.documentElement.style;
    root.setProperty('--preview-font', fontByName(trialFont ?? fontName).stack);
    root.setProperty('--preview-font-size', `${fontSize}px`);
    root.setProperty('--preview-line-height', String(lineHeight));
  }, [fontName, trialFont, fontSize, lineHeight]);

  /** Restores every Appearance setting: theme (back to System), diagrams, and preview typography. */
  function reset() {
    setThemeChoice('system');
    setDiagramStyle('app');
    setFontName(DEFAULT_FONT);
    setFontSize(DEFAULT_FONT_SIZE);
    setLineHeight(DEFAULT_LINE_HEIGHT);
  }

  return { theme, themeChoice, setThemeChoice, fontName, setFontName, fontSize, setFontSize, lineHeight, setLineHeight, diagramStyle, setDiagramStyle, setTrialFont, reset };
}

export type Settings = ReturnType<typeof useSettings>;
