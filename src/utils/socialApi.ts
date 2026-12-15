/** B2 – Gọi API xã hội của Backend (cookie phiên + header X-Union-Account-Id do apiRequest tự gắn). */
import { apiRequest } from './authApi';
import type {
  ServerDiscoverProfile,
  ServerPresenceStatus,
  ServerProfile,
  SocialSnapshot,
} from './socialLogic';

export interface SocialActionResult {
  message: string;
  snapshot: SocialSnapshot;
}

const json = (body: unknown): RequestInit => ({ body: JSON.stringify(body) });
const enc = encodeURIComponent;

export function fetchSocialSync(presenceIds: string[] = []): Promise<SocialSnapshot> {
  const query = presenceIds.length > 0 ? `?presenceIds=${enc(presenceIds.slice(0, 100).join(','))}` : '';
  return apiRequest<SocialSnapshot>(`/api/social/sync${query}`, { cache: 'no-store' });
}

export function fetchDiscover(filter: { faculty?: string; interest?: string; limit?: number } = {}): Promise<{
  profiles: ServerDiscoverProfile[];
  total: number;
}> {
  const params = new URLSearchParams();
  if (filter.faculty && filter.faculty !== 'Tất cả') params.set('faculty', filter.faculty);
  if (filter.interest && filter.interest !== 'Tất cả') params.set('interest', filter.interest);
  if (filter.limit) params.set('limit', String(filter.limit));
  const query = params.toString();
  return apiRequest(`/api/discover${query ? `?${query}` : ''}`, { cache: 'no-store' });
}

export async function lookupProfiles(ids: string[]): Promise<ServerProfile[]> {
  if (ids.length === 0) return [];
  const res = await apiRequest<{ profiles: ServerProfile[] }>('/api/users/lookup', {
    method: 'POST',
    ...json({ ids: ids.slice(0, 50) }),
  });
  return res.profiles;
}

export const sendFriendRequestApi = (receiverId: string) =>
  apiRequest<SocialActionResult>('/api/friends/requests', { method: 'POST', ...json({ receiverId }) });

export const respondFriendRequestApi = (requestId: string, action: 'accept' | 'decline' | 'cancel') =>
  apiRequest<SocialActionResult>(`/api/friends/requests/${enc(requestId)}/${action}`, { method: 'POST', ...json({}) });

export const unfriendApi = (userId: string) =>
  apiRequest<SocialActionResult>(`/api/friends/${enc(userId)}`, { method: 'DELETE' });

export const blockUserApi = (userId: string) =>
  apiRequest<SocialActionResult>(`/api/blocks/${enc(userId)}`, { method: 'PUT' });

export const unblockUserApi = (userId: string) =>
  apiRequest<SocialActionResult>(`/api/blocks/${enc(userId)}`, { method: 'DELETE' });

export const markNotificationReadApi = (id: string) =>
  apiRequest<SocialActionResult>(`/api/notifications/${enc(id)}/read`, { method: 'POST', ...json({}) });

export const markAllNotificationsReadApi = (scope: 'bell' | 'friend_notices' | 'all' = 'all') =>
  apiRequest<SocialActionResult>('/api/notifications/read-all', { method: 'POST', ...json({ scope }) });

export const setPresenceApi = (status: ServerPresenceStatus) =>
  apiRequest<{ presence: { status: ServerPresenceStatus; updatedAt: number } }>('/api/presence', {
    method: 'PUT',
    ...json({ status }),
  });

export const heartbeatApi = () =>
  apiRequest<{ presence: { status: ServerPresenceStatus; updatedAt: number } }>('/api/presence/heartbeat', {
    method: 'POST',
    ...json({}),
  });
