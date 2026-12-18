import { useEffect } from "react";
import HeroBanner from "@/components/HeroBanner";
import Timeline from "@/components/Timeline";
import Sidebar from "@/components/Sidebar";
import PageLoader from "@/components/PageLoader";
import SiteHeader from "@/components/SiteHeader";
import {
  PAGE_FRAME_CLASS,
  TournamentMasthead,
} from "@/components/TournamentMasthead";
import { useTournamentBySlug } from "@/hooks/useTournamentBySlug";
import {
  useTournamentPrefetch,
  type TournamentTab,
} from "@/hooks/useTournamentPrefetch";
import { TOURNAMENT_PAGE_BG_CLASS } from "@/components/tournamentTheme";
import { isIndividualTournament } from "@/lib/tournamentFormat";
import { Outlet, useMatch, useLocation, useParams } from "react-router-dom";

const Layout = () => {
  const isTournamentHome = Boolean(useMatch("/tournament/:game/:slug"));
  const isMatchDetailPage = Boolean(
    useMatch("/tournament/:game/:slug/match/:id"),
  );
  const isLobbyPage = Boolean(useMatch("/tournament/:game/:slug/lobby/:id"));
  const isBracketPage = Boolean(useMatch("/tournament/:game/:slug/bracket"));
  const isParticipantsPage = Boolean(
    useMatch("/tournament/:game/:slug/participants"),
  );
  const isLeaderboardPage = Boolean(
    useMatch("/tournament/:game/:slug/leaderboard"),
  );
  const isRulePage = Boolean(useMatch("/tournament/:game/:slug/rule"));
  const { game, slug } = useParams();
  const { tournament, isLoading, error, refetch } = useTournamentBySlug(
    game,
    slug,
  );

  const activeTab: TournamentTab = isBracketPage
    ? "bracket"
    : isParticipantsPage
      ? "participants"
      : isLeaderboardPage
        ? "leaderboard"
        : isRulePage
          ? "rule"
          : "overview";

  useTournamentPrefetch(tournament?.id, activeTab);
  const location = useLocation();

  const tournamentTitle = tournament?.name?.trim() || "Giải đấu";
  const isIndividual = isIndividualTournament(tournament?.registration_mode);

  useEffect(() => {
    const pageTitle = isMatchDetailPage
      ? "Chi tiết trận đấu"
      : isLobbyPage
        ? "Sảnh chờ"
        : isBracketPage
          ? "Nhánh đấu"
          : isParticipantsPage
            ? "Thành viên"
            : isLeaderboardPage
              ? "Bảng xếp hạng"
              : isRulePage
                ? "Thể lệ"
                : "Trang chủ";

    document.title = `${tournamentTitle} | ${pageTitle}`;
  }, [
    tournamentTitle,
    isMatchDetailPage,
    isLobbyPage,
    isBracketPage,
    isParticipantsPage,
    isLeaderboardPage,
    isRulePage,
  ]);

  useEffect(() => {
    window.scrollTo(0, 0);
  }, [location.pathname]);

  if (!isLoading && !tournament && error) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background px-4">
        <div className="max-w-lg space-y-3 text-center">
          <h1 className="text-2xl font-bold">Không tìm thấy giải đấu</h1>
          <p className="text-muted-foreground">
            URL: /tournament/{game}/{slug}
          </p>
          <p className="text-sm text-muted-foreground">
            Kiểm tra lại game slug và tournament slug trong database (bảng{" "}
            <code>games.short_name</code> và <code>tournaments.slug</code>).
          </p>
        </div>
      </div>
    );
  }

  if (isMatchDetailPage || isLobbyPage) {
    return (
      <div className="min-h-screen bg-background">
        <Outlet context={{ tournament, isLoading, refetch }} />
      </div>
    );
  }

  // Mọi tab: thanh menu chung → hero của giải → thanh tab dính đầu → nội dung (như iesf.gg).
  const tabBar = (
    <TournamentMasthead tournamentId={tournament?.id} individual={isIndividual} />
  );

  if (isTournamentHome && isLoading && !tournament) {
    return (
      <div className="min-h-screen">
        <SiteHeader seriesSlug={null} />
        <PageLoader label="Đang tải giải đấu..." fullScreen={false} />
      </div>
    );
  }

  return (
    <div className={`min-h-screen ${TOURNAMENT_PAGE_BG_CLASS}`}>
      <SiteHeader seriesSlug={tournament ? (tournament.series_slug ?? null) : null} />
      <HeroBanner tournament={tournament} />
      {tabBar}
      {isTournamentHome ? (
        <div
          className={`${PAGE_FRAME_CLASS} grid grid-cols-1 gap-8 pb-20 pt-6 lg:grid-cols-[minmax(0,1fr)_380px] lg:gap-10`}
        >
          <Timeline tournament={tournament} />
          <Sidebar tournament={tournament} isLoading={isLoading} />
        </div>
      ) : (
        <main className={`${PAGE_FRAME_CLASS} pb-16 pt-6`}>
          <Outlet context={{ tournament, isLoading, refetch }} />
        </main>
      )}
    </div>
  );
};

export default Layout;
