import { toast } from '@/hooks/use-toast';
import { ToastAction } from '@/components/ui/toast';

/** A toast with an "Undo" button — use after destructive or bulk actions. */
export function showUndoToast(title: string, description: string, onUndo: () => void) {
  const { dismiss } = toast({
    title,
    description,
    action: (
      <ToastAction
        altText="Undo"
        onClick={() => {
          onUndo();
          dismiss();
        }}
      >
        Undo
      </ToastAction>
    ),
  });
}
