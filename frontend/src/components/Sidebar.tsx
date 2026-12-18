import type { ReactNode } from "react";

type SidebarProps = {
  tournament?: {
    requirement?: {
      rank_min?: string;
      rank_max?: string;
      device?: string | string[];
      discord?: boolean;
      pner_only?: boolean;
    };
    prizes?: Array<{
      id?: number | string;
      place_label?: string;
      place_order?: number;
      prize?: string;
      amount?: string | number;
    }>;
  } | null;
  isLoading?: boolean;
};

/** Một mục bên phải trang tổng quan: tiêu đề + danh sách nhãn/giá trị kẻ mảnh. */
const InfoSection = ({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) => (
  <section className="overflow-hidden rounded-xl border border-[#352C4A] bg-[#231C33]">
    <h2 className="font-display m-0 border-b border-[#352C4A] px-5 py-3.5 text-[15px] font-bold uppercase tracking-[0.04em]">{title}</h2>
    <dl className="m-0 px-5">{children}</dl>
  </section>
);

const InfoRow = ({
  label,
  children,
  strong = false,
}: {
  label: ReactNode;
  children: ReactNode;
  strong?: boolean;
}) => (
  <div className="flex items-baseline justify-between gap-4 border-b border-[#352C4A] py-3 text-sm last:border-b-0">
    <dt className={strong ? "font-bold" : "text-[#A29DB2]"}>{label}</dt>
    <dd className="m-0 min-w-0 text-right font-semibold tabular-nums">
      {children}
    </dd>
  </div>
);

const Sidebar = ({ tournament, isLoading = false }: SidebarProps) => {
  const requirement = tournament?.requirement ?? {};
  const rankLabel = (() => {
    const min = String(requirement?.rank_min ?? "").trim();
    const max = String(requirement?.rank_max ?? "").trim();
    if (!min || !max || min === "--" || max === "--") return "Mọi rank";
    return `${min} – ${max}`;
  })();

  const prizeItems = Array.isArray(tournament?.prizes)
    ? [...tournament.prizes]
        .sort((a, b) => Number(a?.place_order ?? 0) - Number(b?.place_order ?? 0))
        .map((item) => ({
          key: String(item?.id ?? item?.place_label ?? item?.place_order ?? ""),
          place: item?.place_label ?? "—",
          prize: String(item?.prize ?? item?.amount ?? "—"),
        }))
    : [];

  const deviceLabel = Array.isArray(requirement?.device)
    ? requirement.device.join(", ")
    : (requirement?.device ?? "—");

  return (
    <aside className="space-y-5 lg:pt-[52px]">
      <InfoSection title="Giải thưởng">
        {isLoading ? (
          <p className="py-3 text-sm text-[#A29DB2]">Đang tải…</p>
        ) : prizeItems.length ? (
          prizeItems.map((item, index) => (
            <InfoRow key={item.key} label={item.place} strong={index === 0}>
              <span className="font-display text-[15px] font-bold text-[#E6E61E]">{item.prize}</span>
            </InfoRow>
          ))
        ) : (
          <p className="py-3 text-sm text-[#A29DB2]">Chưa công bố giải thưởng.</p>
        )}
      </InfoSection>

      <InfoSection title="Điều kiện tham gia">
        <InfoRow label="Rank">{rankLabel}</InfoRow>
        <InfoRow label="Trường">
          {requirement?.pner_only ? "THPT Phú Nhuận" : "Mọi trường"}
        </InfoRow>
        <InfoRow label="Thiết bị">{deviceLabel}</InfoRow>
        <InfoRow label="Discord Làng Deadline Pini">
          {requirement?.discord ? "Bắt buộc" : "Không bắt buộc"}
        </InfoRow>
      </InfoSection>

      <InfoSection title="Liên hệ">
        <InfoRow label="Facebook">
          <a href="#" className="underline underline-offset-4">
            Dong Chuyen Nghiep
          </a>
        </InfoRow>
        <InfoRow label="Discord">
          <a href="#" className="underline underline-offset-4">
            Làng Deadline Pini
          </a>
        </InfoRow>
      </InfoSection>
    </aside>
  );
};

export default Sidebar;
