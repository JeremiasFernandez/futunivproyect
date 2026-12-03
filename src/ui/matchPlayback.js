export const EVENT_TEXT = {
  goal: 'Gol', penaltyGoal: 'Gol de penal', penaltyMiss: 'Penal fallado',
  yellow: 'Amarilla', red: 'Roja directa', secondYellow: 'Expulsión por doble amarilla',
  shootoutGoal: 'Convertido', shootoutMiss: 'Fallado',
};

export function playbackSteps(match, compact = false) {
  const { events, minutes } = match.report;
  const checkpoints = compact ? [] : [
    { minute: 45, phase: 'Entretiempo' },
    ...(match.result.extraTime ? [{ minute: 90, phase: 'Prórroga' }] : []),
  ];
  const regular = events.filter((event) => !event.kick && (!compact || event.type !== 'yellow'));
  const steps = [...regular, ...checkpoints].sort((a, b) => a.minute - b.minute);
  if (match.result.pens) steps.push({ minute: minutes, phase: 'Tanda de penales' }, ...events.filter((event) => event.kick));
  steps.push({ minute: minutes, phase: 'Final' });

  const scores = [0, 0];
  const penalties = [0, 0];
  return steps.map((step) => {
    const side = step.teamId === match.homeId ? 0 : step.teamId === match.awayId ? 1 : null;
    const goal = step.type === 'goal' || step.type === 'penaltyGoal';
    if (goal) scores[side]++;
    if (step.type === 'shootoutGoal') penalties[side]++;
    return { ...step, side, goal, scores: [...scores], penalties: [...penalties] };
  });
}
