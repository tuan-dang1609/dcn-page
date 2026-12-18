import Navigation from "@/components/Navigation";

/** Khung trang: lề hai bên và bề rộng tối đa dùng chung mọi trang. */
export const PAGE_FRAME_CLASS = "mx-auto w-full max-w-[1440px] px-4 md:px-8";

type TournamentMastheadProps = {
  tournamentId?: number | string | null;
  individual?: boolean;
};

/**
 * Thanh tab của giải (Tổng quan / Người chơi / Xếp hạng / Luật) ngay dưới hero —
 * dính đầu trang khi cuộn, nền mờ để nội dung bên dưới không lộ qua.
 */
export const TournamentMasthead = ({
  tournamentId,
  individual = false,
}: TournamentMastheadProps) => (
  <div className="sticky top-0 z-40 bg-[#1B1527]/90 py-3 backdrop-blur">
    <div className={PAGE_FRAME_CLASS}>
      <Navigation tournamentId={tournamentId} individual={individual} />
    </div>
  </div>
);
