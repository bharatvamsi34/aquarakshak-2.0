import type { PondOverview } from "../../../shared/types.ts";
import { PondCard } from "../components/PondCard.tsx";
import { Te } from "../components/Te.tsx";

/** The Ponds tab: always this list first. Tapping a pond card opens that pond's diary. */
export function Ponds({ ponds, today, onOpen }: { ponds: PondOverview[]; today: string | null; onOpen: (pondId: string) => void }) {
  return (
    <main className="screen ponds">
      <Te as="h2" te="చెరువులు" en="Ponds" className="section-title" />
      <div className="pond-list">
        {ponds.map((pond) => (
          <PondCard key={pond.id} pond={pond} today={today} onOpen={() => onOpen(pond.id)} />
        ))}
      </div>
    </main>
  );
}
