// 2026-11-28 모바일 검색 결과는 지도 높이로 열고, 이름·주소는 두 줄로 둔다
// 2026-11-06 먼저 이 여행에 있는 장소를 거르고, 새 장소 검색은 한 번 더 누른다
// 2026-10-21 이미 그 날에 있는 장소도 일정 끝에 한 번 더 넣는다
// 2026-09-01 검색 결과 카테고리 이모지
// 2026-09-01 모바일: 검색줄 압축·지도 버튼 아이콘화
// 2026-08-31 상단 장소 검색바 (지도와 분리)
// 2026-09-03 지도 위 오버레이 검색. 지도 토글 제거
// 2026-09-04 목록형(bar) / 지도형(overlay) 검색바 분기
// 2026-09-04 검색 입력 글자색이 배경에 묻히지 않도록 고정
// 2026-09-04 검색 결과 행 글자색 명시 (라이트 모드 가독성)
// 2026-09-28 검색 결과에서 일차 없이 저장만 할 수 있음
// 2026-09-04 검색 추가 시 풀이 아니라 선택 일차 일정에 바로 배정
import { useState } from 'react';
import {
  BookmarkPlus,
  ChevronDown,
  ChevronUp,
  Loader2,
  Map as MapIcon,
  Plus,
  Search,
  Star,
  X,
} from 'lucide-react';
import { placesApi } from '../utils/api';
import { useTravelStore } from '../store/useTravelStore';
import { useMapUiStore } from '../store/useMapUiStore';
import { usePlanUiStore } from '../store/usePlanUiStore';
import { categoryBadge, categoryEmoji } from '../utils/days';
import type { PlaceSearchResult } from '../types/travel';

interface PlaceSearchBarProps {
  canWrite: boolean;
  variant?: 'overlay' | 'bar';
  mapVisible?: boolean;
  onToggleMap?: () => void;
  // 모바일 지도 검색. 결과 목록이 남는 높이를 채운다
  expandResults?: boolean;
}

export default function PlaceSearchBar({
  canWrite,
  variant = 'overlay',
  mapVisible = false,
  onToggleMap,
  expandResults = false,
}: PlaceSearchBarProps) {
  const {
    mapCenter,
    setMapCenter,
    selectedMapPlace,
    setSelectedMapPlace,
    addPlaceFromSearch,
    assignToDay,
    selectedPlan,
    clearError,
  } = useTravelStore();
  const { searchResults, setSearchResults, clearSearchResults } =
    useMapUiStore();
  const activeDay = usePlanUiStore((s) => s.activeDay);
  const setActiveDay = usePlanUiStore((s) => s.setActiveDay);
  const selectAssignment = usePlanUiStore((s) => s.selectAssignment);
  const setSheetSnap = usePlanUiStore((s) => s.setSheetSnap);
  const setPoolOpen = usePlanUiStore((s) => s.setPoolOpen);

  const [query, setQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const [adding, setAdding] = useState(false);
  const [searchError, setSearchError] = useState('');
  const [resultsOpen, setResultsOpen] = useState(true);
  const [remote, setRemote] = useState(false);

  const isSearchResult = (
    place: unknown,
  ): place is PlaceSearchResult =>
    !!place && typeof place === 'object' && !('planId' in (place as object));

  const handleSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!query.trim()) return;
    setSearching(true);
    setSearchError('');
    setResultsOpen(true);
    try {
      const data = await placesApi.search(
        query.trim(),
        mapCenter.lat,
        mapCenter.lng,
      );
      setSearchResults(data);
      if (data[0]) {
        setMapCenter(data[0].lat, data[0].lng, 14);
        setSelectedMapPlace(data[0]);
        if (variant === 'bar' && !mapVisible) onToggleMap?.();
      }
    } catch (err) {
      setSearchError(
        err instanceof Error ? err.message : '검색에 실패했습니다.',
      );
    } finally {
      setSearching(false);
    }
  };

  const handleAdd = async (place: PlaceSearchResult, assignDay: boolean) => {
    if (!canWrite) return;
    setAdding(true);
    try {
      // 이미 풀에 있는 장소는 재등록하지 않고, 일차 추가는 선택한 경우만
      const existing = selectedPlan?.places.find(
        (p) => p.googlePlaceId && p.googlePlaceId === place.googlePlaceId,
      );
      let placeId = existing?.id;
      if (!placeId) {
        try {
          const created = await addPlaceFromSearch(place);
          placeId = created?.id;
        } catch (err) {
          const msg = err instanceof Error ? err.message : '';
          if (!msg.includes('이미 등록된')) throw err;
          clearError();
          await useTravelStore.getState().refreshSelectedPlan();
          placeId = useTravelStore
            .getState()
            .selectedPlan?.places.find(
              (p) => p.googlePlaceId === place.googlePlaceId,
            )?.id;
        }
      }
      if (!placeId) return;
      if (assignDay) {
        // 숙소처럼 출발·귀환이 같으면 같은 장소를 하루에 여러 번 담는다
        await assignToDay(placeId, activeDay);
        const added = useTravelStore
          .getState()
          .selectedPlan?.dayAssignments.filter(
            (a) => a.placeId === placeId && a.dayIndex === activeDay,
          )
          .sort((a, b) => b.order - a.order)[0];
        if (added) selectAssignment(added.id, { soft: true });
        setPoolOpen(false);
        setSheetSnap('half');
      }
      clearSearchResults();
      setResultsOpen(false);
    } catch {
      // store error
    } finally {
      setAdding(false);
    }
  };

  const handleClear = () => {
    setQuery('');
    setSearchError('');
    clearSearchResults();
    if (selectedMapPlace && isSearchResult(selectedMapPlace)) {
      setSelectedMapPlace(null);
    }
  };

  const hasResults =
    searchResults.length > 0 ||
    (selectedMapPlace && isSearchResult(selectedMapPlace));

  const isBar = variant === 'bar';
  const localQuery = query.trim().toLowerCase();
  const localPlaces =
    localQuery.length === 0
      ? []
      : (selectedPlan?.places ?? []).filter(
          (place) =>
            place.name.toLowerCase().includes(localQuery) ||
            (place.address ?? '').toLowerCase().includes(localQuery),
        );

  const fillList =
    expandResults &&
    !isBar &&
    ((hasResults && resultsOpen) || localPlaces.length > 0);
  const shellClass = isBar
    ? 'shrink-0 border-b border-slate-200 bg-white'
    : `bg-white/95 shadow-sm ${
        fillList
          ? 'flex h-full min-h-0 flex-col overflow-hidden rounded-2xl border border-slate-200'
          : 'w-full max-w-lg overflow-hidden rounded-xl border border-slate-200'
      }`;

  const focusSaved = (placeId: string) => {
    const place = selectedPlan?.places.find((item) => item.id === placeId);
    if (!place) return;
    setMapCenter(place.lat, place.lng, 15);
    setSelectedMapPlace(place);
    const assignment =
      selectedPlan?.dayAssignments.find(
        (row) => row.placeId === place.id && row.dayIndex === activeDay,
      ) ??
      selectedPlan?.dayAssignments.find((row) => row.placeId === place.id);
    if (!assignment) return;
    if (assignment.dayIndex !== activeDay) setActiveDay(assignment.dayIndex);
    selectAssignment(assignment.id, { soft: true });
  };

  if (!remote) {
    return (
      <div className={shellClass}>
        <form
          onSubmit={(event) => event.preventDefault()}
          className={
            isBar
              ? 'flex shrink-0 items-center gap-2 px-3 py-2 sm:px-4 sm:py-2.5'
              : 'flex shrink-0 items-center gap-2 px-2 py-2'
          }
        >
          <div className="relative min-w-0 flex-1">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="이 여행에서 찾기"
              aria-label="저장한 장소 찾기"
              className="w-full rounded-lg border border-slate-200 bg-white py-2 pl-9 pr-8 text-sm text-slate-900 outline-none placeholder:text-slate-400 focus:border-primary-500"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery('')}
                className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-0.5 text-slate-400"
                aria-label="검색 지우기"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
          <button
            type="button"
            onClick={() => setRemote(true)}
            className="shrink-0 rounded-lg border border-slate-200 px-2.5 py-2 text-xs font-medium text-slate-600 hover:bg-slate-50"
          >
            새 장소
          </button>
        </form>
        {localPlaces.length > 0 && (
          <div
            className={
              fillList
                ? 'min-h-0 flex-1 overflow-y-auto overscroll-contain border-t border-slate-100'
                : 'max-h-40 overflow-y-auto border-t border-slate-100'
            }
          >
            {localPlaces.map((place) => (
              <button
                key={place.id}
                type="button"
                onClick={() => focusSaved(place.id)}
                className={
                  fillList
                    ? 'flex w-full items-start gap-3 px-3 py-3 text-left hover:bg-slate-50'
                    : 'flex min-h-11 w-full items-center gap-2 px-3 py-1.5 text-left text-sm hover:bg-slate-50'
                }
              >
                <span
                  className={
                    fillList
                      ? 'flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-xl'
                      : ''
                  }
                >
                  {categoryEmoji(place.category)}
                </span>
                {fillList ? (
                  <span className="min-w-0 flex-1">
                    <span className="line-clamp-2 text-base font-semibold leading-5 text-slate-900">
                      {place.name}
                    </span>
                    {place.address ? (
                      <span className="mt-1 line-clamp-2 text-sm leading-5 text-slate-500">
                        {place.address}
                      </span>
                    ) : null}
                  </span>
                ) : (
                  <>
                    <span className="truncate font-medium text-slate-800">
                      {place.name}
                    </span>
                    <span className="truncate text-xs text-slate-500">
                      {place.address}
                    </span>
                  </>
                )}
              </button>
            ))}
          </div>
        )}
      </div>
    );
  }

  return (
    <div className={shellClass}>
      <form
        onSubmit={handleSearch}
        className={
          isBar
            ? 'flex shrink-0 items-center gap-2 px-3 py-2 sm:px-4 sm:py-2.5'
            : expandResults
              ? 'flex shrink-0 flex-col gap-2 px-3 py-3'
              : 'flex shrink-0 items-center gap-2 px-2 py-2'
        }
      >
        <div className={`relative min-w-0 ${expandResults ? 'w-full' : 'flex-1'}`}>
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="장소 검색"
            className={`w-full rounded-lg border border-slate-200 bg-white pl-9 text-slate-900 caret-slate-900 outline-none placeholder:text-slate-400 focus:border-primary-500 ${
              expandResults
                ? 'py-2.5 pr-10 text-base'
                : isBar
                  ? 'py-2.5 pr-3 text-sm sm:py-2'
                  : 'py-2 pr-8 text-sm'
            }`}
          />
          {!isBar && (query || hasResults) && (
            <button
              type="button"
              onClick={handleClear}
              className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-0.5 text-slate-400 hover:text-slate-600"
              aria-label="검색 지우기"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
        <div className={expandResults ? 'flex gap-2' : 'contents'}>
          <button
            type="button"
            onClick={() => {
              setRemote(false);
              handleClear();
            }}
            className={
              expandResults
                ? 'h-11 flex-1 rounded-xl border border-slate-200 text-sm font-medium text-slate-700'
                : 'shrink-0 rounded-lg border border-slate-200 px-2 py-2 text-xs font-medium text-slate-600'
            }
          >
            저장 장소
          </button>
          <button
            type="submit"
            disabled={searching}
            className={
              expandResults
                ? 'h-11 flex-1 rounded-xl bg-primary-600 text-sm font-semibold text-white hover:bg-primary-700 disabled:opacity-60'
                : 'shrink-0 rounded-lg bg-primary-600 px-3 py-2 text-sm font-medium text-white hover:bg-primary-700 disabled:opacity-60'
            }
          >
            {searching ? (
              <Loader2 className="mx-auto h-4 w-4 animate-spin" />
            ) : (
              '검색'
            )}
          </button>
        </div>
        {isBar && onToggleMap && (
          <button
            type="button"
            onClick={onToggleMap}
            className={`flex shrink-0 items-center gap-1.5 rounded-lg border px-2.5 py-2.5 text-xs font-medium transition sm:px-3 sm:py-2 ${
              mapVisible
                ? 'border-primary-200 bg-primary-50 text-primary-700'
                : 'border-slate-200 text-slate-600 hover:bg-slate-50'
            }`}
          >
            {mapVisible ? (
              <>
                <X className="h-4 w-4" />
                <span className="hidden sm:inline">지도 닫기</span>
              </>
            ) : (
              <>
                <MapIcon className="h-4 w-4" />
                <span className="hidden sm:inline">지도 보기</span>
              </>
            )}
          </button>
        )}
      </form>

      {searchError && (
        <p className="bg-red-50 px-3 py-1.5 text-xs text-red-600">{searchError}</p>
      )}

      {hasResults && (
        <div
          className={
            fillList
              ? 'flex min-h-0 flex-1 flex-col border-t border-slate-100'
              : 'border-t border-slate-100'
          }
        >
          <button
            type="button"
            onClick={() => setResultsOpen((v) => !v)}
            className={`flex w-full shrink-0 items-center justify-between px-3 text-slate-600 hover:bg-slate-50 ${
              fillList ? 'py-2.5 text-sm font-medium' : 'py-1.5 text-xs'
            }`}
          >
            <span>검색 결과 {searchResults.length}개</span>
            {resultsOpen ? (
              <ChevronUp className="h-4 w-4" />
            ) : (
              <ChevronDown className="h-4 w-4" />
            )}
          </button>
          {resultsOpen && (
            <div
              className={
                fillList
                  ? 'min-h-0 flex-1 overflow-y-auto overscroll-contain border-t border-slate-100'
                  : 'max-h-40 overflow-y-auto border-t border-slate-50'
              }
            >
              {fillList
                ? (searchResults.length > 0
                    ? searchResults
                    : selectedMapPlace && isSearchResult(selectedMapPlace)
                      ? [selectedMapPlace]
                      : []
                  ).map((result) => {
                    const selected =
                      !!selectedMapPlace &&
                      isSearchResult(selectedMapPlace) &&
                      selectedMapPlace.googlePlaceId === result.googlePlaceId;
                    return (
                      <div
                        key={result.googlePlaceId}
                        className={`border-b border-slate-100 ${
                          selected ? 'bg-primary-50/80' : 'bg-white'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={(event) => {
                            setSelectedMapPlace(result);
                            setMapCenter(result.lat, result.lng, 14);
                            const card = event.currentTarget.parentElement;
                            window.setTimeout(() => {
                              card?.scrollIntoView({ block: 'nearest' });
                            }, 0);
                          }}
                          className="flex w-full items-start gap-3 px-3 py-3 text-left"
                        >
                          {result.photoUrl ? (
                            <img
                              src={result.photoUrl}
                              alt=""
                              className="h-16 w-16 shrink-0 rounded-xl object-cover"
                            />
                          ) : (
                            <span className="flex h-16 w-16 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-2xl">
                              {categoryEmoji(result.category)}
                            </span>
                          )}
                          <span className="min-w-0 flex-1">
                            <span className="line-clamp-2 text-base font-semibold leading-5 text-slate-900">
                              {result.name}
                            </span>
                            {result.address ? (
                              <span className="mt-1 line-clamp-2 text-sm leading-5 text-slate-500">
                                {result.address}
                              </span>
                            ) : null}
                            <span className="mt-1.5 flex flex-wrap items-center gap-2 text-xs text-slate-500">
                              <span className="rounded-md bg-white px-1.5 py-0.5 font-medium text-primary-700">
                                {categoryBadge(result.category)}
                              </span>
                              {result.rating != null && (
                                <span className="flex items-center gap-0.5">
                                  <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-400" />
                                  {result.rating}
                                </span>
                              )}
                            </span>
                          </span>
                        </button>
                        {selected && canWrite && (
                          <div className="flex gap-2 px-3 pb-3">
                            <button
                              type="button"
                              disabled={adding}
                              onClick={() => handleAdd(result, false)}
                              className="flex h-11 min-w-0 flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl border border-slate-200 bg-white px-2 text-sm font-medium text-slate-700 disabled:opacity-60"
                            >
                              <BookmarkPlus className="h-4 w-4" />
                              저장만
                            </button>
                            <button
                              type="button"
                              disabled={adding}
                              onClick={() => handleAdd(result, true)}
                              className="flex h-11 min-w-0 flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl bg-primary-600 px-2 text-sm font-semibold text-white hover:bg-primary-700 disabled:opacity-60"
                            >
                              {adding ? (
                                <Loader2 className="h-4 w-4 animate-spin" />
                              ) : (
                                <Plus className="h-4 w-4" />
                              )}
                              {activeDay}일차에 추가
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })
                : (
                  <>
                    {selectedMapPlace && isSearchResult(selectedMapPlace) && (
                      <div className="flex items-start gap-3 border-b border-slate-100 bg-primary-50/40 px-3 py-2">
                        {selectedMapPlace.photoUrl && (
                          <img
                            src={selectedMapPlace.photoUrl}
                            alt=""
                            className="h-11 w-11 rounded-lg object-cover"
                          />
                        )}
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm font-medium text-slate-800">
                            {categoryEmoji(selectedMapPlace.category)}{' '}
                            {selectedMapPlace.name}
                          </p>
                          <p className="truncate text-xs text-slate-500">
                            {selectedMapPlace.address}
                          </p>
                          <div className="mt-0.5 flex items-center gap-2 text-[11px] text-slate-500">
                            <span className="rounded bg-primary-50 px-1.5 py-0.5 text-primary-700">
                              {categoryBadge(selectedMapPlace.category)}
                            </span>
                            {selectedMapPlace.rating != null && (
                              <span className="flex items-center gap-0.5">
                                <Star className="h-3 w-3 fill-amber-400 text-amber-400" />
                                {selectedMapPlace.rating}
                              </span>
                            )}
                          </div>
                        </div>
                        {canWrite && (
                          <div className="flex shrink-0 flex-col gap-1">
                            <button
                              type="button"
                              disabled={adding}
                              onClick={() => handleAdd(selectedMapPlace, false)}
                              className="flex items-center justify-center gap-1 rounded-lg border border-slate-200 px-2 py-1 text-[11px] font-medium text-slate-700 disabled:opacity-60"
                            >
                              <BookmarkPlus className="h-3.5 w-3.5" />
                              저장만
                            </button>
                            <button
                              type="button"
                              disabled={adding}
                              onClick={() => handleAdd(selectedMapPlace, true)}
                              className="flex items-center justify-center gap-1 rounded-lg bg-primary-600 px-2 py-1 text-[11px] font-medium text-white hover:bg-primary-700 disabled:opacity-60"
                            >
                              {adding ? (
                                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                              ) : (
                                <Plus className="h-3.5 w-3.5" />
                              )}
                              {activeDay}일차
                            </button>
                          </div>
                        )}
                      </div>
                    )}
                    {searchResults.map((r) => (
                      <button
                        key={r.googlePlaceId}
                        type="button"
                        onClick={() => {
                          setSelectedMapPlace(r);
                          setMapCenter(r.lat, r.lng, 14);
                          if (variant === 'bar' && !mapVisible) onToggleMap?.();
                        }}
                        className={`flex min-h-11 w-full items-center gap-2 px-3 py-1.5 text-left text-sm text-slate-800 hover:bg-slate-50 ${
                          selectedMapPlace &&
                          isSearchResult(selectedMapPlace) &&
                          selectedMapPlace.googlePlaceId === r.googlePlaceId
                            ? 'bg-primary-50'
                            : 'bg-white'
                        }`}
                      >
                        <span className="shrink-0 text-base">
                          {categoryEmoji(r.category)}
                        </span>
                        <span className="truncate font-medium text-slate-800">
                          {r.name}
                        </span>
                        <span className="truncate text-xs text-slate-600">
                          {r.address}
                        </span>
                      </button>
                    ))}
                  </>
                )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
