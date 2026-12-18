import { useMemo, useState, type FormEvent, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { CalendarDays, ChevronDown, RotateCcw, Search } from "lucide-react";
import type { SeriesTournamentResponse } from "@/api/series";

/**
 * Danh sách giải kiểu iesf.gg: tiêu đề giữa, khung bộ lọc (bấm ÁP DỤNG mới lọc),
 * lưới thẻ giải có nhãn trạng thái + icon game đè lên ảnh bìa.
 */

type Status = "live" | "open" | "upcoming" | "completed";
type Mode = "all" | "solo" | "team";
type Sort = "default" | "newest" | "oldest" | "name" | "registered";

type Filters = {
  search: string;
  status: Status | "all";
  game: string;
  format: string;
  mode: Mode;
  from: string; // yyyy-mm-dd
  to: string;
  sort: Sort;
};

const EMPTY_FILTERS: Filters = {
  search: "",
  status: "all",
  game: "all",
  format: "all",
  mode: "all",
  from: "",
  to: "",
  sort: "default",
};

const PAGE_SIZE = 12;
const FALLBACK_BANNER = "https://dongchuyennghiep.vercel.app/image/waiting.png";

const STATUS_LABEL: Record<Status, string> = {
  live: "Đang diễn ra",
  open: "Mở đăng ký",
  upcoming: "Sắp diễn ra",
  completed: "Đã kết thúc",
};
const STATUS_ORDER: Record<Status, number> = { live: 0, open: 1, upcoming: 2, completed: 3 };

const time = (value?: string) => (value ? new Date(value).getTime() : NaN);

const getStatus = (t: SeriesTournamentResponse, now: number): Status => {
  const start = time(t.date_start);
  const end = time(t.date_end);
  if (!Number.isNaN(end) && now > end) return "completed";
  if (!Number.isNaN(start) && now >= start) return "live";
  const regStart = time(t.register_start);
  const regEnd = time(t.register_end);
  if (!Number.isNaN(regEnd) && now <= regEnd && (Number.isNaN(regStart) || now >= regStart)) return "open";
  if (Number.isNaN(start)) return "live";
  return "upcoming";
};

const toSlug = (value: string) =>
  value
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9\s-]/g, "")
    .replace(/\s+/g, "_")
    .replace(/-+/g, "_");

const ymd = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

const quickRange = (kind: "today" | "week" | "month") => {
  const now = new Date();
  if (kind === "today") return { from: ymd(now), to: ymd(now) };
  if (kind === "week") {
    const monday = new Date(now);
    monday.setDate(now.getDate() - ((now.getDay() + 6) % 7));
    const sunday = new Date(monday);
    sunday.setDate(monday.getDate() + 6);
    return { from: ymd(monday), to: ymd(sunday) };
  }
  return {
    from: ymd(new Date(now.getFullYear(), now.getMonth(), 1)),
    to: ymd(new Date(now.getFullYear(), now.getMonth() + 1, 0)),
  };
};

const formatDay = (value?: string) =>
  value
    ? new Date(value).toLocaleDateString("vi-VN", { day: "numeric", month: "numeric", year: "numeric" })
    : "Chưa có lịch";

/* ── Ô nhập / chọn dùng chung ── */

const FIELD =
  "block h-14 w-full rounded-xl border border-[#4A4063] bg-[#231C33] px-5 text-[15px] text-white outline-none transition-colors placeholder:text-[#8A84A0] hover:border-[#6A5F86] focus:border-[#E6E61E] [color-scheme:dark]";

const SelectField = ({
  label,
  value,
  onChange,
  children,
}: {
  label?: string;
  value: string;
  onChange: (value: string) => void;
  children: ReactNode;
}) => (
  <label className="block min-w-0">
    {label ? <span className="font-display mb-2 block text-[15px] font-bold text-[#A29DB2]">{label}</span> : null}
    <span className="relative block">
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className={`${FIELD} font-display appearance-none pr-12 font-bold`}
      >
        {children}
      </select>
      <ChevronDown className="pointer-events-none absolute right-5 top-1/2 h-5 w-5 -translate-y-1/2 text-white" aria-hidden />
    </span>
  </label>
);

const DateField = ({
  value,
  onChange,
  placeholder,
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
}) => (
  <label className="relative block min-w-0">
    <span className="sr-only">{placeholder}</span>
    <input
      type={value ? "date" : "text"}
      value={value}
      placeholder={placeholder}
      onFocus={(e) => {
        e.currentTarget.type = "date";
      }}
      onBlur={(e) => {
        if (!e.currentTarget.value) e.currentTarget.type = "text";
      }}
      onChange={(e) => onChange(e.target.value)}
      className={`${FIELD} pr-12 [&::-webkit-calendar-picker-indicator]:opacity-0`}
    />
    <CalendarDays className="pointer-events-none absolute right-5 top-1/2 h-5 w-5 -translate-y-1/2 text-[#A29DB2]" aria-hidden />
  </label>
);

/* ── Thẻ giải ── */

const StatusTab = ({ status }: { status: Status }) => {
  const tone =
    status === "live"
      ? "bg-[#E0245E] text-white"
      : status === "open"
        ? "bg-[#E6E61E] text-[#1B1527]"
        : status === "upcoming"
          ? "bg-white text-[#1B1527]"
          : "bg-[#1B1527]/85 text-[#C9C4D8]";
  return (
    <span
      className={`font-display absolute left-0 top-0 z-10 flex h-[52px] items-center gap-2 rounded-br-2xl px-10 text-[15px] font-bold ${tone}`}
    >
      {status === "live" ? <span className="h-2 w-2 rounded-full bg-white" aria-hidden /> : null}
      {status === "live" ? "Live" : STATUS_LABEL[status]}
    </span>
  );
};

const DirectoryCard = ({
  t,
  status,
  subtitle,
  seriesSlug,
}: {
  t: SeriesTournamentResponse;
  status: Status;
  subtitle: string;
  seriesSlug?: string;
}) => (
  <Link
    to={`/tournament/${t.short_name ?? "series"}/${t.slug || toSlug(t.name)}`}
    state={seriesSlug ? { fromSeriesSlug: seriesSlug } : undefined}
    className="group flex flex-col overflow-hidden rounded-2xl border border-[#352C4A] bg-[#2B2340] text-white no-underline transition-colors hover:border-[#E6E61E] hover:text-white"
  >
    <div className="relative aspect-[338/200] overflow-hidden bg-[#231C33]">
      <img
        src={t.banner_url || FALLBACK_BANNER}
        alt=""
        loading="lazy"
        className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-[1.04]"
      />
      <StatusTab status={status} />
      {t.icon_game_url ? (
        <span className="absolute bottom-3 left-3 flex h-[52px] w-[52px] items-center justify-center overflow-hidden rounded-lg border-2 border-[#1B1527] bg-[#1B1527] shadow-lg">
          <img src={t.icon_game_url} alt={t.game_name ?? ""} className="h-full w-full object-cover" />
        </span>
      ) : null}
    </div>
    <div className="flex flex-1 flex-col gap-2 px-5 pb-5 pt-4">
      <h3 className="font-display m-0 line-clamp-2 text-lg font-bold leading-snug">{t.name}</h3>
      <p className="font-display m-0 truncate text-[15px] font-bold text-[#A29DB2]">{subtitle}</p>
      <p className="mt-auto flex items-center gap-2 pt-2 text-xs text-[#A29DB2]">
        <CalendarDays className="h-3.5 w-3.5 shrink-0" aria-hidden />
        <span className="min-w-0 truncate">
          {formatDay(t.date_start)}
          {t.date_end && t.date_end !== t.date_start ? ` – ${formatDay(t.date_end)}` : ""}
        </span>
        <span className="ml-auto shrink-0 tabular-nums">
          {t.registered_count ?? 0}/{t.max_participate ?? "?"}
        </span>
      </p>
    </div>
  </Link>
);

/* ── Trang danh sách ── */

const TournamentDirectory = ({
  tournaments,
  seriesName,
  seriesSlug,
}: {
  tournaments: SeriesTournamentResponse[];
  seriesName?: string;
  seriesSlug?: string;
}) => {
  const [draft, setDraft] = useState<Filters>(EMPTY_FILTERS);
  const [applied, setApplied] = useState<Filters>(EMPTY_FILTERS);
  const [visible, setVisible] = useState(PAGE_SIZE);

  const set = <K extends keyof Filters>(key: K, value: Filters[K]) => setDraft((prev) => ({ ...prev, [key]: value }));

  const games = useMemo(
    () => Array.from(new Set(tournaments.map((t) => t.game_name).filter(Boolean) as string[])).sort(),
    [tournaments],
  );
  const formats = useMemo(
    () => Array.from(new Set(tournaments.map((t) => t.format).filter(Boolean) as string[])).sort(),
    [tournaments],
  );

  const results = useMemo(() => {
    const now = Date.now();
    const q = applied.search.trim().toLowerCase();
    const from = applied.from ? new Date(`${applied.from}T00:00:00`).getTime() : null;
    const to = applied.to ? new Date(`${applied.to}T23:59:59`).getTime() : null;

    const rows = tournaments
      .map((t) => ({ t, status: getStatus(t, now) }))
      .filter(({ t, status }) => {
        if (q && !`${t.name} ${t.game_name ?? ""} ${t.short_name ?? ""}`.toLowerCase().includes(q)) return false;
        if (applied.status !== "all" && status !== applied.status) return false;
        if (applied.game !== "all" && t.game_name !== applied.game) return false;
        if (applied.format !== "all" && t.format !== applied.format) return false;
        const solo = Number(t.max_player_per_team ?? 0) <= 1;
        if (applied.mode === "solo" && !solo) return false;
        if (applied.mode === "team" && solo) return false;
        if (from != null || to != null) {
          const start = time(t.date_start);
          const end = Number.isNaN(time(t.date_end)) ? start : time(t.date_end);
          if (Number.isNaN(start)) return false;
          if (from != null && end < from) return false;
          if (to != null && start > to) return false;
        }
        return true;
      });

    const byStart = (a: SeriesTournamentResponse, b: SeriesTournamentResponse) =>
      (time(a.date_start) || 0) - (time(b.date_start) || 0);

    rows.sort((a, b) => {
      switch (applied.sort) {
        case "newest":
          return byStart(b.t, a.t);
        case "oldest":
          return byStart(a.t, b.t);
        case "name":
          return a.t.name.localeCompare(b.t.name, "vi");
        case "registered":
          return (b.t.registered_count ?? 0) - (a.t.registered_count ?? 0);
        default: {
          const diff = STATUS_ORDER[a.status] - STATUS_ORDER[b.status];
          if (diff) return diff;
          // Giải đã kết thúc: mới nhất lên trước; còn lại: sắp tới gần nhất lên trước.
          return a.status === "completed" ? byStart(b.t, a.t) : byStart(a.t, b.t);
        }
      }
    });
    return rows;
  }, [tournaments, applied]);

  const apply = (event?: FormEvent) => {
    event?.preventDefault();
    setApplied(draft);
    setVisible(PAGE_SIZE);
  };

  const reset = () => {
    setDraft(EMPTY_FILTERS);
    setApplied(EMPTY_FILTERS);
    setVisible(PAGE_SIZE);
  };

  const pickRange = (kind: "today" | "week" | "month") => setDraft((prev) => ({ ...prev, ...quickRange(kind) }));

  const shown = results.slice(0, visible);
  const subtitleFor = (t: SeriesTournamentResponse) =>
    [seriesName, t.game_name].filter(Boolean).join(" · ") || "DCN";

  return (
    <section className="mx-auto w-full max-w-6xl px-6 pb-16 pt-14 md:px-10">
      <header className="mb-10 text-center">
        <h2 className="font-display m-0 text-[32px] font-bold leading-tight text-white md:text-[44px]">
          Tất cả giải đấu tại một nơi
        </h2>
        <p className="mx-auto mt-4 max-w-xl text-base text-[#C9C4D8] md:text-lg">
          Thi đấu, theo dõi, đăng ký — từ cup nội bộ đến giải lớn của DCN.
        </p>
      </header>

      <form
        onSubmit={apply}
        className="rounded-2xl border border-[#352C4A] bg-[#1F1830] p-4 md:p-5"
        aria-label="Lọc giải đấu"
      >
        <div className="grid gap-4 md:grid-cols-[minmax(0,1fr)_240px]">
          <label className="relative block">
            <span className="sr-only">Tìm giải đấu</span>
            <Search className="pointer-events-none absolute left-5 top-1/2 h-5 w-5 -translate-y-1/2 text-[#A29DB2]" aria-hidden />
            <input
              type="search"
              value={draft.search}
              onChange={(e) => set("search", e.target.value)}
              placeholder="Tìm giải đấu..."
              className={`${FIELD} pl-14`}
            />
          </label>
          <SelectField value={draft.sort} onChange={(v) => set("sort", v as Sort)}>
            <option value="default">Sắp xếp: Mặc định</option>
            <option value="newest">Mới nhất</option>
            <option value="oldest">Cũ nhất</option>
            <option value="name">Tên A–Z</option>
            <option value="registered">Nhiều người đăng ký</option>
          </SelectField>
        </div>

        <div className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <SelectField label="Trạng thái" value={draft.status} onChange={(v) => set("status", v as Filters["status"])}>
            <option value="all">Tất cả</option>
            {(Object.keys(STATUS_LABEL) as Status[]).map((s) => (
              <option key={s} value={s}>
                {STATUS_LABEL[s]}
              </option>
            ))}
          </SelectField>
          <SelectField label="Hình thức" value={draft.mode} onChange={(v) => set("mode", v as Mode)}>
            <option value="all">Tất cả</option>
            <option value="solo">Cá nhân</option>
            <option value="team">Đồng đội</option>
          </SelectField>
          <SelectField label="Thể thức" value={draft.format} onChange={(v) => set("format", v)}>
            <option value="all">Tất cả thể thức</option>
            {formats.map((f) => (
              <option key={f} value={f}>
                {f}
              </option>
            ))}
          </SelectField>
          <SelectField label="Bộ môn" value={draft.game} onChange={(v) => set("game", v)}>
            <option value="all">Tất cả bộ môn</option>
            {games.map((g) => (
              <option key={g} value={g}>
                {g}
              </option>
            ))}
          </SelectField>
        </div>

        <div className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <DateField value={draft.from} onChange={(v) => set("from", v)} placeholder="Từ ngày" />
          <DateField value={draft.to} onChange={(v) => set("to", v)} placeholder="Đến ngày" />
          <div className="flex flex-wrap items-center gap-2 sm:col-span-2 lg:flex-nowrap">
            {(
              [
                ["today", "Hôm nay"],
                ["week", "Tuần này"],
                ["month", "Tháng này"],
              ] as const
            ).map(([kind, label]) => (
              <button
                key={kind}
                type="button"
                onClick={() => pickRange(kind)}
                className="font-display min-h-11 shrink-0 rounded-full border border-[#4A4063] px-4 text-[15px] font-bold text-white transition-colors hover:border-[#E6E61E] hover:text-[#E6E61E]"
              >
                {label}
              </button>
            ))}
            <button
              type="button"
              onClick={reset}
              aria-label="Đặt lại bộ lọc"
              title="Đặt lại bộ lọc"
              className="ml-auto flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-[#C9C4D8] transition-colors hover:bg-white/5 hover:text-white"
            >
              <RotateCcw className="h-5 w-5" />
            </button>
            <button
              type="submit"
              className="font-display h-14 min-w-[140px] flex-1 rounded-xl bg-[#E6E61E] px-6 text-base font-bold uppercase tracking-[0.04em] text-[#1B1527] transition-colors hover:bg-[#F0F04A]"
            >
              Áp dụng
            </button>
          </div>
        </div>
      </form>

      <p className="font-display mb-4 mt-12 text-[15px] font-bold text-[#A29DB2]">
        Hiển thị <span className="text-white">{shown.length}</span> / <span className="text-white">{results.length}</span>{" "}
        giải đấu
      </p>

      {shown.length ? (
        <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {shown.map(({ t, status }) => (
            <DirectoryCard key={t.id} t={t} status={status} subtitle={subtitleFor(t)} seriesSlug={seriesSlug} />
          ))}
        </div>
      ) : (
        <div className="rounded-2xl border border-dashed border-[#352C4A] py-20 text-center text-sm text-[#A29DB2]">
          Không tìm thấy giải đấu nào khớp bộ lọc.
        </div>
      )}

      {results.length > shown.length ? (
        <div className="mt-8 flex justify-center">
          <button
            type="button"
            onClick={() => setVisible((v) => v + PAGE_SIZE)}
            className="font-display min-h-11 rounded-lg border border-[#E6E61E]/60 px-6 text-sm font-bold uppercase tracking-[0.04em] text-[#E6E61E] transition-colors hover:bg-[#E6E61E]/10"
          >
            Xem thêm
          </button>
        </div>
      ) : null}
    </section>
  );
};

export default TournamentDirectory;
