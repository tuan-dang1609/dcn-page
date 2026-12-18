import { Elysia } from "elysia";
import { pool } from "../../utils/db.js";
import middleware from "../../utils/middleware.js";
import { fetchTftMatchData } from "../../utils/bigtournamentClient.js";
import { scheduleTournamentResultsRecalculate } from "../../utils/tournamentRanking.js";
import {
  DEFAULT_TFT_POINTS,
  LOBBY_SIZE,
  loadTftTournamentData,
  normalizePointsTable,
  pointsForPlacement,
  shuffle,
  snakeSeed,
  syncStageTotals,
  toId,
  normalizeCutSchedule,
  ensureTftSchema,
} from "../../utils/tftLobby.js";

/**
 * /api/tournaments/tft — vòng lobby TFT cho giải cá nhân.
 *   GET    /:tournament_id                 trạng thái + BXH từng stage
 *   POST   /:tournament_id/stages          tạo Vòng điểm (swiss) hoặc Chung kết Checkmate (grand_final)
 *   PATCH  /stages/:stage_id               sửa cấu hình stage
 *   DELETE /stages/:stage_id               xoá stage (và toàn bộ ván)
 *   POST   /stages/:stage_id/next-game     tạo ván tiếp theo (chia lobby snake)
 *   POST   /stages/:stage_id/cut           giữ top N, loại phần còn lại
 *   POST   /stages/:stage_id/complete      kết thúc stage
 *   DELETE /rounds/:round_id               xoá ván (chỉ ván mới nhất)
 *   PUT    /lobbies/:lobby_id/results      nhập hạng thủ công
 *   POST   /lobbies/:lobby_id/import       lấy hạng từ Riot match ID
 */

const TAG = "TFT Lobby";
/** Chỉ role ADMIN (roles.id = 1) được nhập điểm / điều khiển vòng TFT. */
const ADMIN_ROLE_ID = 1;

const tftLobbyRouter = new Elysia().derive(middleware.deriveAuthContext);

const loadTournament = async (tournamentId, db = pool) => {
  const { rows } = await db.query(
    `SELECT id, created_by, registration_mode FROM tournaments WHERE id = $1`,
    [tournamentId],
  );
  return rows[0] ?? null;
};

const canManage = (user, tournament) =>
  Boolean(user && tournament && Number(user.role_id) === ADMIN_ROLE_ID);

class HttpError extends Error {
  constructor(status, message, extra) {
    super(message);
    this.status = status;
    this.extra = extra;
  }
}

const fail = (status, message, extra) => {
  throw new HttpError(status, message, extra);
};

/** Chạy handler ghi DB trong transaction, kiểm tra quyền theo tournament_id. */
const withManagedTx = async ({ set, user, resolveTournamentId }, work) => {
  if (!user) {
    set.status = 401;
    return { error: "Unauthorized" };
  }
  const client = await pool.connect();
  let tournamentId = null;
  await ensureTftSchema();
  try {
    await client.query("BEGIN");
    tournamentId = await resolveTournamentId(client);
    if (!tournamentId) {
      fail(404, "Vòng / ván / lobby này không còn (có thể đã bị xoá) — trang đã được tải lại");
    }
    const tournament = await loadTournament(tournamentId, client);
    if (!tournament) fail(404, "Tournament not found");
    if (!canManage(user, tournament)) {
      fail(403, "Chỉ admin mới được nhập điểm / thao tác vòng TFT");
    }
    const result = await work(client, tournament);
    await client.query("COMMIT");
    scheduleTournamentResultsRecalculate(tournamentId)?.catch?.((error) =>
      console.error("[tft] recalc results failed", error),
    );
    return result;
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    if (error instanceof HttpError) {
      set.status = error.status;
      return { error: error.message, ...(error.extra ?? {}) };
    }
    console.error("[tft] error", error);
    set.status = 500;
    return { error: error instanceof Error ? error.message : "Lỗi máy chủ" };
  } finally {
    client.release();
  }
};

const loadStage = async (client, stageId, lock = false) => {
  const { rows } = await client.query(
    `SELECT * FROM tft_stages WHERE id = $1 ${lock ? "FOR UPDATE" : ""}`,
    [stageId],
  );
  return rows[0] ?? null;
};

const stageTournamentId = (stageId) => async (client) => {
  const { rows } = await client.query(
    `SELECT tournament_id FROM tft_stages WHERE id = $1`,
    [stageId],
  );
  return toId(rows[0]?.tournament_id);
};

/** Người chơi của giải: ưu tiên đã check-in; chưa ai check-in thì lấy tất cả. */
const loadEntrants = async (client, tournamentId) => {
  const { rows } = await client.query(
    `SELECT DISTINCT tt.team_id, COALESCE(tt."isCheckedIn", false) AS checked_in,
            (t.check_in_start IS NOT NULL AND t.check_in_end IS NOT NULL) AS has_check_in
     FROM tournament_teams tt
     JOIN tournaments t ON t.id = tt.tournament_id
     WHERE tt.tournament_id = $1`,
    [tournamentId],
  );
  const all = rows.map((r) => toId(r.team_id));
  // Giải không có check-in → mọi người đăng ký đều được xếp lobby.
  if (!rows[0]?.has_check_in) return all;
  const checked = rows.filter((r) => r.checked_in).map((r) => toId(r.team_id));
  return checked.length ? checked : all;
};

/**
 * Vòng điểm chưa có ván nào: danh sách người chơi = người đăng ký hiện tại
 * (thêm người mới đăng ký, bỏ người đã huỷ). Trả về danh sách team_id sau khi đồng bộ.
 */
const syncSwissRoster = async (client, stage) => {
  const entrants = await loadEntrants(client, stage.tournament_id);
  const wanted = new Set(entrants);
  const { rows } = await client.query(
    `SELECT team_id FROM tft_player_totals WHERE stage_id = $1`,
    [stage.id],
  );
  const current = new Set(rows.map((r) => toId(r.team_id)));
  const removed = [...current].filter((id) => !wanted.has(id));
  if (removed.length) {
    await client.query(
      `DELETE FROM tft_player_totals WHERE stage_id = $1 AND team_id = ANY($2::bigint[])`,
      [stage.id, removed],
    );
  }
  for (const teamId of entrants) {
    if (current.has(teamId)) continue;
    await client.query(
      `INSERT INTO tft_player_totals (tournament_id, stage_id, team_id, total_points, wins,
         top4, games_played, placement_counts, is_eliminated)
       VALUES ($1, $2, $3, 0, 0, 0, 0, '{}'::jsonb, false)`,
      [stage.tournament_id, stage.id, teamId],
    );
  }
  return entrants;
};

const loadPlayers = async (db, tournamentId) => {
  const { rows } = await db.query(
    `SELECT DISTINCT ON (tt.team_id)
       tt.team_id, t.name, u.id AS user_id, u.nickname, u.riot_account,
       u.profile_picture, u.riot_puuid_tft
     FROM tournament_teams tt
     JOIN teams t ON t.id = tt.team_id
     LEFT JOIN tournament_team_players ttp ON ttp.tournament_team_id = tt.id
     LEFT JOIN users u ON u.id = ttp.user_id
     WHERE tt.tournament_id = $1
     ORDER BY tt.team_id, ttp.user_id`,
    [tournamentId],
  );
  return rows;
};

const readStageConfig = (body, fallback = {}) => {
  const num = (value, def, min, max) => {
    const n = Number(value);
    if (!Number.isFinite(n)) return def;
    return Math.min(max, Math.max(min, Math.round(n)));
  };
  return {
    name: String(body?.name ?? fallback.name ?? "").trim().slice(0, 120),
    games_per_reshuffle: num(
      body?.games_per_reshuffle,
      fallback.games_per_reshuffle ?? 2,
      1,
      20,
    ),
    checkmate_threshold: num(
      body?.checkmate_threshold,
      fallback.checkmate_threshold ?? 20,
      1,
      100,
    ),
    max_games: num(body?.max_games, fallback.max_games ?? 6, 1, 30),
    cut_schedule: normalizeCutSchedule(body?.cut_schedule ?? fallback.cut_schedule ?? []),
    placement_points: normalizePointsTable(
      body?.placement_points ?? fallback.placement_points ?? DEFAULT_TFT_POINTS,
    ),
  };
};

/** Lịch cắt hợp lệ: sau ván 1..max_games, số người giữ lại giảm dần và nhỏ hơn số người hiện có. */
const validateCutSchedule = (cuts, maxGames, playerCount) => {
  let prev = playerCount;
  for (const cut of cuts) {
    if (cut.after_game > maxGames) {
      fail(400, `Lịch cắt: ván ${cut.after_game} vượt quá số ván (${maxGames})`);
    }
    if (prev && cut.keep >= prev) {
      fail(400, `Lịch cắt: sau ván ${cut.after_game} phải giữ ít hơn ${prev} người`);
    }
    prev = cut.keep;
  }
};

const createRoundWithLobbies = async (client, stage, roundIndex, lobbies) => {
  const { rows } = await client.query(
    `INSERT INTO tft_rounds (stage_id, tournament_id, round_index, label, game_index, status)
     VALUES ($1, $2, $3, $4, $3, 'scheduled') RETURNING *`,
    [stage.id, stage.tournament_id, roundIndex, `Ván ${roundIndex}`],
  );
  const round = rows[0];
  for (let i = 0; i < lobbies.length; i += 1) {
    const { rows: lobbyRows } = await client.query(
      `INSERT INTO tft_lobbies (round_id, tournament_id, lobby_no, status)
       VALUES ($1, $2, $3, 'scheduled') RETURNING id`,
      [round.id, stage.tournament_id, i + 1],
    );
    const lobbyId = lobbyRows[0].id;
    for (let s = 0; s < lobbies[i].length; s += 1) {
      await client.query(
        `INSERT INTO tft_lobby_seats (lobby_id, tournament_id, team_id, seat, placement, points)
         VALUES ($1, $2, $3, $4, NULL, 0)`,
        [lobbyId, stage.tournament_id, lobbies[i][s], s + 1],
      );
    }
  }
  return round;
};

/** Sau khi lưu hạng: cập nhật trạng thái lobby / ván / stage + cache tổng điểm. */
const afterResultsSaved = async (client, lobbyId) => {
  const { rows } = await client.query(
    `SELECT l.id, l.round_id, r.stage_id,
            COUNT(*) FILTER (WHERE s.placement IS NULL) AS missing
     FROM tft_lobbies l
     JOIN tft_rounds r ON r.id = l.round_id
     JOIN tft_lobby_seats s ON s.lobby_id = l.id
     WHERE l.id = $1
     GROUP BY l.id, l.round_id, r.stage_id`,
    [lobbyId],
  );
  const info = rows[0];
  const complete = Number(info.missing) === 0;
  await client.query(
    `UPDATE tft_lobbies SET status = $2, completed_at = CASE WHEN $2 = 'completed' THEN now() ELSE NULL END
     WHERE id = $1`,
    [lobbyId, complete ? "completed" : "scheduled"],
  );
  const { rows: pending } = await client.query(
    `SELECT COUNT(*) AS n FROM tft_lobbies WHERE round_id = $1 AND status <> 'completed'`,
    [info.round_id],
  );
  await client.query(`UPDATE tft_rounds SET status = $2 WHERE id = $1`, [
    info.round_id,
    Number(pending[0].n) === 0 ? "completed" : "scheduled",
  ]);

  const stage = await loadStage(client, info.stage_id);
  const computed = await syncStageTotals(client, stage);
  if (stage.stage_type === "grand_final") {
    await client.query(`UPDATE tft_stages SET status = $2 WHERE id = $1`, [
      stage.id,
      computed.final_decided ? "completed" : "active",
    ]);
  }
  return computed;
};

const loadLobbyForWrite = async (client, lobbyId) => {
  const { rows } = await client.query(
    `SELECT l.*, r.stage_id, r.round_index, st.placement_points, st.status AS stage_status,
            st.stage_type
     FROM tft_lobbies l
     JOIN tft_rounds r ON r.id = l.round_id
     JOIN tft_stages st ON st.id = r.stage_id
     WHERE l.id = $1
     FOR UPDATE OF l`,
    [lobbyId],
  );
  const lobby = rows[0];
  if (!lobby) fail(404, "Không tìm thấy lobby");
  const { rows: seats } = await client.query(
    `SELECT * FROM tft_lobby_seats WHERE lobby_id = $1 ORDER BY seat`,
    [lobbyId],
  );
  return { lobby, seats };
};

const saveLobbyPlacements = async (client, lobby, seats, placementByTeam) => {
  const used = new Set();
  for (const seat of seats) {
    const placement = placementByTeam.get(toId(seat.team_id));
    if (placement === undefined || placement === null) continue;
    if (!Number.isInteger(placement) || placement < 1 || placement > LOBBY_SIZE) {
      fail(400, `Hạng không hợp lệ (1–${LOBBY_SIZE})`);
    }
    if (used.has(placement)) fail(400, `Hạng ${placement} bị trùng trong lobby`);
    used.add(placement);
  }
  for (const seat of seats) {
    const placement = placementByTeam.get(toId(seat.team_id)) ?? null;
    await client.query(
      `UPDATE tft_lobby_seats SET placement = $2, points = $3 WHERE id = $1`,
      [
        seat.id,
        placement,
        placement ? pointsForPlacement(lobby.placement_points, placement) : 0,
      ],
    );
  }
};

/* ───────────── GET ───────────── */

tftLobbyRouter.get(
  "/:tournament_id",
  async ({ params, set, user }) => {
    const tournamentId = toId(params.tournament_id);
    if (!tournamentId) {
      set.status = 400;
      return { error: "tournament_id không hợp lệ" };
    }
    const tournament = await loadTournament(tournamentId);
    if (!tournament) {
      set.status = 404;
      return { error: "Tournament not found" };
    }
    const [{ stages: rawStages }, players, entrants] = await Promise.all([
      loadTftTournamentData(tournamentId),
      loadPlayers(pool, tournamentId),
      loadEntrants(pool, tournamentId),
    ]);
    // Vòng điểm chưa đánh ván nào: hiện theo người đăng ký hiện tại (chốt lúc tạo Ván 1).
    const stages = rawStages.map((stage) =>
      stage.stage_type === "swiss" && !stage.rounds?.length
        ? {
            ...stage,
            standings: entrants.map((teamId) => ({
              team_id: teamId,
              rank: null,
              total_points: 0,
              games_played: 0,
              wins: 0,
              top4: 0,
              placement_counts: Array(LOBBY_SIZE).fill(0),
              placements: {},
              is_eliminated: false,
              eliminated_after_game: null,
              in_check: false,
              is_champion: false,
            })),
          }
        : stage,
    );
    return {
      tournament_id: tournamentId,
      can_manage: canManage(user, tournament),
      registration_mode: tournament.registration_mode ?? "org",
      entrants_count: entrants.length,
      players: players.map((p) => ({
        team_id: toId(p.team_id),
        user_id: toId(p.user_id),
        name: p.nickname || p.name,
        riot_account: p.riot_account ?? null,
        profile_picture: p.profile_picture ?? null,
      })),
      stages,
    };
  },
  { tags: [TAG], summary: "Trạng thái vòng lobby TFT + BXH" },
);

/* ───────────── Stage ───────────── */

tftLobbyRouter.post(
  "/:tournament_id/stages",
  async ({ params, body, set, user }) => {
    const tournamentId = toId(params.tournament_id);
    return withManagedTx(
      { set, user, resolveTournamentId: async () => tournamentId },
      async (client) => {
        const stageType = body?.stage_type === "grand_final" ? "grand_final" : "swiss";
        const { rows: existing } = await client.query(
          `SELECT * FROM tft_stages WHERE tournament_id = $1 ORDER BY id`,
          [tournamentId],
        );
        if (existing.some((s) => s.stage_type === stageType)) {
          fail(409, stageType === "swiss" ? "Đã có Vòng điểm" : "Đã có Chung kết");
        }

        let entrants;
        if (stageType === "swiss") {
          // Tạo trước được (kể cả khi còn mở đăng ký): danh sách người chơi còn tự cập nhật
          // theo đăng ký cho tới lúc tạo Ván 1 — xem syncSwissRoster.
          entrants = shuffle(await loadEntrants(client, tournamentId));
        } else {
          const swiss = existing.find((s) => s.stage_type === "swiss");
          const top = Math.min(LOBBY_SIZE, Math.max(2, Number(body?.top) || LOBBY_SIZE));
          if (swiss) {
            const { rows: pending } = await client.query(
              `SELECT COUNT(*) AS n FROM tft_rounds WHERE stage_id = $1 AND status <> 'completed'`,
              [swiss.id],
            );
            if (Number(pending[0].n) > 0) fail(400, "Vòng điểm còn ván chưa nhập kết quả");
            const computed = await syncStageTotals(client, swiss);
            const chosen = Array.isArray(body?.team_ids)
              ? [...new Set(body.team_ids.map(toId).filter(Boolean))]
              : null;
            if (chosen) {
              // BTC tự chọn (vd. có người vắng) — hạt giống vẫn theo thứ hạng Vòng điểm.
              if (chosen.length > LOBBY_SIZE) fail(400, `Chung kết tối đa ${LOBBY_SIZE} người`);
              const inSwiss = new Set(computed.standings.map((r) => r.team_id));
              const stranger = chosen.find((id) => !inSwiss.has(id));
              if (stranger) fail(400, "Có người được chọn không thuộc Vòng điểm");
              entrants = computed.standings
                .filter((r) => chosen.includes(r.team_id))
                .map((r) => r.team_id);
            } else {
              entrants = computed.standings
                .filter((r) => !r.is_eliminated)
                .slice(0, top)
                .map((r) => r.team_id);
            }
            await client.query(`UPDATE tft_stages SET status = 'completed' WHERE id = $1`, [
              swiss.id,
            ]);
          } else {
            entrants = (await loadEntrants(client, tournamentId)).slice(0, top);
          }
          if (entrants.length < 2) fail(400, "Không đủ người vào Chung kết");
        }

        const defaults =
          stageType === "swiss"
            ? { name: "Vòng điểm", games_per_reshuffle: 2, max_games: 6, checkmate_threshold: 20 }
            : { name: "Chung kết Checkmate", games_per_reshuffle: 1, max_games: 8, checkmate_threshold: 20 };
        const cfg = readStageConfig(body, defaults);
        // Số người còn đổi tới Ván 1 → giờ chỉ kiểm tra số ván; số người giữ lại kiểm tra lúc tạo Ván 1.
        if (stageType === "swiss") validateCutSchedule(cfg.cut_schedule, cfg.max_games, 0);
        const { rows } = await client.query(
          `INSERT INTO tft_stages (tournament_id, stage_type, name, games_per_reshuffle,
             checkmate_threshold, max_games, placement_points, status, cut_schedule)
           VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, 'active', $8::jsonb) RETURNING *`,
          [
            tournamentId,
            stageType,
            cfg.name || defaults.name,
            cfg.games_per_reshuffle,
            cfg.checkmate_threshold,
            cfg.max_games,
            JSON.stringify(cfg.placement_points),
            JSON.stringify(stageType === "swiss" ? cfg.cut_schedule : []),
          ],
        );
        const stage = rows[0];
        for (const teamId of entrants) {
          await client.query(
            `INSERT INTO tft_player_totals (tournament_id, stage_id, team_id, total_points, wins,
               top4, games_played, placement_counts, is_eliminated)
             VALUES ($1, $2, $3, 0, 0, 0, 0, '{}'::jsonb, false)`,
            [tournamentId, stage.id, teamId],
          );
        }
        return { stage, players: entrants.length };
      },
    );
  },
  { tags: [TAG], summary: "Tạo Vòng điểm / Chung kết Checkmate" },
);

tftLobbyRouter.patch(
  "/stages/:stage_id",
  async ({ params, body, set, user }) => {
    const stageId = toId(params.stage_id);
    return withManagedTx(
      { set, user, resolveTournamentId: stageTournamentId(stageId) },
      async (client) => {
        const stage = await loadStage(client, stageId, true);
        const cfg = readStageConfig(body, {
          ...stage,
          placement_points: normalizePointsTable(stage.placement_points),
        });
        const { rows: roundRows } = await client.query(
          `SELECT COUNT(*)::int AS n FROM tft_rounds WHERE stage_id = $1`,
          [stageId],
        );
        const roundsCreated = Number(roundRows[0].n);
        if (cfg.max_games < roundsCreated) {
          fail(400, `Đã tạo ${roundsCreated} ván — số ván không được nhỏ hơn`);
        }
        if (stage.stage_type === "swiss") {
          const { rows: cnt } = await client.query(
            `SELECT COUNT(*)::int AS n FROM tft_player_totals WHERE stage_id = $1`,
            [stageId],
          );
          // Chưa có ván nào thì danh sách người chơi chưa chốt → chưa so với số người.
          validateCutSchedule(
            cfg.cut_schedule,
            cfg.max_games,
            roundsCreated ? Number(cnt[0].n) : 0,
          );
          // Các lần cắt trước ván đã tạo thì không đổi được nữa (lobby đã chia theo đó).
          const lockedOld = normalizeCutSchedule(stage.cut_schedule).filter((c) => c.after_game < roundsCreated);
          const lockedNew = cfg.cut_schedule.filter((c) => c.after_game < roundsCreated);
          if (JSON.stringify(lockedOld) !== JSON.stringify(lockedNew)) {
            fail(400, "Không sửa được lần cắt của các ván đã qua");
          }
        } else {
          cfg.cut_schedule = [];
        }
        const { rows } = await client.query(
          `UPDATE tft_stages SET name = $2, games_per_reshuffle = $3, checkmate_threshold = $4,
             max_games = $5, placement_points = $6::jsonb, cut_schedule = $7::jsonb
           WHERE id = $1 RETURNING *`,
          [
            stageId,
            cfg.name || stage.name,
            cfg.games_per_reshuffle,
            cfg.checkmate_threshold,
            cfg.max_games,
            JSON.stringify(cfg.placement_points),
            JSON.stringify(cfg.cut_schedule),
          ],
        );
        // Điểm từng ghế tính lại theo bảng điểm mới.
        await client.query(
          `UPDATE tft_lobby_seats s
           SET points = COALESCE((($2::jsonb) ->> (s.placement - 1))::int, 0)
           FROM tft_lobbies l JOIN tft_rounds r ON r.id = l.round_id
           WHERE l.id = s.lobby_id AND r.stage_id = $1 AND s.placement IS NOT NULL`,
          [stageId, JSON.stringify(cfg.placement_points)],
        );
        await syncStageTotals(client, rows[0]);
        return { stage: rows[0] };
      },
    );
  },
  { tags: [TAG], summary: "Sửa cấu hình stage" },
);

tftLobbyRouter.delete(
  "/stages/:stage_id",
  async ({ params, set, user }) => {
    const stageId = toId(params.stage_id);
    return withManagedTx(
      { set, user, resolveTournamentId: stageTournamentId(stageId) },
      async (client) => {
        const stage = await loadStage(client, stageId, true);
        if (stage.stage_type === "swiss") {
          const { rows } = await client.query(
            `SELECT 1 FROM tft_stages WHERE tournament_id = $1 AND stage_type = 'grand_final'`,
            [stage.tournament_id],
          );
          if (rows.length) fail(400, "Xoá Chung kết trước khi xoá Vòng điểm");
        } else {
          await client.query(
            `UPDATE tft_stages SET status = 'active'
             WHERE tournament_id = $1 AND stage_type = 'swiss'`,
            [stage.tournament_id],
          );
        }
        await client.query(`DELETE FROM tft_stages WHERE id = $1`, [stageId]);
        return { deleted: true };
      },
    );
  },
  { tags: [TAG], summary: "Xoá stage" },
);

tftLobbyRouter.post(
  "/stages/:stage_id/next-game",
  async ({ params, set, user }) => {
    const stageId = toId(params.stage_id);
    return withManagedTx(
      { set, user, resolveTournamentId: stageTournamentId(stageId) },
      async (client) => {
        const stage = await loadStage(client, stageId, true);
        if (stage.status === "completed") fail(400, "Stage đã kết thúc");

        const { rows: rounds } = await client.query(
          `SELECT * FROM tft_rounds WHERE stage_id = $1 ORDER BY round_index`,
          [stageId],
        );
        const last = rounds[rounds.length - 1] ?? null;
        if (last && last.status !== "completed") {
          fail(400, `Ván ${last.round_index} chưa nhập đủ kết quả`);
        }
        if (rounds.length >= Number(stage.max_games)) {
          fail(400, `Đã đủ ${stage.max_games} ván của stage này`);
        }

        if (stage.stage_type === "swiss" && !last) {
          // Ván 1: chốt danh sách người chơi theo đăng ký hiện tại, rồi mới kiểm tra lịch cắt.
          const roster = await syncSwissRoster(client, stage);
          if (roster.length < 2) fail(400, "Cần ít nhất 2 người chơi đã đăng ký");
          validateCutSchedule(
            normalizeCutSchedule(stage.cut_schedule),
            Number(stage.max_games),
            roster.length,
          );
        }

        const computed = await syncStageTotals(client, stage);
        if (stage.stage_type === "grand_final" && computed.final_decided) {
          fail(400, "Chung kết đã có nhà vô địch");
        }
        const active = computed.standings.filter((r) => !r.is_eliminated);
        if (active.length < 2) fail(400, "Không đủ người chơi");
        const activeIds = active.map((r) => r.team_id);
        const roundIndex = (toId(last?.round_index) ?? 0) + 1;

        let lobbies = null;
        const perBlock = Math.max(1, Number(stage.games_per_reshuffle) || 1);
        const isReseedGame = !last || (roundIndex - 1) % perBlock === 0;
        if (!isReseedGame && last) {
          // Giữ nguyên lobby của ván trước nếu không ai bị loại giữa chừng.
          const { rows: prevSeats } = await client.query(
            `SELECT l.lobby_no, s.team_id, s.seat
             FROM tft_lobbies l JOIN tft_lobby_seats s ON s.lobby_id = l.id
             WHERE l.round_id = $1 ORDER BY l.lobby_no, s.seat`,
            [last.id],
          );
          const prevIds = prevSeats.map((s) => toId(s.team_id));
          const sameSet =
            prevIds.length === activeIds.length &&
            prevIds.every((id) => activeIds.includes(id));
          if (sameSet) {
            const grouped = new Map();
            for (const s of prevSeats) {
              const key = Number(s.lobby_no);
              if (!grouped.has(key)) grouped.set(key, []);
              grouped.get(key).push(toId(s.team_id));
            }
            lobbies = [...grouped.keys()].sort((a, b) => a - b).map((k) => grouped.get(k));
          }
        }
        if (!lobbies) {
          // Ván đầu: thứ tự lúc tạo stage (Vòng điểm random, Chung kết theo hạng Vòng điểm); sau đó snake theo BXH.
          let seedOrder = activeIds;
          if (!last && stage.stage_type === "swiss") {
            seedOrder = shuffle(activeIds); // Ván 1 Vòng điểm chia ngẫu nhiên
          } else if (!last) {
            const { rows } = await client.query(
              `SELECT team_id FROM tft_player_totals WHERE stage_id = $1 AND NOT is_eliminated ORDER BY id`,
              [stageId],
            );
            seedOrder = rows.map((r) => toId(r.team_id));
          }
          lobbies = snakeSeed(seedOrder);
        }

        const round = await createRoundWithLobbies(client, stage, roundIndex, lobbies);
        return { round, lobbies: lobbies.length, reseeded: isReseedGame };
      },
    );
  },
  { tags: [TAG], summary: "Tạo ván tiếp theo (chia lobby snake)" },
);

tftLobbyRouter.post(
  "/stages/:stage_id/cut",
  async ({ params, body, set, user }) => {
    const stageId = toId(params.stage_id);
    return withManagedTx(
      { set, user, resolveTournamentId: stageTournamentId(stageId) },
      async (client) => {
        const stage = await loadStage(client, stageId, true);
        if (stage.stage_type !== "swiss") fail(400, "Chỉ cắt người ở Vòng điểm");
        const keep = Math.round(Number(body?.keep));
        const computed = await syncStageTotals(client, stage);
        const active = computed.standings.filter((r) => !r.is_eliminated);
        if (!Number.isFinite(keep) || keep < 2 || keep >= active.length) {
          fail(400, `Số người giữ lại phải từ 2 đến ${active.length - 1}`);
        }
        const { rows: pending } = await client.query(
          `SELECT COUNT(*) AS n FROM tft_rounds WHERE stage_id = $1 AND status <> 'completed'`,
          [stageId],
        );
        if (Number(pending[0].n) > 0) fail(400, "Còn ván chưa nhập kết quả");
        // Cắt tay = thêm mốc vào lịch cắt ngay sau ván mới nhất.
        const { rows: lastRows } = await client.query(
          `SELECT MAX(round_index)::int AS n FROM tft_rounds WHERE stage_id = $1`,
          [stageId],
        );
        const afterGame = Number(lastRows[0].n) || 0;
        if (!afterGame) fail(400, "Chưa có ván nào để cắt");
        const schedule = normalizeCutSchedule([
          ...normalizeCutSchedule(stage.cut_schedule).filter((c) => c.after_game !== afterGame),
          { after_game: afterGame, keep },
        ]);
        await client.query(`UPDATE tft_stages SET cut_schedule = $2::jsonb WHERE id = $1`, [
          stageId,
          JSON.stringify(schedule),
        ]);
        await syncStageTotals(client, { ...stage, cut_schedule: schedule });
        return { eliminated: active.length - keep, remaining: keep, cut_schedule: schedule };
      },
    );
  },
  { tags: [TAG], summary: "Giữ top N, loại phần còn lại" },
);

tftLobbyRouter.post(
  "/stages/:stage_id/complete",
  async ({ params, body, set, user }) => {
    const stageId = toId(params.stage_id);
    return withManagedTx(
      { set, user, resolveTournamentId: stageTournamentId(stageId) },
      async (client) => {
        const reopen = body?.reopen === true;
        const { rows } = await client.query(
          `UPDATE tft_stages SET status = $2 WHERE id = $1 RETURNING *`,
          [stageId, reopen ? "active" : "completed"],
        );
        return { stage: rows[0] };
      },
    );
  },
  { tags: [TAG], summary: "Kết thúc / mở lại stage" },
);

/* ───────────── Round / Lobby ───────────── */

tftLobbyRouter.delete(
  "/rounds/:round_id",
  async ({ params, set, user }) => {
    const roundId = toId(params.round_id);
    return withManagedTx(
      {
        set,
        user,
        resolveTournamentId: async (client) => {
          const { rows } = await client.query(
            `SELECT tournament_id FROM tft_rounds WHERE id = $1`,
            [roundId],
          );
          return toId(rows[0]?.tournament_id);
        },
      },
      async (client) => {
        const { rows } = await client.query(`SELECT * FROM tft_rounds WHERE id = $1`, [roundId]);
        const round = rows[0];
        const { rows: newer } = await client.query(
          `SELECT 1 FROM tft_rounds WHERE stage_id = $1 AND round_index > $2 LIMIT 1`,
          [round.stage_id, round.round_index],
        );
        if (newer.length) fail(400, "Chỉ xoá được ván mới nhất");
        await client.query(`DELETE FROM tft_rounds WHERE id = $1`, [roundId]);
        const stage = await loadStage(client, round.stage_id);
        await syncStageTotals(client, stage);
        if (stage.stage_type === "grand_final") {
          await client.query(`UPDATE tft_stages SET status = 'active' WHERE id = $1`, [stage.id]);
        }
        return { deleted: true };
      },
    );
  },
  { tags: [TAG], summary: "Xoá ván mới nhất" },
);

const lobbyTournamentId = (lobbyId) => async (client) => {
  const { rows } = await client.query(
    `SELECT tournament_id FROM tft_lobbies WHERE id = $1`,
    [lobbyId],
  );
  return toId(rows[0]?.tournament_id);
};

tftLobbyRouter.put(
  "/lobbies/:lobby_id/results",
  async ({ params, body, set, user }) => {
    const lobbyId = toId(params.lobby_id);
    return withManagedTx(
      { set, user, resolveTournamentId: lobbyTournamentId(lobbyId) },
      async (client) => {
        const { lobby, seats } = await loadLobbyForWrite(client, lobbyId);
        if (lobby.stage_status === "completed") fail(400, "Stage đã kết thúc — mở lại trước khi sửa");
        const list = Array.isArray(body?.placements) ? body.placements : [];
        const placementByTeam = new Map();
        for (const item of list) {
          const teamId = toId(item?.team_id);
          const placement =
            item?.placement === null || item?.placement === "" ? null : Number(item?.placement);
          if (teamId) placementByTeam.set(teamId, placement);
        }
        await saveLobbyPlacements(client, lobby, seats, placementByTeam);
        if (body?.external_match_id !== undefined) {
          await client.query(`UPDATE tft_lobbies SET external_match_id = $2 WHERE id = $1`, [
            lobbyId,
            String(body.external_match_id || "").trim() || null,
          ]);
        }
        const computed = await afterResultsSaved(client, lobbyId);
        return { saved: true, champion_team_id: computed.champion_team_id };
      },
    );
  },
  { tags: [TAG], summary: "Nhập hạng lobby thủ công" },
);

tftLobbyRouter.post(
  "/lobbies/:lobby_id/import",
  async ({ params, body, set, user }) => {
    const lobbyId = toId(params.lobby_id);
    const matchId = String(body?.match_id ?? "").trim();
    if (!matchId) {
      set.status = 400;
      return { error: "Thiếu match ID" };
    }
    let payload;
    try {
      payload = await fetchTftMatchData(matchId);
    } catch (error) {
      set.status = 502;
      return {
        error: `Không lấy được trận ${matchId}: ${error instanceof Error ? error.message : error}`,
      };
    }
    const participants =
      payload?.info?.participants ?? payload?.data?.info?.participants ?? [];
    if (!participants.length) {
      set.status = 422;
      return { error: "Trận không có dữ liệu người chơi" };
    }

    return withManagedTx(
      { set, user, resolveTournamentId: lobbyTournamentId(lobbyId) },
      async (client) => {
        const { lobby, seats } = await loadLobbyForWrite(client, lobbyId);
        if (lobby.stage_status === "completed") fail(400, "Stage đã kết thúc — mở lại trước khi sửa");
        const players = await loadPlayers(client, lobby.tournament_id);
        const byTeam = new Map(players.map((p) => [toId(p.team_id), p]));

        const norm = (v) => String(v ?? "").trim().toLowerCase();
        const placementByTeam = new Map();
        const unmatched = [];
        const learnedPuuids = [];
        const fromRiot = payload?._source === "riot";
        for (const seat of seats) {
          const player = byTeam.get(toId(seat.team_id));
          // Ưu tiên PUUID TFT (không đổi khi đổi tên Riot); Riot ID chỉ là dự phòng.
          const byPuuid = player?.riot_puuid_tft
            ? participants.find((p) => p.puuid && p.puuid === player.riot_puuid_tft)
            : null;
          const byRiotId = byPuuid
            ? null
            : participants.find(
                (p) =>
                  player?.riot_account &&
                  p.riotIdGameName &&
                  norm(`${p.riotIdGameName}#${p.riotIdTagline ?? ""}`) === norm(player.riot_account),
              );
          const hit = byPuuid ?? byRiotId;
          if (hit && Number.isInteger(Number(hit.placement))) {
            placementByTeam.set(toId(seat.team_id), Number(hit.placement));
            // Học PUUID TFT khi ghép bằng Riot ID (chỉ với dữ liệu gọi bằng TFT_KEY).
            if (byRiotId && fromRiot && hit.puuid && player?.user_id && !player.riot_puuid_tft) {
              learnedPuuids.push([player.user_id, hit.puuid]);
            }
          } else {
            unmatched.push(player?.nickname || player?.name || `#${seat.team_id}`);
          }
        }
        if (unmatched.length) {
          fail(422, `Không tìm thấy trong trận: ${unmatched.join(", ")}`, { unmatched });
        }
        await saveLobbyPlacements(client, lobby, seats, placementByTeam);
        for (const [userId, puuid] of learnedPuuids) {
          await client.query(
            `UPDATE users SET riot_puuid_tft = $2
             WHERE id = $1 AND riot_puuid_tft IS NULL
               AND NOT EXISTS (SELECT 1 FROM users WHERE riot_puuid_tft = $2)`,
            [userId, puuid],
          );
        }
        await client.query(`UPDATE tft_lobbies SET external_match_id = $2 WHERE id = $1`, [
          lobbyId,
          matchId,
        ]);
        const computed = await afterResultsSaved(client, lobbyId);
        return {
          saved: true,
          champion_team_id: computed.champion_team_id,
          placements: Object.fromEntries(placementByTeam),
        };
      },
    );
  },
  { tags: [TAG], summary: "Lấy hạng lobby từ Riot match ID (BigTournament)" },
);

export default tftLobbyRouter;
