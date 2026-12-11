import { apiClient } from './client';
import type { DashboardStats } from '../types/api';
import { isDashboard, verified } from './validation';

export async function getDashboardStats(signal?: AbortSignal): Promise<DashboardStats> {
  const response = await apiClient.get('/dashboard/stats', { signal });
  return verified(response.status === 200 ? response.data : null, isDashboard);
}
