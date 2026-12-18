import { memberName, type RegistrationEntry } from "@/api/groups";

/**
 * Đội hình đội lẻ: mọi thành viên là người thi đấu (không tick chọn như org).
 * Đội trưởng: đổi đội trưởng, mời người ra khỏi đội.
 */

type Props = {
  entry: RegistrationEntry;
  disabled?: boolean;
  onMakeCaptain: (userId: number | string) => void;
  onRemove: (userId: number | string) => void;
};

const SquadRoster = ({ entry, disabled, onMakeCaptain, onRemove }: Props) => {
  const count = entry.roster.length;
  const countOk = count >= entry.roster_min && count <= entry.roster_max;

  return (
    <div>
      <div className="flex items-baseline justify-between gap-3 border-b border-[#352C4A] pb-2 text-[13px]">
        <span className="font-bold">Đội hình thi đấu</span>
        <span className={`tabular-nums ${countOk ? "text-[#A29DB2]" : "text-[#FF2E6E]"}`}>
          {count} / {entry.roster_min}–{entry.roster_max} người
        </span>
      </div>
      <ul className="m-0 list-none p-0">
        {entry.roster.map((player) => {
          const captain = String(player.user_id) === String(entry.captain_user_id);
          return (
            <li key={player.user_id} className="flex min-h-12 items-center gap-2 border-b border-[#352C4A]">
              <span className="min-w-0 flex-1 py-1.5">
                <span className="block truncate text-sm font-bold">{memberName(player)}</span>
                <span className="block truncate text-xs text-[#A29DB2]">{player.riot_account || "Chưa liên kết Riot"}</span>
              </span>
              {captain ? (
                <span className="inline-flex min-h-11 shrink-0 items-center bg-[#E6E61E] px-2.5 text-xs font-bold text-[#1B1527]">
                  Đội trưởng
                </span>
              ) : (
                <>
                  <button
                    type="button"
                    disabled={disabled}
                    onClick={() => onMakeCaptain(player.user_id)}
                    className="min-h-11 shrink-0 border border-[#352C4A] px-2.5 text-xs font-bold text-[#A29DB2] hover:text-white disabled:opacity-50"
                  >
                    Làm đội trưởng
                  </button>
                  <button
                    type="button"
                    disabled={disabled}
                    onClick={() => onRemove(player.user_id)}
                    className="min-h-11 shrink-0 px-2 text-xs font-bold text-[#FF2E6E] disabled:opacity-50"
                  >
                    Mời ra
                  </button>
                </>
              )}
            </li>
          );
        })}
      </ul>
      {count < entry.roster_min ? (
        <p className="mt-2 text-xs text-[#A29DB2]">
          Cần thêm {entry.roster_min - count} người — gửi link mời hoặc mở tuyển công khai bên dưới.
        </p>
      ) : null}
    </div>
  );
};

export default SquadRoster;
