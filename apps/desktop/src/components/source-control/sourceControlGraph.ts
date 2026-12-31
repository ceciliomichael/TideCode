import type { GitCommit } from '../../shared/projectGit'

export interface Lane { id: string; color: string }
export const laneColors = ['#FFB000', '#DC267F', '#994F00', '#40B0A6', '#B66DFF', '#4ea1ff']
export const laneWidth = 11
export const laneHeight = 32

export function graphRows(commits: readonly GitCommit[]) {
  let nextColor = 0
  let lanes: Lane[] = []
  return commits.map((commit, index) => {
    const incoming = lanes
    const activeIndex = incoming.findIndex(lane => lane.id === commit.id)
    const column = activeIndex < 0 ? incoming.length : activeIndex
    const outgoing = incoming.filter(lane => lane.id !== commit.id)
    commit.parents.forEach((id, parentIndex) => {
      if (outgoing.some(lane => lane.id === id)) return
      const keepLane = parentIndex === 0 && activeIndex >= 0
      const color = keepLane ? incoming[activeIndex].color : laneColors[nextColor++ % laneColors.length]
      outgoing.splice(keepLane ? activeIndex : outgoing.length, 0, { id, color })
    })
    const color = incoming[activeIndex]?.color ?? outgoing.find(lane => lane.id === commit.parents[0])?.color ?? laneColors[0]
    lanes = outgoing
    return { commit, incoming, outgoing, column, color, head: index === 0 }
  })
}