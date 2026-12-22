import { LOCATIONS, type EventLocation } from "../locations";
import { STAGE_LABELS, type DirectoryFilters, type DirectorySummary, type InvitationStage } from "./directory";
import { formatPercent } from "./format";

const STAGES: readonly InvitationStage[] = ["received", "ready", "new"];
const PLACES = Object.keys(LOCATIONS) as EventLocation[];

type ProgressOverviewProps = { summary: DirectorySummary; loading: boolean; filters: DirectoryFilters; onFilter: (patch: Partial<DirectoryFilters>) => void };

/** The whole guest list as one slanted bar; its legend doubles as the quick filters for the directory. */
export function ProgressOverview({ summary, loading, filters, onFilter }: ProgressOverviewProps) {
  const { total, stages, locations } = summary;
  const shown = (value: number) => loading ? "–" : value;
  return <section className="dashboard-progress" aria-label="Tiến độ nhận thư mời" aria-busy={loading}>
    <p className="dashboard-progress-lead"><strong>{shown(stages.received)}</strong> trên {shown(total)} người đã nhận thư mời{!loading && total > 0 && `, đạt ${formatPercent(stages.received, total)}`}</p>
    <div className="dashboard-progress-bar" aria-hidden="true">
      {STAGES.filter(stage => stages[stage] > 0).map(stage => <span key={stage} className={`is-${stage}`} style={{ flexGrow: stages[stage] }} />)}
    </div>
    <div className="dashboard-progress-filters">
      <div role="group" aria-label="Lọc nhanh theo tiến độ">
        {STAGES.map(stage => { const active = filters.status === stage;
          return <button key={stage} type="button" className={`dashboard-stage is-${stage}`} aria-pressed={active} disabled={loading} onClick={() => onFilter({ status: active ? "all" : stage })}>
            <strong>{shown(stages[stage])}</strong><span>{STAGE_LABELS[stage]}</span>
          </button>; })}
      </div>
      <div role="group" aria-label="Lọc nhanh theo địa điểm">
        {PLACES.map(place => { const active = filters.location === place, value = locations[place];
          return <button key={place} type="button" className="dashboard-place" aria-pressed={active} disabled={loading} onClick={() => onFilter({ location: active ? "all" : place })}>
            <strong>{LOCATIONS[place].label}</strong><span>{shown(value.received)}/{shown(value.total)} đã nhận</span>
          </button>; })}
      </div>
    </div>
  </section>;
}
