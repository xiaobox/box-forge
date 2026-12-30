import type { DiscoverItem } from "../discover/types";

/** 收藏页 item ≈ DiscoverItem + favorited_at（favorite_count 已在 DiscoverItem 上）。 */
export interface FavoriteItem extends DiscoverItem {
  favorited_at: string;
}

export interface FavoriteFeedPage {
  items: FavoriteItem[];
  next_cursor: string | null;
}

export interface FavoriteMutationResult {
  favorited: boolean;
  favorite_count: number;
  collection_id: string | null;
}

export interface Collection {
  id: string;
  name: string;
  is_default: boolean;
  item_count: number;
}

export interface FavoriteRef {
  asset_id: string;
  collection_id: string;
}
