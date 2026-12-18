import { Fragment } from "react";
import {
  formatCompactDateTime,
  formatTotalPrize,
  isIndividualTournament,
} from "@/lib/tournamentFormat";

type TournamentInfo = {
  game_name?: string;
  short_name?: string;
  format?: string;
  max_player_per_team?: number | string;
  max_participate?: number;
  registered_count?: number;
  registration_mode?: "org" | "individual" | string;
  prizes?: Array<{ prize?: string }>;
  date_start?: string;
  date_end?: string;
  register_start?: string;
  register_end?: string;
};

type InfoGridProps = {
  tournament?: TournamentInfo | null;
  isLoading?: boolean;
  className?: string;
};

type Fact = { label: string; lines: string[] };

/** Các ô thông tin chính của giải (đăng ký, thi đấu, thể thức, số người, giải thưởng). */
export const getTournamentFacts = (tournament?: TournamentInfo | null): Fact[] => {
  const individual = isIndividualTournament(tournament?.registration_mode);
  const max = tournament?.max_participate;
  const count = tournament?.registered_count;

  return [
    {
      label: "Đăng ký",
      lines: [
        formatCompactDateTime(tournament?.register_start),
        formatCompactDateTime(tournament?.register_end),
      ],
    },
    {
      label: "Thi đấu",
      lines: [
        formatCompactDateTime(tournament?.date_start),
        formatCompactDateTime(tournament?.date_end),
      ],
    },
    {
      label: "Thể thức",
      lines: [
        tournament?.format ||
          (individual
            ? "Cá nhân"
            : tournament?.max_player_per_team
              ? `Đội ${tournament.max_player_per_team} người`
              : "Theo đội"),
      ],
    },
    {
      label: individual ? "Người chơi" : "Số đội",
      lines: [count != null && max ? `${count} / ${max}` : String(max ?? count ?? "—")],
    },
    { label: "Giải thưởng", lines: [formatTotalPrize(tournament?.prizes)] },
  ];
};

/**
 * Hàng thông số kiểu iesf.gg: nhãn in hoa xám, giá trị đậm,
 * các mục ngăn bằng gạch chéo vàng; xuống dòng thành lưới trên màn nhỏ.
 */
const InfoGrid = ({ tournament, isLoading = false, className = "" }: InfoGridProps) => {
  const facts = getTournamentFacts(tournament);

  return (
    <dl
      className={`m-0 grid grid-cols-2 gap-x-6 gap-y-5 border-y border-[#352C4A] py-5 sm:grid-cols-3 lg:flex lg:items-stretch lg:justify-between lg:gap-6 ${className}`}
    >
      {facts.map((fact, index) => (
        <Fragment key={fact.label}>
          {index > 0 ? (
            <span className="slash-sep hidden self-center lg:inline-block" aria-hidden />
          ) : null}
          <div className="min-w-0">
            <dt className="label-caps text-[12px] text-[#A29DB2]">{fact.label}</dt>
            <dd className="font-display m-0 mt-1.5 text-[16px] font-bold leading-snug tabular-nums text-white md:text-[17px]">
              {isLoading
                ? "…"
                : fact.lines.map((line, i) => (
                    <span key={i} className="block whitespace-nowrap">
                      {line}
                    </span>
                  ))}
            </dd>
          </div>
        </Fragment>
      ))}
    </dl>
  );
};

export default InfoGrid;
