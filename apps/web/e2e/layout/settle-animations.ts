/** It runs inside the page, so it holds no outside name. A loop (the shimmer of a skeleton, the sky of Orbit), a paused animation or an animation that follows a scroll position (the edge of the conversation feed) never ends, so the wait skips all three and looks again four times at most, as a scene that starts a new animation on each frame would keep it open for ever. */
export async function settleAnimations(scope: Document | Element = document): Promise<void> {
  const waited = new Set<Promise<Animation>>()
  const pending = () => scope.getAnimations({ subtree: true }).filter((animation) => animation.playState !== 'paused' && animation.timeline instanceof DocumentTimeline && animation.effect?.getComputedTiming().iterations !== Infinity && !waited.has(animation.finished))
  let animations = pending()
  for (let round = 0; animations.length > 0 && round < 4; round++) {
    const finished = animations.map((animation) => animation.finished)
    for (const promise of finished) waited.add(promise)
    await Promise.allSettled(finished)
    animations = pending()
  }
}
