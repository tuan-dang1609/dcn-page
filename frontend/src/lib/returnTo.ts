/**
 * Quay lại trang cũ sau khi đăng nhập / đăng ký: đường dẫn được mang theo qua `?returnTo=`.
 */

const AUTH_PAGES = ["/login", "/register"];

/** Chỉ nhận đường dẫn nội bộ ("/..."), chặn "//site-khac" hay "https://..." (open redirect). */
export const safeReturnTo = (raw: string | null | undefined, fallback = "/"): string => {
  if (!raw || !raw.startsWith("/") || raw.startsWith("//") || raw.startsWith("/\\")) return fallback;
  const path = raw.split(/[?#]/)[0];
  if (AUTH_PAGES.includes(path)) return fallback;
  return raw;
};

/** Tạo link tới trang đăng nhập / đăng ký kèm trang cần quay lại. */
export const authHref = (
  page: "/login" | "/register",
  returnTo?: string | null,
  extra?: Record<string, string>,
): string => {
  const params = new URLSearchParams(extra);
  const target = safeReturnTo(returnTo, "");
  if (target) params.set("returnTo", target);
  const query = params.toString();
  return query ? `${page}?${query}` : page;
};
