// Inline stroke icons, as in the mockups. No emoji.
type P = { size?: number; color?: string; strokeWidth?: number }

const svg = (size: number, sw: number, color: string, children: React.ReactNode) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={sw} aria-hidden="true"
    strokeLinecap="round" strokeLinejoin="round">
    {children}
  </svg>
)

export const Sparkle = ({ size = 16, color = 'currentColor', strokeWidth = 2 }: P) =>
  svg(size, strokeWidth, color, <path d="M12 3l2.5 5.5L20 11l-5.5 2.5L12 19l-2.5-5.5L4 11l5.5-2.5z" />)

export const Info = ({ size = 14, color = 'currentColor', strokeWidth = 2 }: P) =>
  svg(size, strokeWidth, color, <><circle cx="12" cy="12" r="9" /><path d="M12 8v5M12 16h.01" /></>)

export const Mic = ({ size = 24, color = 'currentColor', strokeWidth = 2.2 }: P) =>
  svg(size, strokeWidth, color, <><rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5 11a7 7 0 0 0 14 0M12 18v3" /></>)

export const Car = ({ size = 16, color = 'currentColor', strokeWidth = 2 }: P) =>
  svg(size, strokeWidth, color, <path d="M5 17h14M7 17l1.5-6h7L17 17M8 21v-4M16 21v-4" />)

export const Warning = ({ size = 28, color = '#E8A24A', strokeWidth = 2 }: P) =>
  svg(size, strokeWidth, color, <><path d="M12 3l9 16H3z" /><path d="M12 10v4M12 17h.01" /></>)

export const Back = ({ size = 20, color = 'currentColor', strokeWidth = 2 }: P) =>
  svg(size, strokeWidth, color, <path d="M15 5l-7 7 7 7" />)

export const Send = ({ size = 20, color = 'currentColor', strokeWidth = 2 }: P) =>
  svg(size, strokeWidth, color, <path d="M4 12l16-8-6 16-2-7z" />)

export const Close = ({ size = 20, color = 'currentColor', strokeWidth = 2 }: P) =>
  svg(size, strokeWidth, color, <path d="M6 6l12 12M18 6L6 18" />)

export const Gear = ({ size = 18, color = 'currentColor', strokeWidth = 2 }: P) =>
  svg(size, strokeWidth, color, <><circle cx="12" cy="12" r="3" /><path d="M12 2v3M12 19v3M4.2 4.2l2.1 2.1M17.7 17.7l2.1 2.1M2 12h3M19 12h3M4.2 19.8l2.1-2.1M17.7 6.3l2.1-2.1" /></>)

export const Chevron = ({ size = 16, color = 'currentColor', strokeWidth = 2 }: P) =>
  svg(size, strokeWidth, color, <path d="M9 5l7 7-7 7" />)
