/**
 * Strategy + Blink AI: shapes returned by blink-server (`GET /merchant/strategy`,
 * `/merchant/strategy/chat`) and pure helpers. No server-only imports, so the
 * client components and the unit tests can use it.
 */

export type StrategyActionKind =
  | "photos"
  | "restock"
  | "reviews"
  | "pricing"
  | "catalog"
  | "bundle"
  | "hours"
  | "goal";

export interface StrategyAction {
  id: string;
  kind: StrategyActionKind;
  priority: "high" | "medium" | "low";
  title: string;
  detail: string;
  impact: string;
  count?: number;
  product_ids?: string[];
}

export interface PricingSuggestion {
  product_id: string;
  title: string;
  image: string;
  current_price: number;
  suggested_price: number;
  market_price: number;
  reason: string;
  impact: string;
}

export type PromotionKind = "bundle_discount" | "buy_x_get_y" | "free_delivery" | "happy_hour";

export interface PromotionSuggestion {
  id: string;
  kind: PromotionKind;
  title: string;
  detail: string;
  impact: string;
  pack: {
    name: string;
    items: { product_id: string; quantity: number }[];
    discount_enabled: boolean;
    discount_percent: number;
    free_delivery: boolean;
  } | null;
}

export type BenchmarkKey =
  | "rating"
  | "repeat_customers"
  | "avg_order_value"
  | "orders_per_day"
  | "catalog_size"
  | "acceptance_rate";

export interface BenchmarkMetric {
  key: BenchmarkKey;
  you: number;
  area: number;
  better: boolean;
}

export interface MissedDemandItem {
  library_product_id: string;
  title: string;
  image: string;
  category: string;
  stores_stocking: number;
  reason: "popular_nearby" | "out_of_stock";
  product_id: string | null;
}

export interface WeeklyGoal {
  goal: number;
  current: number;
  days: { label: string; revenue: number; is_today: boolean }[];
  past_weeks: { label: string; revenue: number; goal: number; hit: boolean }[];
}

export interface StoreReview {
  order_id: string;
  customer_name: string;
  rating: number;
  review: string | null;
  reply: string | null;
  created_at: string;
}

export interface Suggestion {
  id: string;
  store_id: string | null;
  source: "chat" | "system";
  kind: string;
  title: string;
  body: string;
  data: Record<string, unknown>;
  status: "new" | "applied" | "dismissed";
  created_at: string;
}

export interface StrategyData {
  store_id: string;
  summary: { open_actions: number; potential_gain: number };
  action_plan: StrategyAction[];
  pricing: PricingSuggestion[];
  promotions: PromotionSuggestion[];
  benchmark: { rank_percent: number; compared_stores: number; metrics: BenchmarkMetric[] };
  missed_demand: MissedDemandItem[];
  weekly_goal: WeeklyGoal;
  reputation: {
    rating: number;
    review_count: number;
    distribution: { stars: number; count: number }[];
    needs_reply: number;
    reviews: StoreReview[];
  };
  suggestions: Suggestion[];
}

export interface AiMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  suggestion: Suggestion | null;
  created_at: string;
}

/** The POS screen that fixes an action-plan item. `goal` and `reviews` stay on the page. */
export function actionTarget(kind: StrategyActionKind): { href: string } | { anchor: string } {
  switch (kind) {
    case "photos":
    case "restock":
    case "pricing":
    case "catalog":
      return { href: "/inventory" };
    case "bundle":
      return { href: "/packs" };
    case "hours":
      return { href: "/store" };
    case "reviews":
      return { anchor: "strategy-reputation" };
    case "goal":
      return { anchor: "strategy-goal" };
    default:
      return { href: "/inventory" };
  }
}

/** Days left in the week after today (the server returns the whole week). */
export function daysLeft(days: { is_today: boolean }[]): number {
  const i = days.findIndex((d) => d.is_today);
  return i < 0 ? 0 : days.length - 1 - i;
}

/** Goal progress in 0..100 (capped); 0 when no goal is set. */
export function goalPercent(goal: number, current: number): number {
  if (!(goal > 0)) return 0;
  return Math.min(100, Math.max(0, Math.round((current / goal) * 100)));
}

/** Revenue still needed per remaining day (today included). */
export function neededPerDay(goal: number, current: number, left: number): number {
  const remaining = Math.max(0, goal - current);
  return Math.ceil(remaining / Math.max(1, left + 1));
}

/** Parses the weekly-goal input; null when it is not a whole non-negative amount. */
export function parseGoalInput(raw: string): number | null {
  const cleaned = raw.replace(/[\s,]/g, "");
  if (!/^\d+(\.\d+)?$/.test(cleaned)) return null;
  const n = Math.round(Number(cleaned));
  return Number.isFinite(n) && n >= 0 && n <= 1_000_000_000 ? n : null;
}

/** Formats a benchmark value with its unit; `money` formats currency. */
export function metricValue(
  key: BenchmarkKey,
  v: number,
  money: (n: number) => string
): string {
  switch (key) {
    case "rating":
      return `${v.toFixed(1)} ★`;
    case "repeat_customers":
    case "acceptance_rate":
      return `${Math.round(v)}%`;
    case "avg_order_value":
      return money(Math.round(v));
    case "orders_per_day":
      return `${Math.round(v * 10) / 10}`;
    default:
      return `${Math.round(v)}`;
  }
}

/** Percentage of `you` relative to the larger of the pair, for the comparison bars. */
export function benchmarkBars(m: Pick<BenchmarkMetric, "you" | "area">): { you: number; area: number } {
  const max = Math.max(m.you, m.area, 0);
  if (max <= 0) return { you: 0, area: 0 };
  return { you: Math.round((Math.max(0, m.you) / max) * 100), area: Math.round((Math.max(0, m.area) / max) * 100) };
}

/** Merges a POST response (the new user+assistant rows) into the history, de-duplicated by id. */
export function mergeMessages(history: AiMessage[], incoming: AiMessage[]): AiMessage[] {
  const seen = new Set(history.map((m) => m.id));
  const added = incoming.filter((m) => !seen.has(m.id));
  return [...history, ...added].sort((a, b) => a.created_at.localeCompare(b.created_at));
}

/** Strips any leftover `<<SUGGESTION>>…<<END>>` block from a message (the server normally removes it). */
export function stripSuggestionBlock(text: string): string {
  return text.replace(/<<SUGGESTION>>[\s\S]*?<<END>>/g, "").trim();
}
