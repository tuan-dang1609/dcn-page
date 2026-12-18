import { Link, NavLink, useLocation } from "react-router-dom";
import { authHref } from "@/lib/returnTo";
import { useAuth } from "@/contexts/AuthContext";
import { PAGE_FRAME_CLASS } from "@/components/TournamentMasthead";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";

const DEFAULT_SERIES_SLUG = "dcn_series";
/** Linh vật khoai tây — cùng ảnh với favicon. */
const LOGO_URL = "https://dongchuyennghiep.vercel.app/image/waiting.png";

type SiteHeaderProps = {
  /**
   * Trang của một giải: truyền slug series chứa giải.
   * - string: mục "Giải đấu" trỏ về series đó.
   * - null: giải lẻ (không thuộc series) → ẩn mục "Giải đấu".
   * - bỏ trống (trang khác): mặc định trỏ về DCN Series.
   */
  seriesSlug?: string | null;
};

const NAV_LINK =
  "font-display flex min-h-11 items-center text-[15px] font-bold uppercase tracking-[0.04em] no-underline transition-colors";

/**
 * Thanh trên cùng dùng chung toàn web (phong cách iesf.gg):
 * chữ DCN bên trái, mục in hoa ngăn bằng gạch chéo vàng, nút tài khoản bên phải.
 */
const SiteHeader = ({ seriesSlug }: SiteHeaderProps = {}) => {
  const { user, logout } = useAuth();
  const location = useLocation();
  const here = `${location.pathname}${location.search}`;
  const tournamentsSlug = seriesSlug === undefined ? DEFAULT_SERIES_SLUG : seriesSlug;
  const links = [
    ...(tournamentsSlug ? [{ to: `/series/${tournamentsSlug}`, label: "Giải đấu" }] : []),
  ];

  return (
    <header className="border-b border-[#352C4A] bg-[#1B1527]/85 backdrop-blur">
      <div className={`${PAGE_FRAME_CLASS} flex min-h-[72px] items-center gap-6 md:gap-10`}>
        <Link
          to="/series/dcn_series"
          className="font-display flex shrink-0 items-center gap-2 text-[26px] font-bold italic leading-none tracking-[-0.02em] text-white no-underline hover:text-white"
          aria-label="DCN — trang giải đấu"
        >
          <img src={LOGO_URL} alt="" className="h-11 w-11 object-contain" />
          <span>
            DCN<span className="text-[#E6E61E]">.</span>
          </span>
        </Link>

        <nav aria-label="Mục chính" className="hidden items-center gap-4 md:flex">
          {links.map((link, index) => (
            <span key={link.to} className="flex items-center gap-4">
              {index > 0 ? <span className="slash-sep" aria-hidden /> : null}
              <NavLink
                to={link.to}
                className={({ isActive }) =>
                  `${NAV_LINK} ${isActive ? "text-[#E6E61E]" : "text-white hover:text-[#E6E61E]"}`
                }
              >
                {link.label}
              </NavLink>
            </span>
          ))}
        </nav>

        <div className="ml-auto flex items-center gap-2 md:gap-3">
          {user ? (
            <>
              <Link
                to="/profile"
                title="Hồ sơ cá nhân"
                className="flex h-11 items-center gap-2 rounded-lg border border-[#352C4A] bg-[#231C33] pl-1 pr-3 no-underline transition-colors hover:border-[#E6E61E]"
              >
                <Avatar className="h-9 w-9 rounded-md">
                  <AvatarImage src={user.profile_picture ?? undefined} alt="" className="object-cover" />
                  <AvatarFallback className="rounded-md bg-[#2B2340] text-xs font-bold">
                    {(user.nickname || "U")[0]}
                  </AvatarFallback>
                </Avatar>
                <span className="max-w-28 truncate text-sm font-semibold text-white sm:max-w-40">
                  {user.nickname}
                </span>
              </Link>
              <button
                type="button"
                onClick={logout}
                className="font-display hidden h-11 items-center rounded-lg border border-[#E6E61E]/60 px-4 text-sm font-bold uppercase tracking-[0.04em] text-[#E6E61E] transition-colors hover:bg-[#E6E61E]/10 sm:flex"
              >
                Đăng xuất
              </button>
            </>
          ) : (
            <>
              <Link
                to={authHref("/login", here)}
                className="font-display flex h-11 items-center rounded-lg border border-[#E6E61E]/60 px-4 text-sm font-bold uppercase tracking-[0.04em] text-[#E6E61E] no-underline transition-colors hover:bg-[#E6E61E]/10 hover:text-[#E6E61E]"
              >
                Đăng nhập
              </Link>
              <Link
                to={authHref("/register", here)}
                className="font-display flex h-11 items-center rounded-lg bg-[#E6E61E] px-4 text-sm font-bold uppercase tracking-[0.04em] text-[#1B1527] no-underline transition-colors hover:bg-[#E6E61E]/90 hover:text-[#1B1527]"
              >
                Đăng ký
              </Link>
            </>
          )}
        </div>
      </div>
    </header>
  );
};

export default SiteHeader;
