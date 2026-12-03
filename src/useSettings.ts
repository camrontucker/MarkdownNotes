import { useEffect, useState } from 'react';
import type { DiagramStyle } from './mermaidRender';
import { DEFAULT_FONT, fontByName } from './previewFonts';
import { useStoredNumber, useStoredString } from './storage';
import { MOBILE_QUERY, useMediaQuery } from './useMediaQuery';
import { useTheme } from './useTheme';

export const DEFAULT_FONT_SIZE = 16;
export const DEFAULT_LINE_HEIGHT = 1.6;
export const MOBILE_FONT_SIZE = 15;
export const MOBILE_LINE_HEIGHT = 1.45;

/** App-wide preferences: theme and preview typography. Applied as CSS variables on the root element. */
export function useSettings() {
  const { theme, themeChoice, setThemeChoice } = useTheme();
  const [fontName, setFontName] = useStoredString('mdnotes.previewFont', DEFAULT_FONT);
  // Size and spacing are kept separately for phones, which read best a little smaller and tighter.
  const mobile = useMediaQuery(MOBILE_QUERY);
  const [desktopSize, setDesktopSize] = useStoredNumber('mdnotes.previewFontSize', DEFAULT_FONT_SIZE);
  const [desktopSpacing, setDesktopSpacing] = useStoredNumber('mdnotes.previewLineHeight', DEFAULT_LINE_HEIGHT);
  const [mobileSize, setMobileSize] = useStoredNumber('mdnotes.previewFontSize.mobile', MOBILE_FONT_SIZE);
  const [mobileSpacing, setMobileSpacing] = useStoredNumber('mdnotes.previewLineHeight.mobile', MOBILE_LINE_HEIGHT);
  const fontSize = mobile ? mobileSize : desktopSize;
  const setFontSize = mobile ? setMobileSize : setDesktopSize;
  const lineHeight = mobile ? mobileSpacing : desktopSpacing;
  const setLineHeight = mobile ? setMobileSpacing : setDesktopSpacing;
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
    setFontSize(mobile ? MOBILE_FONT_SIZE : DEFAULT_FONT_SIZE);
    setLineHeight(mobile ? MOBILE_LINE_HEIGHT : DEFAULT_LINE_HEIGHT);
  }

  return { mobile, theme, themeChoice, setThemeChoice, fontName, setFontName, fontSize, setFontSize, lineHeight, setLineHeight, diagramStyle, setDiagramStyle, setTrialFont, reset };
}

export type Settings = ReturnType<typeof useSettings>;
