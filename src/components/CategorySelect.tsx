import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Category } from '@/types/finance';
import { cn } from '@/lib/utils';

const NONE = '__none__';
const FALLBACK_COLOR = '#64748b';

export function CategoryDot({ color, className }: { color?: string; className?: string }) {
  // A <span> so it can sit inside text (<p>) without invalid DOM nesting.
  return (
    <span
      aria-hidden
      className={cn('inline-block h-3 w-3 rounded-full shrink-0', className)}
      style={{ backgroundColor: color || FALLBACK_COLOR }}
    />
  );
}

interface CategorySelectProps {
  value: string | null;
  onChange: (categoryId: string | null) => void;
  categories: Category[];
  /** Label for the "no category" option. */
  noneLabel?: string;
  id?: string;
  triggerClassName?: string;
  'aria-label'?: string;
}

/** Category dropdown with colour dots and a "none" option mapping to `null`. */
export function CategorySelect({
  value,
  onChange,
  categories,
  noneLabel = 'Uncategorized',
  id,
  triggerClassName,
  'aria-label': ariaLabel,
}: CategorySelectProps) {
  const selected = value ? categories.find(c => c.id === value) : undefined;
  return (
    <Select value={selected ? selected.id : NONE} onValueChange={v => onChange(v === NONE ? null : v)}>
      <SelectTrigger id={id} className={triggerClassName} aria-label={ariaLabel}>
        <SelectValue>
          {selected ? (
            <span className="flex items-center gap-2 min-w-0">
              <CategoryDot color={selected.color} />
              <span className="truncate">{selected.name}</span>
            </span>
          ) : (
            <span className="text-muted-foreground">{noneLabel}</span>
          )}
        </SelectValue>
      </SelectTrigger>
      <SelectContent>
        <SelectItem value={NONE}>{noneLabel}</SelectItem>
        {categories.map(cat => (
          <SelectItem key={cat.id} value={cat.id}>
            <span className="flex items-center gap-2">
              <CategoryDot color={cat.color} />
              <span>{cat.name}</span>
            </span>
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
