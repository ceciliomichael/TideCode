import { graphRows, laneHeight, laneWidth, type Lane } from './sourceControlGraph'

const x = (lane: number) => laneWidth * (lane + 1)
const middle = laneHeight / 2
const bend = 5
type GraphRow = ReturnType<typeof graphRows>[number]

export function SourceControlSwimlanes({ row }: { row: GraphRow }) {
  const { commit, incoming, outgoing, column, color, head } = row
  const width = laneWidth * (Math.max(incoming.length, outgoing.length, column + 1) + 1)
  const edge = (id: string, path: string, stroke: string) =>
    <path key={id} d={path} fill="none" stroke={stroke} strokeWidth="1" strokeLinecap="round" />
  const node = x(column)
  return <svg width={width} height={laneHeight} viewBox={'0 0 ' + width + ' ' + laneHeight}
    data-source-control-swimlanes data-lanes={Math.max(incoming.length, outgoing.length, 1)} aria-hidden="true">
    {incoming.map((lane, i) => {
      const start = x(i)
      if (lane.id === commit.id) return edge('in-' + lane.id, 'M ' + start + ' 0 V ' + middle, lane.color)
      const to = outgoing.findIndex(next => next.id === lane.id)
      if (to < 0) return null
      const end = x(to)
      return edge('in-' + lane.id, start === end ? 'M ' + start + ' 0 V ' + laneHeight :
        'M ' + start + ' 0 V ' + (middle - bend) + ' C ' + start + ' ' + middle + ' ' + end + ' ' + middle + ' ' + end + ' ' + (middle + bend) + ' V ' + laneHeight, lane.color)
    })}
    {commit.parents.map(id => {
      const i = outgoing.findIndex(lane => lane.id === id)
      if (i < 0) return null
      const end = x(i)
      return edge('out-' + id, node === end ? 'M ' + node + ' ' + middle + ' V ' + laneHeight :
        'M ' + node + ' ' + middle + ' C ' + node + ' ' + (middle + bend) + ' ' + end + ' ' + (middle + bend) + ' ' + end + ' ' + laneHeight, outgoing[i].color)
    })}
    <circle cx={node} cy={middle} r={head ? 7 : commit.parents.length > 1 ? 6 : 5}
      fill={color} stroke="var(--source-surface)" strokeWidth="2" />
    {head && <circle cx={node} cy={middle} r={2} fill="var(--source-surface)" />}
  </svg>
}

export function SourceControlLaneContinuation({ lanes }: { lanes: Lane[] }) {
  return <svg width={laneWidth * (lanes.length + 1)} height="100%" aria-hidden="true">
    {lanes.map((lane, index) => <line key={lane.id} x1={x(index)} x2={x(index)} y1="0" y2="100%"
      stroke={lane.color} strokeWidth="1" />)}
  </svg>
}
