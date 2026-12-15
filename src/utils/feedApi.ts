/** B3.2 – Gọi API Bảng tin / Ẩn gợi ý của Backend (cookie phiên + header X-Union-Account-Id do apiRequest tự gắn). */
import type { FeedPost } from '../types/union';
import { apiRequest } from './authApi';

export interface FeedSnapshot {
  serverTime: number;
  posts: FeedPost[];
  hiddenSuggestionIds: string[];
}

const json = (body: unknown): RequestInit => ({ body: JSON.stringify(body) });
const enc = encodeURIComponent;

export const fetchFeedSync = () => apiRequest<FeedSnapshot>('/api/feed/sync', { cache: 'no-store' });

export const createFeedPostApi = (content: string, tag: string) =>
  apiRequest<{ message: string; post: FeedPost | null }>('/api/feed/posts', { method: 'POST', ...json({ content, tag }) });

export const editFeedPostApi = (postId: string, content: string, tag: string) =>
  apiRequest<{ message: string; post: FeedPost | null }>(`/api/feed/posts/${enc(postId)}`, {
    method: 'PATCH',
    ...json({ content, tag }),
  });

export const deleteFeedPostApi = (postId: string) =>
  apiRequest<{ message: string }>(`/api/feed/posts/${enc(postId)}`, { method: 'DELETE' });

export const toggleFeedInterestApi = (postId: string) =>
  apiRequest<{ isNowInterested: boolean; post: FeedPost | null }>(`/api/feed/posts/${enc(postId)}/interest`, {
    method: 'PUT',
    ...json({}),
  });

export const addFeedCommentApi = (postId: string, text: string) =>
  apiRequest<{ message: string; post: FeedPost | null }>(`/api/feed/posts/${enc(postId)}/comments`, {
    method: 'POST',
    ...json({ text }),
  });

export const deleteFeedCommentApi = (postId: string, commentId: string) =>
  apiRequest<{ message: string; post: FeedPost | null }>(
    `/api/feed/posts/${enc(postId)}/comments/${enc(commentId)}`,
    { method: 'DELETE' }
  );

export const hideSuggestionApi = (userId: string) =>
  apiRequest<{ message: string }>(`/api/hidden-suggestions/${enc(userId)}`, { method: 'PUT', ...json({}) });
