import { useEffect, useMemo, useState, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import axios from "axios";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import { useAuth } from "@/contexts/AuthContext";
import PageLoader from "@/components/PageLoader";
import {
  fetchTftLobbyState,
  tftLobbyApi,
  tftLobbyQueryKey,
  type TftLobby,
  type TftPlayer,
  type TftRound,
  type TftStage,
} from "@/api/tftLobby";
import {
  DEFAULT_USER_AVATAR_URL,
  TOURNAMENT_PAGE_HINT_CLASS,
  TOURNAMENT_PANEL_CLASS,
  TOURNAMENT_PANEL_TITLE_CLASS,
  TOURNAMENT_SUBTAB_ACTIVE,
  TOURNAMENT_SUBTAB_BASE,
  TOURNAMENT_SUBTAB_INACTIVE,
} from "@/components/tournamentTheme";
import {
  buildGameDates,
  formatGameDate,
  type TftMilestone,
} from "@/components/tft/gameSchedule";

/**
 * BXH + lobby TFT theo thể thức Tactician's Crown / TFT Pro Circuit:
 * điểm 8→1 mỗi ván, lobby chia kiểu rắn theo BXH, Chung kết Checkmate 20 điểm.
 */

const ACCENT = "#E6E61E";
const BTN =
  "inline-flex min-h-11 items-center justify-center border px-4 text-sm font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-40";
const BTN_PRIMARY = `${BTN} border-[#4A4063] bg-[#E6E61E] text-[#1B1527] hover:bg-[#E6E61E]/90`;
const BTN_GHOST = `${BTN} border-[#4A4063] text-white hover:bg-white/5`;
const BTN_DANGER = `${BTN} border-[#FF2E6E] text-[#FF2E6E] hover:bg-[#FF2E6E]/10`;
const INPUT =
  "min-h-11 border border-[#352C4A] bg-[#1B1527] px-3 text-sm text-white placeholder:text-[#A29DB2] focus:border-[#4A4063] focus:outline-none";

const errorMessage = (error: unknown, fallback: string) =>
  (axios.isAxiosError(error) &&
    (error.response?.data as { error?: string } | undefined)?.error) ||
  fallback;

const placementClass = (placement?: number | null) => {
  if (!placement) return "text-[#A29DB2]";
  if (placement === 1) return "font-extrabold";
  if (placement <= 4) return "font-bold text-white";
  return "text-[#A29DB2]";
};

const PlacementCell = ({ placement }: { placement?: number | null }) => (
  <span
    className={`tabular-nums ${placementClass(placement)}`}
    style={placement === 1 ? { color: ACCENT } : undefined}
  >
    {placement ?? "·"}
  </span>
);

/** Ô điểm một ván trên BXH: hiện số điểm nhận được (màu theo hạng), hover xem hạng. */
const GamePointsCell = ({
  placement,
  pointsTable,
}: {
  placement?: number | null;
  pointsTable: number[];
}) => {
  if (!placement) return null;
  return (
    <span
      className={`tabular-nums ${placementClass(placement)}`}
      style={placement === 1 ? { color: ACCENT } : undefined}
      title={`Hạng ${placement}`}
    >
      {pointsTable[placement - 1] ?? 0}
    </span>
  );
};

const PlayerName = ({
  player,
  size = "md",
}: {
  player?: TftPlayer;
  size?: "sm" | "md";
}) => (
  <div className="flex min-w-0 items-center gap-2">
    <img
      src={player?.profile_picture || DEFAULT_USER_AVATAR_URL}
      alt=""
      className={
        size === "sm"
          ? "h-7 w-7 shrink-0 object-cover"
          : "h-9 w-9 shrink-0 object-cover md:h-10 md:w-10"
      }
    />
    <div className="min-w-0 leading-snug">
      <span className="block truncate font-bold text-white">
        {player?.name ?? "—"}
      </span>
      {player?.riot_account && size === "md" ? (
        <span className="block truncate text-[11px] text-[#A29DB2]">
          {player.riot_account}
        </span>
      ) : null}
    </div>
  </div>
);

/* ───────── BXH stage ───────── */

/** Cột điểm từng ván: rộng vừa đủ thở; cột đầu có vạch mảnh tách khỏi phần tổng. */
const gameColClass = (index: number) =>
  `w-14 px-2 text-center ${index === 0 ? "border-l border-[#352C4A] pl-3" : ""}`;

/** Hàng tiêu đề BXH: hạng, người chơi, điểm, top 1/top 4, rồi mỗi ván một cột kèm ngày đánh. */
const StandingsHead = ({
  games,
  gameDates,
}: {
  games: number[];
  gameDates?: Map<number, string>;
}) => (
  <thead>
    <tr className="label-caps border-b border-[#352C4A] text-[11px] text-[#A29DB2]">
      <th className="w-10 px-2 py-3 align-bottom text-center md:w-14">#</th>
      <th className="px-2 py-3 align-bottom text-left">Người chơi</th>
      <th className="w-14 px-2 py-3 align-bottom text-center">Điểm</th>
      <th
        className="hidden w-14 px-2 py-3 align-bottom text-center sm:table-cell"
        title="Số lần về nhất"
      >
        Top 1
      </th>
      <th
        className="hidden w-14 px-2 py-3 align-bottom text-center sm:table-cell"
        title="Số lần vào top 4"
      >
        Top 4
      </th>
      {games.map((g, index) => {
        const date = formatGameDate(gameDates?.get(g));
        return (
          <th
            key={g}
            className={`${gameColClass(index)} py-3 align-bottom`}
            title={date ? `Ván ${g} · ${date.full}` : `Điểm ván ${g}`}
          >
            <span className="block">V{g}</span>
            {date ? (
              <span className="mt-0.5 block whitespace-nowrap text-[10px] tabular-nums text-[#A29DB2]/80">
                {date.short}
              </span>
            ) : null}
          </th>
        );
      })}
    </tr>
  </thead>
);

/**
 * Trước khi tạo vòng (còn đang mở đăng ký): danh sách người đã đăng ký,
 * đủ cột cho các ván dự kiến theo Lịch trình, điểm để trống.
 */
const PreviewStandingsTable = ({
  players,
  gameDates,
}: {
  players: TftPlayer[];
  gameDates: Map<number, string>;
}) => {
  const gameCount = Math.max(0, ...gameDates.keys());
  const games = Array.from({ length: gameCount }, (_, i) => i + 1);
  return (
    <div className={`${TOURNAMENT_PANEL_CLASS} overflow-x-auto`}>
      <table className="w-full min-w-0 border-collapse text-[13px] md:text-sm">
        <StandingsHead games={games} gameDates={gameDates} />
        <tbody>
          {players.length ? (
            players.map((player) => (
              <tr key={player.team_id} className="border-b border-[#352C4A]">
                <td className="px-2 py-2.5 text-center font-bold tabular-nums text-[#A29DB2]">
                  –
                </td>
                <td className="px-2 py-2.5">
                  <PlayerName player={player} />
                </td>
                <td className="px-2 py-2.5 text-center font-display text-base font-bold tabular-nums text-[#E6E61E]">
                  0
                </td>
                <td className="hidden px-2 py-2.5 text-center tabular-nums sm:table-cell">
                  0
                </td>
                <td className="hidden px-2 py-2.5 text-center tabular-nums sm:table-cell">
                  0
                </td>
                {games.map((g, index) => (
                  <td key={g} className={`${gameColClass(index)} py-2.5`} />
                ))}
              </tr>
            ))
          ) : (
            <tr>
              <td
                colSpan={5 + games.length}
                className="px-2 py-6 text-center text-sm text-[#A29DB2]"
              >
                Chưa có người chơi đăng ký.
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
};

const StandingsTable = ({
  stage,
  players,
  gameDates,
}: {
  stage: TftStage;
  players: Map<number, TftPlayer>;
  gameDates?: Map<number, string>;
}) => {
  // Hiện sẵn đủ cột cho mọi ván dự kiến (ván chưa đánh để trống).
  const gameCount = Math.max(
    stage.max_games || 0,
    ...stage.rounds.map((r) => r.round_index),
  );
  const games = Array.from({ length: gameCount }, (_, i) => i + 1);
  return (
    <div className={`${TOURNAMENT_PANEL_CLASS} overflow-x-auto`}>
      <table className="w-full min-w-0 border-collapse text-[13px] md:text-sm">
        <StandingsHead games={games} gameDates={gameDates} />
        <tbody>
          {stage.standings.map((row) => {
            const player = players.get(row.team_id);
            return (
              <tr
                key={row.team_id}
                className={`border-b border-[#352C4A] ${row.is_eliminated ? "opacity-45" : ""} ${
                  row.is_champion ? "bg-[#E6E61E]/10" : ""
                }`}
              >
                <td className="px-2 py-2.5 text-center font-bold tabular-nums">
                  {row.is_champion ? "🏆" : (row.rank ?? "–")}
                </td>
                <td className="px-2 py-2.5">
                  <div className="flex min-w-0 items-center gap-2">
                    <div className="min-w-0 flex-1">
                      <PlayerName player={player} />
                    </div>
                    {row.in_check ? (
                      <span
                        className="shrink-0 border px-1.5 py-0.5 text-[10px] font-bold tracking-wider"
                        style={{ borderColor: ACCENT, color: ACCENT }}
                        title={`Đã đạt ${stage.checkmate_threshold} điểm — về nhất 1 ván là vô địch`}
                      >
                        CHECK
                      </span>
                    ) : null}
                    {row.is_eliminated ? (
                      <span className="shrink-0 border border-[#352C4A] px-1.5 py-0.5 text-[10px] text-[#A29DB2]">
                        Loại
                      </span>
                    ) : null}
                  </div>
                </td>
                <td className="px-2 py-2.5 text-center font-display text-base font-bold tabular-nums text-[#E6E61E]">
                  {row.total_points}
                </td>
                <td className="hidden px-2 py-2.5 text-center tabular-nums sm:table-cell">
                  {row.wins}
                </td>
                <td className="hidden px-2 py-2.5 text-center tabular-nums sm:table-cell">
                  {row.top4}
                </td>
                {games.map((g, index) => (
                  <td key={g} className={`${gameColClass(index)} py-2.5`}>
                    <GamePointsCell
                      placement={row.placements[String(g)]}
                      pointsTable={stage.placement_points}
                    />
                  </td>
                ))}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
};

/* ───────── Lobby ───────── */

const LobbyCard = ({
  lobby,
  players,
  canEdit,
  onChanged,
}: {
  lobby: TftLobby;
  players: Map<number, TftPlayer>;
  canEdit: boolean;
  onChanged: () => Promise<unknown>;
}) => {
  const { token } = useAuth();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<Record<number, string>>({});
  const [matchId, setMatchId] = useState(lobby.external_match_id ?? "");
  const [busy, setBusy] = useState(false);
  const done = lobby.status === "completed";

  useEffect(() => {
    if (!editing) {
      setDraft(
        Object.fromEntries(
          lobby.seats.map((s) => [
            s.team_id,
            s.placement ? String(s.placement) : "",
          ]),
        ),
      );
    }
  }, [editing, lobby.seats]);

  const sortedSeats = useMemo(
    () =>
      [...lobby.seats].sort((a, b) =>
        done ? (a.placement ?? 99) - (b.placement ?? 99) : a.seat - b.seat,
      ),
    [lobby.seats, done],
  );

  const run = async (fn: () => Promise<unknown>, ok: string, fail: string) => {
    setBusy(true);
    try {
      await fn();
      toast.success(ok);
      setEditing(false);
      await onChanged();
    } catch (error) {
      toast.error(errorMessage(error, fail));
      if (axios.isAxiosError(error) && error.response?.status === 404)
        await onChanged();
    } finally {
      setBusy(false);
    }
  };

  const save = () =>
    run(
      () =>
        tftLobbyApi.saveResults(
          lobby.id,
          lobby.seats.map((s) => ({
            team_id: s.team_id,
            placement: draft[s.team_id] ? Number(draft[s.team_id]) : null,
          })),
          token,
        ),
      "Đã lưu kết quả lobby",
      "Không lưu được kết quả",
    );

  const importMatch = () =>
    run(
      () => tftLobbyApi.importMatch(lobby.id, matchId.trim(), token),
      "Đã lấy hạng từ trận Riot",
      "Không lấy được trận",
    );

  return (
    <div className={TOURNAMENT_PANEL_CLASS}>
      <div
        className={`${TOURNAMENT_PANEL_TITLE_CLASS} flex items-center justify-between gap-2`}
      >
        <span>Lobby {String.fromCharCode(64 + lobby.lobby_no)}</span>
        <span className="text-[11px] font-normal text-[#A29DB2]">
          {done ? "Đã có kết quả" : "Đang chờ"}
          {lobby.external_match_id ? ` · ${lobby.external_match_id}` : ""}
        </span>
      </div>
      <ul>
        {sortedSeats.map((seat) => (
          <li
            key={seat.team_id}
            className="flex min-h-11 items-center gap-2 border-b border-[#352C4A] px-3 py-1.5 last:border-b-0"
          >
            <div className="min-w-0 flex-1">
              <PlayerName player={players.get(seat.team_id)} size="sm" />
            </div>
            {editing ? (
              <select
                aria-label="Hạng"
                className={`${INPUT} w-20`}
                value={draft[seat.team_id] ?? ""}
                onChange={(e) =>
                  setDraft((d) => ({ ...d, [seat.team_id]: e.target.value }))
                }
              >
                <option value="">—</option>
                {Array.from({ length: 8 }, (_, i) => i + 1).map((p) => (
                  <option key={p} value={p}>
                    {p}
                  </option>
                ))}
              </select>
            ) : (
              <>
                <span className="w-8 text-center text-sm">
                  <PlacementCell placement={seat.placement} />
                </span>
                <span className="w-12 text-right text-xs tabular-nums text-[#A29DB2]">
                  {seat.placement ? `+${seat.points}` : ""}
                </span>
              </>
            )}
          </li>
        ))}
      </ul>
      {canEdit ? (
        <div className="space-y-2 border-t border-[#352C4A] p-3">
          <div className="flex gap-2">
            <input
              className={`${INPUT} min-w-0 flex-1`}
              placeholder="Riot match ID (VN2_…)"
              value={matchId}
              onChange={(e) => setMatchId(e.target.value)}
            />
            <button
              type="button"
              className={BTN_GHOST}
              disabled={busy || !matchId.trim()}
              onClick={importMatch}
            >
              Lấy hạng
            </button>
          </div>
          <div className="flex gap-2">
            {editing ? (
              <>
                <button
                  type="button"
                  className={`${BTN_PRIMARY} flex-1`}
                  disabled={busy}
                  onClick={save}
                >
                  Lưu
                </button>
                <button
                  type="button"
                  className={BTN_GHOST}
                  disabled={busy}
                  onClick={() => setEditing(false)}
                >
                  Huỷ
                </button>
              </>
            ) : (
              <button
                type="button"
                className={`${BTN_GHOST} flex-1`}
                onClick={() => setEditing(true)}
              >
                Nhập hạng thủ công
              </button>
            )}
          </div>
        </div>
      ) : null}
    </div>
  );
};

const RoundBlock = ({
  round,
  players,
  canEdit,
  canDelete,
  onChanged,
  onDelete,
}: {
  round: TftRound;
  players: Map<number, TftPlayer>;
  canEdit: boolean;
  canDelete: boolean;
  onChanged: () => Promise<unknown>;
  onDelete: () => void;
}) => (
  <section className="space-y-2">
    <div className="flex items-center justify-between gap-2 border-b border-[#4A4063] pb-1">
      <h4 className="text-sm font-bold">
        Ván {round.round_index}
        <span className="ml-2 text-xs font-normal text-[#A29DB2]">
          {round.lobbies.length} lobby ·{" "}
          {round.status === "completed" ? "xong" : "đang đấu"}
        </span>
      </h4>
      {canDelete ? (
        <button
          type="button"
          className="min-h-11 px-2 text-xs text-[#FF2E6E] hover:underline"
          onClick={onDelete}
        >
          Xoá ván
        </button>
      ) : null}
    </div>
    <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
      {round.lobbies.map((lobby) => (
        <LobbyCard
          key={lobby.id}
          lobby={lobby}
          players={players}
          canEdit={canEdit}
          onChanged={onChanged}
        />
      ))}
    </div>
  </section>
);

/* ───────── Lịch cắt & cấu hình vòng ───────── */

type CutDraft = { after_game: string; keep: string };

/** Gợi ý kiểu CKTG: mỗi 2 ván bỏ bớt 1 lobby (8 người) cho đến khi còn 8. */
const suggestCuts = (players: number, games: number): CutDraft[] => {
  const cuts: CutDraft[] = [];
  let remaining = players;
  for (let g = 2; g < games && remaining > 8; g += 2) {
    remaining = Math.max(8, remaining - 8);
    cuts.push({ after_game: String(g), keep: String(remaining) });
  }
  return cuts;
};

const toCutPayload = (drafts: CutDraft[]) =>
  drafts
    .map((c) => ({ after_game: Number(c.after_game), keep: Number(c.keep) }))
    .filter((c) => c.after_game > 0 && c.keep >= 2)
    .sort((a, b) => a.after_game - b.after_game);

const CutScheduleEditor = ({
  value,
  onChange,
  lockedBefore = 0,
}: {
  value: CutDraft[];
  onChange: (next: CutDraft[]) => void;
  /** Các mốc có after_game < lockedBefore (ván đã tạo) không sửa được. */
  lockedBefore?: number;
}) => {
  const update = (index: number, patch: Partial<CutDraft>) =>
    onChange(value.map((c, i) => (i === index ? { ...c, ...patch } : c)));
  return (
    <div className="space-y-2">
      <p className="text-xs text-[#A29DB2]">
        Lịch cắt (tự loại khi ván đó nhập đủ kết quả)
      </p>
      {value.length === 0 ? (
        <p className="text-xs text-[#A29DB2]">
          Không cắt — mọi người đánh đủ số ván.
        </p>
      ) : null}
      {value.map((cut, index) => {
        const locked =
          Number(cut.after_game) > 0 && Number(cut.after_game) < lockedBefore;
        return (
          <div
            key={index}
            className="flex flex-wrap items-center gap-2 text-sm"
          >
            <span className="text-[#A29DB2]">Sau ván</span>
            <input
              type="number"
              min={1}
              disabled={locked}
              className={`${INPUT} w-16 disabled:opacity-40`}
              value={cut.after_game}
              onChange={(e) => update(index, { after_game: e.target.value })}
              aria-label="Sau ván"
            />
            <span className="text-[#A29DB2]">giữ lại</span>
            <input
              type="number"
              min={2}
              disabled={locked}
              className={`${INPUT} w-20 disabled:opacity-40`}
              value={cut.keep}
              onChange={(e) => update(index, { keep: e.target.value })}
              aria-label="Số người giữ lại"
            />
            <span className="text-[#A29DB2]">người</span>
            {locked ? (
              <span className="text-[11px] text-[#A29DB2]">đã qua</span>
            ) : (
              <button
                type="button"
                className="min-h-11 px-2 text-xs text-[#FF2E6E] hover:underline"
                onClick={() => onChange(value.filter((_, i) => i !== index))}
              >
                Bỏ
              </button>
            )}
          </div>
        );
      })}
      <button
        type="button"
        className={BTN_GHOST}
        onClick={() => {
          const last = value[value.length - 1];
          onChange([
            ...value,
            {
              after_game: String((Number(last?.after_game) || 0) + 2),
              keep: String(Math.max(2, (Number(last?.keep) || 16) - 8)),
            },
          ]);
        }}
      >
        + Thêm mốc cắt
      </button>
    </div>
  );
};

const StageSettings = ({
  stage,
  onAction,
  onClose,
}: {
  stage: TftStage;
  onAction: (fn: () => Promise<unknown>, ok: string) => void;
  onClose: () => void;
}) => {
  const { token } = useAuth();
  const isSwiss = stage.stage_type === "swiss";
  const [games, setGames] = useState(String(stage.max_games));
  const [reshuffle, setReshuffle] = useState(String(stage.games_per_reshuffle));
  const [cuts, setCuts] = useState<CutDraft[]>(
    (stage.cut_schedule ?? []).map((c) => ({
      after_game: String(c.after_game),
      keep: String(c.keep),
    })),
  );
  return (
    <div className={`${TOURNAMENT_PANEL_CLASS} space-y-3 p-3`}>
      <p className="text-xs font-bold tracking-wider text-[#A29DB2]">
        CẤU HÌNH VÒNG
      </p>
      <div className="flex flex-wrap items-end gap-2">
        <label className="text-xs text-[#A29DB2]">
          Số ván (≥ {stage.rounds.length})
          <input
            type="number"
            min={Math.max(1, stage.rounds.length)}
            className={`${INPUT} mt-1 block w-24`}
            value={games}
            onChange={(e) => setGames(e.target.value)}
          />
        </label>
        {isSwiss ? (
          <label className="text-xs text-[#A29DB2]">
            Đổi lobby sau mỗi
            <input
              type="number"
              min={1}
              className={`${INPUT} mt-1 block w-24`}
              value={reshuffle}
              onChange={(e) => setReshuffle(e.target.value)}
            />
          </label>
        ) : null}
      </div>
      {isSwiss ? (
        <CutScheduleEditor
          value={cuts}
          onChange={setCuts}
          lockedBefore={stage.rounds.length}
        />
      ) : null}
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          className={BTN_PRIMARY}
          onClick={() =>
            onAction(
              () =>
                tftLobbyApi.updateStage(
                  stage.id,
                  {
                    max_games: Number(games),
                    games_per_reshuffle: Number(reshuffle),
                    cut_schedule: toCutPayload(cuts),
                  },
                  token,
                ),
              "Đã lưu cấu hình vòng",
            )
          }
        >
          Lưu cấu hình
        </button>
        <button type="button" className={BTN_GHOST} onClick={onClose}>
          Huỷ
        </button>
      </div>
    </div>
  );
};

/* ───────── Điều khiển BTC ───────── */

const StageControls = ({
  stage,
  hasFinal,
  onAction,
  onOpenFinalPicker,
}: {
  stage: TftStage;
  hasFinal: boolean;
  onAction: (fn: () => Promise<unknown>, ok: string) => void;
  onOpenFinalPicker: () => void;
}) => {
  const { token } = useAuth();
  const [editing, setEditing] = useState(false);
  const activeCount = stage.standings.filter((s) => !s.is_eliminated).length;
  const lastRound = stage.rounds[stage.rounds.length - 1];
  const roundOpen = Boolean(lastRound && lastRound.status !== "completed");
  const isSwiss = stage.stage_type === "swiss";
  const closed = stage.status === "completed";
  const nextCut = (stage.cut_schedule ?? []).find(
    (c) => c.after_game >= stage.rounds.length,
  );

  if (editing) {
    return (
      <StageSettings
        stage={stage}
        onAction={onAction}
        onClose={() => setEditing(false)}
      />
    );
  }

  return (
    <div className={`${TOURNAMENT_PANEL_CLASS} space-y-3 p-3`}>
      <p className="text-xs font-bold tracking-wider text-[#A29DB2]">
        ĐIỀU KHIỂN BTC
      </p>
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          className={BTN_PRIMARY}
          disabled={
            closed ||
            roundOpen ||
            stage.final_decided ||
            stage.rounds.length >= stage.max_games
          }
          onClick={() =>
            onAction(
              () => tftLobbyApi.nextGame(stage.id, token),
              "Đã tạo ván mới",
            )
          }
        >
          Tạo ván {stage.rounds.length + 1}
        </button>
        <button
          type="button"
          className={BTN_GHOST}
          disabled={closed}
          onClick={() => setEditing(true)}
        >
          Số ván &amp; lịch cắt
        </button>
        {isSwiss && !hasFinal ? (
          <button
            type="button"
            className={BTN_GHOST}
            disabled={roundOpen || !stage.rounds.length}
            onClick={onOpenFinalPicker}
          >
            Chọn người vào Chung kết
          </button>
        ) : null}
        {isSwiss && !hasFinal ? (
          <button
            type="button"
            className={BTN_GHOST}
            disabled={roundOpen}
            onClick={() =>
              onAction(
                () => tftLobbyApi.complete(stage.id, closed, token),
                closed ? "Đã mở lại vòng" : "Đã chốt BXH vòng",
              )
            }
          >
            {closed ? "Mở lại vòng" : "Chốt BXH (không có CK)"}
          </button>
        ) : null}
        <button
          type="button"
          className={BTN_DANGER}
          onClick={() => {
            if (
              window.confirm(
                `Xoá "${stage.name}" và toàn bộ ván/kết quả trong đó?`,
              )
            ) {
              onAction(
                () => tftLobbyApi.deleteStage(stage.id, token),
                "Đã xoá vòng",
              );
            }
          }}
        >
          Xoá vòng
        </button>
      </div>
      <p className={TOURNAMENT_PAGE_HINT_CLASS}>
        {stage.rounds.length}/{stage.max_games} ván · {activeCount} người còn
        thi đấu
        {isSwiss ? ` · đổi lobby sau mỗi ${stage.games_per_reshuffle} ván` : ""}
        {nextCut
          ? ` · lần cắt tới: sau ván ${nextCut.after_game} giữ ${nextCut.keep} người`
          : ""}
      </p>
    </div>
  );
};

const SetupPanel = ({
  tournamentId,
  entrants,
  onAction,
}: {
  tournamentId: number | string;
  entrants: number;
  onAction: (fn: () => Promise<unknown>, ok: string) => void;
}) => {
  const { token } = useAuth();
  const defaultGames = entrants > 16 ? 6 : 4;
  const [games, setGames] = useState(String(defaultGames));
  const [reshuffle, setReshuffle] = useState("2");
  const [cuts, setCuts] = useState<CutDraft[]>(() =>
    suggestCuts(entrants, defaultGames),
  );
  return (
    <div className={`${TOURNAMENT_PANEL_CLASS} space-y-3 p-4`}>
      <p className="text-sm font-bold">Thiết lập vòng lobby TFT</p>
      <p className={TOURNAMENT_PAGE_HINT_CLASS}>
        Hiện có {entrants} người chơi · {Math.max(1, Math.ceil(entrants / 8))}{" "}
        lobby. Tạo trước được: danh sách người chơi tự cập nhật theo đăng ký,
        chỉ chốt khi bấm Tạo ván 1.
      </p>
      <div className="flex flex-wrap items-end gap-2">
        <label className="text-xs text-[#A29DB2]">
          Số ván vòng điểm
          <input
            type="number"
            min={1}
            className={`${INPUT} mt-1 block w-24`}
            value={games}
            onChange={(e) => setGames(e.target.value)}
          />
        </label>
        <label className="text-xs text-[#A29DB2]">
          Đổi lobby sau mỗi
          <input
            type="number"
            min={1}
            className={`${INPUT} mt-1 block w-24`}
            value={reshuffle}
            onChange={(e) => setReshuffle(e.target.value)}
          />
        </label>
        <button
          type="button"
          className={BTN_GHOST}
          onClick={() =>
            setCuts(suggestCuts(entrants, Number(games) || defaultGames))
          }
        >
          Gợi ý lịch cắt
        </button>
      </div>
      <CutScheduleEditor value={cuts} onChange={setCuts} />
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          className={BTN_PRIMARY}
          onClick={() =>
            onAction(
              () =>
                tftLobbyApi.createStage(
                  tournamentId,
                  {
                    stage_type: "swiss",
                    max_games: Number(games),
                    games_per_reshuffle: Number(reshuffle),
                    cut_schedule: toCutPayload(cuts),
                  },
                  token,
                ),
              "Đã tạo Vòng điểm",
            )
          }
        >
          Tạo Vòng điểm
        </button>
        <button
          type="button"
          className={BTN_GHOST}
          disabled={entrants < 2 || entrants > 8}
          title={entrants > 8 ? "Chỉ dùng khi ≤ 8 người" : undefined}
          onClick={() =>
            onAction(
              () =>
                tftLobbyApi.createStage(
                  tournamentId,
                  { stage_type: "grand_final" },
                  token,
                ),
              "Đã tạo Chung kết Checkmate",
            )
          }
        >
          Vào thẳng Chung kết (≤ 8 người)
        </button>
      </div>
    </div>
  );
};

const ScoreControlLink = ({ href }: { href: string }) => (
  <Link
    to={href}
    className="flex min-h-11 items-center justify-between gap-2 border border-[#4A4063] px-3 text-sm font-semibold hover:bg-white/5"
  >
    <span>Nhập điểm &amp; điều khiển vòng TFT</span>
    <span aria-hidden>Score Control →</span>
  </Link>
);

/* ───────── Chọn người vào Chung kết ───────── */

const FINAL_SIZE = 8;

const FinalPicker = ({
  stage,
  players,
  tournamentId,
  onCancel,
  onAction,
}: {
  stage: TftStage;
  players: Map<number, TftPlayer>;
  tournamentId: number | string;
  onCancel: () => void;
  onAction: (fn: () => Promise<unknown>, ok: string) => void;
}) => {
  const { token } = useAuth();
  const [picked, setPicked] = useState<number[]>(() =>
    stage.standings
      .filter((r) => !r.is_eliminated)
      .slice(0, FINAL_SIZE)
      .map((r) => r.team_id),
  );
  const toggle = (teamId: number) =>
    setPicked((prev) =>
      prev.includes(teamId)
        ? prev.filter((id) => id !== teamId)
        : prev.length >= FINAL_SIZE
          ? prev
          : [...prev, teamId],
    );

  return (
    <div className={`${TOURNAMENT_PANEL_CLASS} space-y-3 p-3`}>
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs font-bold tracking-wider text-[#A29DB2]">
          CHỌN NGƯỜI VÀO CHUNG KẾT
        </p>
        <span className="text-sm font-bold tabular-nums">
          {picked.length}/{FINAL_SIZE}
        </span>
      </div>
      <p className={TOURNAMENT_PAGE_HINT_CLASS}>
        Mặc định là top {FINAL_SIZE} Vòng điểm. Bỏ chọn người vắng mặt rồi chọn
        người kế tiếp thay vào. Hạt giống chung kết xếp theo thứ hạng Vòng điểm.
      </p>
      <ul className="max-h-[420px] overflow-y-auto border-t border-[#352C4A]">
        {stage.standings.map((row) => {
          const checked = picked.includes(row.team_id);
          const full = !checked && picked.length >= FINAL_SIZE;
          return (
            <li key={row.team_id} className="border-b border-[#352C4A]">
              <label
                className={`flex min-h-11 cursor-pointer items-center gap-3 px-2 py-1.5 ${
                  full
                    ? "cursor-not-allowed opacity-40"
                    : "hover:bg-white/5"
                }`}
              >
                <input
                  type="checkbox"
                  className="h-5 w-5 shrink-0 accent-[#E6E61E]"
                  checked={checked}
                  disabled={full}
                  onChange={() => toggle(row.team_id)}
                />
                <span className="w-6 shrink-0 text-center text-xs tabular-nums text-[#A29DB2]">
                  {row.rank}
                </span>
                <div className="min-w-0 flex-1">
                  <PlayerName player={players.get(row.team_id)} size="sm" />
                </div>
                {row.is_eliminated ? (
                  <span className="text-[10px] text-[#A29DB2]">Đã loại</span>
                ) : null}
                <span className="w-10 text-right text-sm font-bold tabular-nums">
                  {row.total_points}
                </span>
              </label>
            </li>
          );
        })}
      </ul>
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          className={BTN_PRIMARY}
          disabled={picked.length < 2}
          onClick={() =>
            onAction(
              () =>
                tftLobbyApi.createStage(
                  tournamentId,
                  { stage_type: "grand_final", team_ids: picked },
                  token,
                ),
              "Đã tạo Chung kết Checkmate",
            )
          }
        >
          Tạo Chung kết ({picked.length} người)
        </button>
        <button type="button" className={BTN_GHOST} onClick={onCancel}>
          Huỷ
        </button>
      </div>
    </div>
  );
};

/* ───────── Main ───────── */

const TftLobbyBoard = ({
  tournamentId,
  fallback,
  manage = false,
  milestones,
}: {
  tournamentId?: number | string;
  fallback: ReactNode;
  /** true = trang Score Control (nhập điểm, điều khiển vòng); false = chỉ xem. */
  manage?: boolean;
  /** Lịch trình giải — để hiện ngày đánh dưới mỗi cột ván. */
  milestones?: TftMilestone[] | null;
}) => {
  const { token } = useAuth();
  const queryClient = useQueryClient();
  const queryKey = tftLobbyQueryKey(tournamentId);
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: [...queryKey, Boolean(token)],
    enabled: Boolean(tournamentId),
    queryFn: () => fetchTftLobbyState(tournamentId!, token),
    staleTime: 0,
    refetchOnMount: "always",
    refetchOnWindowFocus: true,
  });
  const [activeStageId, setActiveStageId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [pickingFinal, setPickingFinal] = useState(false);
  const canManage = manage && Boolean(data?.can_manage);
  const scoreControlHref = `/ops/score-control?tournamentId=${tournamentId ?? ""}`;

  const players = useMemo(
    () => new Map((data?.players ?? []).map((p) => [Number(p.team_id), p])),
    [data?.players],
  );
  const stages = data?.stages ?? [];
  const stage =
    stages.find((s) => String(s.id) === activeStageId) ??
    stages[stages.length - 1] ??
    null;
  const swissDates = useMemo(
    () => buildGameDates(milestones, "swiss"),
    [milestones],
  );
  const finalDates = useMemo(
    () => buildGameDates(milestones, "grand_final"),
    [milestones],
  );

  const reload = async () => {
    await refetch();
    void queryClient.invalidateQueries({
      queryKey: ["tournament-leaderboard"],
    });
  };

  const onAction = async (fn: () => Promise<unknown>, ok: string) => {
    if (busy) return;
    setBusy(true);
    try {
      await fn();
      toast.success(ok);
      setActiveStageId(null);
      setPickingFinal(false);
      await reload();
    } catch (error) {
      toast.error(errorMessage(error, "Thao tác thất bại"));
      if (axios.isAxiosError(error) && error.response?.status === 404)
        await reload();
    } finally {
      setBusy(false);
    }
  };

  if (isLoading)
    return <PageLoader label="Đang tải BXH TFT..." fullScreen={false} />;
  if (isError || !data) return <>{fallback}</>;

  if (!stages.length) {
    return (
      <div className="space-y-4">
        {!manage && data.can_manage ? (
          <ScoreControlLink href={scoreControlHref} />
        ) : null}
        {canManage ? (
          <SetupPanel
            tournamentId={tournamentId!}
            entrants={data.entrants_count}
            onAction={onAction}
          />
        ) : null}
        <PreviewStandingsTable players={data.players ?? []} gameDates={swissDates} />
      </div>
    );
  }

  const champion = stage?.champion_team_id
    ? players.get(stage.champion_team_id)
    : null;
  const hasFinal = stages.some((s) => s.stage_type === "grand_final");
  const rounds = [...(stage?.rounds ?? [])].reverse();

  return (
    <div
      className={`space-y-5 ${busy ? "pointer-events-none opacity-70" : ""}`}
    >
      {!manage && data.can_manage ? (
        <ScoreControlLink href={scoreControlHref} />
      ) : null}
      {stages.length > 1 ? (
        <div className="flex flex-wrap">
          {stages.map((s) => (
            <button
              key={s.id}
              type="button"
              className={`${TOURNAMENT_SUBTAB_BASE} [&+&]:-ml-px ${
                String(s.id) === String(stage?.id)
                  ? TOURNAMENT_SUBTAB_ACTIVE
                  : TOURNAMENT_SUBTAB_INACTIVE
              }`}
              onClick={() => setActiveStageId(String(s.id))}
            >
              {s.name}
            </button>
          ))}
        </div>
      ) : null}

      {stage ? (
        <>
          <header className="border-t-2 border-[#4A4063] pt-2">
            <h3 className="text-lg font-extrabold">{stage.name}</h3>
          </header>

          {champion ? (
            <div
              className="flex items-center gap-3 border p-3"
              style={{ borderColor: ACCENT }}
            >
              <span className="text-2xl" aria-hidden>
                🏆
              </span>
              <div className="min-w-0">
                <p
                  className="text-xs font-bold tracking-wider"
                  style={{ color: ACCENT }}
                >
                  VÔ ĐỊCH
                </p>
                <PlayerName player={champion} />
              </div>
            </div>
          ) : null}

          <StandingsTable
            stage={stage}
            players={players}
            gameDates={stage.stage_type === "grand_final" ? finalDates : swissDates}
          />

          {canManage ? (
            <StageControls
              stage={stage}
              hasFinal={hasFinal}
              onAction={onAction}
              onOpenFinalPicker={() => setPickingFinal(true)}
            />
          ) : null}

          {canManage &&
          pickingFinal &&
          stage.stage_type === "swiss" &&
          !hasFinal ? (
            <FinalPicker
              stage={stage}
              players={players}
              tournamentId={tournamentId!}
              onCancel={() => setPickingFinal(false)}
              onAction={onAction}
            />
          ) : null}

          {/* Trang xem (BXH) chỉ hiện tổng điểm; lobby từng ván chỉ hiện ở Score Control. */}
          {manage ? (
            <div className="space-y-5">
              {rounds.map((round, index) => (
                <RoundBlock
                  key={round.id}
                  round={round}
                  players={players}
                  canEdit={canManage && stage.status !== "completed"}
                  canDelete={canManage && index === 0}
                  onChanged={reload}
                  onDelete={() => {
                    if (
                      window.confirm(
                        `Xoá ván ${round.round_index} và kết quả của ván này?`,
                      )
                    ) {
                      void onAction(
                        () => tftLobbyApi.deleteRound(round.id, token),
                        "Đã xoá ván",
                      );
                    }
                  }}
                />
              ))}
            </div>
          ) : null}
        </>
      ) : null}
    </div>
  );
};

export default TftLobbyBoard;
