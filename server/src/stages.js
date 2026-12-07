// Hiring stages, in pipeline order. "rejected" and "withdrawn" are exits.
export const STAGES = ['applied', 'screening', 'interview', 'offer', 'hired', 'rejected', 'withdrawn'];

export const OPEN_STAGES = ['applied', 'screening', 'interview', 'offer'];

// Which stage a candidate may move to from their current stage.
// Kept deliberately strict: you cannot jump from "applied" straight to "hired".
const TRANSITIONS = {
  applied: ['screening', 'rejected', 'withdrawn'],
  screening: ['interview', 'rejected', 'withdrawn'],
  interview: ['offer', 'screening', 'rejected', 'withdrawn'],
  offer: ['hired', 'interview', 'rejected', 'withdrawn'],
  hired: [],
  rejected: ['applied'], // re-open a rejected candidate
  withdrawn: ['applied'],
};

export function isStage(s) {
  return STAGES.includes(s);
}

export function canTransition(from, to) {
  return (TRANSITIONS[from] || []).includes(to);
}

export function nextStages(from) {
  return TRANSITIONS[from] || [];
}
