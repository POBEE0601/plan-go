// 2026-09-22 장소 카테고리·핀 색·한 줄 소개 저장
// 2026-09-07 일정 장소 메모 저장
// 2026-09-04 초대 멤버 일정 나가기
// 2026-08-31 Place·Day·초대 연동 Zustand 스토어
import { create } from 'zustand';
import type {
  CustomCategory,
  DayAssignment,
  MemberRole,
  Place,
  PlaceSearchResult,
  PrepItem,
  TravelPlan,
} from '../types/travel';
import { travelApi } from '../utils/api';
import { isPlanSyncPaused } from '../utils/dragLock';
import { bindCustomCategoryGetter } from '../utils/days';

interface TravelStore {
  travelPlans: TravelPlan[];
  selectedPlanId: string | null;
  selectedPlan: TravelPlan | null;
  myRole: MemberRole | null;
  isLoading: boolean;
  error: string | null;
  mapCenter: { lat: number; lng: number };
  mapZoom: number;
  selectedMapPlace: PlaceSearchResult | Place | null;

  fetchTravelPlans: () => Promise<void>;
  selectPlan: (id: string) => Promise<void>;
  addTravelPlan: (plan: {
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
  }) => Promise<void>;
  deleteTravelPlan: (id: string) => Promise<void>;
  updateTravelPlan: (
    id: string,
    data: { title: string; startDate: string; endDate: string },
  ) => Promise<void>;
  leaveTravelPlan: (id: string) => Promise<void>;
  refreshSelectedPlan: () => Promise<void>;
  syncSelectedPlan: () => Promise<void>;

  addPlaceFromSearch: (result: PlaceSearchResult) => Promise<Place | void>;
  updatePlaceMeta: (
    placeId: string,
    updates: Partial<Pick<Place, 'category' | 'pinColor' | 'memo'>>,
  ) => Promise<void>;
  addCustomCategory: (input: {
    emoji: string;
    label: string;
    pinColor: string;
  }) => Promise<CustomCategory | void>;
  removeCustomCategory: (categoryId: string) => Promise<void>;
  deletePlace: (placeId: string) => Promise<void>;
  assignToDay: (placeId: string, dayIndex: number) => Promise<void>;
  moveAssignment: (
    assignmentId: string,
    dayIndex: number,
    order?: number,
  ) => Promise<void>;
  // 일정 장소당 메모 1개만 유지 (빈 문자열이면 삭제)
  updateAssignmentMemo: (assignmentId: string, memo: string) => Promise<void>;
  updateAssignmentTime: (assignmentId: string, time: string) => Promise<void>;
  removeFromDay: (assignmentId: string) => Promise<void>;
  reorderDayAssignments: (
    dayIndex: number,
    orderedIds: string[],
  ) => Promise<void>;

  inviteByEmail: (
    email: string,
    role: 'editor' | 'viewer',
  ) => Promise<{ inviteUrl: string }>;
  createInviteLink: (
    role: 'editor' | 'viewer',
  ) => Promise<{ inviteUrl: string }>;
  updateMemberRole: (
    memberId: string,
    role: 'editor' | 'viewer',
  ) => Promise<void>;
  removeMember: (memberId: string) => Promise<void>;

  updatePrepMemo: (memo: string) => Promise<void>;
  updatePlanParty: (party: {
    adults: number;
    children: number;
    infants: number;
    pregnant: boolean;
  }) => Promise<void>;
  addPrepItem: (label: string) => Promise<PrepItem | void>;
  togglePrepItem: (itemId: string, checked: boolean) => Promise<void>;
  updatePrepItemDetail: (itemId: string, detail: string) => Promise<void>;
  deletePrepItem: (itemId: string) => Promise<void>;

  setMapCenter: (lat: number, lng: number, zoom?: number) => void;
  setSelectedMapPlace: (place: PlaceSearchResult | Place | null) => void;
  clearError: () => void;
  reset: () => void;
}

const canWriteRole = (role: MemberRole | null) =>
  role === 'owner' || role === 'editor';

let planSyncing = false;
const planRevisions = new Map<string, string>();

const detachPlanFromStore = async (
  get: () => TravelStore,
  set: (partial: Partial<TravelStore>) => void,
  id: string,
) => {
  const travelPlans = get().travelPlans.filter((p) => p.id !== id);
  set({ travelPlans });
  if (get().selectedPlanId === id) {
    if (travelPlans[0]) await get().selectPlan(travelPlans[0].id);
    else
      set({
        selectedPlanId: null,
        selectedPlan: null,
        myRole: null,
      });
  }
};

export const useTravelStore = create<TravelStore>((set, get) => ({
  travelPlans: [],
  selectedPlanId: null,
  selectedPlan: null,
  myRole: null,
  isLoading: false,
  error: null,
  mapCenter: { lat: 37.5665, lng: 126.978 },
  mapZoom: 11,
  selectedMapPlace: null,

  fetchTravelPlans: async () => {
    set({ isLoading: true, error: null });
    try {
      const travelPlans = await travelApi.getPlans();
      const { selectedPlanId } = get();
      const validSelectedId = travelPlans.some((p) => p.id === selectedPlanId)
        ? selectedPlanId
        : (travelPlans[0]?.id ?? null);

      set({ travelPlans, isLoading: false });

      if (validSelectedId) {
        await get().selectPlan(validSelectedId);
      } else {
        set({
          selectedPlanId: null,
          selectedPlan: null,
          myRole: null,
        });
      }
    } catch (err) {
      set({
        isLoading: false,
        error:
          err instanceof Error
            ? err.message
            : '여행 계획을 불러오지 못했습니다.',
      });
    }
  },

  selectPlan: async (id) => {
    set({ error: null });
    try {
      const plan = await travelApi.getPlan(id);
      if (plan.syncRevision) planRevisions.set(plan.id, plan.syncRevision);
      // 등록 장소가 있으면 첫 장소, 없으면 계획 지역으로 지도 시작
      const firstPlace = plan.places[0];
      let mapCenter = get().mapCenter;
      let mapZoom = 11;
      if (firstPlace) {
        mapCenter = { lat: firstPlace.lat, lng: firstPlace.lng };
        mapZoom = 13;
      } else if (plan.regionLat != null && plan.regionLng != null) {
        mapCenter = { lat: plan.regionLat, lng: plan.regionLng };
        mapZoom = 11;
      }
      set({
        selectedPlanId: id,
        selectedPlan: plan,
        myRole: (plan.myRole as MemberRole) ?? null,
        mapCenter,
        mapZoom,
        selectedMapPlace: null,
      });
    } catch (err) {
      set({
        error:
          err instanceof Error
            ? err.message
            : '여행 계획을 불러오지 못했습니다.',
      });
    }
  },

  addTravelPlan: async (plan) => {
    set({ error: null });
    try {
      const newPlan = await travelApi.createPlan(plan);
      set((state) => ({
        travelPlans: [newPlan, ...state.travelPlans],
      }));
      await get().selectPlan(newPlan.id);
    } catch (err) {
      set({
        error:
          err instanceof Error
            ? err.message
            : '여행 계획 추가에 실패했습니다.',
      });
      throw err;
    }
  },

  updateTravelPlan: async (id, data) => {
    set({ error: null });
    try {
      const updated = await travelApi.updatePlan(id, data);
      set((state) => ({
        travelPlans: state.travelPlans.map((plan) =>
          plan.id === id ? updated : plan,
        ),
        selectedPlan:
          state.selectedPlan?.id === id ? updated : state.selectedPlan,
        error: null,
      }));
    } catch (err) {
      set({
        error:
          err instanceof Error
            ? err.message
            : '여행 계획을 수정하지 못했습니다.',
      });
      throw err;
    }
  },

  deleteTravelPlan: async (id) => {
    set({ error: null });
    try {
      await travelApi.deletePlan(id);
      await detachPlanFromStore(get, set, id);
    } catch (err) {
      set({
        error:
          err instanceof Error
            ? err.message
            : '여행 계획 삭제에 실패했습니다.',
      });
      throw err;
    }
  },

  leaveTravelPlan: async (id) => {
    set({ error: null });
    try {
      await travelApi.leavePlan(id);
      await detachPlanFromStore(get, set, id);
    } catch (err) {
      set({
        error:
          err instanceof Error
            ? err.message
            : '여행에서 나가기에 실패했습니다.',
      });
      throw err;
    }
  },

  refreshSelectedPlan: async () => {
    const id = get().selectedPlanId;
    if (id) await get().selectPlan(id);
  },

  // 다른 멤버가 넣은 장소·일정만 반영한다. 지도 위치는 건드리지 않는다
  syncSelectedPlan: async () => {
    const id = get().selectedPlanId;
    const planNow = get().selectedPlan;
    if (!id || !planNow || planNow.id !== id || planSyncing) return;
    if (isPlanSyncPaused()) return;
    const shared =
      planNow.members.filter((member) => member.status === 'accepted').length >=
        2 || planNow.members.some((member) => member.status === 'pending');
    if (!shared) return;
    planSyncing = true;
    try {
      const { revision } = await travelApi.getPlanRevision(id);
      if (get().selectedPlanId !== id) return;
      if (planRevisions.get(id) === revision) return;
      const plan = await travelApi.getPlan(id, { sync: true });
      if (get().selectedPlanId !== id) return;
      planRevisions.set(id, plan.syncRevision || revision);
      set({
        selectedPlan: plan,
        myRole: (plan.myRole as MemberRole) ?? get().myRole,
        travelPlans: get().travelPlans.map((item) =>
          item.id === plan.id ? { ...item, ...plan } : item,
        ),
      });
    } catch {
      // 잠시 끊겨도 지금 화면은 유지한다
    } finally {
      planSyncing = false;
    }
  },

  // 2026-09-04 검색 추가 후 일차 배정을 위해 생성된 Place 반환
  addPlaceFromSearch: async (result) => {
    const plan = get().selectedPlan;
    if (!plan || !canWriteRole(get().myRole)) {
      set({ error: '장소를 추가할 권한이 없습니다.' });
      return;
    }
    try {
      const place = await travelApi.addPlace(plan.id, {
        googlePlaceId: result.googlePlaceId,
        name: result.name,
        address: result.address,
        lat: result.lat,
        lng: result.lng,
        category: result.category,
        rating: result.rating,
        photoReference: result.photoReference,
        types: result.types,
      });
      set((state) => ({
        selectedPlan: state.selectedPlan
          ? {
              ...state.selectedPlan,
              places: [...state.selectedPlan.places, place],
            }
          : null,
        mapCenter: { lat: place.lat, lng: place.lng },
        mapZoom: 13,
        selectedMapPlace: place,
        travelPlans: state.travelPlans.map((p) =>
          p.id === plan.id
            ? { ...p, places: [...(p.places ?? []), place] }
            : p,
        ),
      }));
      return place;
    } catch (err) {
      set({
        error:
          err instanceof Error ? err.message : '장소 등록에 실패했습니다.',
      });
      throw err;
    }
  },

  updatePlaceMeta: async (placeId, updates) => {
    const plan = get().selectedPlan;
    if (!plan || !canWriteRole(get().myRole)) return;
    try {
      const place = await travelApi.updatePlace(plan.id, placeId, updates);
      set((state) => ({
        selectedPlan: state.selectedPlan
          ? {
              ...state.selectedPlan,
              places: state.selectedPlan.places.map((p) =>
                p.id === placeId ? { ...p, ...place } : p,
              ),
            }
          : null,
      }));
    } catch (err) {
      set({
        error:
          err instanceof Error ? err.message : '장소 정보를 저장하지 못했습니다.',
      });
    }
  },

  addCustomCategory: async (input) => {
    const plan = get().selectedPlan;
    if (!plan || !canWriteRole(get().myRole)) return;
    try {
      const created = await travelApi.addCustomCategory(plan.id, input);
      set((state) => ({
        selectedPlan: state.selectedPlan
          ? {
              ...state.selectedPlan,
              customCategories: [
                ...(state.selectedPlan.customCategories ?? []),
                created,
              ],
            }
          : null,
      }));
      return created;
    } catch (err) {
      set({
        error:
          err instanceof Error
            ? err.message
            : '커스텀 카테고리를 추가하지 못했습니다.',
      });
    }
  },

  removeCustomCategory: async (categoryId) => {
    const plan = get().selectedPlan;
    if (!plan || !canWriteRole(get().myRole)) return;
    try {
      const next = await travelApi.removeCustomCategory(plan.id, categoryId);
      set((state) => ({
        selectedPlan: next,
        travelPlans: state.travelPlans.map((p) =>
          p.id === next.id ? { ...p, ...next } : p,
        ),
      }));
    } catch (err) {
      set({
        error:
          err instanceof Error
            ? err.message
            : '커스텀 카테고리를 삭제하지 못했습니다.',
      });
    }
  },

  deletePlace: async (placeId) => {
    const plan = get().selectedPlan;
    if (!plan || !canWriteRole(get().myRole)) return;
    try {
      await travelApi.deletePlace(plan.id, placeId);
      set((state) => ({
        selectedPlan: state.selectedPlan
          ? {
              ...state.selectedPlan,
              places: state.selectedPlan.places.filter((p) => p.id !== placeId),
              dayAssignments: state.selectedPlan.dayAssignments.filter(
                (d) => d.placeId !== placeId,
              ),
            }
          : null,
      }));
    } catch (err) {
      set({
        error:
          err instanceof Error ? err.message : '장소 삭제에 실패했습니다.',
      });
    }
  },

  assignToDay: async (placeId, dayIndex) => {
    const plan = get().selectedPlan;
    if (!plan || !canWriteRole(get().myRole)) return;
    try {
      const assignment = await travelApi.assignDay(plan.id, {
        placeId,
        dayIndex,
      });
      set((state) => ({
        selectedPlan: state.selectedPlan
          ? {
              ...state.selectedPlan,
              dayAssignments: [
                ...state.selectedPlan.dayAssignments,
                assignment,
              ],
            }
          : null,
      }));
    } catch (err) {
      set({
        error:
          err instanceof Error ? err.message : 'Day 배정에 실패했습니다.',
      });
    }
  },

  moveAssignment: async (assignmentId, dayIndex, order) => {
    const plan = get().selectedPlan;
    if (!plan || !canWriteRole(get().myRole)) return;
    try {
      const updated = await travelApi.updateAssignment(plan.id, assignmentId, {
        dayIndex,
        order,
      });
      set((state) => ({
        selectedPlan: state.selectedPlan
          ? {
              ...state.selectedPlan,
              dayAssignments: state.selectedPlan.dayAssignments.map((d) =>
                d.id === assignmentId ? updated : d,
              ),
            }
          : null,
      }));
      await get().refreshSelectedPlan();
    } catch (err) {
      set({
        error:
          err instanceof Error ? err.message : '일정 이동에 실패했습니다.',
      });
    }
  },

  updateAssignmentTime: async (assignmentId, time) => {
    const plan = get().selectedPlan;
    if (!plan || !canWriteRole(get().myRole)) return;
    try {
      const nextTime = time.trim().slice(0, 8);
      const updated = await travelApi.updateAssignment(plan.id, assignmentId, {
        time: nextTime,
      });
      set((state) => ({
        selectedPlan: state.selectedPlan
          ? {
              ...state.selectedPlan,
              dayAssignments: state.selectedPlan.dayAssignments.map((d) =>
                d.id === assignmentId ? updated : d,
              ),
            }
          : null,
        error: null,
      }));
    } catch (err) {
      set({
        error:
          err instanceof Error ? err.message : '시간을 저장하지 못했습니다.',
      });
    }
  },

  updateAssignmentMemo: async (assignmentId, memo) => {
    const plan = get().selectedPlan;
    if (!plan || !canWriteRole(get().myRole)) return;
    try {
      const nextMemo = memo.slice(0, 2000);
      const updated = await travelApi.updateAssignment(plan.id, assignmentId, {
        memo: nextMemo,
      });
      set((state) => ({
        selectedPlan: state.selectedPlan
          ? {
              ...state.selectedPlan,
              dayAssignments: state.selectedPlan.dayAssignments.map((d) =>
                d.id === assignmentId ? updated : d,
              ),
            }
          : null,
        error: null,
      }));
    } catch (err) {
      set({
        error:
          err instanceof Error ? err.message : '메모 저장에 실패했습니다.',
      });
      throw err;
    }
  },

  removeFromDay: async (assignmentId) => {
    const plan = get().selectedPlan;
    if (!plan || !canWriteRole(get().myRole)) return;
    try {
      await travelApi.removeAssignment(plan.id, assignmentId);
      set((state) => ({
        selectedPlan: state.selectedPlan
          ? {
              ...state.selectedPlan,
              dayAssignments: state.selectedPlan.dayAssignments.filter(
                (d) => d.id !== assignmentId,
              ),
            }
          : null,
      }));
    } catch (err) {
      set({
        error:
          err instanceof Error ? err.message : '일정 제거에 실패했습니다.',
      });
    }
  },

  reorderDayAssignments: async (dayIndex, orderedIds) => {
    const plan = get().selectedPlan;
    if (!plan || !canWriteRole(get().myRole)) return;

    // 낙관적 업데이트
    set((state) => {
      if (!state.selectedPlan) return state;
      const others = state.selectedPlan.dayAssignments.filter(
        (d) => d.dayIndex !== dayIndex,
      );
      const reordered: DayAssignment[] = orderedIds.map((id, order) => {
        const existing = state.selectedPlan!.dayAssignments.find(
          (d) => d.id === id,
        )!;
        return { ...existing, dayIndex, order };
      });
      return {
        selectedPlan: {
          ...state.selectedPlan,
          dayAssignments: [...others, ...reordered],
        },
      };
    });

    try {
      await travelApi.reorderDay(plan.id, dayIndex, orderedIds);
    } catch (err) {
      await get().refreshSelectedPlan();
      set({
        error:
          err instanceof Error ? err.message : '순서 변경에 실패했습니다.',
      });
    }
  },

  inviteByEmail: async (email, role) => {
    const plan = get().selectedPlan;
    if (!plan || get().myRole !== 'owner') {
      throw new Error('초대는 소유자만 가능합니다.');
    }
    const result = await travelApi.inviteEmail(plan.id, { email, role });
    await get().refreshSelectedPlan();
    return { inviteUrl: result.inviteUrl };
  },

  createInviteLink: async (role) => {
    const plan = get().selectedPlan;
    if (!plan || get().myRole !== 'owner') {
      throw new Error('초대는 소유자만 가능합니다.');
    }
    const result = await travelApi.inviteLink(plan.id, role);
    await get().refreshSelectedPlan();
    return { inviteUrl: result.inviteUrl };
  },

  updateMemberRole: async (memberId, role) => {
    const plan = get().selectedPlan;
    if (!plan) return;
    await travelApi.updateMemberRole(plan.id, memberId, role);
    await get().refreshSelectedPlan();
  },

  removeMember: async (memberId) => {
    const plan = get().selectedPlan;
    if (!plan) return;
    await travelApi.removeMember(plan.id, memberId);
    await get().refreshSelectedPlan();
  },

  // 2026-09-04 여행 준비 메모·체크리스트
  updatePrepMemo: async (memo) => {
    const plan = get().selectedPlan;
    if (!plan || !canWriteRole(get().myRole)) return;
    const saved = await travelApi.updatePrepMemo(plan.id, memo);
    const patch = { prepMemo: saved.memo };
    set((state) => ({
      selectedPlan: state.selectedPlan
        ? { ...state.selectedPlan, ...patch }
        : null,
      travelPlans: state.travelPlans.map((p) =>
        p.id === plan.id ? { ...p, ...patch } : p,
      ),
    }));
  },

  updatePlanParty: async (party) => {
    const plan = get().selectedPlan;
    if (!plan || !canWriteRole(get().myRole)) return;
    const saved = await travelApi.updateParty(plan.id, party);
    set((state) => ({
      selectedPlan: state.selectedPlan
        ? { ...saved, myRole: state.selectedPlan.myRole }
        : saved,
      travelPlans: state.travelPlans.map((p) =>
        p.id === saved.id ? { ...p, ...saved, myRole: p.myRole } : p,
      ),
    }));
  },

  addPrepItem: async (label) => {
    const plan = get().selectedPlan;
    if (!plan || !canWriteRole(get().myRole)) return;
    try {
      const item = await travelApi.addPrepItem(plan.id, label);
      set((state) => ({
        selectedPlan: state.selectedPlan
          ? {
              ...state.selectedPlan,
              prepItems: [...(state.selectedPlan.prepItems ?? []), item],
            }
          : null,
      }));
      return item;
    } catch (err) {
      set({
        error:
          err instanceof Error ? err.message : '항목 추가에 실패했습니다.',
      });
    }
  },

  togglePrepItem: async (itemId, checked) => {
    const plan = get().selectedPlan;
    if (!plan || !canWriteRole(get().myRole)) return;
    const prev = plan.prepItems ?? [];
    set((state) => ({
      selectedPlan: state.selectedPlan
        ? {
            ...state.selectedPlan,
            prepItems: (state.selectedPlan.prepItems ?? []).map((p) =>
              p.id === itemId ? { ...p, checked } : p,
            ),
          }
        : null,
    }));
    try {
      const updated = await travelApi.updatePrepItem(plan.id, itemId, {
        checked,
      });
      set((state) => ({
        selectedPlan: state.selectedPlan
          ? {
              ...state.selectedPlan,
              prepItems: (state.selectedPlan.prepItems ?? []).map((p) =>
                p.id === updated.id ? updated : p,
              ),
            }
          : null,
      }));
    } catch (err) {
      set((state) => ({
        selectedPlan: state.selectedPlan
          ? { ...state.selectedPlan, prepItems: prev }
          : null,
        error:
          err instanceof Error ? err.message : '체크리스트 수정에 실패했습니다.',
      }));
    }
  },

  updatePrepItemDetail: async (itemId, detail) => {
    const plan = get().selectedPlan;
    if (!plan || !canWriteRole(get().myRole)) return;
    const updated = await travelApi.updatePrepItem(plan.id, itemId, { detail });
    set((state) => ({
      selectedPlan: state.selectedPlan
        ? {
            ...state.selectedPlan,
            prepItems: (state.selectedPlan.prepItems ?? []).map((p) =>
              p.id === updated.id ? updated : p,
            ),
          }
        : null,
    }));
  },

  deletePrepItem: async (itemId) => {
    const plan = get().selectedPlan;
    if (!plan || !canWriteRole(get().myRole)) return;
    await travelApi.deletePrepItem(plan.id, itemId);
    set((state) => ({
      selectedPlan: state.selectedPlan
        ? {
            ...state.selectedPlan,
            prepItems: (state.selectedPlan.prepItems ?? []).filter(
              (p) => p.id !== itemId,
            ),
          }
        : null,
    }));
  },

  setMapCenter: (lat, lng, zoom) =>
    set({
      mapCenter: { lat, lng },
      ...(zoom != null ? { mapZoom: zoom } : {}),
    }),
  setSelectedMapPlace: (place) => set({ selectedMapPlace: place }),
  clearError: () => set({ error: null }),
  reset: () =>
    set({
      travelPlans: [],
      selectedPlanId: null,
      selectedPlan: null,
      myRole: null,
      isLoading: false,
      error: null,
      selectedMapPlace: null,
      mapZoom: 11,
    }),
}));

bindCustomCategoryGetter(
  () => useTravelStore.getState().selectedPlan?.customCategories ?? [],
);
