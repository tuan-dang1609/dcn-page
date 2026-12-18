import { useQuery } from "@tanstack/react-query";
import { getTournamentBySlug } from "@/api/tournaments/index";

export const useTournamentBySlug = (game?: string, slug?: string) => {
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ["tournament", game, slug],
    enabled: Boolean(game && slug),
    // BTC có thể đổi lịch / luật / thông tin giải bất cứ lúc nào → không giữ dữ liệu
    // cũ mãi: sau 30s, mở lại trang hoặc quay lại tab sẽ tải bản mới (chạy nền).
    staleTime: 30_000,
    refetchOnMount: true,
    refetchOnWindowFocus: true,
    refetchOnReconnect: true,
    queryFn: async () => {
      const response = await getTournamentBySlug(game!, slug!);
      return response.data;
    },
  });

  return {
    tournament: data?.info,
    isLoading,
    error,
    refetch,
  };
};
