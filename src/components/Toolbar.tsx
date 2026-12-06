import { useCallback, useState, type ReactNode } from 'react';
import type { Mark } from '../activeMarks';
import { useStoredString } from '../storage';
import * as md from '../markdownCommands';
import { COLORS, PANEL_KINDS } from '../markdownRender';
import { ContextMenu, type MenuAction } from './ContextMenu';
import { Icon, type IconName } from './Icon';
import { Popover } from './Popover';
import { TableSizePicker } from './TableSizePicker';

interface MenuItem {
  label: string;
  icon?: ReactNode;
  run?: md.Command;
  submenu?: MenuItem[];
  mark?: Mark;
  /** Hovering the item shows its effect before it is chosen. */
  previewable?: boolean | 'selection';
}

/** Binds menu items to the editor, including any submenus. */
function toActions(
  items: MenuItem[],
  onRun: (command: md.Command) => void,
  onPreview?: (command: md.Command | null, needsSelection?: boolean) => void,
  activeMarks?: Set<Mark>,
): MenuAction[] {
  return items.map(({ run, submenu, previewable, mark, ...item }) => ({
    ...item,
    active: !!mark && !!activeMarks?.has(mark),
    run: run && (() => onRun(run)),
    preview: previewable && run && onPreview ? () => onPreview(run, previewable === 'selection') : undefined,
    submenu: submenu && toActions(submenu, onRun, onPreview, activeMarks),
  }));
}

type Tool =
  | { title: string; icon: IconName; run: md.Command; previewable?: boolean | 'selection'; mark?: Mark; list?: 'task' | 'bullet' | 'numbered' }
  | { title: string; icon?: IconName; label?: string; items: MenuItem[]; layout?: 'list' | 'grid'; mark?: Mark }
  | { title: string; icon: IconName; popover: (pick: (command: md.Command) => void) => ReactNode };

const EMOJIS = [
  '😀', '😂', '😊', '😍', '🤔', '😎', '😢', '😡', '👍', '👎', '👏', '🙏', '🎉', '🔥', '✅', '❌',
  '⚠️', '💡', '📌', '📎', '📅', '⭐', '❤️', '🚀', '👀', '💬', '📝', '🔗', '🐛', '✨', '➡️', '❓',
];

const capitalize = (word: string) => word.charAt(0).toUpperCase() + word.slice(1);
const swatch = (tone: string) => <span className={`swatch tone-${tone}`} />;

const TOOL_GROUPS: Tool[][] = [
  [
    { title: 'Bold (Ctrl+B)', icon: 'bold', run: md.bold, mark: 'bold', previewable: 'selection' },
    { title: 'Underline', icon: 'underline', run: md.underline, mark: 'underline', previewable: 'selection' },
    { title: 'Italic (Ctrl+I)', icon: 'italic', run: md.italic, mark: 'italic', previewable: 'selection' },
    {
      title: 'More formatting',
      items: [
        { label: 'Strikethrough', icon: <Icon name="strikethrough" />, run: md.strikethrough, mark: 'strikethrough', previewable: 'selection' },
        { label: 'Inline code', icon: <Icon name="code" />, run: md.inlineCode, mark: 'code', previewable: 'selection' },
      ],
    },
  ],
  [
    { title: 'Task', icon: 'square-check', run: md.taskList, list: 'task' },
    { title: 'Bullet list', icon: 'list', run: md.bulletList, list: 'bullet' },
    { title: 'Numbered list', icon: 'list-ordered', run: md.numberedList, list: 'numbered' },
    {
      title: 'Text color',
      icon: 'text-color',
      mark: 'color',
      items: COLORS.map((c) => ({ label: capitalize(c), icon: swatch(c), run: md.textColor(c), mark: `color:${c}` as Mark, previewable: 'selection' })),
    },
  ],
  [
    { title: 'Draw', icon: 'pencil', run: md.sketch },
    { title: 'Emoji', icon: 'smile', layout: 'grid', items: EMOJIS.map((e) => ({ label: e, run: md.emoji(e) })) },
    {
      title: 'Table',
      icon: 'table',
      popover: (pick) => <TableSizePicker onPick={(rows, columns) => pick(md.table(rows, columns))} />,
    },
    {
      title: 'Insert',
      icon: 'plus',
      items: [
        { label: 'Link', icon: <Icon name="link" />, run: md.link },
        { label: 'Image', icon: <Icon name="image" />, run: md.image },
        { label: 'Mention', icon: <Icon name="at-sign" />, run: md.mention },
        {
          label: 'Status',
          icon: <Icon name="tag" />,
          submenu: COLORS.map((c) => ({ label: capitalize(c), icon: swatch(c), run: md.status(c) })),
        },
        {
          label: 'Panel',
          icon: <Icon name="info" />,
          submenu: PANEL_KINDS.map((kind) => ({ label: `${capitalize(kind)} panel`, icon: swatch(kind), run: md.panel(kind) })),
        },
        { label: 'Expand', icon: <Icon name="expand" />, run: md.expand },
        { label: 'Columns', icon: <Icon name="columns" />, run: md.columns },
        { label: 'Code block', icon: <Icon name="code" />, run: md.codeBlock },
        { label: 'Mermaid diagram', icon: <Icon name="diagram" />, run: md.mermaid },
        { label: 'Sketch', icon: <Icon name="pencil" />, run: md.sketch },
        { label: 'Divider', icon: <Icon name="divider" />, run: md.divider },
        { label: 'Date', icon: <Icon name="calendar" />, run: md.date },
      ],
    },
  ],
  [
    { title: 'Undo', icon: 'undo', run: md.undo },
    { title: 'Redo', icon: 'redo', run: md.redo },
  ],
];

/** On phones, the tools in the toolbar's one row; the rest are in its expanded panel. */
const COMMON_TOOLS = ['Text style', 'Bold (Ctrl+B)', 'Italic (Ctrl+I)', 'Bullet list', 'Task', 'Draw', 'Undo'];

interface ToolbarProps {
  /**
   * A phone: the top bar has only the view buttons (children) and a button that shows or hides the tools.
   * The tools are a row of the common ones, with the rest (and `noteButtons`) in a panel that expands.
   */
  mobile?: boolean;
  noteButtons?: ReactNode;
  blockLabel: string;
  /** Inline formats at the caret, shown as pressed buttons. */
  activeMarks?: Set<Mark>;
  /** The list the caret's line is in, shown as a pressed list button. */
  listType?: 'task' | 'bullet' | 'numbered' | null;
  onRun: (command: md.Command) => void;
  /** Temporarily applies a command while its menu item is hovered; null puts the text back. */
  onPreview?: (command: md.Command | null, needsSelection?: boolean) => void;
  children?: ReactNode;
}

export function Toolbar({ mobile = false, noteButtons, blockLabel, activeMarks, listType, onRun, onPreview, children }: ToolbarProps) {
  const [open, setOpen] = useState<{ title: string; x: number; y: number } | null>(null);
  // Phones: whether the tools show (remembered), and whether all of them do.
  const [toolsShown, setToolsShown] = useStoredString('mdnotes.mobileTools', 'hidden');
  const [expanded, setExpanded] = useState(false);
  const close = useCallback(() => {
    onPreview?.(null);
    setOpen(null);
  }, [onPreview]);

  const blockTool: Tool = {
    title: 'Text style',
    icon: 'type',
    label: blockLabel,
    items: md.blockTypes.map((type) => ({ label: type.label, run: md.setBlock(type.prefix), previewable: true })),
  };
  const groups = [[blockTool], ...TOOL_GROUPS];
  const openTool = groups.flat().find((tool) => tool.title === open?.title);

  function toggleMenu(e: React.MouseEvent, title: string) {
    if (open?.title === title) return close();
    const rect = e.currentTarget.getBoundingClientRect();
    setOpen({ title, x: rect.left, y: rect.bottom + 4 });
  }

  const currentColor = [...(activeMarks ?? [])].find((m) => m.startsWith('color:'))?.slice(6);
  const currentColorClass = currentColor ? `current-color tone-${currentColor}` : '';

  function renderTool(tool: Tool) {
    const keepEditorFocus = (e: React.MouseEvent) => {
      e.preventDefault();
      e.stopPropagation();
    };
    if ('run' in tool) {
      return (
        <button key={tool.title} className={`tool-btn ${(tool.mark && activeMarks?.has(tool.mark)) || (tool.list && tool.list === listType) ? 'active' : ''}`} aria-pressed={tool.mark ? !!activeMarks?.has(tool.mark) : undefined} title={tool.title} onMouseDown={keepEditorFocus} onClick={() => onRun(tool.run)}
          onMouseEnter={tool.previewable ? () => onPreview?.(tool.run, tool.previewable === 'selection') : undefined}
          onMouseLeave={tool.previewable ? () => onPreview?.(null) : undefined}>
          <Icon name={tool.icon} />
        </button>
      );
    }
    return (
      <button
        key={tool.title}
        className={`tool-btn menu-btn ${open?.title === tool.title ? 'open' : ''} ${'items' in tool && (tool.mark ? activeMarks?.has(tool.mark) : tool.items.some((i) => i.mark && activeMarks?.has(i.mark))) ? 'active' : ''} ${'mark' in tool && tool.mark === 'color' ? currentColorClass : ''}`}
        title={tool.title}
        onMouseDown={keepEditorFocus}
        onClick={(e) => toggleMenu(e, tool.title)}
      >
        {tool.icon && <Icon name={tool.icon} />}
        {'label' in tool && tool.label && <span className="tool-label">{tool.label}</span>}
        <span className="chevron">
          <Icon name="chevron-down" />
        </span>
      </button>
    );
  }

  const showing = toolsShown === 'shown';
  const common = COMMON_TOOLS.map((title) => groups.flat().find((tool) => tool.title === title)!).filter(Boolean);
  const rest = groups.map((group) => group.filter((tool) => !COMMON_TOOLS.includes(tool.title))).filter((group) => group.length);

  return (
    <div className={`editor-toolbar ${mobile ? 'mobile' : ''}`}>
      {mobile ? (
        <>
          <div className="mobile-bar">
            <button
              className={`tool-btn ${showing ? 'open' : ''}`}
              title={showing ? 'Hide toolbar' : 'Show toolbar'}
              aria-pressed={showing}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                close();
                setToolsShown(showing ? 'hidden' : 'shown');
              }}
            >
              <Icon name="sliders" />
            </button>
            <div className="toolbar-right">{children}</div>
          </div>
          {showing && (
            <div className="mobile-tools">
              <div className="mobile-tools-row">
                {common.map(renderTool)}
                <button
                  className={`tool-btn tools-expander ${expanded ? 'open' : ''}`}
                  title={expanded ? 'Fewer tools' : 'More tools'}
                  aria-expanded={expanded}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => {
                    close();
                    setExpanded(!expanded);
                  }}
                >
                  <Icon name="chevron-down" />
                </button>
              </div>
              {expanded && (
                <div className="mobile-tools-more">
                  {rest.map((group, i) => (
                    <div className="format-group" key={i}>
                      {group.map(renderTool)}
                    </div>
                  ))}
                  {noteButtons && <div className="format-group">{noteButtons}</div>}
                </div>
              )}
            </div>
          )}
        </>
      ) : (
        <>
          <div className="format-toolbar">
            {groups.map((group, i) => (
              <div className="format-group" key={i}>
                {group.map(renderTool)}
              </div>
            ))}
          </div>
          <div className="toolbar-right">
            {noteButtons}
            {children}
          </div>
        </>
      )}
      {open && openTool && 'items' in openTool && (
        <ContextMenu
          x={open.x}
          y={open.y}
          layout={openTool.layout}
          actions={toActions(openTool.items, onRun, onPreview, activeMarks)}
          onClose={close}
          onPreviewEnd={() => onPreview?.(null)}
        />
      )}
      {open && openTool && 'popover' in openTool && (
        <Popover x={open.x} y={open.y} onClose={close}>
          {openTool.popover((command) => {
            onRun(command);
            close();
          })}
        </Popover>
      )}
    </div>
  );
}
