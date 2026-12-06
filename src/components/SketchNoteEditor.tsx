import { useState, type ReactNode } from 'react';
import { parseSketch } from '../sketch';
import { SketchPad } from './SketchPad';

/**
 * A Sketch note: the whole page is a drawing, saved as it's drawn. There's no text pane. When the note
 * changes from elsewhere (a restored version, another device), the drawing reloads.
 */
export function SketchNoteEditor({ content, onChange, menuButton, typeButton, historyButton, settingsButton }: {
  content: string;
  onChange: (content: string) => void;
  /** Phones: opens the notes list, at the far left of the toolbar. */
  menuButton?: ReactNode;
  typeButton: ReactNode;
  historyButton: ReactNode;
  settingsButton: ReactNode;
}) {
  // The text this editor last wrote; anything else arriving is a change from elsewhere, and reloads the pad.
  const [own, setOwn] = useState(content);
  const [generation, setGeneration] = useState(0);
  if (content !== own) {
    setOwn(content);
    setGeneration((g) => g + 1);
  }
  return (
    <div className="editor-area sketch-note">
      <SketchPad
        key={generation}
        embedded
        initial={content.trim() ? parseSketch(content) : undefined}
        onChange={(source) => {
          setOwn(source);
          onChange(source);
        }}
        toolbarStart={menuButton}
        toolbarEnd={
          <>
            {typeButton}
            {historyButton}
            {settingsButton}
          </>
        }
      />
    </div>
  );
}
