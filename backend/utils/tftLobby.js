import { pool } from "./db.js";

/**
 * TFT giải cá nhân — tính điểm theo lobby, theo luật Riot TFT Pro Circuit /
 * Tactician's Crown (rulebook 2026, mục 3.1–3.4):
 *   - Điểm theo hạng mỗi ván: 1st→8 … 8th→1.
 *   - Vòng điểm (stage_type 'swiss'): lobby 8 người chia kiểu "rắn" (snake) theo BXH,
 *     xếp lại lobby sau mỗi `games_per_reshuffle` ván; BTC có thể cắt (loại) nhóm cuối.
 *   - Chung kết (stage_type 'grand_final'): Checkmate — điểm về 0, ai đạt
 *     ≥ `checkmate_threshold` (20) điểm thì vào trạng thái "check" và phải về Top 1
 *     một ván (khi đang check) để vô địch; tối đa `max_games` ván (8), hết ván mà chưa ai
 *     checkmate → người nhiều điểm nhất vô địch.
 *   - Tiebreaker (3.3): tổng điểm → (Top 1 × 2 + số lần Top 4) → số lần đạt từng hạng
 *     (1st, 2nd, …) → hạng ở ván gần nhất, rồi ván trước đó …
 */

export const DEFAULT_TFT_POINTS = [8, 7, 6, 5, 4, 3, 2, 1];
export const LOBBY_SIZE = 8;

export const toId = (value) => {
  if (value === null || value === undefined || value === "") return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
};

export const normalizePointsTable = (raw) => {
  const arr = Array.isArray(raw) ? raw : DEFAULT_TFT_POINTS;
  const out = [];
  for (let i = 0; i < LOBBY_SIZE; i += 1) {
    const n = Number(arr[i]);
    out.push(Number.isFinite(n) ? n : (DEFAULT_TFT_POINTS[i] ?? 0));
  }
  return out;
};

export const pointsForPlacement = (pointsTable, placement) => {
  const p = toId(placement);
  if (!p || p < 1 || p > LOBBY_SIZE) return 0;
  return normalizePointsTable(pointsTable)[p - 1];
};

/** Chia người chơi đã xếp hạng (seed 1 → n) vào các lobby theo kiểu rắn của Riot. */
export const snakeSeed = (orderedTeamIds) => {
  const n = orderedTeamIds.length;
  const lobbyCount = Math.max(1, Math.ceil(n / LOBBY_SIZE));
  const lobbies = Array.from({ length: lobbyCount }, () => []);
  orderedTeamIds.forEach((teamId, index) => {
    const row = Math.floor(index / lobbyCount);
    const pos = index % lobbyCount;
    const lobbyIndex = row % 2 === 0 ? pos : lobbyCount - 1 - pos;
    lobbies[lobbyIndex].push(teamId);
  });
  return lobbies;
};

export const shuffle = (items) => {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
};

/**
 * So sánh theo tiebreaker Riot 3.3 (không gồm tổng điểm — đã so trước).
 * `maxRound`: số ván lớn nhất để so "ván gần nhất".
 */
const compareTiebreak = (a, b, maxRound) => {
  const tbA = a.wins * 2 + a.top4;
  const tbB = b.wins * 2 + b.top4;
  if (tbB !== tbA) return tbB - tbA;
  for (let p = 0; p < LOBBY_SIZE; p += 1) {
    const diff = (b.placement_counts[p] ?? 0) - (a.placement_counts[p] ?? 0);
    if (diff !== 0) return diff;
  }
  for (let r = maxRound; r >= 1; r -= 1) {
    const pa = a.placements[r] ?? 99;
    const pb = b.placements[r] ?? 99;
    if (pa !== pb) return pa - pb;
  }
  return a.team_id - b.team_id;
};

/**
 * Lịch cắt của Vòng điểm: [{ after_game, keep }] — sau ván `after_game` (khi ván đó
 * đã nhập đủ kết quả) chỉ giữ `keep` người đứng đầu. Chuẩn hoá + sắp theo ván.
 */
export const normalizeCutSchedule = (raw) => {
  const list = Array.isArray(raw) ? raw : [];
  const byGame = new Map();
  for (const item of list) {
    const afterGame = toId(item?.after_game);
    const keep = toId(item?.keep);
    if (!afterGame || afterGame < 1 || !keep || keep < 2) continue;
    byGame.set(Math.round(afterGame), Math.round(keep));
  }
  return [...byGame.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([after_game, keep]) => ({ after_game, keep }));
};

const compareStanding = (a, b, maxRound) => {
  if (b.total_points !== a.total_points) return b.total_points - a.total_points;
  return compareTiebreak(a, b, maxRound);
};

/**
 * Tính BXH một stage.
 * @param stage    hàng tft_stages (gồm cut_schedule nếu có)
 * @param totals   hàng tft_player_totals của stage (danh sách người chơi)
 * @param seats    mọi ghế của stage: [{ team_id, round_index, placement, points }]
 *
 * Người bị loại được suy ra từ lịch cắt + kết quả (không lưu cứng), nên xoá / sửa ván
 * thì danh sách bị loại tự đúng theo.
 */
export const computeStageStandings = ({ stage, totals, seats }) => {
  const byTeam = new Map();
  for (const row of totals) {
    const teamId = toId(row.team_id);
    if (!teamId) continue;
    byTeam.set(teamId, {
      team_id: teamId,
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
      checked_at_round: null,
    });
  }

  const stageSeats = seats.filter((s) => byTeam.has(toId(s.team_id)));
  const completeRounds = new Set();
  for (const r of new Set(stageSeats.map((s) => toId(s.round_index)))) {
    const inRound = stageSeats.filter((s) => toId(s.round_index) === r);
    if (inRound.length && inRound.every((s) => toId(s.placement))) completeRounds.add(r);
  }

  const graded = stageSeats.filter((s) => toId(s.placement));
  const threshold = toId(stage.checkmate_threshold) ?? 20;
  const isCheckmate = stage.stage_type === "grand_final";
  const cuts = isCheckmate ? [] : normalizeCutSchedule(stage.cut_schedule);
  let championId = null;
  let championRound = null;
  let maxRound = 0;

  // Duyệt theo thứ tự ván: cộng điểm, xác định Checkmate (phải ≥ ngưỡng TRƯỚC ván đó)
  // và áp lịch cắt ngay sau ván đã nhập đủ kết quả.
  const rounds = [...new Set(graded.map((s) => toId(s.round_index)))].sort((a, b) => a - b);
  for (const roundIndex of rounds) {
    maxRound = Math.max(maxRound, roundIndex);
    for (const seat of graded.filter((s) => toId(s.round_index) === roundIndex)) {
      const entry = byTeam.get(toId(seat.team_id));
      const placement = toId(seat.placement);
      if (isCheckmate && !championId && placement === 1 && entry.total_points >= threshold) {
        championId = entry.team_id;
        championRound = roundIndex;
      }
      entry.total_points += toId(seat.points) ?? 0;
      entry.games_played += 1;
      if (placement === 1) entry.wins += 1;
      if (placement <= 4) entry.top4 += 1;
      entry.placement_counts[placement - 1] += 1;
      entry.placements[roundIndex] = placement;
    }
    if (isCheckmate) {
      for (const entry of byTeam.values()) {
        if (entry.checked_at_round === null && entry.total_points >= threshold) {
          entry.checked_at_round = roundIndex;
        }
      }
    }
    const cut = cuts.find((c) => c.after_game === roundIndex);
    if (cut && completeRounds.has(roundIndex)) {
      const active = [...byTeam.values()]
        .filter((e) => !e.is_eliminated)
        .sort((a, b) => compareStanding(a, b, roundIndex));
      for (const entry of active.slice(cut.keep)) {
        entry.is_eliminated = true;
        entry.eliminated_after_game = roundIndex;
      }
    }
    if (championId) break; // ván checkmate là ván cuối của chung kết
  }

  const maxGames = toId(stage.max_games) ?? 0;
  const gamesPlayed = rounds.filter((r) => !championRound || r <= championRound).length;

  const list = [...byTeam.values()];
  list.sort((a, b) => {
    if (a.is_eliminated !== b.is_eliminated) return a.is_eliminated ? 1 : -1;
    // Cùng bị loại: ai bị cắt muộn hơn xếp trên.
    if (a.is_eliminated && a.eliminated_after_game !== b.eliminated_after_game) {
      return b.eliminated_after_game - a.eliminated_after_game;
    }
    if (championId) {
      if (a.team_id === championId) return -1;
      if (b.team_id === championId) return 1;
    }
    return compareStanding(a, b, maxRound);
  });

  const finalDecided =
    isCheckmate && (Boolean(championId) || (maxGames > 0 && gamesPlayed >= maxGames));
  if (isCheckmate && finalDecided && !championId && list.length) {
    championId = list[0].team_id;
  }

  list.forEach((entry, index) => {
    entry.rank = index + 1;
    entry.is_champion = entry.team_id === championId;
    entry.in_check = isCheckmate && !finalDecided && entry.total_points >= threshold;
  });

  return {
    standings: list,
    champion_team_id: championId,
    games_played: gamesPlayed,
    final_decided: finalDecided,
    cut_schedule: cuts,
  };
};

/** Thêm cột lịch cắt cho tft_stages (IF NOT EXISTS — chạy lại không sao). */
let ensureTftSchemaPromise = null;
export const ensureTftSchema = (db = pool) => {
  if (!ensureTftSchemaPromise) {
    ensureTftSchemaPromise = db
      .query(
        `ALTER TABLE tft_stages
           ADD COLUMN IF NOT EXISTS cut_schedule JSONB NOT NULL DEFAULT '[]'::jsonb`,
      )
      .catch((error) => {
        ensureTftSchemaPromise = null;
        throw error;
      });
  }
  return ensureTftSchemaPromise;
};

/** Đọc toàn bộ dữ liệu TFT của một giải (dùng chung cho API và BXH tổng). */
export const loadTftTournamentData = async (tournamentId, db = pool) => {
  const { rows: stages } = await db.query(
    `SELECT * FROM tft_stages WHERE tournament_id = $1
     ORDER BY CASE stage_type WHEN 'swiss' THEN 0 ELSE 1 END, id`,
    [tournamentId],
  );
  if (!stages.length) return { stages: [] };

  const [{ rows: rounds }, { rows: lobbies }, { rows: seats }, { rows: totals }] =
    await Promise.all([
      db.query(
        `SELECT * FROM tft_rounds WHERE tournament_id = $1 ORDER BY stage_id, round_index`,
        [tournamentId],
      ),
      db.query(
        `SELECT * FROM tft_lobbies WHERE tournament_id = $1 ORDER BY round_id, lobby_no`,
        [tournamentId],
      ),
      db.query(
        `SELECT s.*, r.round_index, r.stage_id
         FROM tft_lobby_seats s
         JOIN tft_lobbies l ON l.id = s.lobby_id
         JOIN tft_rounds r ON r.id = l.round_id
         WHERE s.tournament_id = $1
         ORDER BY s.lobby_id, s.seat`,
        [tournamentId],
      ),
      db.query(
        `SELECT * FROM tft_player_totals WHERE tournament_id = $1 ORDER BY stage_id, team_id`,
        [tournamentId],
      ),
    ]);

  const result = stages.map((stage) => {
    const stageId = toId(stage.id);
    const stageTotals = totals.filter((t) => toId(t.stage_id) === stageId);
    const stageSeats = seats.filter((s) => toId(s.stage_id) === stageId);
    const computed = computeStageStandings({
      stage,
      totals: stageTotals,
      seats: stageSeats,
    });
    const stageRounds = rounds
      .filter((r) => toId(r.stage_id) === stageId)
      .map((round) => ({
        ...round,
        lobbies: lobbies
          .filter((l) => toId(l.round_id) === toId(round.id))
          .map((lobby) => ({
            ...lobby,
            seats: stageSeats
              .filter((s) => toId(s.lobby_id) === toId(lobby.id))
              .map((s) => ({
                id: s.id,
                team_id: toId(s.team_id),
                seat: toId(s.seat),
                placement: toId(s.placement),
                points: toId(s.points) ?? 0,
              })),
          })),
      }));
    return {
      ...stage,
      placement_points: normalizePointsTable(stage.placement_points),
      ...computed,
      rounds: stageRounds,
    };
  });

  return { stages: result };
};

/** Ghi lại cache tft_player_totals từ BXH đã tính (giữ is_eliminated). */
export const syncStageTotals = async (db, stage) => {
  const { rows: totals } = await db.query(
    `SELECT * FROM tft_player_totals WHERE stage_id = $1`,
    [stage.id],
  );
  const { rows: seats } = await db.query(
    `SELECT s.team_id, s.placement, s.points, r.round_index
     FROM tft_lobby_seats s
     JOIN tft_lobbies l ON l.id = s.lobby_id
     JOIN tft_rounds r ON r.id = l.round_id
     WHERE r.stage_id = $1`,
    [stage.id],
  );
  const computed = computeStageStandings({ stage, totals, seats });
  for (const row of computed.standings) {
    const counts = {};
    row.placement_counts.forEach((c, i) => {
      if (c) counts[String(i + 1)] = c;
    });
    await db.query(
      `UPDATE tft_player_totals
       SET total_points = $3, wins = $4, top4 = $5, games_played = $6,
           placement_counts = $7::jsonb, final_rank = $8, is_eliminated = $9, updated_at = now()
       WHERE stage_id = $1 AND team_id = $2`,
      [
        stage.id,
        row.team_id,
        row.total_points,
        row.wins,
        row.top4,
        row.games_played,
        JSON.stringify(counts),
        row.rank,
        row.is_eliminated,
      ],
    );
  }
  return computed;
};

/**
 * BXH tổng của giải TFT để ghi vào tournament_team_results.
 * Trả về null nếu giải chưa có stage TFT nào (dùng logic cũ).
 */
export const buildTftTournamentRanking = async (tournamentId, teamIds) => {
  const { stages } = await loadTftTournamentData(tournamentId);
  if (!stages.length) return null;

  const swiss = stages.find((s) => s.stage_type === "swiss") ?? null;
  const final = stages.find((s) => s.stage_type === "grand_final") ?? null;

  const ordered = [];
  const seen = new Set();
  const statsByTeam = new Map();

  const absorb = (stage, label) => {
    if (!stage) return;
    for (const row of stage.standings) {
      const prev = statsByTeam.get(row.team_id) ?? { games: 0, top4: 0 };
      statsByTeam.set(row.team_id, {
        games: prev.games + row.games_played,
        top4: prev.top4 + row.top4,
      });
      if (seen.has(row.team_id)) continue;
      seen.add(row.team_id);
      ordered.push({ team_id: row.team_id, label });
    }
  };
  absorb(final, final?.name || "Chung kết");
  absorb(swiss, swiss?.name || "Vòng điểm");

  const isFinal = final
    ? final.status === "completed" || final.final_decided
    : swiss?.status === "completed";

  const rankings = ordered.map((item, index) => {
    const stats = statsByTeam.get(item.team_id) ?? { games: 0, top4: 0 };
    const placement = index + 1;
    return {
      team_id: item.team_id,
      placement,
      placement_end: placement,
      placement_label: String(placement),
      wins: stats.top4,
      losses: Math.max(0, stats.games - stats.top4),
      played: stats.games,
      buchholz: 0,
      elim_round: null,
      elim_label: item.label,
    };
  });

  for (const teamId of teamIds) {
    if (seen.has(teamId)) continue;
    rankings.push({
      team_id: teamId,
      placement: null,
      placement_end: null,
      placement_label: null,
      wins: 0,
      losses: 0,
      played: 0,
      buchholz: 0,
      elim_round: null,
      elim_label: null,
    });
  }

  return { rankings, isFinal: Boolean(isFinal) };
};
