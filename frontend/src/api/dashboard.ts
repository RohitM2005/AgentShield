import { apiClient } from './client';
import type { DashboardStats } from '../types/api';

export async function getDashboardStats(signal?: AbortSignal): Promise<DashboardStats> {
  const response = await apiClient.get<DashboardStats>('/dashboard/stats', { signal });
  return response.data;
}
