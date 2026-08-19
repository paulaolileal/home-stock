import type { ReactNode } from "react";
import { ChevronDown } from "lucide-react";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { useCollapsedSectionsStore } from "@/store/collapsedSectionsStore";

/** A category section that can be collapsed/expanded, remembering the choice across visits. */
export function CollapsibleSection({
  sectionKey,
  title,
  count,
  children,
}: {
  /** Unique persistence key, e.g. "inventory:<categoryId>". */
  sectionKey: string;
  title: string;
  count: number;
  children: ReactNode;
}) {
  const collapsed = useCollapsedSectionsStore((s) => !!s.collapsed[sectionKey]);
  const setCollapsed = useCollapsedSectionsStore((s) => s.setCollapsed);
  const open = !collapsed;

  return (
    <Collapsible open={open} onOpenChange={(next) => setCollapsed(sectionKey, !next)}>
      <CollapsibleTrigger className="flex w-full items-center justify-between gap-2 py-1 text-left">
        <h2 className="text-xs font-bold uppercase tracking-widest text-muted-foreground">
          {title} <span className="text-muted-foreground/60">({count})</span>
        </h2>
        <ChevronDown
          className={`size-4 shrink-0 text-muted-foreground transition-transform duration-200 ${
            open ? "" : "-rotate-90"
          }`}
          strokeWidth={2.5}
        />
      </CollapsibleTrigger>
      <CollapsibleContent className="overflow-hidden pt-3 data-[state=closed]:animate-collapsible-up data-[state=open]:animate-collapsible-down">
        {children}
      </CollapsibleContent>
    </Collapsible>
  );
}
