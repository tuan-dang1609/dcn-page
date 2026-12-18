/**
 * Shared tournament UI tokens — phong cách esports (tham khảo iesf.gg):
 * nền tím than #1B1527, khung #231C33 bo 12px, kẻ #352C4A, chữ trắng, phụ #A29DB2;
 * tab / nút đang chọn nền vàng #E6E61E chữ tối; nhãn & tiêu đề Chakra Petch in hoa.
 */

export const TOURNAMENT_PAGE_BG_CLASS = "text-white";

export const TOURNAMENT_PAGE_TITLE_CLASS =
  "font-display text-[22px] font-bold uppercase leading-tight tracking-[0.02em] text-white";

export const TOURNAMENT_PAGE_HINT_CLASS =
  "text-xs leading-relaxed text-[#A29DB2]";

export const TOURNAMENT_NAV_WRAPPER_CLASS =
  "w-full rounded-xl border border-[#352C4A] bg-[#231C33] p-1";

export const TOURNAMENT_NAV_LINK_BASE =
  "font-display flex min-h-11 flex-1 items-center justify-center rounded-lg px-2 py-2 text-center text-sm font-bold uppercase tracking-[0.04em] transition-colors";

export const TOURNAMENT_NAV_LINK_ACTIVE = "bg-[#E6E61E] text-[#1B1527]";

export const TOURNAMENT_NAV_LINK_INACTIVE =
  "bg-transparent text-white hover:bg-white/5";

export const TOURNAMENT_SUBTAB_BASE =
  "font-display min-h-11 rounded-lg border border-[#352C4A] px-4 py-2 text-sm font-bold uppercase tracking-[0.04em] transition-colors";

export const TOURNAMENT_SUBTAB_ACTIVE = "border-[#E6E61E] bg-[#E6E61E] text-[#1B1527]";

export const TOURNAMENT_SUBTAB_INACTIVE =
  "bg-[#231C33] text-white hover:bg-[#2B2340]";

export const TOURNAMENT_SUBTAB_GROUP_CLASS = "flex flex-wrap items-center gap-2";

export const TOURNAMENT_TABLE_HEADER_CLASS =
  "label-caps h-11 bg-transparent px-2 text-[11px] text-[#A29DB2] md:px-4";

/** Header row: nhãn in hoa xám, kẻ mảnh bên dưới. */
export const TOURNAMENT_TABLE_HEADER_ROW_CLASS =
  "border-b border-[#352C4A] bg-transparent hover:bg-transparent data-[state=selected]:bg-transparent";

export const TOURNAMENT_TABLE_ROW_CLASS =
  "border-b border-[#352C4A] bg-transparent text-white last:border-b-0";

export const TOURNAMENT_TABLE_ROW_INTERACTIVE_CLASS =
  "border-b border-[#352C4A] bg-transparent text-white transition-colors duration-150 last:border-b-0 hover:bg-white/[0.04]";

export const TOURNAMENT_TABLE_CELL_CLASS =
  "px-2 py-3 text-[13px] tabular-nums md:px-4 md:py-3.5 md:text-[15px]";

export const TOURNAMENT_PANEL_CLASS =
  "overflow-hidden rounded-xl border border-[#352C4A] bg-[#231C33]";

/** Mobile: fit viewport. PC: keep wide table like reference. */
export const TOURNAMENT_TABLE_MIN_CLASS = "w-full min-w-0 md:min-w-[680px]";

export const DEFAULT_USER_AVATAR_URL =
  "https://nybmykdjtkjaatepkfog.supabase.co/storage/v1/object/public/image/users/default-avatar-icon-of-social-media-user-vector.jpg";

export const TOURNAMENT_TABLE_TAG_CLASS =
  "text-sm font-bold text-white whitespace-nowrap";

export const TOURNAMENT_TEAM_TAG_BADGE_CLASS =
  "inline-block py-1 text-sm font-bold text-white";

/** Tab chọn nhánh / vòng: các ô trong một khung bo góc, ô đang chọn nền vàng. */
export const TOURNAMENT_TAB_CARD_BASE =
  "flex min-h-14 min-w-[128px] flex-col items-start justify-center gap-0.5 rounded-lg px-4 py-2 text-left transition-colors";

export const TOURNAMENT_TAB_CARD_ACTIVE = "bg-[#E6E61E] text-[#1B1527]";

export const TOURNAMENT_TAB_CARD_INACTIVE =
  "bg-transparent text-white hover:bg-white/5";

export const TOURNAMENT_TAB_CARD_LABEL =
  "text-xs leading-tight text-current opacity-70";

export const TOURNAMENT_TAB_CARD_TITLE =
  "font-display text-[15px] font-bold leading-snug text-current";

export const TOURNAMENT_TAB_ROW_CLASS =
  "flex w-fit max-w-full flex-wrap gap-1 rounded-xl border border-[#352C4A] bg-[#231C33] p-1";
/** Normalize route/DB game slug for comparisons. */
export const normalizeGameSlug = (value?: string | null) => {
  const normalized = String(value ?? "")
    .trim()
    .toLowerCase();

  if (!normalized) return "";
  if (["valo", "val", "valorant"].includes(normalized)) return "valorant";
  if (["lol", "leagueoflegends", "league_of_legends"].includes(normalized))
    return "lol";
  if (["tft", "teamfighttactics", "teamfight_tactics"].includes(normalized))
    return "tft";
  if (["wildrift", "wr"].includes(normalized)) return "wildrift";

  return normalized;
};

/** Riot ID chỉ dùng cho game thuộc hệ sinh thái Riot. */
export const isRiotGameSlug = (value?: string | null) => {
  const key = normalizeGameSlug(value);
  return ["valorant", "lol", "tft", "wildrift"].includes(key);
};

/** BXH cá nhân (stats ván) hiện chỉ hỗ trợ Arena of Valor. */
export const isAovGameSlug = (value?: string | null) => {
  const key = normalizeGameSlug(value);
  return ["aov", "arenaofvalor", "arena_of_valor", "lienquan"].includes(key);
};

export const TOURNAMENT_MEMBER_ROW_CLASS =
  "flex items-center gap-3 border-0 border-b border-[#352C4A] bg-transparent px-4 py-3 last:border-b-0";

export const TOURNAMENT_MEMBER_AVATAR_CLASS =
  "flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-full border border-[#352C4A] bg-[#2B2340] text-xs font-bold text-[#A29DB2] sm:h-12 sm:w-12";

export const TOURNAMENT_SECTION_META_CLASS = "mt-1 text-xs text-[#A29DB2]";

export const TOURNAMENT_PANEL_TITLE_CLASS =
  "label-caps border-b border-[#352C4A] px-4 py-3 text-[12px] text-white";

export const TOURNAMENT_INFO_ROW_CLASS =
  "flex items-center justify-between gap-4 border-b border-[#352C4A] px-4 py-3 last:border-b-0";

export const TOURNAMENT_INFO_LABEL_CLASS = "shrink-0 text-xs text-[#A29DB2]";

export const TOURNAMENT_INFO_VALUE_CLASS =
  "min-w-0 text-right text-sm font-semibold text-white";

export const TOURNAMENT_STAT_CARD_CLASS =
  "flex min-h-[84px] items-center gap-3 rounded-xl border border-[#352C4A] bg-[#231C33] p-3 sm:min-h-[92px] sm:gap-4 sm:p-4";

export const TOURNAMENT_STAT_ICON_CLASS =
  "flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-[#352C4A] bg-[#2B2340] sm:h-11 sm:w-11";

/** Match detail scoreboard — fixed width on large screens so teams stay grouped. */
export const MATCH_SCOREBOARD_WRAPPER_CLASS =
  "mx-auto w-full max-w-2xl px-4 md:px-6";

export const MATCH_ROSTER_PANEL_CLASS = TOURNAMENT_PANEL_CLASS;

export const MATCH_ROSTER_HEADER_CLASS =
  "flex items-center gap-2.5 border-b-2 border-[#4A4063] px-3 py-2.5";

export const MATCH_ROSTER_PLAYER_ROW_CLASS = TOURNAMENT_MEMBER_ROW_CLASS;

export const MATCH_ROSTER_AVATAR_CLASS = TOURNAMENT_MEMBER_AVATAR_CLASS;
