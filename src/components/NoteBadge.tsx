import { noteInitial, typeInfo, typeOf, type Titled } from '../noteText';
import { Icon } from './Icon';

/** A note's square badge: the first letter of a Markdown note, the kind's icon for other kinds. */
export function NoteBadge({ note, className = '' }: { note: Titled; className?: string }) {
  const type = typeOf(note);
  if (type === 'markdown') return <span className={className}>{noteInitial(note)}</span>;
  return (
    <span className={`${className} typed`} title={typeInfo(type).label}>
      <Icon name={typeInfo(type).icon} />
    </span>
  );
}
