import { NavLink, useParams } from "react-router-dom";
import { useMemo } from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  prefetchTournamentTab,
  type TournamentTab,
} from "@/hooks/useTournamentPrefetch";

interface NavigationProps {
  tournamentId?: number | string | null;
  /** Giải cá nhân (TFT lobby): không có nhánh đấu, người chơi thay cho đội. */
  individual?: boolean;
  className?: string;
}

/**
 * Liên kết chữ trên đầu trang (design/Main.dc.html): mục đang xem gạch chân dày,
 * không khung, không nền. Trên mobile là một dải cuộn ngang, mỗi mục cao 44px.
 */
const Navigation = ({ tournamentId, individual = false, className = "" }: NavigationProps) => {
  const { game, slug } = useParams();
  const queryClient = useQueryClient();
  const basePath = game && slug ? `/tournament/${game}/${slug}` : "/tournament";

  const links = useMemo(
    () =>
      [
        { to: basePath, label: "Tổng quan", tab: "overview" as const },
        ...(individual
          ? []
          : [{ to: `${basePath}/bracket`, label: "Nhánh đấu", tab: "bracket" as const }]),
        {
          to: `${basePath}/participants`,
          label: individual ? "Người chơi" : "Đội tham gia",
          tab: "participants" as const,
        },
        {
          to: `${basePath}/leaderboard`,
          label: "Xếp hạng",
          tab: "leaderboard" as const,
        },
        { to: `${basePath}/rule`, label: "Luật", tab: "rule" as const },
      ],
    [basePath, individual],
  );

  const handlePrefetch = (tab: TournamentTab) => {
    if (!tournamentId) return;
    prefetchTournamentTab(queryClient, tournamentId, tab);
  };

  return (
    <nav
      aria-label="Mục giải đấu"
      className={`flex gap-1 overflow-x-auto rounded-xl border border-[#352C4A] bg-[#231C33] p-1 ${className}`}
    >
      {links.map((link) => (
        <NavLink
          key={link.to}
          to={link.to}
          end={link.to === basePath}
          onMouseEnter={() => handlePrefetch(link.tab)}
          onFocus={() => handlePrefetch(link.tab)}
          className={({ isActive }) =>
            `font-display flex min-h-12 min-w-[120px] flex-1 shrink-0 items-center justify-center whitespace-nowrap rounded-lg px-4 text-[15px] font-bold uppercase tracking-[0.05em] no-underline transition-colors ${
              isActive
                ? "bg-[#E6E61E] text-[#1B1527] hover:text-[#1B1527]"
                : "text-white hover:bg-white/5 hover:text-white"
            }`
          }
        >
          {link.label}
        </NavLink>
      ))}
    </nav>
  );
};

export default Navigation;
