import { formatShortDateTime } from "@/lib/tournamentFormat";

type Milestone = {
  milestone_time?: string;
  title?: string;
  context?: string;
};

type TimelineProps = {
  tournament?: {
    milestones?: Milestone[];
  } | null;
};

const timeOf = (value?: string) => {
  const time = new Date(String(value ?? "")).getTime();
  return Number.isFinite(time) ? time : null;
};

/**
 * Lịch trình dạng bảng in: cột ngày giờ bên trái, nội dung bên phải.
 * Mốc đã qua chữ xám; mốc hiện tại (mốc gần nhất đã tới) có nhãn "Hiện tại" màu nhấn.
 */
const Timeline = ({ tournament }: TimelineProps) => {
  const milestones = tournament?.milestones ?? [];
  const now = Date.now();
  // Mốc "hiện tại" = mốc gần nhất đã bắt đầu (thời gian ≤ bây giờ).
  let currentIndex = -1;
  let currentTime = -Infinity;
  milestones.forEach((event, index) => {
    const time = timeOf(event.milestone_time);
    if (time !== null && time <= now && time >= currentTime) {
      currentIndex = index;
      currentTime = time;
    }
  });

  return (
    <section>
      <h2 className="font-display m-0 text-[22px] font-bold uppercase leading-[1.3] tracking-[0.02em]">
        Lịch trình
      </h2>

      {!milestones.length ? (
        <p className="mt-4 rounded-xl border border-[#352C4A] bg-[#231C33] px-5 py-4 text-sm text-[#A29DB2]">
          Ban tổ chức chưa công bố lịch trình.
        </p>
      ) : (
        <ol className="m-0 mt-4 list-none overflow-hidden rounded-xl border border-[#352C4A] bg-[#231C33] p-0">
          {milestones.map((event, index) => {
            const time = timeOf(event.milestone_time);
            const isCurrent = index === currentIndex;
            const isPast = !isCurrent && time !== null && time < now;

            return (
              <li
                key={`${event.title ?? "milestone"}-${index}`}
                className={`grid grid-cols-[112px_minmax(0,1fr)] gap-4 border-b border-[#352C4A] px-4 py-4 last:border-b-0 md:grid-cols-[176px_minmax(0,1fr)] md:gap-6 md:px-5 ${isCurrent ? "bg-[#E6E61E]/[0.06] shadow-[inset_3px_0_0_#E6E61E]" : ""}`}
              >
                <time
                  dateTime={event.milestone_time}
                  className="pt-px text-[13px] tabular-nums text-[#A29DB2]"
                >
                  {formatShortDateTime(event.milestone_time)}
                </time>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-baseline gap-x-3">
                    <h3
                      className={`m-0 text-[15px] font-bold leading-snug ${
                        isPast ? "text-[#A29DB2]" : ""
                      }`}
                    >
                      {event.title ?? "—"}
                    </h3>
                    {isCurrent ? (
                      <span className="label-caps rounded bg-[#E6E61E] px-1.5 py-0.5 text-[10px] text-[#1B1527]">
                        HIỆN TẠI
                      </span>
                    ) : null}
                  </div>
                  {event.context ? (
                    <p className="m-0 mt-1 text-[13px] leading-relaxed text-[#A29DB2]">
                      {event.context}
                    </p>
                  ) : null}
                </div>
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
};

export default Timeline;
