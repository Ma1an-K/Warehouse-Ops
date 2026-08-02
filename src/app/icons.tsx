/** Line icons drawn to one weight, so a row of them reads as a set. */
const props = {
  viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor',
  strokeWidth: 1.9, 'aria-hidden': true,
} as const

export function CameraIcon() {
  return (
    <svg {...props}>
      <path d="M3 8.5A1.5 1.5 0 0 1 4.5 7h2.2l1.2-2h8.2l1.2 2h2.2A1.5 1.5 0 0 1 21 8.5v9A1.5 1.5 0 0 1 19.5 19h-15A1.5 1.5 0 0 1 3 17.5v-9z" strokeLinejoin="round" />
      <circle cx="12" cy="13" r="3.4" />
    </svg>
  )
}

export function UploadIcon() {
  return (
    <svg {...props}>
      <path d="M12 16V4m0 0L7.5 8.5M12 4l4.5 4.5" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M4 16v2.5A1.5 1.5 0 0 0 5.5 20h13a1.5 1.5 0 0 0 1.5-1.5V16" strokeLinecap="round" />
    </svg>
  )
}

/** Manufacturing: a plant, which is what a run of boxes comes out of. */
export function FactoryIcon() {
  return (
    <svg {...props}>
      <path d="M3 20V10l5.5 3.5V10L14 13.5V6.5L21 4v16H3z" strokeLinejoin="round" />
      <path d="M7 20v-3.5M12 20v-3.5M17 20v-3.5" strokeLinecap="round" />
    </svg>
  )
}
