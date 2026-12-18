/** Định dạng dùng chung cho trang giải đấu (tổng quan, đầu trang con). */

const VN_TZ = "Asia/Ho_Chi_Minh";

const toDate = (value?: string | null) => {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
};

/** [ngày, tháng, năm] theo giờ VN. */
const dayMonthYear = (date: Date) => {
  const parts = new Intl.DateTimeFormat("vi-VN", {
    day: "numeric",
    month: "numeric",
    year: "numeric",
    timeZone: VN_TZ,
  }).formatToParts(date);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  return [get("day"), get("month"), get("year")] as const;
};

/**
 * "9–12/10/2026" nếu cùng tháng, "28/9 – 3/10/2026" nếu cùng năm,
 * ngược lại "28/12/2026 – 3/1/2027".
 */
export const formatDateRange = (start?: string | null, end?: string | null) => {
  const s = toDate(start);
  const e = toDate(end);
  if (!s && !e) return "—";
  if (!s || !e) return dayMonthYear((s ?? e)!).join("/");

  const [sd, sm, sy] = dayMonthYear(s);
  const [ed, em, ey] = dayMonthYear(e);
  if (sy !== ey) return `${sd}/${sm}/${sy} – ${ed}/${em}/${ey}`;
  if (sm === em) return sd === ed ? `${sd}/${sm}/${sy}` : `${sd}–${ed}/${em}/${ey}`;
  return `${sd}/${sm} – ${ed}/${em}/${ey}`;
};

/** "16/1/2027 20:40" — gọn, không có thứ (hàng thông số đầu trang). */
export const formatCompactDateTime = (value?: string | null) => {
  const date = toDate(value);
  if (!date) return "—";
  const parts = new Intl.DateTimeFormat("vi-VN", {
    day: "numeric",
    month: "numeric",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
    timeZone: VN_TZ,
  }).formatToParts(date);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  return `${get("day")}/${get("month")}/${get("year")} ${get("hour")}:${get("minute")}`;
};

/** "T5, 9/10/2026 · 18:00" */
export const formatShortDateTime = (value?: string | null) => {
  const date = toDate(value);
  if (!date) return "—";

  const parts = new Intl.DateTimeFormat("vi-VN", {
    weekday: "short",
    day: "numeric",
    month: "numeric",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
    timeZone: VN_TZ,
  }).formatToParts(date);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";

  return `${get("weekday")}, ${get("day")}/${get("month")}/${get("year")} · ${get("hour")}:${get("minute")}`;
};

const parseVndAmounts = (text: string) => {
  let total = 0;
  for (const match of text.matchAll(/(\d[\d.,\s]*)\s*VND/gi)) {
    const amount = Number(match[1].replace(/[^\d]/g, ""));
    if (Number.isFinite(amount) && amount > 0) total += amount;
  }
  return total;
};

/** Cộng các khoản "... VND" trong danh sách giải thưởng. */
export const formatTotalPrize = (prizes?: Array<{ prize?: string }>) => {
  if (!prizes?.length) return "—";

  const total = prizes.reduce(
    (sum, item) => sum + parseVndAmounts(String(item?.prize ?? "")),
    0,
  );

  return total > 0 ? `${total.toLocaleString("vi-VN")} đ` : "—";
};

export const isIndividualTournament = (mode?: string | null) =>
  String(mode ?? "org").toLowerCase() === "individual";
