'use client';

import { CodeBlock, CopyField as UiCopyField } from 'noon-ui';
import { toast } from '@/lib/toast';

export function copyText(text: string, what = '복사했어요') {
  void navigator.clipboard?.writeText(text);
  toast.show(what);
}

/** Copyable code block (shell command / config). */
export function Code({ children, className }: { children: string; className?: string }) {
  return (
    <CodeBlock className={className} onCopy={() => toast.show('복사했어요')}>
      {children}
    </CodeBlock>
  );
}

/** Read-only value + copy button (shadcn "copy link" pattern). */
export function CopyField({ value, label, done }: { value: string; label: string; done: string }) {
  return <UiCopyField value={value} label={label} onCopy={() => toast.show(done)} />;
}
