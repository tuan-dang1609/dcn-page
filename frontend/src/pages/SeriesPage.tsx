import { useEffect, useMemo } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import {
  seriesInfo as fallbackSeriesInfo,
  Team as UiTeam,
  leaderboardEntries,
  placementPoints,
  tournamentIds,
  Tournament as UiTournament,
} from "@/data/series";
import PageLoader from "@/components/PageLoader";
import { useScrollReveal } from "@/hooks/use-scroll-reveal";
import {
  type SeriesParticipatingTeamResponse,
  type SeriesTournamentResponse,
} from "@/api/series";
import { useSeriesById } from "@/hooks/useSeriesById";
import SiteHeader from "@/components/SiteHeader";
import TournamentDirectory from "@/components/TournamentDirectory";
import {
  TOURNAMENT_PAGE_BG_CLASS,
  TOURNAMENT_PAGE_HINT_CLASS,
  TOURNAMENT_PAGE_TITLE_CLASS,
  TOURNAMENT_PANEL_CLASS,
  TOURNAMENT_SECTION_META_CLASS,
  TOURNAMENT_TABLE_HEADER_CLASS,
} from "@/components/tournamentTheme";

const fallbackTournaments: UiTournament[] = [];
const fallbackTeams: UiTeam[] = [];

const slugify = (value: string) =>
  value
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9\s-]/g, "")
    .replace(/\s+/g, "_")
    .replace(/-+/g, "_");

/* ── Scroll Section wrapper ── */
const Section = ({
  children,
  className = "",
  stagger = false,
}: {
  children: React.ReactNode;
  className?: string;
  stagger?: boolean;
}) => {
  const { ref, isVisible } = useScrollReveal(0.1);
  return (
    <div
      ref={ref}
      className={`${stagger ? "reveal-stagger" : "reveal"} ${isVisible ? "visible" : ""} ${className}`}
    >
      {children}
    </div>
  );
};

const getTournamentStatus = (
  dateStart?: string,
  dateEnd?: string,
): UiTournament["status"] => {
  const now = Date.now();
  const start = dateStart ? new Date(dateStart).getTime() : null;
  const end = dateEnd ? new Date(dateEnd).getTime() : null;

  if (start && now < start) return "upcoming";
  if (end && now > end) return "completed";
  return "ongoing";
};

const mapApiTournamentToUi = (item: SeriesTournamentResponse): UiTournament => {
  const teamSize = Number(item.max_player_per_team ?? 0);

  return {
    id: String(item.id),
    title: item.name,
    game: item.game_name ?? "Unknown",
    gameIcon: "🎮",
    bannerUrl:
      item.banner_url ||
      "https://dongchuyennghiep.vercel.app/image/waiting.png",
    status: getTournamentStatus(item.date_start, item.date_end),
    startDate: item.date_start ?? new Date().toISOString(),
    endDate: item.date_end ?? item.date_start ?? new Date().toISOString(),
    prizePool: "Đang cập nhật",
    maxPlayers: Number(item.max_participate ?? 0),
    registeredPlayers: 0,
    organizer: "Dong Chuyen Nghiep",
    format: item.format ?? "TBD",
    teamSize: teamSize > 0 ? `${teamSize}v${teamSize}` : "TBD",
    description: `${item.game_name ?? "Game"} - Season ${item.season ?? "-"}`,
    tags: [item.short_name ?? "series"],
    short_name: item.short_name ?? "series",
    slug: slugify(item.name),
    registered_count: item.registered_count,
  };
};

const mapApiTeamToUi = (item: SeriesParticipatingTeamResponse): UiTeam => ({
  name: item.name,
  shortName: item.short_name || item.name.slice(0, 3).toUpperCase(),
  logoUrl:
    item.logo_url || "https://dongchuyennghiep.vercel.app/image/waiting.png",
  color: item.team_color_hex || "#10B981",
});

/* ── Main Page ── */
const SeriesPage = () => {
  const { slug } = useParams<{ slug?: string }>();
  const seriesSlug = slug ?? "";
  const navigate = useNavigate();
  const { series, isLoading, error } = useSeriesById(seriesSlug);


  const canonicalSeriesSlug = series?.slug ?? seriesSlug;

  useEffect(() => {
    if (series?.slug && series?.slug !== seriesSlug) {
      navigate(`/series/${series.slug}`, { replace: true });
    }
  }, [navigate, series?.slug, seriesSlug]);

  const apiTournaments = useMemo(
    () => (series?.all_tournaments ?? []).map(mapApiTournamentToUi),
    [series],
  );

  const tournaments = apiTournaments.length
    ? apiTournaments
    : fallbackTournaments;

  const heroBannerUrl = tournaments.find((t) => t.bannerUrl)?.bannerUrl;


  const totalPrize = series?.totalprize
    ? `${Number(series.totalprize).toLocaleString("vi-VN")} VND`
    : fallbackSeriesInfo.totalPrize;

  const seriesInfo = {
    name: series?.name ?? fallbackSeriesInfo.name,
    description: series?.description ?? fallbackSeriesInfo.description,
    totalTournaments: series?.all_tournaments?.length ?? tournaments.length,
    totalPlayers:
      series?.all_tournaments?.reduce(
        (sum, tournament) => sum + Number(tournament.max_participate ?? 0),
        0,
      ) ?? fallbackSeriesInfo.totalPlayers,
    totalPrize,
  };


  const participatingTeams = useMemo(() => {
    const apiTeams = (series?.participating_teams ?? []).map(mapApiTeamToUi);
    return apiTeams.length ? apiTeams : fallbackTeams;
  }, [series]);

  const marqueeTeams = [...participatingTeams, ...participatingTeams];

  const completedTournamentIds = tournamentIds.filter((tid) => {
    const t = fallbackTournaments.find((x) => x.id === tid);
    return t?.status === "completed";
  });

  const rankingGridColumns = ["3rem", "minmax(0,1fr)", ...completedTournamentIds.map(() => "4.5rem"), "5rem"].join(" ");

  const sortedLeaderboard = [...leaderboardEntries].sort((a, b) => {
    const totalA = completedTournamentIds.reduce((sum, tid) => {
      const placement = a.results[tid];
      return (
        sum + (placement != null ? (placementPoints[placement - 1] ?? 0) : 0)
      );
    }, 0);
    const totalB = completedTournamentIds.reduce((sum, tid) => {
      const placement = b.results[tid];
      return (
        sum + (placement != null ? (placementPoints[placement - 1] ?? 0) : 0)
      );
    }, 0);
    return totalB - totalA;
  });

  if (isLoading) {
    return <PageLoader label="Đang tải dữ liệu series..." />;
  }

  if (error) {
    return (
      <div
        className={`flex min-h-screen items-center justify-center px-6 ${TOURNAMENT_PAGE_BG_CLASS}`}
      >
        <div className="max-w-md text-center">
          <p className="mb-2 text-base font-semibold text-white">
            Không tải được dữ liệu series
          </p>
          <p className={TOURNAMENT_PAGE_HINT_CLASS}>
            Vui lòng thử lại sau hoặc kiểm tra kết nối API `/api/series/
            {seriesSlug}`.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className={`min-h-screen ${TOURNAMENT_PAGE_BG_CLASS}`}>
      <SiteHeader seriesSlug={canonicalSeriesSlug || undefined} />
      {/* ═══ HERO ═══ */}
      <section className="relative overflow-hidden border-b border-[#352C4A]">
        {heroBannerUrl ? (
          <div
            className="absolute inset-0 opacity-[0.35]"
            style={{
              backgroundImage: `linear-gradient(to bottom, #1B1527 10%, #1B1527cc 55%, #1B1527), url("${heroBannerUrl}")`,
              backgroundSize: "cover",
              backgroundPosition: "center",
            }}
          />
        ) : null}

        <div className="relative mx-auto max-w-6xl px-6 pb-12 pt-14 md:px-10 md:pb-16 md:pt-20">
          <h1 className="font-display mb-4 max-w-3xl text-[32px] font-bold uppercase leading-[1.05] text-white md:text-[58px]">
            {seriesInfo.name}
          </h1>
          <p className="mb-8 max-w-lg text-sm leading-relaxed text-[#A29DB2] md:text-base">
            {seriesInfo.description}
          </p>

          <div className="flex flex-wrap items-end gap-8 md:gap-12">
            {[
              { val: seriesInfo.totalTournaments, label: "Giải đấu" },
              {
                val: `${new Set(tournaments.map((t) => t.game)).size}`,
                label: "Bộ môn",
              },
              { val: seriesInfo.totalPrize, label: "Giải thưởng VĐ tổng" },
            ].map((s) => (
              <div key={s.label}>
                <p className="font-display text-2xl font-bold text-[#E6E61E] md:text-3xl">
                  {s.val}
                </p>
                <p className={TOURNAMENT_SECTION_META_CLASS}>{s.label}</p>
              </div>
            ))}
          </div>

          <div
            className={`mt-6 flex flex-wrap items-center justify-between gap-3 px-4 py-3 ${TOURNAMENT_PANEL_CLASS}`}
          >
            <p className="text-sm text-[#A29DB2]">
              Pick&apos;em theo series: chọn tournament, chọn bracket, bấm đội
              trên bracket để dự đoán.
            </p>
            <Link
              to={`/series/${canonicalSeriesSlug}/pickem`}
              className="font-display inline-flex h-11 items-center rounded-lg bg-[#E6E61E] px-5 text-sm font-bold uppercase tracking-[0.04em] text-[#1B1527] no-underline transition-colors hover:bg-[#E6E61E]/90 hover:text-[#1B1527]"
            >
              Chơi Pick&apos;em
            </Link>
          </div>
        </div>
      </section>

      {/* ═══ TEAM LOGOS CAROUSEL ═══ */}
      <Section className="overflow-hidden border-b border-[#352C4A] py-8">
        <div className="mx-auto mb-5 max-w-6xl px-6 md:px-10">
          <p className={TOURNAMENT_SECTION_META_CLASS}>Đội tuyển tham gia</p>
        </div>
        <div className="relative overflow-hidden">
          <div className="absolute bottom-0 left-0 top-0 z-10 w-16 bg-gradient-to-r from-[#1B1527] to-transparent" />
          <div className="absolute bottom-0 right-0 top-0 z-10 w-16 bg-gradient-to-l from-[#1B1527] to-transparent" />
          <div className="marquee-track">
            {marqueeTeams.map((team, i) => (
              <div
                key={`${team.shortName}-${i}`}
                className="flex shrink-0 items-center gap-3 px-6 md:px-8"
              >
                <img
                  src={team.logoUrl}
                  alt={team.name}
                  className="h-14 w-14 rounded-lg bg-[#2B2340] object-cover"
                  loading="lazy"
                />
                <div>
                  <p className="whitespace-nowrap text-sm font-bold text-white">
                    {team.name}
                  </p>
                  <p className="text-[10px] uppercase tracking-wider text-[#8A84A0]">
                    {team.shortName}
                  </p>
                </div>
              </div>
            ))}
          </div>
        </div>
      </Section>

      {/* ═══ DANH SÁCH GIẢI (kiểu iesf.gg) ═══ */}
      <TournamentDirectory
        tournaments={series?.all_tournaments ?? []}
        seriesName={seriesInfo.name}
        seriesSlug={canonicalSeriesSlug}
      />


      {/* ═══ LEADERBOARD ═══ */}
      <Section className="border-t border-[#352C4A]">
        <div className="mx-auto max-w-6xl px-6 py-14 md:px-10">
          <div className="mb-8">
            <p className={TOURNAMENT_SECTION_META_CLASS}>Season Ranking</p>
            <h2 className={`${TOURNAMENT_PAGE_TITLE_CLASS} mt-1 text-2xl`}>
              Bảng xếp hạng tổng
            </h2>
            <p className={`${TOURNAMENT_PAGE_HINT_CLASS} mt-1`}>
              Điểm tích lũy qua các giải · Giải thưởng chỉ dành cho nhà vô địch
              tổng
            </p>
          </div>

          <div className="mb-5 flex flex-wrap gap-3">
            {placementPoints.map((pts, i) => (
              <div
                key={i}
                className="flex items-center gap-1.5 text-[10px] text-[#8A84A0]"
              >
                <span
                  className={`font-bold ${i === 0 ? "text-white" : "text-[#D9D5E3]"}`}
                >
                  #{i + 1}
                </span>
                <span>= {pts} điểm</span>
              </div>
            ))}
          </div>

          <div className={`${TOURNAMENT_PANEL_CLASS} overflow-x-auto`}>
            <div
              className="grid min-w-175 gap-0"
              style={{
                gridTemplateColumns: rankingGridColumns,
              }}
            >
              <div
                className={`${TOURNAMENT_TABLE_HEADER_CLASS} flex items-center justify-start border-b border-[#352C4A]`}
              >
                #
              </div>
              <div
                className={`${TOURNAMENT_TABLE_HEADER_CLASS} flex items-center justify-start border-b border-[#352C4A]`}
              >
                Đội tuyển
              </div>
              {completedTournamentIds.map((tid) => {
                const t = tournaments.find((x) => x.id === tid);
                return (
                  <div
                    key={tid}
                    className={`${TOURNAMENT_TABLE_HEADER_CLASS} flex items-center justify-center truncate border-b border-[#352C4A]`}
                    title={t?.title}
                  >
                    {t?.short_name || t?.game || tid}
                  </div>
                );
              })}
              <div
                className={`${TOURNAMENT_TABLE_HEADER_CLASS} flex items-center justify-end border-b border-[#352C4A]`}
              >
                Tổng
              </div>
            </div>

            {sortedLeaderboard.map((entry, i) => {
              const team = fallbackTeams.find((t) => t.name === entry.team);
              const total = completedTournamentIds.reduce((sum, tid) => {
                const placement = entry.results[tid];
                return (
                  sum +
                  (placement != null
                    ? (placementPoints[placement - 1] ?? 0)
                    : 0)
                );
              }, 0);
              const rowBorder =
                i < sortedLeaderboard.length - 1
                  ? "border-b border-[#352C4A]"
                  : "";

              return (
                <div
                  key={entry.team}
                  className="grid min-w-175 items-center gap-0 bg-[#231C33] transition-colors hover:bg-[#2B2340]"
                  style={{
                    gridTemplateColumns: rankingGridColumns,
                  }}
                >
                  <div
                    className={`px-3 py-3.5 text-sm font-bold tabular-nums ${i === 0 ? "text-white" : i < 3 ? "text-[#D9D5E3]" : "text-[#8A84A0]"} ${rowBorder}`}
                  >
                    {i + 1}
                  </div>
                  <div
                    className={`flex min-w-0 items-center gap-3 px-3 py-3.5 ${rowBorder}`}
                  >
                    {team && (
                      <img
                        src={team.logoUrl}
                        alt={team.shortName}
                        className="h-7 w-7 shrink-0 rounded-md bg-[#2B2340] object-cover"
                      />
                    )}
                    <span className="truncate text-sm font-semibold text-white">
                      {entry.team}
                    </span>
                  </div>
                  {completedTournamentIds.map((tid) => {
                    const placement = entry.results[tid];
                    const pts =
                      placement != null
                        ? (placementPoints[placement - 1] ?? 0)
                        : null;
                    return (
                      <div
                        key={tid}
                        className={`px-2 py-3.5 text-center ${rowBorder}`}
                      >
                        {pts != null ? (
                          <div>
                            <span
                              className={`text-xs font-bold tabular-nums ${placement === 1 ? "text-white" : "text-[#D9D5E3]"}`}
                            >
                              {pts}
                            </span>
                            <span className="block text-[9px] text-[#8A84A0]">
                              #{placement}
                            </span>
                          </div>
                        ) : (
                          <span className="text-xs text-[#8A84A0]">—</span>
                        )}
                      </div>
                    );
                  })}
                  <div className={`px-3 py-3.5 text-right ${rowBorder}`}>
                    <span className="font-display text-base font-bold tabular-nums text-[#E6E61E]">
                      {total}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </Section>
    </div>
  );
};

export default SeriesPage;
