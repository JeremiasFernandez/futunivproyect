export function matchingLabelTeams(state, config) {
  const labels = new Set(config.qualifyingLabelIds || []);
  if (!labels.size) return [];
  return [...state.teams.values()].filter(team => !team.archived && team.labelIds?.some(id => labels.has(id))).map(team => team.id);
}

// Only entries added exclusively by this rule are removed when a tag is lost.
export function applyLabelPlaces(state, season) {
  if (season.status !== 'setup' || (!season.config.qualifyingLabelIds?.length && !season.labelOnlyIds?.length)) return;
  const matches = matchingLabelTeams(state,season.config);
  const previous = new Set(season.labelOnlyIds || []);
  const sports = new Set(season.selectionBase || []);
  const other = season.participantIds.filter(id=>!previous.has(id) || sports.has(id));
  const base = new Set(other);
  season.labelOnlyIds = matches.filter(id=>!base.has(id));
  season.participantIds = [...other,...season.labelOnlyIds];
  state.put('seasons',season);
}

export function refreshLabelPlaces(state) {
  for (const season of state.seasons.values()) applyLabelPlaces(state,season);
}
