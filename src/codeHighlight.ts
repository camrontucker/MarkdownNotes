import { LanguageDescription } from '@codemirror/language';
import { languages } from '@codemirror/language-data';
import { classHighlighter, highlightCode } from '@lezer/highlight';

/**
 * Syntax coloring for fenced code blocks (```json, ```python, …), by the name after the fence. The editor
 * and the preview use the same language list; each language is loaded the first time a note uses it.
 * Names it doesn't know (or none) stay plain.
 */
export const codeLanguages = languages;

const findLanguage = (name: string) => LanguageDescription.matchLanguageName(codeLanguages, name, true);

/** Colors the code blocks in a rendered preview, in place: spans with tok-* classes (styled in App.css). */
export async function highlightCodeBlocks(root: HTMLElement) {
  for (const code of root.querySelectorAll<HTMLElement>('pre > code[class*="language-"]')) {
    if (code.closest('.md-mermaid') || code.querySelector('span')) continue;
    const name = /(?:^|\s)language-(\S+)/.exec(code.className)?.[1];
    const language = name ? findLanguage(name) : null;
    if (!language) continue;
    const support = language.support ?? (await language.load().catch(() => null));
    const text = code.textContent ?? '';
    // The preview may have been re-rendered or edited while the language loaded.
    if (!support || !code.isConnected || code.querySelector('span') || document.activeElement === root) continue;
    const colored = document.createDocumentFragment();
    highlightCode(
      text,
      support.language.parser.parse(text),
      classHighlighter,
      (part, classes) => {
        if (!classes) return colored.append(part);
        const span = document.createElement('span');
        span.className = classes;
        span.textContent = part;
        colored.append(span);
      },
      () => colored.append('\n')
    );
    if (code.textContent === text) code.replaceChildren(colored);
  }
}
