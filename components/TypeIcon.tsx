import type { TablerIcon } from "@tabler/icons-react";
import type { TypeIconKind } from "@/lib/typeIcons";

export function TypeIcon({
  kind,
  icon: Icon,
}: {
  kind: TypeIconKind;
  icon: TablerIcon;
}) {
  return (
    <span className={`type-icon type-icon-${kind}`} aria-hidden="true">
      <Icon size={17} stroke={1.75} />
    </span>
  );
}
