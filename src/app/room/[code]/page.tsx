import { RoomLobbyClient } from "@/components/RoomLobbyClient";

export default async function RoomLobbyPage({
  params,
}: {
  params: Promise<{ code: string }>;
}) {
  const { code } = await params;
  return <RoomLobbyClient roomCode={code} />;
}
