import { ResultsClient } from "@/components/ResultsClient";

export default async function ResultsPage({
  params,
}: {
  params: Promise<{ matchId: string }>;
}) {
  const { matchId } = await params;
  return <ResultsClient matchId={matchId} />;
}
