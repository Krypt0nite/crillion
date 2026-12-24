// Runs for each pick, read from the over's own answer table ([playerId, runs, ...] per valid player).
// The client looks runs up the same way, and the tests check both agree for every question and player.
export function score(balls, picks) {
  const runs = balls.map((b, i) => { const hit = picks[i] == null ? null : b.answers.find((a) => a[0] === picks[i]); return hit ? hit[1] : 0; });
  return { runs, total: runs.reduce((s, r) => s + r, 0) };
}
