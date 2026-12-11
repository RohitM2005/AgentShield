import type { Decision, RequestStatus } from '../../types/api';

const automatic: readonly RequestStatus[] = ['ALLOWED', 'EXECUTING', 'EXECUTED', 'FAILED'];
const human: readonly RequestStatus[] = ['PENDING', 'APPROVED', 'REJECTED', 'EXPIRED', 'EXECUTING', 'EXECUTED', 'FAILED'];

export function inferredLifecycle(decision: Decision, status: RequestStatus): RequestStatus[] | null {
  if (decision === 'BLOCK') return status === 'BLOCKED' ? ['BLOCKED'] : null;
  if (decision === 'ALLOW' && automatic.includes(status)) {
    if (status === 'ALLOWED') return ['ALLOWED'];
    return status === 'EXECUTING' ? ['ALLOWED', status] : ['ALLOWED', 'EXECUTING', status];
  }
  if (decision === 'HUMAN_APPROVAL' && human.includes(status)) {
    if (status === 'PENDING' || status === 'EXPIRED') return [status];
    if (status === 'REJECTED' || status === 'APPROVED') return ['PENDING', status];
    const path: RequestStatus[] = ['PENDING', 'APPROVED', 'EXECUTING'];
    return status === 'EXECUTING' ? path : [...path, status];
  }
  return null;
}
