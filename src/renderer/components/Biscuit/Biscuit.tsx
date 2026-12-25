import './Biscuit.css'

export type BiscuitMood = 'idle' | 'look' | 'fetch' | 'happy' | 'puzzled' | 'asleep'

interface BiscuitProps {
  mood?: BiscuitMood
  size?: number
  /** Shows the front paws, for sitting behind an edge. */
  hasPaws?: boolean
}

const FUR = '#e2a663'
const CHEST = '#d99a58'
const EAR = '#a9642f'
const CREAM = '#fbeacf'
const DARK = '#33262a'

const LEFT_EAR = 'M34 22C16 20 6 38 8 58C9 72 17 78 23 71C31 61 30 42 40 30C43 26 40 23 34 22Z'
const RIGHT_EAR =
  'M86 22C104 20 114 38 112 58C111 72 103 78 97 71C89 61 90 42 80 30C77 26 80 23 86 22Z'
const RAISED_EAR =
  'M74 24C78 6 96 0 108 6C116 11 118 26 110 42C107 48 102 50 97 46C92 38 84 32 74 24Z'

function Eyes({ mood }: { mood: BiscuitMood }) {
  if (mood === 'happy') {
    return (
      <path
        d="M36 52Q42 43 48 52M72 52Q78 43 84 52"
        fill="none"
        stroke={DARK}
        strokeWidth="4"
        strokeLinecap="round"
      />
    )
  }
  if (mood === 'asleep') {
    return (
      <path
        d="M36 49Q42 55 48 49M72 49Q78 55 84 49"
        fill="none"
        stroke={DARK}
        strokeWidth="3.5"
        strokeLinecap="round"
      />
    )
  }
  const shift = mood === 'look' ? 4 : 0
  return (
    <g transform={`translate(${shift} ${shift})`}>
      <circle cx="42" cy="50" r="5.2" fill={DARK} />
      <circle cx="78" cy="50" r="5.2" fill={DARK} />
      <circle cx="44" cy="48" r="1.7" fill="#fff" />
      <circle cx="80" cy="48" r="1.7" fill="#fff" />
    </g>
  )
}

function Mouth({ mood }: { mood: BiscuitMood }) {
  if (mood === 'fetch') {
    return (
      <>
        <path d="M45 76Q60 71 75 76Q74 86 60 87Q46 86 45 76Z" fill={DARK} />
        <circle cx="60" cy="86" r="14" fill="#d3ea4a" stroke="#a4ba25" strokeWidth="1.5" />
        <path
          d="M49 78Q57 86 49 94M71 78Q63 86 71 94"
          fill="none"
          stroke="#fff"
          strokeWidth="2.6"
          strokeLinecap="round"
        />
      </>
    )
  }
  return (
    <>
      {mood === 'happy' && <path d="M54 79H66V86C66 94 54 94 54 86Z" fill="#e8737a" />}
      <path
        d="M60 72V77M60 77Q54 83 48 79M60 77Q66 83 72 79"
        fill="none"
        stroke={DARK}
        strokeWidth="2.6"
        strokeLinecap="round"
      />
    </>
  )
}

/** DataPup's mascot. The bandana takes the accent color of the theme. */
export function Biscuit({ mood = 'idle', size = 40, hasPaws = false }: BiscuitProps) {
  const alert = mood === 'look' || mood === 'puzzled'

  return (
    <svg
      viewBox="0 0 120 120"
      width={size}
      height={size}
      className="biscuit"
      aria-hidden="true"
      data-mood={mood}
    >
      <g transform={mood === 'puzzled' ? 'rotate(-9 60 100)' : undefined}>
        <path d="M22 118C24 96 40 88 60 88C80 88 96 96 98 118Z" fill={CHEST} />
        <path
          d="M34 90C50 99 70 99 86 90L89 98C78 105 71 107 60 117C49 107 42 105 31 98Z"
          fill="var(--accent-9)"
        />
        <path
          d="M60 16C86 16 98 34 98 56C98 80 82 94 60 94C38 94 22 80 22 56C22 34 34 16 60 16Z"
          fill={FUR}
        />
        <path d="M60 16C67 16 70 30 69 48L51 48C50 30 53 16 60 16Z" fill={CREAM} />
        <path d={LEFT_EAR} fill={EAR} />
        <path d={alert ? RAISED_EAR : RIGHT_EAR} fill={EAR} />
        <ellipse cx="60" cy="72" rx="24" ry="18" fill={CREAM} />
        <path d="M50 62C50 57 70 57 70 62C70 68 64 72 60 72C56 72 50 68 50 62Z" fill={DARK} />
        <Eyes mood={mood} />
        <Mouth mood={mood} />
        {mood === 'puzzled' && (
          <path
            d="M34 41L46 37M74 30L86 33"
            fill="none"
            stroke="#8a4f22"
            strokeWidth="3.5"
            strokeLinecap="round"
          />
        )}
      </g>
      {mood === 'asleep' && (
        <path
          d="M94 14H104L94 26H104M108 -2H115L108 6H115"
          fill="none"
          stroke="var(--gray-9)"
          strokeWidth="3"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      )}
      {hasPaws && (
        <g fill={CREAM} stroke="#c98a4b" strokeWidth="2" strokeLinecap="round">
          <rect x="16" y="98" width="28" height="21" rx="10.5" />
          <rect x="76" y="98" width="28" height="21" rx="10.5" />
          <path d="M26 112V117M34 112V117M86 112V117M94 112V117" />
        </g>
      )}
    </svg>
  )
}
