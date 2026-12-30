import { Tooltip } from '../ui/components/tooltip/Tooltip'
import type { ContextEstimate } from '../../shared/chatContext'
import styles from './ContextIndicator.module.css'

interface ContextIndicatorProps {
  usage: ContextEstimate
  maxTokens?: number
  side?: 'top' | 'bottom'
}

const segments = 8
const exactTokens = new Intl.NumberFormat('en')

function formatTokens(tokens: number) {
  return tokens < 1000 ? String(tokens) : new Intl.NumberFormat('en', { maximumFractionDigits: 1 }).format(tokens / 1000) + 'k'
}

export function ContextIndicator({ usage, maxTokens, side = 'top' }: ContextIndicatorProps) {
  const { usedTokens, conversationTokens, systemTokens, preflightTokens } = usage
  const hasUsage = typeof usedTokens === 'number' && Number.isFinite(usedTokens) && usedTokens >= 0
  const hasLimit = typeof maxTokens === 'number' && Number.isFinite(maxTokens) && maxTokens > 0
  const ratio = hasUsage && hasLimit ? usedTokens / maxTokens : 0
  const percent = new Intl.NumberFormat('en', { style: 'percent', maximumFractionDigits: ratio > 0 && ratio < .0001 ? 4 : 2 }).format(ratio)
  const activeSegments = Math.min(segments, Math.ceil(ratio * segments))
  const pressure = ratio >= 0.9 ? 'critical' : ratio >= 0.75 ? 'warning' : 'normal'
  return (
    <Tooltip className={styles.contextTooltip} side={side} align="end" stableSide gap={-14} content={(
      <span className={styles.details}>
        <span className={styles.heading}>Context estimate {hasUsage && hasLimit && <strong>{percent}</strong>}</span>
        <span className={styles.tokens}>{hasLimit ? `${hasUsage ? formatTokens(usedTokens) : '-'} / ${formatTokens(maxTokens)} tokens` : hasUsage ? `${formatTokens(usedTokens)} tokens` : 'Context usage unavailable'}</span>
        {!hasLimit && <span className={styles.tokens}>Context limit unavailable</span>}
        <span className={styles.breakdown} data-context-breakdown>
          <span><span>Chat history</span><strong data-conversation-tokens>{conversationTokens === undefined ? '—' : exactTokens.format(conversationTokens)}</strong></span>
          <span><span>System</span><strong data-system-tokens>{systemTokens===undefined?'-':exactTokens.format(systemTokens)}</strong></span>
          <span><span>Preflight</span><strong data-preflight-tokens>{preflightTokens===undefined?'-':exactTokens.format(preflightTokens)}</strong></span>
          {usage.lastInputTokens!==undefined&&<span><span>Last API input</span><strong>{exactTokens.format(usage.lastInputTokens)}</strong></span>}
        </span>
      </span>
    )}>
      <span className={styles.indicator} data-context-indicator data-context-used={hasUsage ? usedTokens : undefined} data-context-max={hasLimit ? maxTokens : undefined} data-pressure={pressure} role="img"
        aria-label={hasUsage && hasLimit ? `Estimated context usage: ${percent}` : hasUsage ? `Context estimate: ${formatTokens(usedTokens)} tokens` : 'Context usage unavailable'}>
        <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true">
          {Array.from({ length: segments }, (_, index) => (
            <circle key={index} cx="9" cy="9" r="7.5" pathLength="100" strokeDasharray="8 92"
              transform={`rotate(${-90 + (index * 360 / segments)} 9 9)`}
              className={index < activeSegments ? styles.active : styles.inactive} />
          ))}
        </svg>
      </span>
    </Tooltip>
  )
}
