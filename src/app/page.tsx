import TailEdgeDesk from "@/components/TailEdgeDesk";
import { fetchMarketsOverview } from "@/lib/markets-engine";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const initialData = await fetchMarketsOverview();
  return <TailEdgeDesk initialData={initialData} />;
}
