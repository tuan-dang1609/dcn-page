/**
 * Ngày đánh của từng ván TFT, lấy từ Lịch trình (milestones) của giải.
 * Mốc vòng loại có tiêu đề "Vòng loại …" / "Vòng điểm …", mốc chung kết có "Chung kết …";
 * số ván đọc từ tiêu đề hoặc mô tả: "ván 1 và 2", "Ván 5–8", "ván 3".
 */
export type TftMilestone = {
  title?: string;
  context?: string;
  milestone_time?: string;
};

export type TftStageKind = "swiss" | "grand_final";

const STAGE_TITLE: Record<TftStageKind, RegExp> = {
  swiss: /vòng loại|vòng điểm|vòng bảng|swiss/i,
  grand_final: /chung kết/i,
};
const GAME_RANGE = /ván\s*(\d+)\s*(?:và|đến|tới|–|—|-)\s*(\d+)/i;
const GAME_SINGLE = /ván\s*(\d+)/i;
const MAX_GAMES_PER_MILESTONE = 20;

/** Map số ván → thời điểm (ISO) của mốc lịch trình chứa ván đó. */
export const buildGameDates = (
  milestones: TftMilestone[] | null | undefined,
  kind: TftStageKind,
) => {
  const dates = new Map<number, string>();
  for (const milestone of milestones ?? []) {
    if (!milestone.milestone_time) continue;
    if (!STAGE_TITLE[kind].test(milestone.title ?? "")) continue;
    const text = `${milestone.title ?? ""} ${milestone.context ?? ""}`;
    const range = text.match(GAME_RANGE);
    const single = range ? null : text.match(GAME_SINGLE);
    if (!range && !single) continue;
    const from = Number(range ? range[1] : single![1]);
    const to = Math.min(
      Number(range ? range[2] : single![1]),
      from + MAX_GAMES_PER_MILESTONE,
    );
    for (let game = from; game <= to; game += 1) {
      if (!dates.has(game)) dates.set(game, milestone.milestone_time);
    }
  }
  return dates;
};

const dayMonth = new Intl.DateTimeFormat("vi-VN", {
  day: "numeric",
  month: "numeric",
  timeZone: "Asia/Ho_Chi_Minh",
});
const fullDateTime = new Intl.DateTimeFormat("vi-VN", {
  weekday: "long",
  day: "numeric",
  month: "numeric",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
  timeZone: "Asia/Ho_Chi_Minh",
});

/** "16/1" cho tiêu đề cột; "Thứ Bảy, 16/1/2027 · 20:40" cho tooltip. */
export const formatGameDate = (iso?: string) => {
  const date = iso ? new Date(iso) : null;
  if (!date || Number.isNaN(date.getTime())) return null;
  const parts = fullDateTime.formatToParts(date);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  return {
    short: dayMonth.format(date),
    full: `${get("weekday")}, ${get("day")}/${get("month")}/${get("year")} · ${get("hour")}:${get("minute")}`,
  };
};
