import type { SyncKind } from '../useSync';
import { Icon } from './Icon';

/** A small mark for where notes sync to, so it's recognizable at a glance. */
export function ProviderIcon({ kind, size = 16 }: { kind: SyncKind | null; size?: number }) {
  const props = { width: size, height: size, viewBox: '0 0 24 24', className: 'provider-icon', 'aria-hidden': true };
  switch (kind) {
    case 'google':
      return (
        <svg {...props}>
          <path d="M8.2 3h7.6l6.9 12h-7.6z" fill="#FFBA00" />
          <path d="M8.2 3l3.8 6.6L5.1 21.6 1.3 15z" fill="#0F9D58" />
          <path d="M5.1 21.6L8.9 15h13.8l-3.8 6.6z" fill="#4285F4" />
        </svg>
      );
    case 'onedrive':
      return (
        <svg {...props}>
          <path d="M9.6 8.2a6 6 0 0 1 10.6 2.6A4.6 4.6 0 0 1 19.5 20H7a5 5 0 0 1-.9-9.9 6 6 0 0 1 3.5-1.9z" fill="#0F78D4" />
        </svg>
      );
    case 'dropbox':
      return (
        <svg {...props}>
          <path d="M6.5 3L1 6.6l5.5 3.6L12 6.6zm11 0L12 6.6l5.5 3.6L23 6.6zM1 13.8l5.5 3.6 5.5-3.6-5.5-3.6zm16.5-3.6L12 13.8l5.5 3.6 5.5-3.6zM6.5 18.6l5.5 3.6 5.5-3.6-5.5-3.6z" fill="#0061FF" />
        </svg>
      );
    case 'folder':
      return <Icon name="folder" />;
    default:
      return <Icon name="monitor" />;
  }
}
