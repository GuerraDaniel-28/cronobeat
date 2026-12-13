import { GamePlayClient } from "@/components/GamePlayClient";

export default async function PlayMatchPage({
  params,
}: {
  params: Promise<{ matchId: string }>;
}) {
  const { matchId } = await params;
  return <GamePlayClient matchId={matchId} />;
}
