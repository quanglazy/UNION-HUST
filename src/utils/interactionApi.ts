/** B3.1 – Gọi API tương tác (Thử thách 3 phút, Tin nhắn) của Backend. Cookie phiên + header định danh do apiRequest tự gắn. */
import { apiRequest } from './authApi';
import type { InteractionSnapshot } from './interactionLogic';
import type { ConnectionDecisionChoice, DirectMessageRecord, SafetyReportRecord } from '../types/union';

export interface InteractionActionResult {
  message?: string;
  snapshot: InteractionSnapshot;
  roomId?: string;
  invite?: { id: string };
  sent?: DirectMessageRecord;
  pinned?: boolean;
  mutualJustFormed?: boolean;
  closedWithoutConsensusJustNow?: boolean;
  timedOut?: boolean;
}

const body = (value: unknown): RequestInit => ({ body: JSON.stringify(value) });
const enc = encodeURIComponent;
const post = (url: string, value: unknown = {}) =>
  apiRequest<InteractionActionResult>(url, { method: 'POST', ...body(value) });

export function fetchInteractionSync(since = 0): Promise<InteractionSnapshot> {
  return apiRequest<InteractionSnapshot>(`/api/interactions/sync?since=${since}`, { cache: 'no-store' });
}

export const sendChallengeInviteApi = (receiverId: string) => post('/api/challenges/invites', { receiverId });
export const respondChallengeInviteApi = (inviteId: string, action: 'accept' | 'decline', quickTags: string[] = []) =>
  post(`/api/challenges/invites/${enc(inviteId)}/${action}`, { quickTags });
export const cancelChallengeInviteApi = (inviteId: string) => post(`/api/challenges/invites/${enc(inviteId)}/cancel`);

export const sendRoomMessageApi = (roomId: string, text: string) =>
  post(`/api/challenges/rooms/${enc(roomId)}/messages`, { text });
export const changeRoomPromptApi = (roomId: string, promptIndex: number, category: string, question: string) =>
  post(`/api/challenges/rooms/${enc(roomId)}/prompt`, { promptIndex, category, question });
export const endRoomApi = (roomId: string, reason: 'completed' | 'ended_early' | 'partner_left') =>
  post(`/api/challenges/rooms/${enc(roomId)}/end`, { reason });
export const submitDecisionApi = (roomId: string, choice: ConnectionDecisionChoice) =>
  post(`/api/challenges/rooms/${enc(roomId)}/decision`, { choice });

export const sendIcebreakerApi = (input: {
  receiverId: string;
  question: string;
  category: string;
  sharedBasis?: string;
  senderAnswer: string;
}) => post('/api/challenges/icebreakers', input);
export const replyIcebreakerApi = (cardId: string, text: string) =>
  post(`/api/challenges/icebreakers/${enc(cardId)}/reply`, { text });
export const dismissIcebreakerApi = (cardId: string) => post(`/api/challenges/icebreakers/${enc(cardId)}/dismiss`);

export const submitSafetyReportApi = (input: {
  targetId: string;
  reason: string;
  details?: string;
  context: SafetyReportRecord['context'];
}) => post('/api/safety-reports', input);

export const sendDirectMessageApi = (partnerId: string, text: string) => post(`/api/messages/${enc(partnerId)}`, { text });
export const markConversationReadApi = (partnerId: string) => post(`/api/messages/${enc(partnerId)}/read`);
export const togglePinConversationApi = (partnerId: string) =>
  apiRequest<InteractionActionResult>(`/api/messages/${enc(partnerId)}/pin`, { method: 'PUT', ...body({}) });
export const deleteConversationApi = (partnerId: string) =>
  apiRequest<InteractionActionResult>(`/api/messages/${enc(partnerId)}`, { method: 'DELETE' });
