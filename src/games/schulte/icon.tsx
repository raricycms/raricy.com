/** 舒尔特方格：一张四格的方格，右下那格歪着，示意动态模式的方形轨道。 */
export function SchulteIcon() {
  return (
    <svg viewBox="0 0 48 48" fill="none" aria-hidden="true">
      <rect
        x="6.5"
        y="6.5"
        width="35"
        height="35"
        rx="11"
        stroke="currentColor"
        strokeWidth="2.3"
        opacity=".32"
      />
      <rect x="12" y="12" width="9.5" height="9.5" rx="3" fill="currentColor" />
      <rect x="26.5" y="12" width="9.5" height="9.5" rx="3" fill="currentColor" opacity=".55" />
      <rect x="12" y="26.5" width="9.5" height="9.5" rx="3" fill="currentColor" opacity=".55" />
      <rect
        x="26.5"
        y="26.5"
        width="9.5"
        height="9.5"
        rx="3"
        fill="currentColor"
        opacity=".85"
        transform="rotate(-16 31.25 31.25)"
      />
    </svg>
  );
}
