import { Elysia } from "elysia";
import { pool } from "../../utils/db.js";
import middleware from "../../utils/middleware.js";
import { recalculateTournamentResults } from "../../utils/tournamentRanking.js";
import { syncSoloRegistrationForTournament } from "../../utils/soloRiotSync.js";

const teamTourRoute = new Elysia().derive(middleware.deriveAuthContext);
const TAG = "Tournament Teams";

const getCheckInColumnName = async () => {
  const { rows } = await pool.query(
    `SELECT column_name
     FROM information_schema.columns
     WHERE table_schema = 'public'
       AND table_name = 'tournament_teams'
       AND column_name IN ('is_checked_in', 'isCheckedIn')
     ORDER BY CASE
       WHEN column_name = 'is_checked_in' THEN 0
       ELSE 1
     END
     LIMIT 1`,
  );

  return rows[0]?.column_name ?? null;
};

const isWithinRange = (now, start, end) => {
  const startMs = Number(new Date(start));
  const endMs = Number(new Date(end));

  if (!Number.isFinite(startMs) || !Number.isFinite(endMs)) return false;

  return now >= startMs && now <= endMs;
};

teamTourRoute.get(
  "/:tournament_id",
  async ({ params, set }) => {
    const tournamentId = Number(params.tournament_id);

    const { rows: tourTeam } = await pool.query(
      `SELECT
        tt.id,
        tt.team_id,
        t.name,
        t.short_name,
        t.logo_url,
        t.team_color_hex,
        u.nickname,
        t.created_at AS created_by,
        COALESCE(
          (to_jsonb(tt)->>'is_checked_in')::boolean,
          (to_jsonb(tt)->>'isCheckedIn')::boolean,
          false
        ) AS "isCheckedIn"
     FROM tournament_teams tt
     JOIN teams t ON t.id = tt.team_id
     JOIN users u ON u.id = t.created_by
     WHERE tt.tournament_id = $1`,
      [tournamentId],
    );

    // count total registered teams for this tournament
    const { rows: countRows } = await pool.query(
      `SELECT COUNT(*)::int AS total FROM tournament_teams WHERE tournament_id = $1`,
      [tournamentId],
    );

    const total = (countRows[0] && countRows[0].total) || 0;

    set.status = 200;
    return { total, teams: tourTeam };
  },
  {
    tags: [TAG],
    summary: "List teams by tournament",
    detail: {
      parameters: [
        {
          name: "tournament_id",
          in: "path",
          required: true,
          schema: { type: "integer", example: 1 },
          description: "ID giải đấu",
        },
      ],
    },
  },
);

teamTourRoute.patch(
  "/:registration_id/check-in",
  async ({ params, body, set, user }) => {
    const registrationId = Number(params.registration_id);
    const checkedIn =
      body?.checked_in === undefined ? true : Boolean(body?.checked_in);

    if (!user) {
      set.status = 403;
      return { message: "Bạn cần đăng nhập để check-in đội" };
    }

    if (!Number.isFinite(registrationId)) {
      set.status = 400;
      return { message: "registration_id không hợp lệ" };
    }

    const roleId = Number(user.role_id);

    const isStaff = new Set([1, 2, 3]).has(roleId);
    const { rows: registrationRows } = await pool.query(
      `SELECT
         tt.id,
         tt.team_id,
         tt.tournament_id,
         t.register_start,
         t.register_end,
         t.check_in_start,
         t.check_in_end,
         COALESCE(NULLIF(TRIM(to_jsonb(t)->>'registration_mode'), ''), 'org') AS registration_mode,
         t.created_by AS tournament_created_by,
         tm.created_by,
         tt.captain_user_id
       FROM tournament_teams tt
       JOIN tournaments t ON t.id = tt.tournament_id
       JOIN teams tm ON tm.id = tt.team_id
       WHERE tt.id = $1
       FOR UPDATE`,
      [registrationId],
    );

    if (registrationRows.length === 0) {
      set.status = 404;
      return { message: "Không tìm thấy bản ghi đăng ký đội" };
    }

    const registration = registrationRows[0];
    const isManager =
      isStaff || Number(registration.tournament_created_by) === Number(user.id);

    // Giải theo đội: đội nộp cọc, BTC xác nhận rồi check-in hộ — đội không tự check-in.
    // Giải cá nhân: vẫn tự check-in trong khung giờ.
    if (registration.registration_mode !== "individual" && !isManager) {
      set.status = 403;
      return {
        message: "BTC sẽ check-in cho đội sau khi xác nhận phí cọc",
      };
    }

    const isCaptainOfTeam =
      roleId === 4 && Number(user.team_id) === Number(registration.team_id);
    const isTeamOwner = Number(registration.created_by) === Number(user.id);
    // Đội trưởng của lượt đăng ký giải này (lead org chỉ định khi đăng ký)
    const isRegistrationCaptain = Number(registration.captain_user_id) === Number(user.id);

    if (!isManager && !isCaptainOfTeam && !isTeamOwner && !isRegistrationCaptain) {
      set.status = 401;
      return {
        message: "Bạn không có quyền check-in cho đội này",
      };
    }

    if (!registration.check_in_start || !registration.check_in_end) {
      set.status = 400;
      return { message: "Giải này không có check-in" };
    }

    const now = Date.now();
    // BTC check-in được bất cứ lúc nào (xác nhận cọc có thể trước giờ mở check-in)
    const canCheckInNow =
      isManager ||
      isWithinRange(now, registration.check_in_start, registration.check_in_end);

    if (!canCheckInNow) {
      set.status = 400;
      return { message: "Ngoài thời gian check-in" };
    }

    const checkInColumn = await getCheckInColumnName();

    if (!checkInColumn) {
      set.status = 500;
      return {
        message:
          "Thiếu cột trạng thái check-in trong tournament_teams (is_checked_in hoặc isCheckedIn)",
      };
    }

    await pool.query(
      `UPDATE tournament_teams
       SET "${checkInColumn}" = $1
       WHERE id = $2`,
      [checkedIn, registrationId],
    );

    set.status = 200;
    return {
      message: checkedIn ? "Check-in thành công" : "Đã bỏ check-in",
      data: {
        id: registrationId,
        team_id: registration.team_id,
        tournament_id: registration.tournament_id,
        isCheckedIn: checkedIn,
      },
    };
  },
  {
    tags: [TAG],
    summary: "Check-in team in tournament",
    security: [{ bearerAuth: [] }],
  },
);

teamTourRoute.post(
  "/:tournament_id",
  async ({ params, set, user }) => {
    const tournamentId = Number(params.tournament_id);

    if (!user) {
      set.status = 403;
      return { message: "Bạn cần đăng nhập để đăng ký đội vào giải đấu" };
    }

    const roleId = Number(user.role_id);
    const teamId = Number(user.team_id);

    if (!Number.isFinite(teamId) || teamId <= 0) {
      set.status = 401;
      return {
        message: "Bạn cần có đội để có thể đăng ký giải đấu",
      };
    }

    const { rows: teamRows } = await pool.query(
      "SELECT created_by FROM teams WHERE id = $1",
      [teamId],
    );

    if (teamRows.length === 0) {
      set.status = 404;
      return { message: "Không tìm thấy đội của bạn" };
    }

    const isCaptain = roleId === 4;
    const isTeamOwner = Number(teamRows[0].created_by) === Number(user.id);

    if (!isCaptain && !isTeamOwner) {
      set.status = 403;
      return {
        message:
          "Không đủ quyền đăng ký. Cần role_id = 4 hoặc là người tạo đội.",
      };
    }

    const { rows: tournamentRows } = await pool.query(
      `
      SELECT
        register_start,
        register_end,
        COALESCE(NULLIF(TRIM(to_jsonb(t)->>'registration_mode'), ''), 'org') AS registration_mode
      FROM tournaments t
      WHERE id = $1
      `,
      [tournamentId],
    );

    if (tournamentRows.length === 0) {
      set.status = 404;
      return { message: "Không tìm thấy giải đấu" };
    }

    if (String(tournamentRows[0].registration_mode) === "individual") {
      set.status = 400;
      return {
        message:
          "Giải cá nhân chỉ đăng ký qua /register-solo (cần Riot ID, không cần đội).",
      };
    }

    const registerStartMs = Number(new Date(tournamentRows[0].register_start));
    const registerEndMs = Number(new Date(tournamentRows[0].register_end));
    const now = Date.now();

    const isRegistrationOpen =
      Number.isFinite(registerStartMs) &&
      Number.isFinite(registerEndMs) &&
      now >= registerStartMs &&
      now <= registerEndMs;

    if (!isRegistrationOpen) {
      set.status = 400;
      return {
        message: "Ngoài thời gian đăng ký giải đấu",
      };
    }

    const { rows: existed } = await pool.query(
      "SELECT 1 FROM tournament_teams WHERE team_id = $1 AND tournament_id = $2",
      [teamId, tournamentId],
    );

    if (existed.length > 0) {
      set.status = 400;
      return { message: "Đội này đã được đăng ký vào giải" };
    }

    const { rows: teamTour } = await pool.query(
      `INSERT INTO tournament_teams (team_id, tournament_id)
     VALUES ($1, $2)
     RETURNING *`,
      [teamId, tournamentId],
    );

    void recalculateTournamentResults(tournamentId).catch(() => {});

    set.status = 201;
    return teamTour[0];
  },
  {
    tags: [TAG],
    summary: "Register team to tournament",
    detail: {
      parameters: [
        {
          name: "tournament_id",
          in: "path",
          required: true,
          schema: { type: "integer", example: 1 },
          description: "ID giải đấu",
        },
      ],
    },
  },
);

teamTourRoute.post(
  "/:tournament_id/register-solo",
  async ({ params, set, user }) => {
    const tournamentId = Number(params.tournament_id);
    const userId = Number(user?.id);

    if (!userId) {
      set.status = 403;
      return { message: "Bạn cần đăng nhập để đăng ký giải" };
    }

    const { rows: tournamentRows } = await pool.query(
      `
      SELECT
        id,
        register_start,
        register_end,
        max_participate,
        COALESCE(NULLIF(TRIM(to_jsonb(t)->>'registration_mode'), ''), 'org') AS registration_mode
      FROM tournaments t
      WHERE id = $1
      `,
      [tournamentId],
    );

    if (tournamentRows.length === 0) {
      set.status = 404;
      return { message: "Không tìm thấy giải đấu" };
    }

    const tournament = tournamentRows[0];
    if (String(tournament.registration_mode) !== "individual") {
      set.status = 400;
      return {
        message:
          "Giải này không phải dạng đăng ký cá nhân. Hãy dùng đăng ký theo đội.",
      };
    }

    const registerStartMs = Number(new Date(tournament.register_start));
    const registerEndMs = Number(new Date(tournament.register_end));
    const now = Date.now();
    const isRegistrationOpen =
      Number.isFinite(registerStartMs) &&
      Number.isFinite(registerEndMs) &&
      now >= registerStartMs &&
      now <= registerEndMs;

    if (!isRegistrationOpen) {
      set.status = 400;
      return { message: "Ngoài thời gian đăng ký giải đấu" };
    }

    const { rows: userRows } = await pool.query(
      `
      SELECT id, nickname, username, profile_picture, riot_account
      FROM users
      WHERE id = $1
      `,
      [userId],
    );

    if (userRows.length === 0) {
      set.status = 404;
      return { message: "Không tìm thấy người dùng" };
    }

    const profile = userRows[0];
    const riotAccount = String(profile.riot_account ?? "").trim();
    if (!riotAccount) {
      set.status = 400;
      return {
        message:
          "Bạn cần liên kết Riot ID trước khi đăng ký giải cá nhân (TFT solo).",
      };
    }

    const { rows: alreadyRows } = await pool.query(
      `
      SELECT tt.id
      FROM tournament_teams tt
      JOIN tournament_team_players ttp ON ttp.tournament_team_id = tt.id
      WHERE tt.tournament_id = $1
        AND ttp.user_id = $2
      LIMIT 1
      `,
      [tournamentId, userId],
    );

    if (alreadyRows.length > 0) {
      set.status = 400;
      return { message: "Bạn đã đăng ký giải này rồi" };
    }

    const maxParticipate = Number(tournament.max_participate);
    if (Number.isFinite(maxParticipate) && maxParticipate > 0) {
      const { rows: countRows } = await pool.query(
        `
        SELECT COUNT(*)::int AS total
        FROM tournament_teams
        WHERE tournament_id = $1
        `,
        [tournamentId],
      );
      const total = Number(countRows[0]?.total ?? 0);
      if (total >= maxParticipate) {
        set.status = 400;
        return { message: "Giải đã đủ số suất đăng ký" };
      }
    }

    const displayName =
      String(profile.nickname ?? "").trim() ||
      riotAccount.split("#")[0] ||
      String(profile.username ?? "").trim() ||
      `Player ${userId}`;
    const shortName = `S${userId}`.slice(0, 16);
    const soloTeamName = displayName.slice(0, 64);

    let soloTeamId = null;
    const { rows: existingSoloTeams } = await pool.query(
      `
      SELECT id
      FROM teams
      WHERE created_by = $1
        AND short_name = $2
      ORDER BY id ASC
      LIMIT 1
      `,
      [userId, shortName],
    );

    if (existingSoloTeams.length > 0) {
      soloTeamId = Number(existingSoloTeams[0].id);
      // Solo/TFT: only refresh display name. Do not copy profile_picture into
      // teams.logo_url — that column is UNIQUE and shared default avatars collide.
      await pool.query(
        `
        UPDATE teams
        SET name = $1
        WHERE id = $2
        `,
        [soloTeamName, soloTeamId],
      );
    } else {
      // Solo/TFT slots don't need team logo/color. Shared profile avatars and
      // default hex violate teams_logo_url_unique / teams_team_color_hex_unique.
      const soloColorFallback = `#${((userId * 2654435761) >>> 0)
        .toString(16)
        .padStart(8, "0")
        .slice(0, 6)
        .toUpperCase()}`;

      const insertSoloTeam = async (logoUrl, colorHex) => {
        const { rows } = await pool.query(
          `
          INSERT INTO teams (name, short_name, logo_url, team_color_hex, created_by)
          VALUES ($1, $2, $3, $4, $5)
          RETURNING id
          `,
          [soloTeamName, shortName, logoUrl, colorHex, userId],
        );
        return Number(rows[0]?.id);
      };

      try {
        soloTeamId = await insertSoloTeam(null, null);
      } catch (error) {
        // 23502 = not_null_violation, 23505 = unique_violation
        if (error?.code !== "23502" && error?.code !== "23505") {
          throw error;
        }

        try {
          soloTeamId = await insertSoloTeam(null, soloColorFallback);
        } catch (retryError) {
          if (retryError?.code !== "23505") {
            throw retryError;
          }
          // Last resort: unique logo placeholder + unique color for this user.
          const uniqueLogo = `solo://${userId}`;
          soloTeamId = await insertSoloTeam(uniqueLogo, soloColorFallback);
        }
      }
    }

    if (!soloTeamId) {
      set.status = 500;
      return { message: "Không tạo được slot cá nhân để đăng ký" };
    }

    const client = await pool.connect();
    try {
      await client.query("BEGIN");

      const { rows: registrationRows } = await client.query(
        `
        INSERT INTO tournament_teams (team_id, tournament_id)
        VALUES ($1, $2)
        RETURNING *
        `,
        [soloTeamId, tournamentId],
      );

      const registration = registrationRows[0];
      await client.query(
        `
        INSERT INTO tournament_team_players (tournament_team_id, user_id)
        VALUES ($1, $2)
        ON CONFLICT DO NOTHING
        `,
        [registration.id, userId],
      );

      await client.query("COMMIT");

      void recalculateTournamentResults(tournamentId).catch(() => {});

      set.status = 201;
      return {
        message: "Đăng ký cá nhân thành công",
        data: {
          ...registration,
          riot_account: riotAccount,
          display_name: soloTeamName,
        },
      };
    } catch (error) {
      await client.query("ROLLBACK");
      set.status = 500;
      return {
        message: error?.message || "Đăng ký cá nhân thất bại",
      };
    } finally {
      client.release();
    }
  },
  {
    tags: [TAG],
    summary: "Register individual (solo) player to tournament",
    security: [{ bearerAuth: [] }],
  },
);

teamTourRoute.post(
  "/:tournament_id/sync-solo-riot",
  async ({ params, set, user }) => {
    const tournamentId = Number(params.tournament_id);
    const userId = Number(user?.id);

    if (!userId) {
      set.status = 403;
      return { message: "Bạn cần đăng nhập" };
    }

    if (!Number.isFinite(tournamentId)) {
      set.status = 400;
      return { message: "ID giải đấu không hợp lệ" };
    }

    const { rows: tournamentRows } = await pool.query(
      `
      SELECT
        id,
        COALESCE(NULLIF(TRIM(to_jsonb(t)->>'registration_mode'), ''), 'org') AS registration_mode
      FROM tournaments t
      WHERE id = $1
      `,
      [tournamentId],
    );

    if (tournamentRows.length === 0) {
      set.status = 404;
      return { message: "Không tìm thấy giải đấu" };
    }

    if (String(tournamentRows[0].registration_mode) !== "individual") {
      set.status = 400;
      return {
        message: "Chỉ áp dụng cho giải đăng ký cá nhân (TFT solo).",
      };
    }

    const { rows: userRows } = await pool.query(
      `SELECT id, riot_account FROM users WHERE id = $1`,
      [userId],
    );

    if (userRows.length === 0) {
      set.status = 404;
      return { message: "Không tìm thấy người dùng" };
    }

    const riotAccount = String(userRows[0].riot_account ?? "").trim();
    if (!riotAccount) {
      set.status = 400;
      return {
        message: "Tài khoản chưa liên kết Riot ID. Hãy đổi/liên kết Riot trước.",
      };
    }

    const { rows: registrationRows } = await pool.query(
      `
      SELECT tt.id, tt.team_id
      FROM tournament_teams tt
      JOIN tournament_team_players ttp ON ttp.tournament_team_id = tt.id
      WHERE tt.tournament_id = $1
        AND ttp.user_id = $2
      LIMIT 1
      `,
      [tournamentId, userId],
    );

    if (registrationRows.length === 0) {
      set.status = 400;
      return {
        message:
          "Bạn chưa đăng ký giải này. Riot ID trên tài khoản đã được lưu; đăng ký khi sẵn sàng.",
      };
    }

    const synced = await syncSoloRegistrationForTournament(
      tournamentId,
      userId,
      riotAccount,
    );

    set.status = 200;
    return {
      message: "Đã cập nhật Riot ID cho đăng ký giải",
      data: {
        riot_account: riotAccount,
        display_name: synced?.display_name ?? riotAccount.split("#")[0],
        tournament_team_id:
          synced?.tournament_team_id ?? Number(registrationRows[0].id),
        team_id: synced?.team_id ?? Number(registrationRows[0].team_id),
      },
    };
  },
  {
    tags: [TAG],
    summary: "Sync solo registration display after Riot ID change",
    security: [{ bearerAuth: [] }],
  },
);

teamTourRoute.delete(
  "/:tournament_id/register-solo",
  async ({ params, set, user }) => {
    const tournamentId = Number(params.tournament_id);
    const userId = Number(user?.id);

    if (!userId) {
      set.status = 403;
      return { message: "Bạn cần đăng nhập để hủy đăng ký" };
    }

    const { rows: tournamentRows } = await pool.query(
      `
      SELECT
        id,
        register_start,
        register_end,
        COALESCE(NULLIF(TRIM(to_jsonb(t)->>'registration_mode'), ''), 'org') AS registration_mode
      FROM tournaments t
      WHERE id = $1
      `,
      [tournamentId],
    );

    if (tournamentRows.length === 0) {
      set.status = 404;
      return { message: "Không tìm thấy giải đấu" };
    }

    const tournament = tournamentRows[0];
    if (String(tournament.registration_mode) !== "individual") {
      set.status = 400;
      return {
        message:
          "Giải này không phải dạng đăng ký cá nhân. Hãy dùng hủy đăng ký theo đội.",
      };
    }

    const registerStartMs = Number(new Date(tournament.register_start));
    const registerEndMs = Number(new Date(tournament.register_end));
    const now = Date.now();
    const isRegistrationOpen =
      Number.isFinite(registerStartMs) &&
      Number.isFinite(registerEndMs) &&
      now >= registerStartMs &&
      now <= registerEndMs;

    if (!isRegistrationOpen) {
      set.status = 400;
      return { message: "Ngoài thời gian đăng ký, không thể hủy đăng ký" };
    }

    const { rows: registrationRows } = await pool.query(
      `
      SELECT tt.id, tt.team_id
      FROM tournament_teams tt
      JOIN tournament_team_players ttp ON ttp.tournament_team_id = tt.id
      WHERE tt.tournament_id = $1
        AND ttp.user_id = $2
      LIMIT 1
      `,
      [tournamentId, userId],
    );

    if (registrationRows.length === 0) {
      set.status = 404;
      return { message: "Bạn chưa đăng ký giải này" };
    }

    const registrationId = Number(registrationRows[0].id);

    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      await client.query(
        `DELETE FROM tournament_team_players WHERE tournament_team_id = $1`,
        [registrationId],
      );
      await client.query(`DELETE FROM tournament_teams WHERE id = $1`, [
        registrationId,
      ]);
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      set.status = 500;
      return {
        message: error?.message || "Hủy đăng ký cá nhân thất bại",
      };
    } finally {
      client.release();
    }

    void recalculateTournamentResults(tournamentId).catch(() => {});

    set.status = 200;
    return { message: "Đã hủy đăng ký cá nhân" };
  },
  {
    tags: [TAG],
    summary: "Unregister individual (solo) player from tournament",
    security: [{ bearerAuth: [] }],
  },
);

teamTourRoute.delete(
  "/:tournament_id/:team_id",
  async ({ params, set, user }) => {
    const tournamentId = Number(params.tournament_id);
    const targetTeamId = Number(params.team_id);

    if (!user) {
      set.status = 403;
      return { message: "Bạn cần đăng nhập để đăng ký đội vào giải đấu" };
    }

    const roleId = Number(user.role_id);
    const myTeamId = Number(user.team_id);

    const isStaff = new Set([1, 2, 3]).has(roleId);
    const isCaptainOfTeam = roleId === 4 && myTeamId === targetTeamId;
    const { rows: teamRows } = await pool.query(
      "SELECT created_by FROM teams WHERE id = $1",
      [targetTeamId],
    );
    const isTeamOwner =
      teamRows.length > 0 && Number(teamRows[0].created_by) === Number(user.id);

    if (!isStaff && !isCaptainOfTeam && !isTeamOwner) {
      set.status = 401;
      return {
        message:
          "Bạn cần vào đội và làm đội trưởng đội đó để có thể đăng ký giải đấu",
      };
    }

    await pool.query(
      `DELETE FROM tournament_teams WHERE team_id = $1 AND tournament_id = $2`,
      [targetTeamId, tournamentId],
    );

    set.status = 204;
    return;
  },
  {
    tags: [TAG],
    summary: "Remove team from tournament",
    detail: {
      parameters: [
        {
          name: "tournament_id",
          in: "path",
          required: true,
          schema: { type: "integer", example: 1 },
          description: "ID giải đấu",
        },
        {
          name: "team_id",
          in: "path",
          required: true,
          schema: { type: "integer", example: 10 },
          description: "ID đội tham gia",
        },
      ],
    },
  },
);

export default teamTourRoute;
