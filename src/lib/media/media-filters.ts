import type { MediaLifecycleState } from '../api';

/** The real `GET /admin/media` filter set (work unit 11F-6). */
export interface MediaFiltersState {
  search: string;
  status: MediaLifecycleState | '';
  tier: 'free' | 'premium' | '';
  category: string;
  seriesId: string;
}

export const EMPTY_MEDIA_FILTERS: MediaFiltersState = {
  search: '',
  status: '',
  tier: '',
  category: '',
  seriesId: '',
};
