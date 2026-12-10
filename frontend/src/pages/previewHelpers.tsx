import { DecisionBadge, StatusBadge } from '../components/ui/Badge';

export function BadgePreviewRow() {
  return (
    <div className="flex flex-wrap gap-2">
      <DecisionBadge decision="ALLOW" />
      <DecisionBadge decision="HUMAN_APPROVAL" />
      <DecisionBadge decision="BLOCK" />
      <StatusBadge status="PENDING" />
      <StatusBadge status="EXECUTED" />
      <StatusBadge status="BLOCKED" />
    </div>
  );
}
