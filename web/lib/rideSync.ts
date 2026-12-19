import { ride, useUI } from './ride'
import { sceneIndexAt } from './scenes'

export { ride, useUI }

export function sceneSync(progress: number) {
  ride.target = progress
  const scene = sceneIndexAt(progress)
  const arrived = progress > 0.965
  const ui = useUI.getState()
  if (ui.scene !== scene || ui.arrived !== arrived) ui.set({ scene, arrived })
}
