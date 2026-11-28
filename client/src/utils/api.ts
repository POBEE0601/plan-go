// 2026-09-23 AI 대화 API
// 2026-08-31 인증·여행·장소·초대·게시판·배포 API 클라이언트
import type {
  BoardComment,
  BoardPost,
  BoardPostDetail,
} from '../types/board';
import type { NoticePost } from '../types/notice';
import type { DeployStatus, ReleasePost } from '../types/release';
import type {
  CustomCategory,
  DayAssignment,
  ExpenseMethod,
  ExpenseRefundStatus,
  InvitePreview,
  Place,
  PlaceSearchResult,
  NearbyHospital,
  PlanMember,
  PlanExpense,
  PrepItem,
  CitySearchResult,
  CitySuggestion,
  TravelPlan,
  TravelAlert,
  ItineraryParseResult,
  ItineraryApplyResult,
  PlanPartyInput,
} from '../types/travel';
import type { AiChatMessage, AiChatResponse } from '../types/ai';
import type { AdminOverview } from '../types/admin';
import type { AuthResponse, LoginData, RegisterData, User } from '../types/user';

const API_BASE = '/api';
const TOKEN_KEY = 'plan-go-token';

const isBillablePlacePhoto = (url: string): boolean =>
  /maps\.googleapis\.com\/maps\/api\/place\/photo/i.test(url) ||
  /[?&]photo_reference=/i.test(url);

const stripBillablePhotos = (value: unknown): void => {
  if (!value || typeof value !== 'object') return;
  if (Array.isArray(value)) {
    value.forEach(stripBillablePhotos);
    return;
  }
  const record = value as Record<string, unknown>;
  if (typeof record.photoUrl === 'string' && isBillablePlacePhoto(record.photoUrl)) {
    delete record.photoUrl;
  }
  Object.values(record).forEach(stripBillablePhotos);
};

export const getStoredToken = (): string | null =>
  localStorage.getItem(TOKEN_KEY);

export const setStoredToken = (token: string): void =>
  localStorage.setItem(TOKEN_KEY, token);

export const removeStoredToken = (): void =>
  localStorage.removeItem(TOKEN_KEY);

async function request<T>(
  url: string,
  options?: RequestInit,
  auth = true,
): Promise<T> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(options?.headers as Record<string, string>),
  };

  if (auth) {
    const token = getStoredToken();
    if (token) headers.Authorization = `Bearer ${token}`;
  } else {
    // 공개 API라도 로그인 상태면 토큰 전달 (관리자 버튼 등)
    const token = getStoredToken();
    if (token) headers.Authorization = `Bearer ${token}`;
  }

  const response = await fetch(`${API_BASE}${url}`, {
    ...options,
    headers,
  });

  if (response.status === 401 && auth) {
    removeStoredToken();
  }

  if (!response.ok) {
    const error = await response.json().catch(() => ({
      message: '요청 처리 중 오류가 발생했습니다.',
    }));
    throw new Error(error.message ?? '요청 처리 중 오류가 발생했습니다.');
  }

  if (response.status === 204) {
    return undefined as T;
  }

  const body = (await response.json()) as T;
  stripBillablePhotos(body);
  return body;
}

/** multipart 업로드 (Content-Type 자동 설정) */
async function requestForm<T>(
  url: string,
  form: FormData,
  method: 'POST' | 'PATCH' = 'POST',
): Promise<T> {
  const headers: Record<string, string> = {};
  const token = getStoredToken();
  if (token) headers.Authorization = `Bearer ${token}`;

  const response = await fetch(`${API_BASE}${url}`, {
    method,
    headers,
    body: form,
  });

  if (response.status === 401) {
    removeStoredToken();
  }

  if (!response.ok) {
    const error = await response.json().catch(() => ({
      message: '요청 처리 중 오류가 발생했습니다.',
    }));
    throw new Error(error.message ?? '요청 처리 중 오류가 발생했습니다.');
  }

  const body = (await response.json()) as T;
  stripBillablePhotos(body);
  return body;
}

export const authApi = {
  register: (data: RegisterData) =>
    request<AuthResponse>(
      '/auth/register',
      { method: 'POST', body: JSON.stringify(data) },
      false,
    ),
  login: (data: LoginData) =>
    request<AuthResponse>(
      '/auth/login',
      { method: 'POST', body: JSON.stringify(data) },
      false,
    ),
  me: () => request<User>('/auth/me'),
};

export const placesApi = {
  search: (q: string, lat?: number, lng?: number) => {
    const params = new URLSearchParams({ q });
    if (lat != null) params.set('lat', String(lat));
    if (lng != null) params.set('lng', String(lng));
    return request<PlaceSearchResult[]>(`/places/search?${params}`);
  },

  searchCities: (q: string) => {
    const params = new URLSearchParams({ q });
    return request<CitySuggestion[]>(`/places/cities?${params}`);
  },

  cityDetail: (placeId: string) =>
    request<CitySearchResult>(`/places/cities/${encodeURIComponent(placeId)}`),

  nearbyHospitals: (lat: number, lng: number, options?: { limit?: number }) => {
    const params = new URLSearchParams({
      lat: String(lat),
      lng: String(lng),
      limit: String(options?.limit ?? 5),
    });
    return request<NearbyHospital[]>(`/places/nearby-hospitals?${params}`);
  },

  placePhone: (placeId: string) =>
    request<{ phone: string | null }>(
      `/places/phone/${encodeURIComponent(placeId)}`,
    ),
};

export const boardApi = {
  list: () => request<BoardPost[]>('/board/posts'),

  get: (id: string) => request<BoardPostDetail>(`/board/posts/${id}`),

  create: (data: { title: string; content: string; files?: File[] }) => {
    const form = new FormData();
    form.append('title', data.title);
    form.append('content', data.content);
    (data.files ?? []).forEach((f) => form.append('files', f));
    return requestForm<BoardPost>('/board/posts', form);
  },

  update: (
    id: string,
    data: {
      title: string;
      content: string;
      keepAttachmentIds: string[];
      files?: File[];
    },
  ) => {
    const form = new FormData();
    form.append('title', data.title);
    form.append('content', data.content);
    form.append('keepAttachmentIds', JSON.stringify(data.keepAttachmentIds));
    (data.files ?? []).forEach((f) => form.append('files', f));
    return requestForm<BoardPost>(`/board/posts/${id}`, form, 'PATCH');
  },

  remove: (id: string) =>
    request<void>(`/board/posts/${id}`, { method: 'DELETE' }),

  addComment: (postId: string, content: string) =>
    request<BoardComment>(`/board/posts/${postId}/comments`, {
      method: 'POST',
      body: JSON.stringify({ content }),
    }),

  removeComment: (commentId: string) =>
    request<void>(`/board/comments/${commentId}`, { method: 'DELETE' }),

  toggleLike: (postId: string) =>
    request<{ liked: boolean; likeCount: number }>(
      `/board/posts/${postId}/like`,
      { method: 'POST' },
    ),
};

export const noticeApi = {
  list: () => request<NoticePost[]>('/notices/posts', undefined, false),

  get: (id: string) =>
    request<NoticePost>(`/notices/posts/${id}`, undefined, false),

  create: (data: { title: string; content: string; files?: File[] }) => {
    const form = new FormData();
    form.append('title', data.title);
    form.append('content', data.content);
    (data.files ?? []).forEach((f) => form.append('files', f));
    return requestForm<NoticePost>('/notices/posts', form);
  },

  update: (
    id: string,
    data: {
      title: string;
      content: string;
      keepAttachmentIds: string[];
      files?: File[];
    },
  ) => {
    const form = new FormData();
    form.append('title', data.title);
    form.append('content', data.content);
    form.append('keepAttachmentIds', JSON.stringify(data.keepAttachmentIds));
    (data.files ?? []).forEach((f) => form.append('files', f));
    return requestForm<NoticePost>(`/notices/posts/${id}`, form, 'PATCH');
  },

  remove: (id: string) =>
    request<void>(`/notices/posts/${id}`, { method: 'DELETE' }),
};

export const releaseApi = {
  list: () => request<ReleasePost[]>('/releases/posts', undefined, false),

  get: (id: string) =>
    request<ReleasePost>(`/releases/posts/${id}`, undefined, false),

  create: (data: {
    title: string;
    content: string;
    status: DeployStatus;
    releasedAt: string;
    files?: File[];
  }) => {
    const form = new FormData();
    form.append('title', data.title);
    form.append('content', data.content);
    form.append('status', data.status);
    form.append('releasedAt', data.releasedAt);
    (data.files ?? []).forEach((f) => form.append('files', f));
    return requestForm<ReleasePost>('/releases/posts', form);
  },

  update: (
    id: string,
    data: {
      title: string;
      content: string;
      status: DeployStatus;
      releasedAt: string;
      keepAttachmentIds: string[];
      files?: File[];
    },
  ) => {
    const form = new FormData();
    form.append('title', data.title);
    form.append('content', data.content);
    form.append('status', data.status);
    form.append('releasedAt', data.releasedAt);
    form.append('keepAttachmentIds', JSON.stringify(data.keepAttachmentIds));
    (data.files ?? []).forEach((f) => form.append('files', f));
    return requestForm<ReleasePost>(`/releases/posts/${id}`, form, 'PATCH');
  },

  remove: (id: string) =>
    request<void>(`/releases/posts/${id}`, { method: 'DELETE' }),
};

export const travelApi = {
  getPlans: () => request<TravelPlan[]>('/travel-plans'),

  getPlan: (id: string, options?: { sync?: boolean }) =>
    request<TravelPlan & { myRole?: string; syncRevision?: string | null }>(
      `/travel-plans/${id}${options?.sync ? '?sync=1' : ''}`,
    ),

  getPlanRevision: (id: string) =>
    request<{ revision: string }>(`/travel-plans/${id}/revision`),

  createPlan: (data: {
    title: string;
    startDate: string;
    endDate: string;
    regionName: string;
    regionLat: number;
    regionLng: number;
    adults: number;
    children: number;
    infants: number;
    pregnant: boolean;
  }) =>
    request<TravelPlan>('/travel-plans', {
      method: 'POST',
      body: JSON.stringify(data),
    }),

  updatePlan: (
    id: string,
    data: { title: string; startDate: string; endDate: string },
  ) =>
    request<TravelPlan>(`/travel-plans/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(data),
    }),

  updateParty: (planId: string, data: PlanPartyInput) =>
    request<TravelPlan>(`/travel-plans/${planId}/party`, {
      method: 'PATCH',
      body: JSON.stringify(data),
    }),

  planAlerts: (planId: string) =>
    request<TravelAlert[]>(`/travel-plans/${planId}/alerts`),

  dismissAlert: (planId: string, alertId: string) =>
    request<void>(`/travel-plans/${planId}/alerts/${alertId}/dismiss`, {
      method: 'POST',
    }),

  parseItinerary: (planId: string, text: string) =>
    request<ItineraryParseResult>(`/travel-plans/${planId}/itinerary/parse`, {
      method: 'POST',
      body: JSON.stringify({ text }),
    }),

  applyItinerary: (
    planId: string,
    items: {
      dayIndex: number;
      time: string;
      name: string;
      memo: string;
      googlePlaceId?: string;
    }[],
  ) =>
    request<ItineraryApplyResult>(`/travel-plans/${planId}/itinerary/apply`, {
      method: 'POST',
      body: JSON.stringify({ items }),
    }),

  deletePlan: (id: string) =>
    request<void>(`/travel-plans/${id}`, { method: 'DELETE' }),

  // 2026-09-04 초대 멤버가 일정에서 나감
  leavePlan: (id: string) =>
    request<void>(`/travel-plans/${id}/leave`, { method: 'POST' }),

  addPlace: (
    planId: string,
    data: Omit<Place, 'id' | 'planId'> & {
      googlePlaceId?: string;
      photoReference?: string;
    },
  ) =>
    request<Place>(`/travel-plans/${planId}/places`, {
      method: 'POST',
      body: JSON.stringify(data),
    }),

  // 2026-09-28 테이크아웃 저장 장소. 일차 배정 없음
  importPlaces: (
    planId: string,
    places: {
      name: string;
      address: string;
      lat: number;
      lng: number;
      googlePlaceId?: string;
      category?: string;
      pinColor?: string;
      photoUrl?: string;
      rating?: number;
      memo?: string;
      state?: string;
    }[],
  ) =>
    request<{
      added: number;
      skipped: number;
      outside?: number;
      scheduled?: number;
      already?: { name: string; createdAt: string | null }[];
    }>(
      `/travel-plans/${planId}/places/import`,
      {
        method: 'POST',
        body: JSON.stringify({ places }),
      },
    ),

  deletePlace: (planId: string, placeId: string) =>
    request<void>(`/travel-plans/${planId}/places/${placeId}`, {
      method: 'DELETE',
    }),

  // 2026-09-22 카테고리·핀 색·소개 수정
  updatePlace: (
    planId: string,
    placeId: string,
    data: Partial<Pick<Place, 'category' | 'pinColor' | 'memo'>>,
  ) =>
    request<Place>(`/travel-plans/${planId}/places/${placeId}`, {
      method: 'PATCH',
      body: JSON.stringify(data),
    }),

  // 2026-09-23 여행별 커스텀 카테고리
  addCustomCategory: (
    planId: string,
    data: { emoji: string; label: string; pinColor: string },
  ) =>
    request<CustomCategory>(`/travel-plans/${planId}/custom-categories`, {
      method: 'POST',
      body: JSON.stringify(data),
    }),

  removeCustomCategory: (planId: string, categoryId: string) =>
    request<TravelPlan>(
      `/travel-plans/${planId}/custom-categories/${encodeURIComponent(categoryId)}`,
      { method: 'DELETE' },
    ),

  assignDay: (
    planId: string,
    data: { placeId: string; dayIndex: number; time?: string; memo?: string },
  ) =>
    request<DayAssignment>(`/travel-plans/${planId}/days`, {
      method: 'POST',
      body: JSON.stringify(data),
    }),

  updateAssignment: (
    planId: string,
    assignmentId: string,
    data: { dayIndex?: number; order?: number; time?: string; memo?: string },
  ) =>
    request<DayAssignment>(`/travel-plans/${planId}/days/${assignmentId}`, {
      method: 'PATCH',
      body: JSON.stringify(data),
    }),

  reorderDay: (planId: string, dayIndex: number, orderedIds: string[]) =>
    request<DayAssignment[]>(
      `/travel-plans/${planId}/days/${dayIndex}/reorder`,
      {
        method: 'PUT',
        body: JSON.stringify({ orderedIds }),
      },
    ),

  removeAssignment: (planId: string, assignmentId: string) =>
    request<void>(`/travel-plans/${planId}/days/${assignmentId}`, {
      method: 'DELETE',
    }),

  inviteEmail: (
    planId: string,
    data: { email: string; role: 'editor' | 'viewer' },
  ) =>
    request<PlanMember & { inviteUrl: string }>(
      `/travel-plans/${planId}/invites`,
      { method: 'POST', body: JSON.stringify(data) },
    ),

  inviteLink: (planId: string, role: 'editor' | 'viewer') =>
    request<PlanMember & { inviteUrl: string }>(
      `/travel-plans/${planId}/invites`,
      {
        method: 'POST',
        body: JSON.stringify({ role, createLink: true }),
      },
    ),

  updateMemberRole: (
    planId: string,
    memberId: string,
    role: 'editor' | 'viewer',
  ) =>
    request<PlanMember>(`/travel-plans/${planId}/members/${memberId}`, {
      method: 'PATCH',
      body: JSON.stringify({ role }),
    }),

  removeMember: (planId: string, memberId: string) =>
    request<void>(`/travel-plans/${planId}/members/${memberId}`, {
      method: 'DELETE',
    }),

  getInvite: (token: string) =>
    request<InvitePreview>(`/travel-plans/invites/${token}`, undefined, false),

  acceptInvite: (token: string) =>
    request<TravelPlan>(`/travel-plans/invites/${token}/accept`, {
      method: 'POST',
    }),

  updatePrepMemo: (planId: string, memo: string) =>
    request<{ memo: string }>(`/travel-plans/${planId}/prep/memo`, {
      method: 'PATCH',
      body: JSON.stringify({ memo }),
    }),

  addPrepItem: (planId: string, label: string) =>
    request<PrepItem>(`/travel-plans/${planId}/prep/items`, {
      method: 'POST',
      body: JSON.stringify({ label }),
    }),

  updatePrepItem: (
    planId: string,
    itemId: string,
    data: { checked?: boolean; label?: string; detail?: string },
  ) =>
    request<PrepItem>(`/travel-plans/${planId}/prep/items/${itemId}`, {
      method: 'PATCH',
      body: JSON.stringify(data),
    }),

  deletePrepItem: (planId: string, itemId: string) =>
    request<void>(`/travel-plans/${planId}/prep/items/${itemId}`, {
      method: 'DELETE',
    }),

  // 2026-09-28 여행 지출
  listExpenses: (planId: string) =>
    request<PlanExpense[]>(`/travel-plans/${planId}/expenses`),

  addExpense: (
    planId: string,
    data: {
      amount: number;
      currency: string;
      merchant: string;
      method: ExpenseMethod;
      dayIndex: number | null;
      placeId: string | null;
      note: string;
      refundStatus?: ExpenseRefundStatus | null;
      refundMixed?: boolean;
    },
  ) =>
    request<PlanExpense>(`/travel-plans/${planId}/expenses`, {
      method: 'POST',
      body: JSON.stringify(data),
    }),

  updateExpense: (
    planId: string,
    expenseId: string,
    data: {
      refundStatus: ExpenseRefundStatus | null;
      refundMixed: boolean;
    },
  ) =>
    request<PlanExpense>(`/travel-plans/${planId}/expenses/${expenseId}`, {
      method: 'PATCH',
      body: JSON.stringify(data),
    }),

  deleteExpense: (planId: string, expenseId: string) =>
    request<void>(`/travel-plans/${planId}/expenses/${expenseId}`, {
      method: 'DELETE',
    }),

  // 2026-09-28 영수증 스캔. 업로드 0–40%, 이후 읽기는 호출 쪽에서 올린다
  scanReceipt: (
    planId: string,
    image: { mimeType: string; data: string },
    onUpload: (percent: number) => void,
  ) =>
    new Promise<{
      amount: number | null;
      currency: string | null;
      merchant: string;
      paidAt: string | null;
      method: ExpenseMethod | null;
    }>((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open('POST', `${API_BASE}/travel-plans/${planId}/expenses/scan`);
      xhr.setRequestHeader('Content-Type', 'application/json');
      const token = getStoredToken();
      if (token) xhr.setRequestHeader('Authorization', `Bearer ${token}`);
      xhr.upload.onprogress = (event) => {
        if (!event.lengthComputable || event.total <= 0) return;
        onUpload(Math.min(40, Math.round((event.loaded / event.total) * 40)));
      };
      xhr.upload.onload = () => onUpload(40);
      xhr.onerror = () => reject(new Error('영수증을 보내지 못했습니다.'));
      xhr.onload = () => {
        if (xhr.status === 401) removeStoredToken();
        let payload: { message?: string } = {};
        try {
          payload = JSON.parse(xhr.responseText) as { message?: string };
        } catch {
          payload = {};
        }
        if (xhr.status < 200 || xhr.status >= 300) {
          reject(new Error(payload.message || '영수증을 읽지 못했습니다.'));
          return;
        }
        resolve(
          payload as {
            amount: number | null;
            currency: string | null;
            merchant: string;
            paidAt: string | null;
            method: ExpenseMethod | null;
          },
        );
      };
      xhr.send(JSON.stringify(image));
    }),
};

export const adminApi = {
  overview: () => request<AdminOverview>('/admin/overview'),
  alerts: () => request<TravelAlert[]>('/admin/alerts'),
  createAlert: (data: {
    countryKey: string;
    title: string;
    body: string;
    source: string;
    severity: 'info' | 'important';
    startsOn: string;
    endsOn: string;
    confirmedOn: string;
  }) =>
    request<TravelAlert>('/admin/alerts', {
      method: 'POST',
      body: JSON.stringify(data),
    }),
  deleteAlert: (id: string) =>
    request<void>(`/admin/alerts/${id}`, { method: 'DELETE' }),
};

export const aiApi = {
  chat: (data: { planId?: string; messages: AiChatMessage[] }) =>
    request<AiChatResponse>('/ai/chat', {
      method: 'POST',
      body: JSON.stringify(data),
    }),
};
