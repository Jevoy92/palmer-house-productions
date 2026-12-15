export const patterns = [
  { title: "Box", phases: [4, 4, 4, 4] },
  { title: "Relax", phases: [4, 7, 8] },
  { title: "Calm", phases: [5, 5] },
];

export function breathingStep(seconds: number, phases: number[]) {
  const elapsed = seconds - 3;
  if (elapsed < 0)
    return { label: "Settle in", left: -elapsed, cycles: 0, expanded: false, duration: 0 };
  const duration = phases.reduce((sum, n) => sum + n, 0);
  let remaining = elapsed % duration;
  let phase = 0;
  while (remaining >= phases[phase]) remaining -= phases[phase++];
  const exhale = phases.length === 2 ? 1 : 2;
  return {
    label: phase === 0 ? "Breathe in" : phase === exhale ? "Breathe out" : "Hold gently",
    left: Math.ceil(phases[phase] - remaining),
    cycles: Math.floor(elapsed / duration),
    expanded: phase < exhale,
    duration: phases[phase],
  };
}

export const rehearsalCards = [
  {
    title: "One clear message",
    point: "What is the one thing your viewer should remember?",
    hint: "Choose a single takeaway.",
    example: "After watching, you’ll know how to…",
  },
  {
    title: "Your opening line",
    point: "Say your opening line to one customer.",
    hint: "Picture someone who actually needs your help.",
    example: "If you’ve ever wondered how to…, start here.",
  },
  {
    title: "Make it concrete",
    point: "Give one concrete example.",
    hint: "Choose a detail you can show.",
    example: "Describe a step, demonstrate something or tell a short story.",
  },
  {
    title: "A simple next step",
    point: "End with a simple next step.",
    hint: "Give your viewer one useful action.",
    example: "Save this for your next…",
  },
];
