import { ReactNode, useState } from 'react';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { cn } from '@/lib/utils';

interface HoverTipProps {
  tip?: string;
  children: ReactNode;
  className?: string;
}

/** Wraps a label; the explanation shows on hover (desktop) or tap (touch). Renders children unchanged without a tip. */
export function HoverTip({ tip, children, className }: HoverTipProps) {
  const [open, setOpen] = useState(false);
  if (!tip) return <>{children}</>;
  return (
    <Tooltip open={open} onOpenChange={setOpen} delayDuration={150}>
      <TooltipTrigger asChild>
        <span
          tabIndex={0}
          onClick={() => setOpen((o) => !o)}
          className={cn('cursor-help underline decoration-dotted decoration-muted-foreground/40 underline-offset-4', className)}
        >
          {children}
        </span>
      </TooltipTrigger>
      <TooltipContent className="max-w-[min(20rem,calc(100vw-2rem))] text-xs leading-relaxed">{tip}</TooltipContent>
    </Tooltip>
  );
}
