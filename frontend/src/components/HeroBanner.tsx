import { useEffect, useRef, useState } from "react";
import axios from "axios";
import { API_BASE } from "@/lib/apiBase";
import { Link, useNavigate, useLocation, useParams } from "react-router-dom";
import { useAuth } from "@/contexts/AuthContext";
import InfoGrid from "@/components/InfoGrid";
import { PAGE_FRAME_CLASS } from "@/components/TournamentMasthead";
import { formatShortDateTime } from "@/lib/tournamentFormat";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import TournamentRegistration from "@/components/TournamentRegistration";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { toast } from "sonner";
import { unregisterSoloFromTournament, syncSoloRiotOnTournament } from "@/api/tournaments";
import { getRegistrationOptions } from "@/api/groups";
import TeamRosterDialog from "@/components/TeamRosterDialog";
import { isRiotGameSlug } from "@/components/tournamentTheme";
import { useQuery, useQueryClient } from "@tanstack/react-query";

interface HeroBannerProps {
  tournament?: {
    banner_url?: string;
    id?: number | string;
    max_player_per_team?: number | string;
    check_in_start?: string;
    check_in_end?: string;
    register_start?: string;
    register_end?: string;
    name?: string;
    short_name?: string;
    game_name?: string;
    icon_game_url?: string | null;
    series_slug?: string | null;
    format?: string;
    date_start?: string;
    date_end?: string;
    max_participate?: number;
    registered_count?: number;
    prizes?: Array<{ prize?: string }>;
    registration_mode?: "org" | "individual" | string;
    registered?: Array<{
      id?: number | string;
      team_id?: number | string;
      isCheckedIn?: boolean;
      player_ids?: Array<number | string> | string;
      name?: string;
      short_name?: string;
      logo_url?: string | null;
    }>;
  } | null;
}

const normalizePlayerIds = (raw: unknown): number[] => {
  let value = raw;
  if (typeof value === "string") {
    try {
      value = JSON.parse(value);
    } catch {
      return [];
    }
  }
  if (!Array.isArray(value)) return [];
  return value.map((item) => Number(item)).filter((id) => Number.isFinite(id));
};

const HeroBanner = ({ tournament }: HeroBannerProps) => {
  const {
    user,
    logout,
    isRegistered,
    setIsRegistered,
    token,
    refreshUser,
    isLoading: isAuthLoading,
  } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const { game, slug } = useParams();
  const queryClient = useQueryClient();
  const showRiotId = isRiotGameSlug(game ?? tournament?.short_name);
  const isIndividualMode =
    String(tournament?.registration_mode ?? "org").toLowerCase() ===
    "individual";
  const [regOpen, setRegOpen] = useState(false);
  const [dialogMode, setDialogMode] = useState<"manage" | "roster">("manage");
  const [soloUnregConfirmOpen, setSoloUnregConfirmOpen] = useState(false);
  const [soloUnregistering, setSoloUnregistering] = useState(false);
  const [rosterOpen, setRosterOpen] = useState(false);
  const [rosterTeamId, setRosterTeamId] = useState<number | string | null>(
    null,
  );
  // Giải theo đội: đội của tôi trong giải này (org hoặc đội lẻ) + đội trưởng — API đăng ký mới
  const { data: registrationOptions } = useQuery({
    queryKey: ["registration-options", tournament?.id, user?.id],
    enabled: Boolean(user && token && tournament?.id && !isIndividualMode),
    queryFn: async () => (await getRegistrationOptions(tournament!.id, token)).data.data,
  });
  const myTeamEntry = registrationOptions?.my_registrations?.[0] ?? null;
  const isEntryCaptain = Boolean(
    myTeamEntry && Number(myTeamEntry.captain_user_id) === Number(user?.id),
  );

  const fromSeriesSlug =
    (location.state as { fromSeriesSlug?: string } | null)?.fromSeriesSlug ??
    tournament?.series_slug ??
    null;
  const normalizedSeriesSlug =
    fromSeriesSlug && /^\d+$/.test(fromSeriesSlug) ? null : fromSeriesSlug;

  const now = Date.now();
  const registerStartMs = Number(new Date(tournament?.register_start ?? ""));
  const registerEndMs = Number(new Date(tournament?.register_end ?? ""));
  const isRegistrationOpen =
    Number.isFinite(registerStartMs) &&
    Number.isFinite(registerEndMs) &&
    now >= registerStartMs &&
    now <= registerEndMs;

  const handleLoginClick = () => {
    const returnTo = location.pathname + location.search;
    navigate(`/login?returnTo=${encodeURIComponent(returnTo)}`);
  };

  const handleOpenRegistration = () => {
    setDialogMode("manage");
    setRegOpen(true);
  };

  // Prevent OAuth return handler from re-firing (refreshUser / invalidateQueries
  // change deps while ?riot= is still in the URL → infinite API loop).
  const handledOauthSearchRef = useRef<string | null>(null);
  const oauthSyncRef = useRef({
    isIndividualMode,
    tournamentId: tournament?.id,
    token,
    game,
    slug,
    refreshUser,
    queryClient,
  });
  oauthSyncRef.current = {
    isIndividualMode,
    tournamentId: tournament?.id,
    token,
    game,
    slug,
    refreshUser,
    queryClient,
  };

  useEffect(() => {
    const params = new URLSearchParams(location.search);
    const shouldOpenRegister = params.get("register") === "1";
    const riotStatus = params.get("riot");
    const reason = params.get("reason");
    const gameName = params.get("gameName");
    const tagName = params.get("tagName");

    if (!shouldOpenRegister && !riotStatus) {
      handledOauthSearchRef.current = null;
      return;
    }
    if (isAuthLoading) return;
    if (shouldOpenRegister && !user) return;

    const searchKey = location.search;
    if (handledOauthSearchRef.current === searchKey) return;
    handledOauthSearchRef.current = searchKey;

    // Clear OAuth query params immediately so re-renders cannot re-trigger this.
    params.delete("register");
    params.delete("riot");
    params.delete("reason");
    params.delete("gameName");
    params.delete("tagName");
    const nextSearch = params.toString();
    navigate(
      {
        pathname: location.pathname,
        search: nextSearch ? `?${nextSearch}` : "",
      },
      { replace: true },
    );

    // Do not abort on effect cleanup — clearing the URL re-runs this effect and
    // would otherwise cancel sync/toasts mid-flight.
    void (async () => {
      const ctx = oauthSyncRef.current;

      if (riotStatus === "connected") {
        try {
          await ctx.refreshUser();
        } catch {
          // ignore refresh errors; modal still opens
        }

        if (ctx.isIndividualMode && ctx.tournamentId && ctx.token) {
          try {
            const syncResponse = await syncSoloRiotOnTournament(
              ctx.tournamentId,
            );
            const nextRiot =
              syncResponse.data?.data?.riot_account ||
              [gameName, tagName].filter(Boolean).join("#");
            toast.success("Đã đổi Riot ID", {
              description: nextRiot
                ? `Đăng ký giải đã cập nhật thành ${nextRiot}.`
                : "Riot ID và đăng ký giải đã được cập nhật.",
            });
            await ctx.queryClient.invalidateQueries({
              queryKey: ["tournament", ctx.game, ctx.slug],
            });
          } catch {
            toast.success("Đã liên kết Riot", {
              description:
                "Riot ID trên tài khoản đã cập nhật. Bạn có thể đăng ký ngay.",
            });
          }
        } else {
          toast.success("Đã liên kết Riot", {
            description: "Riot ID đã được cập nhật. Bạn có thể đăng ký ngay.",
          });
        }
      } else if (riotStatus === "failed") {
        toast.error("Liên kết Riot thất bại", {
          description: reason || "Không thể lấy Riot ID từ Riot Sign On.",
        });
      }

      if (shouldOpenRegister) {
        setDialogMode("manage");
        setRegOpen(true);
      }
    })();
  }, [
    isAuthLoading,
    location.pathname,
    location.search,
    navigate,
    user?.id,
  ]);

  const handleSoloUnregisterClick = () => {
    setSoloUnregConfirmOpen(true);
  };

  const handleConfirmSoloUnregister = async () => {
    if (!tournament?.id || !token) return;

    setSoloUnregistering(true);
    try {
      await unregisterSoloFromTournament(tournament.id);
      setIsRegistered(false);
      setMyRegisteredTeamId(null);
      setSoloUnregConfirmOpen(false);
      toast.success("Đã hủy đăng ký");
      window.location.reload();
    } catch (error: unknown) {
      const message =
        axios.isAxiosError(error) &&
        error.response?.data &&
        typeof error.response.data === "object" &&
        ("message" in error.response.data || "error" in error.response.data)
          ? String(
              (error.response.data as { message?: string; error?: string })
                .message ??
                (error.response.data as { message?: string; error?: string })
                  .error,
            )
          : "Không thể hủy đăng ký cá nhân.";
      toast.error(message);
    } finally {
      setSoloUnregistering(false);
    }
  };

  const handleOpenRoster = () => {
    const registered = tournament?.registered ?? [];
    const match = isIndividualMode
      ? registered.find((r) =>
          normalizePlayerIds(r.player_ids).some(
            (playerId) => playerId === Number(user?.id),
          ) ||
          String(r.short_name ?? "").trim() === `S${Number(user?.id)}`,
        )
      : registered.find(
          (r) => Number(r.team_id) === Number(user?.team_id),
        );
    setRosterTeamId(match ? Number(match.id) : null);
    setRosterOpen(true);
  };

  const [checkingInTeamId, setCheckingInTeamId] = useState<number | null>(null);
  const [myRegisteredTeamId, setMyRegisteredTeamId] = useState<number | null>(
    null,
  );
  const [myTeamCheckedIn, setMyTeamCheckedIn] = useState<boolean>(false);

  useEffect(() => {
    if (!tournament?.id || !user) {
      setMyRegisteredTeamId(null);
      setMyTeamCheckedIn(false);
      setIsRegistered(false);
      return;
    }

    const registered = tournament?.registered ?? [];
    const myEntry = isIndividualMode
      ? registered.find(
          (team) =>
            normalizePlayerIds(team.player_ids).some(
              (playerId) => playerId === Number(user.id),
            ) ||
            String(team.short_name ?? "").trim() === `S${Number(user.id)}`,
        )
      : myTeamEntry
        ? registered.find(
            (team) => Number(team.id) === Number(myTeamEntry.registration_id),
          ) ?? { id: myTeamEntry.registration_id, team_id: myTeamEntry.team_id, isCheckedIn: false }
        : undefined;
    const nextRegisteredTeamId = myEntry
      ? Number(myEntry.id ?? myEntry.team_id)
      : null;

    setMyRegisteredTeamId(nextRegisteredTeamId);
    setMyTeamCheckedIn(Boolean(myEntry?.isCheckedIn));
    setIsRegistered(Boolean(nextRegisteredTeamId));
  }, [
    tournament?.id,
    tournament?.registered,
    user,
    setIsRegistered,
    isIndividualMode,
    myTeamEntry,
  ]);

  const checkInTournament = tournament as
    | { check_in_start?: string; check_in_end?: string }
    | null
    | undefined;
  const checkInStartMs = Number(
    new Date(checkInTournament?.check_in_start ?? ""),
  );
  const checkInEndMs = Number(new Date(checkInTournament?.check_in_end ?? ""));
  const nowMs = Date.now();
  const isCheckInOpen =
    Number.isFinite(checkInStartMs) &&
    Number.isFinite(checkInEndMs) &&
    nowMs >= checkInStartMs &&
    nowMs <= checkInEndMs;

  // Check-in: chỉ giải cá nhân tự check-in; giải theo đội do BTC check-in hộ
  const canShowHeaderCheckIn = Boolean(
    myRegisteredTeamId && (isIndividualMode || isEntryCaptain),
  );

  const showUpdateRegistration = Boolean(myRegisteredTeamId || isRegistered);

  const handleHeaderCheckIn = async () => {
    if (!token || !tournament?.id || !myRegisteredTeamId) return;
    setCheckingInTeamId(myRegisteredTeamId);
    try {
      await axios.patch(
        `${API_BASE}/api/tournaments/teams/${myRegisteredTeamId}/check-in`,
        { checked_in: true },
        { headers: { Authorization: `Bearer ${token}` } },
      );

      toast.success("Check-in thành công");
      window.location.reload();
    } catch (err) {
      toast.error("Check-in thất bại");
    } finally {
      setCheckingInTeamId(null);
    }
  };

  const handleBackToSeries = () => {
    if (normalizedSeriesSlug) {
      navigate(`/series/${normalizedSeriesSlug}`);
      return;
    }

    navigate("/series/dcn_series");
  };

  const registeredCount =
    tournament?.registered_count ?? tournament?.registered?.length ?? null;
  const registerStatus = (() => {
    const countText =
      registeredCount != null
        ? `${registeredCount}${tournament?.max_participate ? ` / ${tournament.max_participate}` : ""} ${isIndividualMode ? "người" : "đội"} đã đăng ký`
        : null;

    if (isRegistrationOpen) {
      return {
        label: "ĐANG MỞ ĐĂNG KÝ",
        tone: "text-[#E6E61E]",
        detail: [countText, `hạn chót ${formatShortDateTime(tournament?.register_end)}`]
          .filter(Boolean)
          .join(" · "),
      };
    }
    if (Number.isFinite(registerStartMs) && now < registerStartMs) {
      return {
        label: "SẮP MỞ ĐĂNG KÝ",
        tone: "text-white",
        detail: `Mở lúc ${formatShortDateTime(tournament?.register_start)}`,
      };
    }
    if (Number.isFinite(registerEndMs) && now > registerEndMs) {
      return {
        label: "ĐÃ ĐÓNG ĐĂNG KÝ",
        tone: "text-[#A29DB2]",
        detail: countText ?? "",
      };
    }
    return null;
  })();

  const actionBtn = "h-11 px-5";
  const gameLabel = tournament?.game_name || tournament?.short_name;
  const startMs = Number(new Date(tournament?.date_start ?? ""));
  const endMs = Number(new Date(tournament?.date_end ?? ""));
  const heroBadge =
    Number.isFinite(startMs) && Number.isFinite(endMs) && now >= startMs && now <= endMs
      ? { label: "Đang diễn ra", live: true }
      : Number.isFinite(endMs) && now > endMs
        ? { label: "Đã kết thúc", live: false }
        : isRegistrationOpen
          ? { label: "Đang mở đăng ký", live: false }
          : { label: "Sắp diễn ra", live: false };

  return (
    <>
      {/* Hero kiểu iesf.gg: ảnh bìa tràn khung, phủ tím đậm dần sang trái và xuống dưới */}
      <section className="relative isolate overflow-hidden">
        {tournament?.banner_url ? (
          <img
            src={tournament.banner_url}
            alt=""
            className="absolute inset-0 -z-20 h-full w-full object-cover object-center"
          />
        ) : null}
        <div className="absolute inset-0 -z-10 bg-[linear-gradient(90deg,#1B1527_0%,rgb(27_21_39/0.82)_30%,rgb(27_21_39/0.25)_65%,rgb(27_21_39/0.15)_100%)]" />
        <div className="absolute inset-x-0 bottom-0 -z-10 h-1/2 bg-gradient-to-t from-[#1B1527] via-[#1B1527]/70 to-transparent" />

        <div className={`${PAGE_FRAME_CLASS} pb-6 pt-6 md:pt-8`}>
          <nav aria-label="Đường dẫn" className="flex flex-wrap items-center gap-2 text-[13px] text-[#C9C4D8]">
            <span>{normalizedSeriesSlug ? "DCN Series" : "Dong Chuyen Nghiep"}</span>
            <span className="text-[#A29DB2]">/</span>
            <span className="text-white">{gameLabel || "Giải đấu"}</span>
          </nav>
          {normalizedSeriesSlug ? (
            <button
              type="button"
              onClick={handleBackToSeries}
              className="label-caps mt-1 flex min-h-11 items-center gap-1 text-[14px] text-[#E6E61E] hover:text-[#E6E61E]/80"
            >
              <span aria-hidden>‹</span> Về series
            </button>
          ) : null}

          <div className="mt-14 md:mt-28">
            <span className="label-caps inline-flex items-center gap-2 rounded-md bg-white px-2.5 py-1 text-[12px] text-[#1B1527]">
              {heroBadge.live ? (
                <span className="h-2 w-2 rounded-full bg-[#FF2E6E]" aria-hidden />
              ) : null}
              {heroBadge.label}
            </span>

            <div className="mt-4 flex items-center gap-4 md:gap-6">
              {tournament?.icon_game_url ? (
                <div className="grid h-20 w-20 shrink-0 place-items-center rounded-2xl bg-white p-3 md:h-28 md:w-28 md:p-4">
                  <img
                    src={tournament.icon_game_url}
                    alt={gameLabel ?? ""}
                    className="h-full w-full object-contain"
                  />
                </div>
              ) : null}
              <div className="min-w-0">
                <h1 className="font-display m-0 break-words text-[32px] font-bold uppercase leading-[0.98] tracking-[-0.01em] md:text-[58px]">
                  {tournament?.name || "Đang tải…"}
                </h1>
                <p className="m-0 mt-2 text-[15px] uppercase text-[#D9D5E3] md:text-[17px]">
                  {[gameLabel, "Tổ chức bởi Dong Chuyen Nghiep"].filter(Boolean).join(" · ")}
                </p>
              </div>
            </div>
          </div>

          <InfoGrid tournament={tournament} className="mt-8 md:mt-10" />

          <div className="flex flex-col gap-3 py-4 md:flex-row md:items-center md:gap-4">
            {registerStatus ? (
              <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1 text-sm">
                <span className={`label-caps text-[13px] ${registerStatus.tone}`}>
                  {registerStatus.label}
                </span>
                {registerStatus.detail ? (
                  <span className="text-[#C9C4D8]">{registerStatus.detail}</span>
                ) : null}
              </div>
            ) : null}

            <div className="flex flex-wrap items-center gap-2 md:ml-auto">
              {user ? (
                <>
                  {isIndividualMode ? (
                    isRegistrationOpen || isRegistered ? (
                      <Button
                        onClick={handleOpenRegistration}
                        className={actionBtn}
                        variant={showUpdateRegistration ? "outline" : "default"}
                      >
                        {showUpdateRegistration ? "Quản lý đăng ký" : "Đăng ký cá nhân"}
                      </Button>
                    ) : null
                  ) : myTeamEntry ? (
                    <Button
                      type="button"
                      variant="outline"
                      onClick={handleOpenRegistration}
                      className={`${actionBtn} max-w-64`}
                      aria-label="Đội của bạn trong giải"
                    >
                      <span className="truncate">{myTeamEntry.name}</span>
                    </Button>
                  ) : isRegistrationOpen ? (
                    <Button onClick={handleOpenRegistration} className={actionBtn}>
                      Đăng ký giải
                    </Button>
                  ) : null}

                  {/* Giải theo đội: BTC check-in hộ sau khi xác nhận phí cọc → chỉ hiện trạng thái */}
                  {!isIndividualMode && myRegisteredTeamId ? (
                    <span
                      className={`flex h-11 items-center px-1 text-sm font-semibold ${
                        myTeamCheckedIn ? "text-white" : "text-[#A29DB2]"
                      }`}
                    >
                      {myTeamCheckedIn ? "Đã check-in" : "Chờ BTC xác nhận cọc & check-in"}
                    </span>
                  ) : null}

                  {canShowHeaderCheckIn && isIndividualMode && isCheckInOpen ? (
                    <Button
                      onClick={handleHeaderCheckIn}
                      disabled={checkingInTeamId === myRegisteredTeamId || myTeamCheckedIn}
                      className={actionBtn}
                    >
                      {checkingInTeamId === myRegisteredTeamId
                        ? "Đang check-in…"
                        : myTeamCheckedIn
                          ? "Đã check-in"
                          : "Check-in"}
                    </Button>
                  ) : null}
                </>
              ) : isRegistrationOpen ? (
                <Button onClick={handleLoginClick} className={actionBtn}>
                  Đăng nhập để đăng ký
                </Button>
              ) : null}
            </div>
          </div>
        </div>
      </section>

      <TournamentRegistration
        open={regOpen}
        onOpenChange={setRegOpen}
        tournamentId={tournament?.id}
        requiredPlayerCount={tournament?.max_player_per_team}
        viewMode={dialogMode}
        registrationMode={tournament?.registration_mode}
        alreadyRegistered={Boolean(myRegisteredTeamId || isRegistered)}
      />

      <Dialog
        open={soloUnregConfirmOpen}
        onOpenChange={(nextOpen) => {
          if (soloUnregistering) return;
          setSoloUnregConfirmOpen(nextOpen);
        }}
      >
        <DialogContent className="w-[calc(100vw-1rem)] max-w-md gap-0 rounded-sm border-neutral-700 bg-[#231C33] p-0 text-neutral-200 shadow-none sm:w-full sm:max-w-md">
          <DialogHeader className="space-y-2 border-b border-neutral-700 px-4 py-4 text-left sm:px-5">
            <DialogTitle className="text-sm font-extrabold uppercase tracking-widest text-white">
              Xác nhận hủy đăng ký
            </DialogTitle>
            <DialogDescription className="text-sm text-neutral-400">
              Bạn có chắc muốn hủy đăng ký giải {tournament?.name || "này"}?
              Hành động này sẽ xóa bạn khỏi danh sách tham gia.
            </DialogDescription>
          </DialogHeader>
          <div className="flex flex-col-reverse gap-2 px-4 py-4 sm:flex-row sm:justify-end sm:px-5">
            <Button
              variant="outline"
              onClick={() => setSoloUnregConfirmOpen(false)}
              disabled={soloUnregistering}
              className="rounded-sm border-neutral-600 bg-transparent text-neutral-200 hover:bg-neutral-900 hover:text-white"
            >
              Không
            </Button>
            <Button
              variant="destructive"
              onClick={() => void handleConfirmSoloUnregister()}
              disabled={soloUnregistering}
              className="rounded-sm"
            >
              {soloUnregistering ? "Đang hủy..." : "Có, hủy đăng ký"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      <TeamRosterDialog
        open={rosterOpen}
        onOpenChange={setRosterOpen}
        teamId={rosterTeamId}
        teamName={
          isIndividualMode
            ? (tournament?.registered?.find(
                (item) => Number(item.id) === Number(rosterTeamId),
              )?.name ??
              user?.nickname ??
              null)
            : (user?.team?.name ?? null)
        }
        teamShortName={
          isIndividualMode
            ? (tournament?.registered?.find(
                (item) => Number(item.id) === Number(rosterTeamId),
              )?.short_name ?? null)
            : (user?.team?.short_name ?? null)
        }
        teamLogoUrl={
          isIndividualMode
            ? (tournament?.registered?.find(
                (item) => Number(item.id) === Number(rosterTeamId),
              )?.logo_url ??
              user?.profile_picture ??
              null)
            : (user?.team?.logo_url ?? null)
        }
        showRiotId={showRiotId}
      />

    </>
  );
};

export default HeroBanner;
